/**
 * heartbeat —— 轻量心跳，用于房间在线状态与断线判定
 * 单独拆出，避免 getRoom 频繁读库
 * 入参: { roomId }
 */
const { db, COLL, ok, fail, getOpenId } = require('./lib/common');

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
    if (!side) return fail('你不在这个房间里', 403);

    const now = Date.now();
    await db.collection(COLL.ROOMS).doc(roomId).update({
      data: {
        [`heartbeat${side}`]: now,
        [`players.${side}.online`]: true,
      },
    });

    const other = side === 'A' ? 'B' : 'A';
    const otherBeat = room[`heartbeat${other}`] || 0;
    return ok({
      side,
      serverTime: now,
      otherOnline: otherBeat > 0 && now - otherBeat < 20000,
      status: room.status,
    });
  } catch (e) {
    return fail('心跳失败: ' + (e.message || e), 500);
  }
};
