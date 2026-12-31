/**
 * engine.js —— 对战引擎（联机 / 单机 AI / 计时挑战共用）
 *
 * 设计原则：
 *  - 纯函数，无 wx / 无 cloud / 无定时器依赖，可在 Node 里直接测试
 *  - 只描述「一局棋的状态如何随一步操作变化」，不关心状态存在哪
 *    （联机存在云数据库，单机存在内存）
 *  - 这样联机与单机的规则天然一致，不会出现「单机学会了、联机判罚不同」
 *
 * 状态对象（GameState）：
 * {
 *   rows, cols, mineCount, timeLimit,
 *   numbers: number[],     // -1 雷，0-8 数字
 *   mines:   number[],     // -1 雷
 *   revealed: number[],    // 0/1
 *   mineMark: number[],    // 0 无 / 1 旗
 *   players: { A: P, B: P },
 *   startAt: number,
 *   status: 'playing' | 'finished',
 *   winner: null | 'A' | 'B' | 'draw',
 *   winReason: string,
 * }
 *
 * 玩家对象（P）：
 * { score, revealedCount, elapsed, bombed, finished }
 */
const { floodReveal, isCleared, createBoard } = require('./minesweeper');

const REASON = {
  MINE: '对手踩雷',
  BOTH_MINE: '双方踩雷',
  CLEAR: '扫清雷区',
  TIMEOUT: '时间到',
  LEAVE: '对手退出',
  OPP_CLEARED: '对手先清完',
};

function makePlayer() {
  return { score: 0, revealedCount: 0, elapsed: 0, bombed: false, finished: false };
}

/**
 * 开一局
 *
 * 两种用法：
 *  - `newGame(level, firstIndex)` —— 立刻按 firstIndex 生成雷区（首点保护）
 *  - `newGame(level)`             —— **不预生成**，等第一次 reveal 时
 *    以「玩家点的那一格」为安全中心再生成。这样开局不会替玩家翻格子，
 *    又能保证他点的第一下一定不是雷。
 *
 * @param {object} level  LEVELS 里的一档
 * @param {number} [firstIndex] 首点安全格；不传则延迟生成
 */
function newGame(level, firstIndex, side = 'A') {
  const total = level.rows * level.cols;
  const early = Number.isInteger(firstIndex)
    ? createBoard(level.rows, level.cols, level.mines, firstIndex)
    : null;

  const state = {
    rows: level.rows,
    cols: level.cols,
    mineCount: level.mines,
    timeLimit: level.timeLimit,
    numbers: early ? early.numbers : null,   // null = 雷区还没生成（首点之前）
    mines: early ? early.mines : null,
    revealed: new Array(total).fill(0),
    mineMark: new Array(total).fill(0),
    players: { A: makePlayer(), B: makePlayer() },
    startAt: 0,
    status: 'playing',
    winner: null,
    winReason: '',
    seq: 0,             // 操作序号，AI 据此判断「有没有新动作」
  };
  return state;
}

/**
 * 翻格（原地修改 state）
 * @returns {object} { ok, opened, hitMine, cleared, state }
 */
function reveal(state, side, index) {
  if (state.status !== 'playing') return { ok: false, reason: 'ended' };
  const total = state.rows * state.cols;
  if (!(index >= 0 && index < total)) return { ok: false, reason: 'range' };
  if (state.revealed[index]) return { ok: false, reason: 'revealed' };
  if (state.mineMark[index] === 1) return { ok: false, reason: 'flagged' };

  // 首点懒生成：雷区还没生成时，以「这一格」为安全中心生成。
  // 这一格连同周围 8 格都没有雷 → 第一下一定不是雷，而且会展开一片空白。
  if (!state.numbers) {
    const board = createBoard(state.rows, state.cols, state.mineCount, index);
    state.mines = board.mines;
    state.numbers = board.numbers;
  }

  const p = state.players[side];
  const isMine = state.numbers[index] === -1;
  let opened;

  if (isMine) {
    state.revealed[index] = 1;
    opened = [index];
    p.bombed = true;
  } else {
    opened = floodReveal(state.numbers, state.rows, state.cols, index, state.revealed);
  }

  const gain = opened.filter((i) => state.numbers[i] !== -1).length;
  p.score += gain * 10;
  p.revealedCount += gain;
  state.seq++;

  return {
    ok: true,
    opened,
    hitMine: isMine,
    cleared: isCleared(state.numbers, state.revealed),
    score: p.score,
    gain,
  };
}

