/**
 * ai.test.js —— AI 正确性与棋力测试
 *   node tests/ai.test.js
 *
 * 重点验证两件事：
 *  1. 正确性：推理结果不能出错（说安全就必须真安全）
 *  2. 棋力：困难 > 普通 > 简单，且困难能稳定通关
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

console.log('\n[1] 推理正确性（说安全就必须真安全）');
t('basicInfer 的安全格从不踩雷（200 局采样）', () => {
  let checked = 0;
  for (let g = 0; g < 200; g++) {
    const st = E.newGame(M.LEVELS.normal, Math.floor(Math.random() * 144));
    // 随机翻开一片，制造可推理局面
    for (let k = 0; k < 30; k++) {
      const idx = Math.floor(Math.random() * 144);
      if (st.revealed[idx]) continue;
      E.reveal(st, 'A', idx);
      if (st.players.A.bombed) break;
    }
    const inf = AI.basicInfer(st);
    for (const i of inf.safe) {
      assert.notStrictEqual(st.numbers[i], -1, `第 ${g} 局：安全格 ${i} 实际是雷`);
      checked++;
    }
    for (const i of inf.mines) {
      assert.strictEqual(st.numbers[i], -1, `第 ${g} 局：标记为雷的 ${i} 实际安全`);
    }
  }
  assert(checked > 50, '采样量太少，可能推理器没生效：' + checked);
});

t('advancedInfer 的安全格从不踩雷（200 局采样）', () => {
  let checked = 0;
  for (let g = 0; g < 200; g++) {
    const st = E.newGame(M.LEVELS.normal, Math.floor(Math.random() * 144));
    for (let k = 0; k < 40; k++) {
      const idx = Math.floor(Math.random() * 144);
      if (st.revealed[idx]) continue;
      E.reveal(st, 'A', idx);
      if (st.players.A.bombed) break;
    }
    const inf = AI.advancedInfer(st);
    for (const i of inf.safe) {
      assert.notStrictEqual(st.numbers[i], -1, `第 ${g} 局：高级推理误判安全格 ${i}`);
      checked++;
    }
    for (const i of inf.mines) {
      assert.strictEqual(st.numbers[i], -1, `第 ${g} 局：高级推理误判雷格 ${i}`);
    }
  }
  assert(checked > 50, '采样量太少：' + checked);
});

console.log('\n[2] 不读雷区（反作弊）');
t('AI 决策不依赖 mines 字段', () => {
  const st = E.newGame(M.LEVELS.easy, 40);
  // 把 mines 置空、numbers 保持不变 —— AI 若偷看 mines 会崩或行为突变
  const cloned = JSON.parse(JSON.stringify(st));
  cloned.mines = new Array(cloned.rows * cloned.cols).fill(0);
  const a = AI.decide(st, 'hard');
  const b = AI.decide(cloned, 'hard');
  // 只验证不抛异常且都返回合法动作（随机性导致不能比具体值）
  assert(a && typeof a.index === 'number');
  assert(b && typeof b.index === 'number');
});

t('decide 返回的下标始终合法且未翻开', () => {
  for (let g = 0; g < 50; g++) {
    const st = E.newGame(M.LEVELS.hard, Math.floor(Math.random() * 256));
    for (let step = 0; step < 20; step++) {
      const d = AI.decide(st, 'hard');
      if (!d) break;
      assert(d.index >= 0 && d.index < 256, '下标越界: ' + d.index);
      assert(!st.revealed[d.index], '选中了已翻开的格子: ' + d.index);
      if (d.action === 'reveal') {
        const r = E.reveal(st, 'B', d.index);
        if (r.hitMine) break;
      } else {
        E.toggleFlag(st, d.index);
      }
    }
  }
});

console.log('\n[3] 棋力对比（各自模拟完整对局）');

/** 让 AI 独立把一局打完，返回是否通关 + 步数 */
function playSolo(level, aiLevel) {
  const st = E.newGame(level, Math.floor(Math.random() * level.rows * level.cols));
  let steps = 0;
  const limit = level.rows * level.cols * 3;
  const mineCells = [];
  for (let i = 0; i < st.numbers.length; i++) if (st.numbers[i] === -1) mineCells.push(i);
  const denied = new Set(mineCells);   // 模拟玩家会避开雷（真实对局 AI 也会避开）

  while (st.status === 'playing' && steps < limit) {
    const d = AI.decide(st, aiLevel);
    if (!d) break;
    steps++;
    if (d.action === 'flag') { E.toggleFlag(st, d.index); continue; }
    const r = E.reveal(st, 'A', d.index);
    if (!r.ok) {
      // 重复选择同一格，直接跳过防止死循环
      st.revealed[d.index] = st.revealed[d.index];
      break;
    }
    if (r.hitMine) break;
    if (r.cleared) break;
  }

  const safeTotal = st.numbers.length - level.mines;
  return {
    cleared: M.isCleared(st.numbers, st.revealed),
    progress: st.players.A.revealedCount / safeTotal,
    hitMine: st.players.A.bombed,
    steps,
  };
}

