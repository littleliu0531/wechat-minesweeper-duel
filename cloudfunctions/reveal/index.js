/**
 * reveal —— 翻开格子（核心对战接口）
 * 入参: { roomId, index, elapsed }
 * 出参: { room, opened: number[], hitMine: boolean, cleared: boolean }
 *
 * 并发安全：使用「乐观锁」—— 更新时带上 version 条件，
 * 若发现 version 变化则重读重算，最多重试 3 次。
 */
const { db, COLL, ok, fail, getOpenId, sanitizeRoom } = require('./lib/common');
const { floodReveal, isCleared, createBoard } = require('./lib/minesweeper');

const MAX_RETRY = 3;

async function doReveal(roomId, openid, index, elapsed) {
  for (let attempt = 0; attempt < MAX_RETRY; attempt++) {
    const res = await db.collection(COLL.ROOMS).doc(roomId).get();
    const room = res.data;
    if (!room) return { err: '房间不存在' };
    if (room.status !== 'playing') return { err: '对局未在进行中' };

    const side = room.players.A.openid === openid ? 'A'
      : (room.players.B && room.players.B.openid === openid) ? 'B' : null;
    if (!side) return { err: '你不在这个房间里', code: 403 };

    const total = room.rows * room.cols;
    if (!(index >= 0 && index < total)) return { err: '格子下标越界' };

    const revealed = room.revealed.slice();
    const mineMark = room.mineMark.slice();

    // 已翻开 / 已插旗 -> 幂等返回
    if (revealed[index]) {
      return { room: sanitizeRoom(room, openid), opened: [], hitMine: false, cleared: false, noop: true };
    }
    if (mineMark[index] === 1) {
      return { room: sanitizeRoom(room, openid), opened: [], hitMine: false, cleared: false, noop: true, reason: 'flagged' };
    }

    // 首点懒生成：房间还没有雷区（ready 只开了局，没布雷）时，
    // 以这一格为安全中心生成 —— 这一格连同周围 8 格无雷，
    // 谁先点、点哪儿，第一下都一定是安全的。
    let numbers = room.numbers;
    let mines = room.mines;
    let needBoard = false;
    if (!numbers || !numbers.length) {
      const board = createBoard(room.rows, room.cols, room.mineCount, index);
      numbers = board.numbers;
      mines = board.mines;
      needBoard = true;
    }

    const isMine = numbers[index] === -1;
    let opened = [];
    let hitMine = false;

    if (isMine) {
      hitMine = true;
      revealed[index] = 1;
      opened = [index];
    } else {
      opened = floodReveal(numbers, room.rows, room.cols, index, revealed);
    }

    const myRevealed = opened.filter((i) => numbers[i] !== -1).length;
    const myScore = myRevealed * 10 + (room.players[side].score || 0);

    const now = Date.now();
    const patch = {
      revealed,
      [`players.${side}.score`]: myScore,
      [`players.${side}.revealedCount`]: (room.players[side].revealedCount || 0) + myRevealed,
      [`players.${side}.elapsed`]: Math.max(room.players[side].elapsed || 0, Number(elapsed) || 0),
      [`players.${side}.bombed`]: hitMine ? true : !!room.players[side].bombed,
      [`heartbeat${side}`]: now,
      updatedAt: now,
      version: (room.version || 0) + 1,
    };

    if (needBoard) {
      patch.numbers = numbers;
      patch.mines = mines;
    }

    const cleared = isCleared(numbers, revealed);
    if (cleared || hitMine) {
      patch.draftEnd = true;   // 标记需要结算，由 settle 处理或此处直接结算
    }

    // 乐观锁：仅当 version 未变化时写入
    const where = { _id: roomId };
    if (room.version !== undefined) where.version = room.version;

    const upd = await db.collection(COLL.ROOMS).where(where).update({ data: patch });
    if (upd.stats.updated === 0) {
      continue; // 被对手抢先，重试
    }

    const fresh = await db.collection(COLL.ROOMS).doc(roomId).get();
    return {
      room: sanitizeRoom(fresh.data, openid),
      opened,
      hitMine,
      cleared,
      score: myScore,
    };
  }
  return { err: '操作冲突，请重试' };
}

exports.main = async (event = {}) => {
  const openid = getOpenId();
  if (!openid) return fail('未登录', 401);
  const { roomId, index, elapsed } = event;
  if (!roomId) return fail('缺少 roomId');
  const idx = Number(index);
  if (!Number.isInteger(idx) || idx < 0) return fail('格子下标非法');

  try {
    const r = await doReveal(roomId, openid, idx, elapsed);
    if (r.err) return fail(r.err, r.code || -1);
    return ok({
      room: r.room,
      opened: r.opened,
      hitMine: !!r.hitMine,
      cleared: !!r.cleared,
      noop: !!r.noop,
      reason: r.reason,
    });
  } catch (e) {
    return fail('翻格失败: ' + (e.message || e), 500);
  }
};
