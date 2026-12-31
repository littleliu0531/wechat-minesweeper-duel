/**
 * ai.js —— 单机模式对手 AI
 *
 * 三条铁律：
 *  1. **AI 不准读雷区**。它只能看到「已翻开的数字」和「自己插的旗」，
 *     决策依据全部来自公开信息。否则再像人也是作弊，玩家会发现。
 *  2. 每档难度只调两个参数：`skill`（决策质量）和 `missRate`（失误概率）。
 *     不做「简单 AI 故意慢半拍」这种廉价难度调节，手感很假。
 *  3. **必须能稳定求解**。困难档要能接近最优解，所以实现单点约束求解器。
 *
 * 三档：
 *  - easy   随机翻格，10% 概率漏掉明显安全格
 *  - normal 基础推理（数字等于未知邻格数 → 全是雷；数字等于旗数 → 其余安全）
 *  - hard   基础推理 + 单点约束求解 + 全局概率择优，失误率 3%
 */
const { DIRS } = require('./minesweeper');

/** 邻格下标 */
function neighbors(idx, rows, cols) {
  const r = Math.floor(idx / cols);
  const c = idx % cols;
  const out = [];
  for (const [dr, dc] of DIRS) {
    const nr = r + dr, nc = c + dc;
    if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
    out.push(nr * cols + nc);
  }
  return out;
}

/**
 * 从公开信息构建「每个已翻开数字格的约束」
 *
 * 关键细节：已翻开的格子如果是雷（踩雷后雷区会露出），它必须计入
 * 邻格的雷数消耗里，否则 (数字 - 旗数) 会少算，推出错误结论。
 */
function buildConstraints(state) {
  const { rows, cols } = state;
  const list = [];
  for (let i = 0; i < state.revealed.length; i++) {
    if (!state.revealed[i]) continue;
    const n = state.numbers[i];
    if (n <= 0) continue;         // 雷格 n 为 -1，自然跳过
    const unk = [];
    let known = 0;                // 已确定的雷数：旗帜 + 已露出的雷
    for (const j of neighbors(i, rows, cols)) {
      if (state.revealed[j]) {
        if (state.numbers[j] === -1) known++;   // 已露出的雷也要算
        continue;
      }
      if (state.mineMark[j] === 1) known++;
      else unk.push(j);
    }
    if (!unk.length) continue;
    list.push({ cell: i, need: n - known, unk });
  }
  return list;
}

/**
 * 基础推理：
 *  - need === 0      → 所有未知邻格安全
 *  - need === unk.length → 所有未知邻格都是雷
 */
function basicInfer(state) {
  const safe = new Set();
  const mines = new Set();
  const cons = buildConstraints(state);

  for (const c of cons) {
    if (c.need <= 0) c.unk.forEach((i) => safe.add(i));
    else if (c.need >= c.unk.length) c.unk.forEach((i) => mines.add(i));
  }
  // 旗子可能已经把某个约束解掉了，别把已翻开的当候选
  mines.forEach((i) => { if (state.revealed[i] || state.mineMark[i] === 1) mines.delete(i); });
  return { safe: [...safe].filter((i) => !state.revealed[i] && state.mineMark[i] !== 1), mines: [...mines] };
}

/**
 * 单点约束求解：迭代「直接归约」+「子集相减」，直到不再有新结论。
 *
 * 子集相减的正确性前提：
 *   若约束 A 的未知集 ⊂ 约束 B 的未知集，则
 *     B\A 的雷数 = B.need - A.need
 *   且该值必须落在 [0, |B\A|] 内，否则说明前提不成立（不应发生，
 *   但冗余校验能防止脏数据导致误判）。
 */
