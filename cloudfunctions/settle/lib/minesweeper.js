/**
 * 扫雷核心逻辑（前后端共用）
 * 此文件同时被小程序端 require 和云函数 require，
 * 因此必须保持「纯函数 + 无 wx / 无 cloud 依赖」。
 */

const DIRS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1],
];

/** 棋盘预设难度 */
const LEVELS = {
  easy: { rows: 9, cols: 9, mines: 10, timeLimit: 180, label: '入门 9×9 / 10雷' },
  normal: { rows: 12, cols: 12, mines: 24, timeLimit: 240, label: '进阶 12×12 / 24雷' },
  hard: { rows: 16, cols: 16, mines: 48, timeLimit: 360, label: '困难 16×16 / 48雷' },
};

/**
 * 生成雷区。使用「首点保护」：第一次点击的格子及其周围 8 格不含雷，
 * 保证开局第一下必然是空白区，避免开局秒死。
 */
function generateMines(rows, cols, mineCount, safeCells = []) {
  const total = rows * cols;
  const safe = new Set(safeCells.map((i) => Number(i)));
  if (total - safe.size < mineCount) safe.clear();
  const pool = [];
  for (let i = 0; i < total; i++) if (!safe.has(i)) pool.push(i);

  // Fisher-Yates 洗牌
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const mines = pool.slice(0, mineCount);
  const board = new Int8Array(total).fill(0);
  mines.forEach((i) => (board[i] = -1));
  return Array.from(board);
}

/** 计算数字盘（-1 表示雷，0-8 表示周围雷数） */
function calcNumbers(mines, rows, cols) {
  const out = new Array(rows * cols).fill(0);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (mines[i] === -1) { out[i] = -1; continue; }
      let n = 0;
      for (const [dr, dc] of DIRS) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        if (mines[nr * cols + nc] === -1) n++;
      }
      out[i] = n;
    }
  }
  return out;
}

/** 生成首点安全的棋盘 */
function createBoard(rows, cols, mines, firstIndex) {
  const safe = [Number(firstIndex)];
  const r = Math.floor(firstIndex / cols), c = firstIndex % cols;
  for (const [dr, dc] of DIRS) {
    const nr = r + dr, nc = c + dc;
    if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) safe.push(nr * cols + nc);
  }
  const m = generateMines(rows, cols, mines, safe);
  return { mines: m, numbers: calcNumbers(m, rows, cols) };
}

/**
 * 从某个格子开始泛洪展开（0 的连锁展开）
 * revealed: number[] 0/1 数组，原地修改
 * 返回实际展开的格子下标数组
 */
function floodReveal(numbers, rows, cols, start, revealed) {
  const opened = [];
  const stack = [start];
  const seen = new Set();
  while (stack.length) {
    const i = stack.pop();
    if (seen.has(i)) continue;
    seen.add(i);
    if (revealed[i]) continue;
    revealed[i] = 1;
    opened.push(i);
    if (numbers[i] === 0) {
      const r = Math.floor(i / cols), c = i % cols;
      for (const [dr, dc] of DIRS) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const ni = nr * cols + nc;
        if (!revealed[ni]) stack.push(ni);
      }
    }
  }
  return opened;
}

/** 玩家得分：翻开的非雷格子数 + 插旗正确奖励 */
function computeScore({ revealed, numbers, flags, mineMark }) {
  let score = 0;
  for (let i = 0; i < revealed.length; i++) {
    if (revealed[i] && numbers[i] !== -1) score += 10;
    if (mineMark[i] === 1 && numbers[i] === -1) score += 15;
  }
  return score;
}

function countRevealedSafe(revealed, numbers) {
  let n = 0;
  for (let i = 0; i < revealed.length; i++) {
    if (revealed[i] && numbers[i] !== -1) n++;
  }
  return n;
}

/**
 * 共享棋盘是否已全部扫完
 *
 * 空盘（雷区还没生成，也就是玩家还没点第一下）一律视为「未清空」，
 * 否则对局刚开始就会被判成“扫清雷区”。
 */
function isCleared(numbers, revealed) {
  if (!numbers || !numbers.length) return false;
  for (let i = 0; i < numbers.length; i++) {
    if (numbers[i] !== -1 && !revealed[i]) return false;
  }
  return true;
}

module.exports = {
  DIRS,
  LEVELS,
  generateMines,
  calcNumbers,
  createBoard,
  floodReveal,
  computeScore,
  countRevealedSafe,
  isCleared,
};
