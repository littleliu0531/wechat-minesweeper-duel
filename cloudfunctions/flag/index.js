/**
 * flag —— 插旗 / 取消插旗
 * 旗帜是共享的（经典抢雷思路：谁先标出雷谁拿旗分）
 * 入参: { roomId, index }
 */
const { db, COLL, ok, fail, getOpenId, sanitizeRoom } = require('./lib/common');

exports.main = async (event = {}) => {
  const openid = getOpenId();
  if (!openid) return fail('未登录', 401);
  const { roomId, index } = event;
  const idx = Number(index);
  if (!roomId) return fail('缺少 roomId');
  if (!Number.isInteger(idx) || idx < 0) return fail('格子下标非法');

  try {
    const res = await db.collection(COLL.ROOMS).doc(roomId).get();
    const room = res.data;
    if (!room) return fail('房间不存在');
    if (room.status !== 'playing') return fail('对局未在进行中');

    const side = room.players.A.openid === openid ? 'A'
      : (room.players.B && room.players.B.openid === openid) ? 'B' : null;
    if (!side) return fail('你不在这个房间里', 403);
    if (idx >= room.rows * room.cols) return fail('格子下标越界');
    if (room.revealed[idx]) return fail('该格已翻开');

    const mineMark = room.mineMark.slice();
    const next = mineMark[idx] === 1 ? 0 : 1;
    mineMark[idx] = next;

    const now = Date.now();
    const patch = { mineMark, [`heartbeat${side}`]: now, updatedAt: now };

    await db.collection(COLL.ROOMS).doc(roomId).update({ data: patch });
    const fresh = await db.collection(COLL.ROOMS).doc(roomId).get();
    return ok({ room: sanitizeRoom(fresh.data, openid), flagged: next === 1 });
  } catch (e) {
    return fail('插旗失败: ' + (e.message || e), 500);
  }
};