function advancedInfer(state) {
  const safe = new Set();
  const mines = new Set();
  const { rows, cols } = state;

  // 已确定的结论也要从候选池中剔除
  const isOpen = (i) => state.revealed[i] && state.numbers[i] !== -1;
  const isDone = (i) => safe.has(i) || mines.has(i) || state.mineMark[i] === 1 || isOpen(i);

  for (let round = 0; round < 8; round++) {
    let changed = false;

    // 每轮基于「当前已知」重建约束，避免用过期数据
    const cur = [];
    for (let i = 0; i < state.revealed.length; i++) {
      if (!state.revealed[i]) continue;
      const n = state.numbers[i];
      if (n <= 0) continue;
      const unk = [];
      let known = 0;
      for (const j of neighbors(i, rows, cols)) {
        if (state.revealed[j]) {
          if (state.numbers[j] === -1) known++;
          continue;
        }
        if (mines.has(j) || state.mineMark[j] === 1) known++;
        else if (safe.has(j)) continue;
        else unk.push(j);
      }
      if (!unk.length) continue;
      cur.push({ need: n - known, unk });
    }

    // 直接归约
    for (const c of cur) {
      if (c.need <= 0) {
        c.unk.forEach((i) => { if (!safe.has(i)) { safe.add(i); changed = true; } });
      } else if (c.need === c.unk.length) {
        c.unk.forEach((i) => { if (!mines.has(i)) { mines.add(i); changed = true; } });
      }
    }
    if (changed) continue;

    // 子集相减（在未变更的 cur 上做，避免读到半污染状态）
    for (let a = 0; a < cur.length && !changed; a++) {
      for (let b = 0; b < cur.length; b++) {
        if (a === b) continue;
        const A = cur[a], B = cur[b];
        if (A.unk.length >= B.unk.length) continue;

        const setB = new Set(B.unk);
        if (!A.unk.every((i) => setB.has(i))) continue;

        const diff = B.unk.filter((i) => !A.unk.includes(i));
        if (!diff.length) continue;
        const diffNeed = B.need - A.need;

        // 合法性校验：结论必须落在可能的取值区间
        if (diffNeed < 0 || diffNeed > diff.length) continue;

        if (diffNeed === 0) {
          diff.forEach((i) => { if (!safe.has(i)) { safe.add(i); changed = true; } });
        } else if (diffNeed === diff.length) {
          diff.forEach((i) => { if (!mines.has(i)) { mines.add(i); changed = true; } });
        }
        if (changed) break;
      }
    }
    if (!changed) break;
  }

  return {
    safe: [...safe].filter((i) => !isDone(i) || safe.has(i)).filter((i) => !state.revealed[i] && state.mineMark[i] !== 1),
    mines: [...mines].filter((i) => !state.revealed[i] && state.mineMark[i] !== 1),
  };
}

/** 全局雷密度估计（用于盲选区） */
function mineDensity(state) {
  let flags = 0;
  for (let i = 0; i < state.mineMark.length; i++) if (state.mineMark[i] === 1) flags++;
  let revealedSafe = 0;
  for (let i = 0; i < state.revealed.length; i++) if (state.revealed[i] && state.numbers[i] !== -1) revealedSafe++;
  const total = state.rows * state.cols;
  const unknown = total - revealedSafe - flags;
  if (unknown <= 0) return 1;
  return Math.max(0, Math.min(1, (state.mineCount - flags) / unknown));
}

/** 每个未知格的风险估计：有约束的取约束比例，无约束的取全局密度 */
function riskMap(state) {
  const risk = new Map();
  const cons = buildConstraints(state);
  const base = mineDensity(state);
  const total = state.rows * state.cols;

  for (let i = 0; i < total; i++) {
    if (state.revealed[i] || state.mineMark[i] === 1) continue;
    risk.set(i, base);
  }
  for (const c of cons) {
    const p = Math.max(0, Math.min(1, c.need / c.unk.length));
    for (const i of c.unk) {
      // 多个约束同时作用于同一格时取最大值（更保守）
      risk.set(i, Math.max(risk.get(i) || 0, p));
    }
  }
  return risk;
}