/** 插旗切换（原地修改） */
function toggleFlag(state, index) {
  if (state.status !== 'playing') return { ok: false, reason: 'ended' };
  if (state.revealed[index]) return { ok: false, reason: 'revealed' };
  const next = state.mineMark[index] === 1 ? 0 : 1;
  state.mineMark[index] = next;
  state.seq++;
  return { ok: true, flagged: next === 1 };
}

/** 剩余雷数（雷数 - 已插旗数） */
function remainingMines(state) {
  let flags = 0;
  for (let i = 0; i < state.mineMark.length; i++) if (state.mineMark[i] === 1) flags++;
  return state.mineCount - flags;
}

/** 已用毫秒 */
function elapsedMs(state, now) {
  if (!state.startAt) return 0;
  return Math.max(0, now - state.startAt);
}

/** 剩余毫秒 */
function remainMs(state, now) {
  return Math.max(0, state.timeLimit * 1000 - elapsedMs(state, now));
}

/**
 * 结算判定（纯函数，不修改 state）
 * 优先级：踩雷 > 清空 > 超时
 *
 * @param {object} opt
 *   - oppCleared: 对手已清空（单机/双人抢跑时用）
 *   - reason: 'leave' | undefined
 */
function judge(state, now, opt = {}) {
  const A = state.players.A;
  const B = state.players.B;
  const cleared = isCleared(state.numbers, state.revealed);
  const timeout = state.startAt > 0 && elapsedMs(state, now) >= state.timeLimit * 1000;

  // 1. 踩雷
  if (A.bombed && B.bombed) {
    return {
      winner: A.score === B.score ? 'draw' : (A.score > B.score ? 'A' : 'B'),
      reason: REASON.BOTH_MINE,
    };
  }
  if (A.bombed || B.bombed) {
    return { winner: A.bombed ? 'B' : 'A', reason: REASON.MINE };
  }

  // 2. 对手退出
  if (opt.reason === 'leave' && opt.leaveSide) {
    return { winner: opt.leaveSide === 'A' ? 'B' : 'A', reason: REASON.LEAVE };
  }

  // 3. 清空
  if (cleared) {
    if (A.score > B.score) return { winner: 'A', reason: REASON.CLEAR };
    if (B.score > A.score) return { winner: 'B', reason: REASON.CLEAR };
    if (A.elapsed && B.elapsed && A.elapsed !== B.elapsed) {
      return { winner: A.elapsed < B.elapsed ? 'A' : 'B', reason: REASON.CLEAR };
    }
    return { winner: 'draw', reason: REASON.CLEAR };
  }

  // 4. 对手已清空但仍未全部翻开（理论边界）
  if (opt.oppCleared) {
    return { winner: opt.oppCleared === 'A' ? 'B' : 'A', reason: REASON.CLEAR };
  }

  // 5. 超时
  if (timeout) {
    if (A.score > B.score) return { winner: 'A', reason: REASON.TIMEOUT };
    if (B.score > A.score) return { winner: 'B', reason: REASON.TIMEOUT };
    return { winner: 'draw', reason: REASON.TIMEOUT };
  }

  return null;   // 未结束
}

/** 把判定结果写入 state */
function applyJudge(state, verdict) {
  if (!verdict) return state;
  state.status = 'finished';
  state.winner = verdict.winner;
  state.winReason = verdict.reason;
  return state;
}

/**
 * 给客户端渲染用的棋盘视图
 * 未翻开的格子不暴露数字（防作弊 + 省流量）
 */
function toCells(state, { showAll = false } = {}) {
  const cells = new Array(state.rows * state.cols);
  for (let i = 0; i < cells.length; i++) {
    const isRevealed = !!state.revealed[i];
    // 首点之前 mines / numbers 为 null，这里要能安全渲染成「全是未翻开」
    const isMine = !!(state.mines && state.mines[i] === -1);
    const isFlag = state.mineMark[i] === 1;

    if (showAll && isMine) {
      cells[i] = { i, state: 'mine', num: -1 };
    } else if (isRevealed) {
      const n = state.numbers ? state.numbers[i] : -2;
      cells[i] = { i, state: n === 0 ? 'empty' : 'num', num: n };
    } else if (isFlag) {
      cells[i] = { i, state: 'flag', num: -2 };
    } else {
      cells[i] = { i, state: 'hidden', num: -2 };
    }
  }
  return cells;
}

module.exports = {
  REASON,
  makePlayer,
  newGame,
  reveal,
  toggleFlag,
  remainingMines,
  elapsedMs,
  remainMs,
  judge,
  applyJudge,
  toCells,
};
