/**
 * 扫雷核心逻辑单元测试（无需微信环境，node 直接运行）
 *   node tests/logic.test.js
 */
const assert = require('assert');
const M = require('../miniprogram/utils/minesweeper');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✓ ' + name); }
  catch (e) { fail++; console.log('  ✗ ' + name + '\n    ' + e.message); }
}

console.log('\n[1] 雷区生成');
t('雷数精确等于设定值', () => {
  for (const lv of Object.values(M.LEVELS)) {
    const b = M.createBoard(lv.rows, lv.cols, lv.mines, 0);
    const n = b.mines.filter((x) => x === -1).length;
    assert.strictEqual(n, lv.mines, `${lv.label} 期望 ${lv.mines} 实际 ${n}`);
  }
});

t('首点及其周围 8 格无雷（首点保护）', () => {
  const rows = 12, cols = 12;
  for (let k = 0; k < 200; k++) {
    const first = Math.floor(Math.random() * rows * cols);
    const b = M.createBoard(rows, cols, 24, first);
    assert.notStrictEqual(b.mines[first], -1, '首点是雷');
    const r = Math.floor(first / cols), c = first % cols;
    for (const [dr, dc] of M.DIRS) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      assert.notStrictEqual(b.mines[nr * cols + nc], -1, '首点邻格是雷');
    }
  }
});

t('数字盘与雷盘一致', () => {
  const rows = 9, cols = 9;
  const b = M.createBoard(rows, cols, 10, 40);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (b.mines[i] === -1) { assert.strictEqual(b.numbers[i], -1); continue; }
      let n = 0;
      for (const [dr, dc] of M.DIRS) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        if (b.mines[nr * cols + nc] === -1) n++;
      }
      assert.strictEqual(b.numbers[i], n, `格子 ${i} 数字错误`);
    }
  }
});

console.log('\n[2] 翻格与扩散');
t('翻开 0 格会连锁展开', () => {
  // 手工构造：左上角全空
  const rows = 5, cols = 5;
  const numbers = new Array(25).fill(0);
  numbers[24] = -1;  // 右下角放一颗雷
  // 重算数字
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    if (numbers[i] === -1) continue;
    let n = 0;
    for (const [dr, dc] of M.DIRS) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      if (numbers[nr * cols + nc] === -1) n++;
    }
    numbers[i] = n;
  }
  const revealed = new Array(25).fill(0);
  const opened = M.floodReveal(numbers, rows, cols, 0, revealed);
  // 从 0 开始应展开除雷及雷周围数字格之外所有 0 格
  assert(opened.length >= 20, '展开格数过少: ' + opened.length);
  assert.strictEqual(revealed[24], 0, '不应展开雷');
});

t('翻已翻开格不重复计数', () => {
  const numbers = [0, 0, 1, -1];
  const revealed = [1, 0, 0, 0];
  const opened = M.floodReveal(numbers, 1, 4, 0, revealed);
  assert.strictEqual(opened.length, 0);
});

console.log('\n[3] 通关判定');
t('全部安全格翻开即通关', () => {
  const numbers = [0, 1, -1, 2];
  const revealed = [1, 1, 0, 1];
  assert.strictEqual(M.isCleared(numbers, revealed), true);
  revealed[1] = 0;
  assert.strictEqual(M.isCleared(numbers, revealed), false);
});

t('只有雷未翻开也算通关', () => {
  const numbers = [-1, -1, 1, 1];
  const revealed = [0, 0, 1, 1];
  assert.strictEqual(M.isCleared(numbers, revealed), true);
});

console.log('\n[4] 计分');
t('翻格 10 分/格，正确插旗 15 分/面', () => {
  const numbers = [0, 1, -1, -1, 2];
  const revealed = [1, 1, 0, 0, 1];
  const mineMark = [0, 0, 1, 0, 0];
  // 3 个安全格 * 10 + 1 面正确旗 * 15
  assert.strictEqual(M.computeScore({ revealed, numbers, mineMark }), 45);
});

console.log('\n[5] 难度配置自检');
t('各级难度雷密度在合理区间 (10%~22%)', () => {
  for (const [k, lv] of Object.entries(M.LEVELS)) {
    const density = lv.mines / (lv.rows * lv.cols);
    assert(density >= 0.10 && density <= 0.22, `${k} 密度异常: ${(density * 100).toFixed(1)}%`);
  }
});

t('时间上限大于棋盘宽度平方的 1/2（保证可完成）', () => {
  for (const [k, lv] of Object.entries(M.LEVELS)) {
    assert(lv.timeLimit > lv.rows * lv.cols / 2, `${k} 时间过短`);
  }
});

console.log('\n[6] 压测：1000 局随机开局无异常');
t('1000 次 createBoard 稳定', () => {
  for (let k = 0; k < 1000; k++) {
    const lv = Object.values(M.LEVELS)[k % 3];
    const first = Math.floor(Math.random() * lv.rows * lv.cols);
    const b = M.createBoard(lv.rows, lv.cols, lv.mines, first);
    assert.strictEqual(b.mines.length, lv.rows * lv.cols);
    assert.strictEqual(b.mines.filter((x) => x === -1).length, lv.mines);
  }
});

console.log(`\n结果: ${pass} 通过, ${fail} 失败\n`);
process.exit(fail ? 1 : 0);
