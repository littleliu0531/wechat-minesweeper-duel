/**
 * settle —— 结算对局并写战绩
 * 入参: { roomId, reason?: 'clear'|'timeout'|'leave' }
 * 出参: { room, result }
 *
 * 幂等：已结算的房间直接返回既有 result，不会重复加 / 扣分。
 *
 * 判定顺序（优先级从高到低）：
 *   1. 有人踩雷 -> 踩雷方直接判负
 *   2. 棋盘清空 -> 分数高者胜（同分则用时短者胜，再同则平局）
 *   3. 时间耗尽 -> 分数高者胜
 *   4. 对手退出 -> 留下者胜
 */
const { db, COLL, _, ok, fail, getOpenId, sanitizeRoom } = require('./lib/common');
const { isCleared } = require('./lib/minesweeper');

/** Elo 评分 */
function eloDelta(ra, rb, scoreA) {
  const K = 32;
  const expectA = 1 / (1 + Math.pow(10, (rb - ra) / 400));
  return Math.round(K * (scoreA - expectA));
}

exports.main = async (event = {}) => {
  const openid = getOpenId();
  if (!openid) return fail('未登录', 401);
  const { roomId, reason } = event;
  if (!roomId) return fail('缺少 roomId');

  try {
    const res = await db.collection(COLL.ROOMS).doc(roomId).get();
    const room = res.data;
    if (!room) return fail('房间不存在');

    // 幂等保护
    if (room.status === 'finished' && room.result) {
      return ok({ room: sanitizeRoom(room, openid), result: room.result, idempotent: true });
    }
    if (!room.players.B) {
      await db.collection(COLL.ROOMS).doc(roomId).update({
        data: { status: 'closed', endAt: Date.now() },
      });
      return fail('对手未到齐，无需结算');
    }

    const A = room.players.A;
    const B = room.players.B;
    const now = Date.now();
    // 注意：startAt 可能为 0（历史数据），不能用 falsy 判断，
    // 否则 elapsedTotal 恒为 0，超时判定永远不会触发。
    const elapsedTotal = typeof room.startAt === 'number' ? Math.max(0, now - room.startAt) : 0;

    let winner = null;      // 'A' | 'B' | 'draw'
    let winReason = reason || 'clear';

    if (reason === 'leave') {
      const leaver = event.leaveSide || (event.leaveOpenid === A.openid ? 'A' : 'B');
      winner = leaver === 'A' ? 'B' : 'A';
      winReason = '对手退出';
    } else if (A.bombed && B.bombed) {
      // 双踩雷（理论上罕见）：比分数
      winner = A.score === B.score ? 'draw' : (A.score > B.score ? 'A' : 'B');
      winReason = '双方踩雷';
    } else if (A.bombed || B.bombed) {
      winner = A.bombed ? 'B' : 'A';
      winReason = '对手踩雷';
    } else if (isCleared(room.numbers, room.revealed)) {
      if (A.score > B.score) { winner = 'A'; }
      else if (B.score > A.score) { winner = 'B'; }
      else if ((A.elapsed || 0) && (B.elapsed || 0) && A.elapsed !== B.elapsed) {
        winner = A.elapsed < B.elapsed ? 'A' : 'B';
      } else { winner = 'draw'; }
      winReason = '扫清雷区';
    } else if (elapsedTotal >= room.timeLimit * 1000 || reason === 'timeout') {
      if (A.score > B.score) winner = 'A';
      else if (B.score > A.score) winner = 'B';
      else winner = 'draw';
      winReason = '时间到';
    } else {
      return fail('对局尚未结束');
    }

    // 评分变化
    const ra = A.rating || 1000;
    const rb = B.rating || 1000;
    let dA = 0, dB = 0;
    if (winner === 'A') { dA = eloDelta(ra, rb, 1); dB = -dA; }
    else if (winner === 'B') { dB = eloDelta(rb, ra, 1); dA = -dB; }
    const newA = Math.max(0, ra + dA);
    const newB = Math.max(0, rb + dB);

    const result = {
      winner,
      winReason,
      finishedAt: now,
      duration: elapsedTotal,
      A: { openid: A.openid, nickName: A.nickName, avatarUrl: A.avatarUrl || '', score: A.score, revealedCount: A.revealedCount, rating: ra, ratingDelta: dA, newRating: newA, bombed: !!A.bombed },
      B: { openid: B.openid, nickName: B.nickName, avatarUrl: B.avatarUrl || '', score: B.score, revealedCount: B.revealedCount, rating: rb, ratingDelta: dB, newRating: newB, bombed: !!B.bombed },
    };

    await db.collection(COLL.ROOMS).doc(roomId).update({
      data: {
        status: 'finished',
        winner,
        result,
        endAt: now,
        mines: room.mines,        // 结算后才允许前端揭晓雷区
        numbers: room.numbers,
        updatedAt: now,
      },
    });

    // 更新双方用户战绩
    const updates = [
      { openid: A.openid, win: winner === 'A' ? 1 : 0, lose: winner === 'B' ? 1 : 0, draw: winner === 'draw' ? 1 : 0, rating: newA },
      { openid: B.openid, win: winner === 'B' ? 1 : 0, lose: winner === 'A' ? 1 : 0, draw: winner === 'draw' ? 1 : 0, rating: newB },
    ];
    for (const u of updates) {
      const q = await db.collection(COLL.USERS).where({ _openid: u.openid }).limit(1).get();
      if (!q.data.length) continue;
      await db.collection(COLL.USERS).doc(q.data[0]._id).update({
        data: {
          rating: u.rating,
          win: _.inc(u.win),
          lose: _.inc(u.lose),
          draw: _.inc(u.draw),
          totalGames: _.inc(1),
          updatedAt: now,
        },
      });
    }

    // 对局流水（排行榜/复盘用）
    await db.collection(COLL.MATCHES).add({
      data: {
        roomId,
        roomCode: room.roomCode,
        level: room.level,
        winner,
        winReason,
        duration: elapsedTotal,
        A: result.A,
        B: result.B,
        createdAt: now,
      },
    }).catch(() => {});

    const fresh = await db.collection(COLL.ROOMS).doc(roomId).get();
    return ok({ room: sanitizeRoom(fresh.data, openid), result });
  } catch (e) {
    return fail('结算失败: ' + (e.message || e), 500);
  }
};
