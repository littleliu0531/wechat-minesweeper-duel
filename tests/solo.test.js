/**
 * solo.test.js —— 单机模式完整对局流程测试
 *   node tests/solo.test.js
 *
 * 这里不测「某个函数对不对」，而是模拟**整局打完**，
 * 验证流程不会卡死、不会重复结算、胜负判定符合预期。
 * 这类测试才能真正发现「打了一整局但没结算」的问题。
 */
const assert = require('assert');
const E = require('../miniprogram/utils/engine');
const AI = require('../miniprogram/utils/ai');
const M = require('../miniprogram/utils/minesweeper');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✓ ' + name); }
  catch (e) { fail++; console.log('  ✗ ' + name + '\n    ' + e.message); }
}

/** 模拟一局「玩家 + AI」交替行动，直到结束 */
function simulateDuel(level, aiLevel, playerStrategy = 'ai') {
  const st = E.newGame(level, Math.floor(Math.random() * level.rows * level.cols));
  st.startAt = Date.now();
  const total = level.rows * level.cols;
  let turns = 0;
  const MAX_TURNS = total * 4;

  while (st.status === 'playing' && turns < MAX_TURNS) {
    turns++;

    // 玩家走一步
    const pd = AI.decide(st, playerStrategy);
    if (!pd) break;
    if (pd.action === 'flag') {
      if (st.mineMark[pd.index] !== 1 && !st.revealed[pd.index]) E.toggleFlag(st, pd.index);
    } else {
      const r = E.reveal(st, 'A', pd.index);
      if (r.ok) {
        if (r.hitMine) { E.applyJudge(st, E.judge(st, Date.now())); break; }
        if (r.cleared) { E.applyJudge(st, E.judge(st, Date.now())); break; }
      }
    }

    if (st.status !== 'playing') break;

    // AI 走一步
    const ad = AI.decide(st, aiLevel);
    if (!ad) break;
    if (ad.action === 'flag') {
      if (st.mineMark[ad.index] !== 1 && !st.revealed[ad.index]) E.toggleFlag(st, ad.index);
    } else {
      const r = E.reveal(st, 'B', ad.index);
      if (r.ok) {
        if (r.hitMine) { E.applyJudge(st, E.judge(st, Date.now())); break; }
        if (r.cleared) { E.applyJudge(st, E.judge(st, Date.now())); break; }
      }
    }
  }

  return { state: st, turns };
}

console.log('\n[1] 对局流程不会卡死');
t('200 局人机对战全部能走到终局', () => {
  let ended = 0, stuck = 0;
  for (let i = 0; i < 200; i++) {
    const { state, turns } = simulateDuel(M.LEVELS.easy, ['easy', 'normal', 'hard'][i % 3]);
    if (state.status === 'finished') ended++;
    else stuck++;
    assert(turns <= M.LEVELS.easy.rows * M.LEVELS.easy.cols * 4, '回合数异常膨胀: ' + turns);
  }
  assert.strictEqual(stuck, 0, `${stuck} 局卡在 playing 状态未结算`);
  assert.strictEqual(ended, 200);
});

t('每局结束都有明确的 winner 或 draw', () => {
  for (let i = 0; i < 60; i++) {
    const { state } = simulateDuel(M.LEVELS.normal, 'normal');
    assert(['A', 'B', 'draw'].includes(state.winner), '非法 winner: ' + state.winner);
    assert(state.winReason, '缺少结束原因');
  }
});

console.log('\n[2] 结算不重复');
t('已结束的对局不再接受翻格', () => {
  const st = E.newGame(M.LEVELS.easy, 40);
  st.startAt = Date.now();
  E.applyJudge(st, { winner: 'A', reason: '测试' });
  const before = st.players.A.score;
  const r = E.reveal(st, 'A', 41);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(st.players.A.score, before, '结算后仍能加分');
});

t('已结束的对局不再接受插旗', () => {
  const st = E.newGame(M.LEVELS.easy, 40);
  E.applyJudge(st, { winner: 'A', reason: '测试' });
  const r = E.toggleFlag(st, 41);
  assert.strictEqual(r.ok, false);
});

console.log('\n[3] 超时判定');
t('时间耗尽后 judge 返回超时结论', () => {
  const st = E.newGame(M.LEVELS.easy, 40);
  st.startAt = Date.now() - M.LEVELS.easy.timeLimit * 1000 - 1000;
  st.players.A.score = 100;
  st.players.B.score = 50;
  const v = E.judge(st, Date.now());
  assert(v);
  assert.strictEqual(v.winner, 'A');
  assert.strictEqual(v.reason, '时间到');
});

