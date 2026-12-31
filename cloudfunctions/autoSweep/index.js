/**
 * autoSweep —— 定时清理 & 兜底结算（建议 1 分钟触发一次）
 *
 * 解决的问题：
 *  1. 双方都掉线 -> 房间卡在 playing，永不结算
 *  2. 房间从未开始（waiting 超过 30 分钟）-> 脏数据堆积
 *  3. 队列里过期的匹配记录 -> 撮合到「幽灵对手」
 *
 * 配置方式：云开发控制台 -> 云函数 -> autoSweep -> 触发器
 *   名称: sweep-per-minute
 *   Cron: 0 * * * * * *   （每秒 0 时触发，即每分钟一次）
 */
const { db, COLL, _, ok, fail } = require('./lib/common');
const { isCleared } = require('./lib/minesweeper');

const STALE_WAITING_MS = 30 * 60 * 1000;   // 未开始房间 30 分钟清理
const STALE_PLAYING_MS = 10 * 60 * 1000;   // 进行中房间 10 分钟兜底

function eloDelta(ra, rb, scoreA) {
  const K = 32;
  const expectA = 1 / (1 + Math.pow(10, (rb - ra) / 400));
  return Math.round(K * (scoreA - expectA));
}

async function settleRoom(room, reason) {
  const A = room.players.A;
  const B = room.players.B;
  if (!B) return;
  const now = Date.now();

  let winner = null;
  let winReason = reason;

  if (A.bombed || B.bombed) {
    if (A.bombed && B.bombed) winner = A.score === B.score ? 'draw' : (A.score > B.score ? 'A' : 'B');
    else winner = A.bombed ? 'B' : 'A';
    winReason = '对手踩雷';
  } else if (isCleared(room.numbers, room.revealed)) {
    if (A.score > B.score) winner = 'A';
    else if (B.score > A.score) winner = 'B';
    else winner = 'draw';
    winReason = '扫清雷区';
  } else {
    if (A.score > B.score) winner = 'A';
    else if (B.score > A.score) winner = 'B';
    else winner = 'draw';
    winReason = '时间到';
  }

  const ra = A.rating || 1000, rb = B.rating || 1000;
  let dA = 0, dB = 0;
  if (winner === 'A') { dA = eloDelta(ra, rb, 1); dB = -dA; }
  else if (winner === 'B') { dB = eloDelta(rb, ra, 1); dA = -dB; }

  const result = {
    winner, winReason, finishedAt: now,
    duration: typeof room.startAt === "number" ? Math.max(0, now - room.startAt) : 0,
    A: { openid: A.openid, nickName: A.nickName, avatarUrl: A.avatarUrl || '', score: A.score || 0, revealedCount: A.revealedCount || 0, rating: ra, ratingDelta: dA, newRating: Math.max(0, ra + dA), bombed: !!A.bombed },
    B: { openid: B.openid, nickName: B.nickName, avatarUrl: B.avatarUrl || '', score: B.score || 0, revealedCount: B.revealedCount || 0, rating: rb, ratingDelta: dB, newRating: Math.max(0, rb + dB), bombed: !!B.bombed },
  };

  await db.collection(COLL.ROOMS).doc(room._id).update({
    data: { status: 'finished', winner, result, endAt: now, updatedAt: now },
  });

  for (const u of [
    { openid: A.openid, win: winner === 'A' ? 1 : 0, lose: winner === 'B' ? 1 : 0, draw: winner === 'draw' ? 1 : 0, rating: result.A.newRating },
    { openid: B.openid, win: winner === 'B' ? 1 : 0, lose: winner === 'A' ? 1 : 0, draw: winner === 'draw' ? 1 : 0, rating: result.B.newRating },
  ]) {
    const q = await db.collection(COLL.USERS).where({ _openid: u.openid }).limit(1).get();
    if (!q.data.length) continue;
    await db.collection(COLL.USERS).doc(q.data[0]._id).update({
      data: { rating: u.rating, win: _.inc(u.win), lose: _.inc(u.lose), draw: _.inc(u.draw), totalGames: _.inc(1), updatedAt: now },
    });
  }

  await db.collection(COLL.MATCHES).add({
    data: { roomId: room._id, roomCode: room.roomCode, level: room.level, winner, winReason, duration: result.duration, A: result.A, B: result.B, auto: true, createdAt: now },
  }).catch(() => {});
}

exports.main = async () => {
  const now = Date.now();
  const report = { settled: 0, closed: 0, queueCleaned: 0, errors: [] };

  try {
    // 1. 进行中但已超时的房间 -> 兜底结算
    const playing = await db.collection(COLL.ROOMS)
      .where({
        status: 'playing',
        startAt: _.lt(now - 60 * 1000),
      })
      .orderBy('startAt', 'asc').limit(20).get();

    for (const room of playing.data) {
      const overTime = room.startAt + (room.timeLimit || 180) * 1000 <= now;
      const idleTooLong = now - (room.updatedAt || room.startAt) > STALE_PLAYING_MS;
      if (!overTime && !idleTooLong) continue;
      try {
        await settleRoom(room, overTime ? '时间到' : '双方离线');
        report.settled++;
      } catch (e) {
        report.errors.push('settle ' + room._id + ': ' + e.message);
      }
    }

    // 2. 长期未开始 / 已结束很久的房间 -> closed（保留数据用于复盘）
    const stale = await db.collection(COLL.ROOMS)
      .where({
        status: _.in(['waiting', 'ready']),
        createdAt: _.lt(now - STALE_WAITING_MS),
      })
      .limit(50).get();
    for (const room of stale.data) {
      await db.collection(COLL.ROOMS).doc(room._id).update({
        data: { status: 'closed', endAt: now, updatedAt: now },
      }).catch(() => {});
      report.closed++;
    }

    // 3. 清理匹配队列中的过期记录
    const q = await db.collection('matchQueue')
      .where({ status: 'waiting', updatedAt: _.lt(now - 2 * 60 * 1000) })
      .remove().catch(() => ({ stats: { removed: 0 } }));
    report.queueCleaned = (q.stats && q.stats.removed) || 0;

    return ok(report);
  } catch (e) {
    return fail('巡检失败: ' + (e.message || e), 500);
  }
};
