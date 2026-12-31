/**
 * ready —— 玩家准备 / 开始对局
 * 入参: { roomId }
 * 两人都 ready 后：生成雷区，status -> playing
 */
const { db, COLL, _, ok, fail, getOpenId, sanitizeRoom } = require('./lib/common');
const { createBoard } = require('./lib/minesweeper');

exports.main = async (event = {}) => {
  const openid = getOpenId();
  if (!openid) return fail('未登录', 401);
  const { roomId } = event;
  if (!roomId) return fail('缺少 roomId');

  try {
    const res = await db.collection(COLL.ROOMS).doc(roomId).get();
    const room = res.data;
    if (!room) return fail('房间不存在');
    if (room.status === 'playing' || room.status === 'finished') {
      return ok({ room: sanitizeRoom(room, openid) });
    }
    if (!room.players.B) return fail('对手还没进来，等对方加入房间后再准备');

    const side = room.players.A.openid === openid ? 'A' : room.players.B.openid === openid ? 'B' : null;
    if (!side) return fail('你不在这个房间里', 403);

    const now = Date.now();
    const patch = { [`players.${side}.ready`]: true, [`heartbeat${side}`]: now, updatedAt: now };
    const myReady = true;
    const other = side === 'A' ? 'B' : 'A';
    const otherReady = !!room.players[other].ready;

    if (myReady && otherReady) {
      // 双方准备完毕，正式开局
      const firstIndex = Math.floor(Math.random() * room.rows * room.cols);
      const board = createBoard(room.rows, room.cols, room.mineCount, firstIndex);
      patch.status = 'playing';
      patch.mines = board.mines;
      patch.numbers = board.numbers;
      patch.revealed = new Array(room.rows * room.cols).fill(0);
      patch.mineMark = new Array(room.rows * room.cols).fill(0);
      patch.startAt = now;
      patch['players.A.score'] = 0;
      patch['players.B.score'] = 0;
      patch['players.A.revealedCount'] = 0;
      patch['players.B.revealedCount'] = 0;
      patch['players.A.bombed'] = false;
      patch['players.B.bombed'] = false;
      patch['players.A.finished'] = false;
      patch['players.B.finished'] = false;
    }

    await db.collection(COLL.ROOMS).doc(roomId).update({ data: patch });
    const fresh = await db.collection(COLL.ROOMS).doc(roomId).get();
    return ok({ room: sanitizeRoom(fresh.data, openid) });
  } catch (e) {
    return fail('准备失败: ' + (e.message || e), 500);
  }
};
