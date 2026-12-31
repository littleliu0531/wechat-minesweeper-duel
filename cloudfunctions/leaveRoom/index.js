/**
 * leaveRoom —— 主动离开 / 认输
 * 入参: { roomId, surrender?: boolean }
 * 策略：
 *  - waiting/ready 阶段：清空自己的位置，房间回到 waiting
 *  - playing 阶段：视为认输，直接触发结算
 */
const { db, COLL, ok, fail, getOpenId, sanitizeRoom } = require('./lib/common');

exports.main = async (event = {}) => {
  const openid = getOpenId();
  if (!openid) return fail('未登录', 401);
  const { roomId } = event;
  if (!roomId) return fail('缺少 roomId');

  try {
    const res = await db.collection(COLL.ROOMS).doc(roomId).get().catch(() => null);
    const room = res && res.data;
    if (!room) return fail('房间不存在', 404);

    const side = room.players.A.openid === openid ? 'A'
      : (room.players.B && room.players.B.openid === openid) ? 'B' : null;
    if (!side) return ok({ room: sanitizeRoom(room, openid), already: true });

    if (room.status === 'playing') {
      // playing 阶段离开 = 认输，直接在此结算（避免跨函数调用在云环境下的路径问题）
      const A = room.players.A;
      const B = room.players.B;
      const now2 = Date.now();
      const winner = side === 'A' ? 'B' : 'A';
      const result = {
        winner,
        winReason: '对手退出',
        finishedAt: now2,
        duration: typeof room.startAt === "number" ? Math.max(0, now2 - room.startAt) : 0,
        A: { openid: A.openid, nickName: A.nickName, avatarUrl: A.avatarUrl || '', score: A.score || 0, revealedCount: A.revealedCount || 0, rating: A.rating || 1000, ratingDelta: 0 },
        B: { openid: B.openid, nickName: B.nickName, avatarUrl: B.avatarUrl || '', score: B.score || 0, revealedCount: B.revealedCount || 0, rating: B.rating || 1000, ratingDelta: 0 },
      };
      await db.collection(COLL.ROOMS).doc(roomId).update({
        data: { status: 'finished', winner, result, endAt: now2, updatedAt: now2 },
      });
      const fresh2 = await db.collection(COLL.ROOMS).doc(roomId).get();
      return ok({ room: sanitizeRoom(fresh2.data, openid), result });
    }

    if (room.status === 'finished' || room.status === 'closed') {
      return ok({ room: sanitizeRoom(room, openid), already: true });
    }

    // 非对局阶段：退出座位
    const now = Date.now();
    if (side === 'B') {
      await db.collection(COLL.ROOMS).doc(roomId).update({
        data: { 'players.B': null, status: 'waiting', updatedAt: now },
      });
    } else {
      // 房主走：若还有 B，则 B 接管房主
      if (room.players.B) {
        await db.collection(COLL.ROOMS).doc(roomId).update({
          data: {
            players: { A: room.players.B, B: null },
            'players.A.ready': false,
            _openid: room.players.B.openid,
            status: 'waiting',
            updatedAt: now,
          },
        });
      } else {
        await db.collection(COLL.ROOMS).doc(roomId).update({
          data: { status: 'closed', endAt: now, updatedAt: now },
        });
      }
    }

    const fresh = await db.collection(COLL.ROOMS).doc(roomId).get();
    return ok({ room: sanitizeRoom(fresh.data, openid) });
  } catch (e) {
    return fail('离开房间失败: ' + (e.message || e), 500);
  }
};
