/**
 * joinRoom —— 加入房间
 * 入参: { roomCode: '123456', profile }
 * 出参: { room }
 */
const { db, COLL, _, ok, fail, getOpenId, ensureUser, sanitizeRoom } = require('./lib/common');

exports.main = async (event = {}) => {
  const openid = getOpenId();
  if (!openid) return fail('未登录', 401);

  const roomCode = String(event.roomCode || '').trim();
  if (!/^\d{6}$/.test(roomCode)) return fail('房间号需为 6 位数字');

  try {
    const user = await ensureUser(openid, event.profile || {});
    const res = await db.collection(COLL.ROOMS)
      .where({ roomCode, status: _.in(['waiting', 'ready', 'playing']) })
      .orderBy('createdAt', 'desc').limit(1).get();

    if (!res.data.length) return fail('房间不存在或已结束');
    const room = res.data[0];

    // 自己已经在房间里 —— 幂等返回
    if (room.players.A && room.players.A.openid === openid) {
      return ok({ room: sanitizeRoom(room, openid) });
    }
    if (room.players.B && room.players.B.openid === openid) {
      return ok({ room: sanitizeRoom(room, openid) });
    }
    if (room.players.B) return fail('房间已满员');
    if (room.status !== 'waiting' && room.status !== 'ready') return fail('对局已开始，无法加入');

    const now = Date.now();
    await db.collection(COLL.ROOMS).doc(room._id).update({
      data: {
        'players.B': {
          openid,
          nickName: user.nickName,
          avatarUrl: user.avatarUrl || '',
          rating: user.rating || 1000,
          ready: false,
          score: 0,
          revealedCount: 0,
          elapsed: 0,
          bombed: false,
          finished: false,
          online: true,
        },
        status: 'ready',        // 双人已就位，等待双方点准备
        heartbeatB: now,
        updatedAt: now,
      },
    });

    const fresh = await db.collection(COLL.ROOMS).doc(room._id).get();
    return ok({ room: sanitizeRoom(fresh.data, openid) });
  } catch (e) {
    return fail('加入房间失败: ' + (e.message || e), 500);
  }
};