/** 边界格（与已翻开数字相邻的未知格）——优先探索这些，信息量最大 */
function frontierCells(state) {
  const set = new Set();
  const total = state.rows * state.cols;
  for (let i = 0; i < total; i++) {
    if (state.revealed[i]) {
      for (const j of neighbors(i, state.rows, state.cols)) {
        if (!state.revealed[j] && state.mineMark[j] !== 1) set.add(j);
      }
    }
  }
  return [...set];
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * 决策一步
 * @param {object} state 引擎状态（AI 只看公开信息）
 * @param {'easy'|'normal'|'hard'} level
 * @returns {object|null} { action:'reveal'|'flag', index } | null（无路可走）
 *
 * 优先级（从高到低）：
 *  1. 确定安全 → 翻（边界优先，信息量最大）
 *  2. 确定是雷 → 插旗（仅为解放后续推理，插旗本身不加分）
 *  3. 靠概率择优 → 翻风险最低的
 *
 * 插旗不占主导：只有「插完这面旗能立刻解锁新推理」时才插，
 * 否则纯属浪费步数 —— 这是之前困难档棋力反而不如普通档的原因。
 */
function decide(state, level = 'normal') {
  // 雷区还没生成（玩家还没点第一下）→ 无盘可下
  if (!state.numbers) return null;
  const total = state.rows * state.cols;
  const hidden = [];
  for (let i = 0; i < total; i++) {
    if (!state.revealed[i] && state.mineMark[i] !== 1) hidden.push(i);
  }
  if (!hidden.length) return null;

  const missRate = level === 'easy' ? 0.12 : level === 'normal' ? 0.10 : 0.02;
  const slip = Math.random() < missRate;

  if (level === 'easy') {
    // 简单：基本乱翻，25% 概率「碰巧」用一下基础推理
    if (!slip && Math.random() < 0.25) {
      const inf = basicInfer(state);
      if (inf.safe.length) return { action: 'reveal', index: pickRandom(inf.safe) };
    }
    return { action: 'reveal', index: pickRandom(hidden) };
  }

  const inf = level === 'hard' ? advancedInfer(state) : basicInfer(state);

  // 1. 确定安全 → 优先翻边界格（贴着实数字，能带来新信息）
  if (inf.safe.length) {
    if (slip && Math.random() < 0.5) {
      // 失误：明知安全却去猜，模拟人类走神
      const risk = riskMap(state);
      const pool = [...risk.entries()].sort((a, b) => a[1] - b[1]);
      if (pool.length) return { action: 'reveal', index: pool[0][0] };
    }
    const frontier = new Set(frontierCells(state));
    const preferred = inf.safe.filter((i) => frontier.has(i));
    return { action: 'reveal', index: pickRandom(preferred.length ? preferred : inf.safe) };
  }

  // 2. 确定是雷 → 插旗
  //    困难档：只在能解锁新推理时插（避免浪费步数）
  //    普通档：直接插（基础推理能力弱，插旗是它推进局面的主要手段）
  if (inf.mines.length) {
    const target = inf.mines[0];
    if (level === 'normal') {
      return { action: 'flag', index: target };
    }
    const probe = Object.assign(Object.create(Object.getPrototypeOf(state)), state);
    probe.mineMark = state.mineMark.slice();
    probe.mineMark[target] = 1;
    const after = advancedInfer(probe);
    if (after.safe.length > inf.safe.length) {
      return { action: 'flag', index: target };
    }
  }

  // 3. 概率择优：风险最低，同风险优先边界
  const risk = riskMap(state);
  if (!risk.size) return { action: 'reveal', index: pickRandom(hidden) };

  const pool = [...risk.entries()].sort((a, b) => a[1] - b[1]);
  const lowest = pool[0][1];
  const tier = pool.filter((p) => p[1] - lowest < 0.15).map((p) => p[0]);
  const frontierSet = new Set(frontierCells(state));
  const tierFrontier = tier.filter((i) => frontierSet.has(i));
  return { action: 'reveal', index: pickRandom(tierFrontier.length ? tierFrontier : tier) };
}

/**
 * 依难度给出「思考延迟」，让 AI 出手节奏像人
 * 注意：这是节奏参数，不是难度参数
 */
function thinkDelay(level) {
  const base = level === 'easy' ? 900 : level === 'normal' ? 650 : 450;
  return base + Math.floor(Math.random() * 500);
}

module.exports = {
  neighbors,
  buildConstraints,
  basicInfer,
  advancedInfer,
  riskMap,
  frontierCells,
  mineDensity,
  decide,
  thinkDelay,
};