t('未超时且未结束时不返回结论', () => {
  const st = E.newGame(M.LEVELS.easy, 40);
  st.startAt = Date.now();
  assert.strictEqual(E.judge(st, Date.now()), null);
});

console.log('\n[4] 踩雷立即判负');
t('玩家踩雷 -> AI 胜', () => {
  const st = E.newGame(M.LEVELS.easy, 40);
  st.startAt = Date.now();
  let mineIdx = -1;
  for (let i = 0; i < st.numbers.length; i++) if (st.numbers[i] === -1) { mineIdx = i; break; }
  st.players.A.score = 9999;      // 就算分数碾压，踩雷也得输
  E.reveal(st, 'A', mineIdx);
  const v = E.judge(st, Date.now());
  assert.strictEqual(v.winner, 'B');
});

t('AI 踩雷 -> 玩家胜', () => {
  const st = E.newGame(M.LEVELS.easy, 40);
  st.startAt = Date.now();
  let mineIdx = -1;
  for (let i = 0; i < st.numbers.length; i++) if (st.numbers[i] === -1) { mineIdx = i; break; }
  E.reveal(st, 'B', mineIdx);
  const v = E.judge(st, Date.now());
  assert.strictEqual(v.winner, 'A');
});

console.log('\n[5] 计分与进度一致性');
t('分数 = 翻开安全格数 × 10（不含旗）', () => {
  for (let g = 0; g < 50; g++) {
    const st = E.newGame(M.LEVELS.easy, Math.floor(Math.random() * 81));
    st.startAt = Date.now();
    for (let k = 0; k < 10; k++) {
      const idx = Math.floor(Math.random() * 81);
      const r = E.reveal(st, 'A', idx);
      if (!r.ok) continue;
      if (r.hitMine) break;
      assert.strictEqual(st.players.A.score, st.players.A.revealedCount * 10,
        `分数 ${st.players.A.score} 与翻格数 ${st.players.A.revealedCount} 不一致`);
    }
  }
});

t('remainingMines = 雷数 - 旗数', () => {
  const st = E.newGame(M.LEVELS.easy, 40);
  assert.strictEqual(E.remainingMines(st), st.mineCount);
  E.toggleFlag(st, 5);
  assert.strictEqual(E.remainingMines(st), st.mineCount - 1);
  E.toggleFlag(st, 5);
  assert.strictEqual(E.remainingMines(st), st.mineCount);
});

console.log('\n[6] toCells 视图不泄露未翻开格');
t('未翻开的格子 num 恒为 -2', () => {
  const st = E.newGame(M.LEVELS.easy, 40);
  st.startAt = Date.now();
  E.reveal(st, 'A', 40);
  const cells = E.toCells(st);
  for (const c of cells) {
    if (c.state === 'hidden' || c.state === 'flag') {
      assert.strictEqual(c.num, -2, `未翻开的格 ${c.i} 泄露了数字 ${c.num}`);
    }
  }
});

t('showAll 时揭晓全部雷，但仍不暴露未翻开安全格的数字', () => {
  const st = E.newGame(M.LEVELS.easy, 40);
  st.startAt = Date.now();
  E.reveal(st, 'A', 40);
  const cells = E.toCells(st, { showAll: true });
  let mineShown = 0;
  for (const c of cells) {
    if (c.state === 'mine') mineShown++;
    if (!st.revealed[c.i] && st.numbers[c.i] !== -1) {
      assert.strictEqual(c.num, -2, `未翻开的非雷格 ${c.i} 暴露了数字`);
    }
  }
  assert.strictEqual(mineShown, st.mineCount, '揭晓的雷数不等于总雷数');
});

console.log('\n[7] 计时挑战：清空判定');
t('清空全部安全格 -> isCleared 为真', () => {
  const st = E.newGame(M.LEVELS.easy, 40);
  st.startAt = Date.now();
  for (let i = 0; i < st.numbers.length; i++) {
    if (st.numbers[i] !== -1) st.revealed[i] = 1;
  }
  assert.strictEqual(M.isCleared(st.numbers, st.revealed), true);
});

console.log('\n[8] 性能：一整局模拟耗时');
t('单局模拟 < 300ms', () => {
  const t0 = Date.now();
  for (let i = 0; i < 10; i++) simulateDuel(M.LEVELS.hard, 'hard');
  const avg = (Date.now() - t0) / 10;
  assert(avg < 300, `单局平均 ${avg.toFixed(0)}ms，单机模式会卡`);
  console.log(`      平均 ${avg.toFixed(1)}ms/局（困难 16×16）`);
});

console.log(`\n结果: ${pass} 通过, ${fail} 失败\n`);
process.exit(fail ? 1 : 0);