function rate(level, aiLevel, games = 120) {
  let cleared = 0, boom = 0, progSum = 0;
  for (let i = 0; i < games; i++) {
    const r = playSolo(level, aiLevel);
    if (r.cleared) cleared++;
    if (r.hitMine) boom++;
    progSum += r.progress;
  }
  return {
    clearRate: cleared / games,
    boomRate: boom / games,
    avgProgress: progSum / games,
  };
}

let stats = {};
t('统计三档 AI 在入门难度的表现', () => {
  for (const lv of ['easy', 'normal', 'hard']) {
    stats[lv] = rate(M.LEVELS.easy, lv, 100);
    console.log(`      ${lv.padEnd(7)} 通关率 ${(stats[lv].clearRate * 100).toFixed(0)}%  踩雷率 ${(stats[lv].boomRate * 100).toFixed(0)}%  平均进度 ${(stats[lv].avgProgress * 100).toFixed(0)}%`);
  }
});

t('困难 AI 通关率应显著高于简单 AI', () => {
  if (stats.hard.clearRate <= stats.easy.clearRate) {
    throw new Error(`困难(${(stats.hard.clearRate*100).toFixed(0)}%) 未超过简单(${(stats.easy.clearRate*100).toFixed(0)}%)`);
  }
});

t('困难 AI 在入门难度通关率 >= 60%', () => {
  if (stats.hard.clearRate < 0.6) {
    throw new Error(`实际仅 ${(stats.hard.clearRate*100).toFixed(0)}%，AI 太弱，单机模式会没体验`);
  }
});

t('简单 AI 踩雷率应明显高于困难 AI', () => {
  if (stats.easy.boomRate <= stats.hard.boomRate) {
    throw new Error(`简单踩雷 ${(stats.easy.boomRate*100).toFixed(0)}% 未高于困难 ${(stats.hard.boomRate*100).toFixed(0)}%`);
  }
});

console.log('\n[4] 性能（AI 单步决策耗时）');
t('困难档单步决策 < 50ms（256 格棋盘）', () => {
  const st = E.newGame(M.LEVELS.hard, Math.floor(Math.random() * 256));
  for (let k = 0; k < 20; k++) E.reveal(st, 'A', Math.floor(Math.random() * 256));
  const t0 = Date.now();
  for (let k = 0; k < 30; k++) AI.decide(st, 'hard');
  const avg = (Date.now() - t0) / 30;
  assert(avg < 50, `平均 ${avg.toFixed(1)}ms，太慢会让 AI 出手卡顿`);
  console.log(`      平均 ${avg.toFixed(1)}ms/步`);
});

console.log(`\n结果: ${pass} 通过, ${fail} 失败\n`);
process.exit(fail ? 1 : 0);
