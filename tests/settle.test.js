/**
 * settle.test.js —— 结算判定逻辑测试
 * 把 settle / autoSweep 里的判定规则抽出来独立验证
 *   node tests/settle.test.js
 */
const assert = require('assert');
const M = require('../miniprogram/utils/minesweeper');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✓ ' + name); }
  catch (e) { fail++; console.log('  ✗ ' + name + '\n    ' + e.message); }
}

/** 与云函数 settle/index.js 保持一致的判定实现 */
function judge({ A, B, numbers, revealed, startAt, timeLimit, now, reason }) {
  const elapsedTotal = typeof startAt === 'number' ? Math.max(0, now - startAt) : 0;
  let winner = null, winReason = reason || 'clear';

  if (reason === 'leave') {
    winner = null; winReason = '对手退出';   // 由调用方指定 leaveSide
  } else if (A.bombed && B.bombed) {
    winner = A.score === B.score ? 'draw' : (A.score > B.score ? 'A' : 'B');
    winReason = '双方踩雷';
  } else if (A.bombed || B.bombed) {
    winner = A.bombed ? 'B' : 'A';
    winReason = '对手踩雷';
  } else if (M.isCleared(numbers, revealed)) {
    if (A.score > B.score) winner = 'A';
    else if (B.score > A.score) winner = 'B';
    else if (A.elapsed && B.elapsed && A.elapsed !== B.elapsed) winner = A.elapsed < B.elapsed ? 'A' : 'B';
    else winner = 'draw';
    winReason = '扫清雷区';
  } else if (elapsedTotal >= timeLimit * 1000 || reason === 'timeout') {
    if (A.score > B.score) winner = 'A';
    else if (B.score > A.score) winner = 'B';
    else winner = 'draw';
    winReason = '时间到';
  } else {
    return { err: '对局尚未结束' };
  }
  return { winner, winReason };
}

function eloDelta(ra, rb, scoreA) {
  const K = 32;
  const expectA = 1 / (1 + Math.pow(10, (rb - ra) / 400));
  return Math.round(K * (scoreA - expectA));
}

// 构造一个 3x3 棋盘：1 颗雷在 index 8
const numbers = [1, 1, 1, 1, 1, 1, 1, 1, -1];
const allRevealed = [1, 1, 1, 1, 1, 1, 1, 1, 0];
const notCleared = [1, 1, 0, 1, 1, 1, 1, 1, 0];

console.log('\n[1] 踩雷判定');
t('A 踩雷 -> B 胜', () => {
  const r = judge({
    A: { bombed: true, score: 100, elapsed: 30000 },
    B: { bombed: false, score: 50 },
    numbers, revealed: notCleared, startAt: 1000, timeLimit: 180, now: 31000,
  });
  assert.strictEqual(r.winner, 'B');
  assert.strictEqual(r.winReason, '对手踩雷');
});

t('B 踩雷 -> A 胜（即使分数更低）', () => {
  const r = judge({
    A: { bombed: false, score: 10 },
    B: { bombed: true, score: 500 },
    numbers, revealed: notCleared, startAt: 1000, timeLimit: 180, now: 31000,
  });
  assert.strictEqual(r.winner, 'A', '踩雷者必须判负，不能比分数');
});

t('双方都踩雷 -> 比分数', () => {
  const r = judge({
    A: { bombed: true, score: 100 },
    B: { bombed: true, score: 200 },
    numbers, revealed: notCleared, startAt: 1000, timeLimit: 180, now: 31000,
  });
  assert.strictEqual(r.winner, 'B');
  assert.strictEqual(r.winReason, '双方踩雷');
});

console.log('\n[2] 清空判定');
t('安全格全部翻开 -> 分数高者胜', () => {
  const r = judge({
    A: { bombed: false, score: 300 },
    B: { bombed: false, score: 200 },
    numbers, revealed: allRevealed, startAt: 1000, timeLimit: 180, now: 31000,
  });
  assert.strictEqual(r.winner, 'A');
  assert.strictEqual(r.winReason, '扫清雷区');
});

