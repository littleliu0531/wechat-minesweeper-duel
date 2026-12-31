/**
 * getRoom —— 轮询房间状态（含超时自动结算）
 * 入参: { roomId } 或 { roomCode }
 * 出参: { room }
 *
 * 为什么用轮询而不用 watch：
 * 云开发数据库 watch(实时推送) 需要客户端保持长连接，
 * 在小程序后台/弱网下容易断，且免费额度按连接数计。
 * 轮询 800ms 一次足够扫雷这种低频交互，且更稳定。
 */
const { db, COLL, ok, fail, getOpenId, sanitizeRoom } = require('./lib/common');

exports.main = async (event = {}) => {
  const openid = getOpenId();
  if (!openid) return fail('未登录', 401);

  try {
    let room = null;
    if (event.roomId) {
      const r = await db.collection(COLL.ROOMS).doc(event.roomId).get().catch(() => null);
      room = r && r.data;
    } else if (event.roomCode) {
      const r = await db.collection(COLL.ROOMS)
        .where({ roomCode: String(event.roomCode) })
        .orderBy('createdAt', 'desc').limit(1).get();
      room = r.data[0];
    }
    if (!room) return fail('房间不存在', 404);

    const side = room.players.A.openid === openid ? 'A'
      : (room.players.B && room.players.B.openid === openid) ? 'B' : null;
    if (!side) return fail('你不在这个房间里', 403);

    // 心跳
    const now = Date.now();
    const patch = { [`heartbeat${side}`]: now };
    // 对手掉线判定：超过 20s 无心跳则标记离线
    const other = side === 'A' ? 'B' : 'A';
    const otherBeat = room[`heartbeat${other}`] || 0;
    const otherOnline = otherBeat > 0 && now - otherBeat < 20000;
    if (room.players[other] && room.players[other].online !== otherOnline && room.status === 'playing') {
      patch[`players.${other}.online`] = otherOnline;
    }
    await db.collection(COLL.ROOMS).doc(room._id).update({ data: patch }).catch(() => {});

    return ok({ room: sanitizeRoom(room, openid), serverTime: now });
  } catch (e) {
    return fail('查询房间失败: ' + (e.message || e), 500);
  }
};