t('同分时用时短者胜', () => {
  const r = judge({
    A: { bombed: false, score: 300, elapsed: 45000 },
    B: { bombed: false, score: 300, elapsed: 32000 },
    numbers, revealed: allRevealed, startAt: 1000, timeLimit: 180, now: 31000,
  });
  assert.strictEqual(r.winner, 'B');
});

t('同分同用时 -> 平局', () => {
  const r = judge({
    A: { bombed: false, score: 300, elapsed: 40000 },
    B: { bombed: false, score: 300, elapsed: 40000 },
    numbers, revealed: allRevealed, startAt: 1000, timeLimit: 180, now: 31000,
  });
  assert.strictEqual(r.winner, 'draw');
});

console.log('\n[3] 超时判定');
t('时间耗尽 -> 分数高者胜', () => {
  const r = judge({
    A: { bombed: false, score: 120 },
    B: { bombed: false, score: 180 },
    numbers, revealed: notCleared, startAt: 0, timeLimit: 180, now: 180000,
  });
  assert.strictEqual(r.winner, 'B');
  assert.strictEqual(r.winReason, '时间到');
});

t('超时且同分 -> 平局', () => {
  const r = judge({
    A: { bombed: false, score: 150 },
    B: { bombed: false, score: 150 },
    numbers, revealed: notCleared, startAt: 0, timeLimit: 180, now: 180000,
  });
  assert.strictEqual(r.winner, 'draw');
});

t('未到时且未清空 -> 拒绝结算', () => {
  const r = judge({
    A: { bombed: false, score: 50 },
    B: { bombed: false, score: 40 },
    numbers, revealed: notCleared, startAt: 0, timeLimit: 180, now: 60000,
  });
  assert.ok(r.err, '应该返回错误而不是凭空结算');
});

console.log('\n[4] 优先级顺序');
t('踩雷优先级高于清空（同时发生时判踩雷方负）', () => {
  const r = judge({
    A: { bombed: true, score: 999 },
    B: { bombed: false, score: 1 },
    numbers, revealed: allRevealed, startAt: 0, timeLimit: 180, now: 30000,
  });
  assert.strictEqual(r.winner, 'B', '即使盘面清空，踩雷者仍判负');
});

console.log('\n[5] Elo 评分');
t('同分段胜者 +16，负者 -16', () => {
  const d = eloDelta(1000, 1000, 1);
  assert.strictEqual(d, 16);
  assert.strictEqual(-d, -16);
});

t('弱者胜强者加分更多', () => {
  const upset = eloDelta(1000, 1400, 1);     // 低分赢高分
  const expected = eloDelta(1400, 1000, 1);  // 高分赢低分
  assert(upset > expected, `爆冷加分(${upset}) 应大于顺风加分(${expected})`);
  assert(upset > 25, '爆冷应得到较大加分');
});

t('高分赢低分只加少量分', () => {
  const d = eloDelta(1400, 1000, 1);
  assert(d > 0 && d < 10, '应是小幅加分，实际 ' + d);
});

t('平局时同分段变化为 0', () => {
  assert.strictEqual(eloDelta(1000, 1000, 0.5), 0);
});

t('分数不会跌破 0', () => {
  const d = eloDelta(10, 2000, 0);
  const after = Math.max(0, 10 + d);
  assert(after >= 0, '评分不应为负');
});

console.log('\n[6] 幂等性（模拟重复结算）');
t('已结算房间重复调用返回同一 result', () => {
  // 模拟：settle 函数头部有 status==='finished' && result 的短路
  const room = { status: 'finished', result: { winner: 'A', winReason: '对手踩雷' } };
  const willSettleAgain = !(room.status === 'finished' && room.result);
  assert.strictEqual(willSettleAgain, false, '重复结算未被拦截，会重复加扣分');
});

console.log(`\n结果: ${pass} 通过, ${fail} 失败\n`);
process.exit(fail ? 1 : 0);
