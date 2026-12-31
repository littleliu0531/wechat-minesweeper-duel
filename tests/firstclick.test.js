/**
 * firstclick.test.js —— 「第一下点哪儿都不是雷」回归测试
 *
 * 规则：开局不预翻任何格子，玩家自己点第一下；这一下保证不是雷
 * （点中的格子连同周围 8 格无雷，所以必然展开一片空白）。
 * 单机（人机 / 计时 / 自由练习）与联机都走同一套规则，这里两边都锁住。
 *
 *   node tests/firstclick.test.js
 */
const assert = require('assert');
const Module = require('module');
const path = require('path');

const E = require('../miniprogram/utils/engine');
const M = require('../miniprogram/utils/minesweeper');
const AI = require('../miniprogram/utils/ai');
const S = require('../cloudfunctions/_shared/minesweeper');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✓ ' + name); }
  catch (e) { fail++; console.log('  ✗ ' + name + '\n    ' + e.message); }
}

/* ---------------- 单机引擎 ---------------- */

t('引擎：开局不预翻，第一下点任意格都不是雷（9×9 / 12×12 / 16×16 全格遍历）', () => {
  for (const key of ['easy', 'normal', 'hard']) {
    const level = M.LEVELS[key];
    const total = level.rows * level.cols;
    for (let i = 0; i < total; i++) {
      const st = E.newGame(level);                 // 不传 firstIndex → 延迟生成
      assert.strictEqual(st.numbers, null, `${key} 开局不该有雷区`);
      const r = E.reveal(st, 'A', i);
      assert.strictEqual(r.ok, true);
      assert.strictEqual(r.hitMine, false, `${key} 点第 ${i} 格踩雷了`);
      assert.strictEqual(st.numbers[i], 0, `${key} 首点第 ${i} 格应为空白`);
      assert.ok(r.opened.length >= 1, `${key} 首点应至少展开一格`);
    }
  }
});

t('引擎：首点之前不算「已清空」，也不会被判定结束', () => {
  const st = E.newGame(M.LEVELS.easy);
  assert.strictEqual(M.isCleared(st.numbers, st.revealed), false);
  assert.strictEqual(E.judge(st, Date.now()), null);
  const cells = E.toCells(st);
  assert.strictEqual(cells.length, 81);
  assert.ok(cells.every((c) => c.state === 'hidden'), '首点之前应全是未翻开');
});

t('引擎：newGame(level, firstIndex) 仍立即生成（旧调用兼容）', () => {
  const st = E.newGame(M.LEVELS.easy, 40);
  assert.strictEqual(st.numbers.length, 81);
  assert.strictEqual(st.numbers[40], 0);
  assert.strictEqual(st.mines.filter((m) => m === -1).length, 10);
});

t('引擎：首点后 AI 能正常决策（不会因为棋盘未生成而空转）', () => {
  const st = E.newGame(M.LEVELS.normal);
  assert.strictEqual(AI.decide(st, 'normal'), null, '首点之前 AI 不应有动作');
  E.reveal(st, 'A', 40);
  const d = AI.decide(st, 'normal');
  assert.ok(d && typeof d.index === 'number', '首点之后 AI 应能落子');
});

/* ---------------- 共享模块 ---------------- */

t('isCleared：空盘一律视为未清空（共享模块）', () => {
  assert.strictEqual(S.isCleared([], []), false);
  assert.strictEqual(S.isCleared(null, []), false);
  assert.strictEqual(M.isCleared([], []), false);
  assert.strictEqual(M.isCleared(null, []), false);
});

t('createBoard：每个位置都满足「以该格为中心 9 宫无雷」', () => {
  const level = M.LEVELS.easy;
  for (let i = 0; i < level.rows * level.cols; i++) {
    const b = S.createBoard(level.rows, level.cols, level.mines, i);
    assert.strictEqual(b.numbers[i], 0, `第 ${i} 格不是 0`);
    assert.strictEqual(b.mines.filter((m) => m === -1).length, level.mines);
  }
});

/* ---------------- 联机云函数（mock 数据库） ---------------- */

const rooms = {};
let currentOpenid = 'userA';

function applyPatch(obj, patch) {
  for (const k of Object.keys(patch)) {
    if (k.includes('.')) {
      const parts = k.split('.');
      let cur = obj;
      for (let i = 0; i < parts.length - 1; i++) {
        if (!cur[parts[i]]) cur[parts[i]] = {};
        cur = cur[parts[i]];
      }
      cur[parts[parts.length - 1]] = patch[k];
    } else {
      obj[k] = patch[k];
    }
  }
}

const clone = (x) => JSON.parse(JSON.stringify(x));

const fakeDb = {
  command: { in: (x) => x, inc: (n) => n, lt: (x) => x, aggregate: {} },
  collection: () => ({
    doc: (id) => ({
      get: async () => ({ data: clone(rooms[id]) }),
      update: async ({ data }) => { applyPatch(rooms[id], data); return { stats: { updated: 1 } }; },
    }),
    where: (w) => ({
      update: async ({ data }) => {
        const room = rooms[w._id];
        if (!room) return { stats: { updated: 0 } };
        if (w.version !== undefined && room.version !== w.version) return { stats: { updated: 0 } };
        applyPatch(room, data);
        return { stats: { updated: 1 } };
      },
    }),
  }),
};

const fakeSdk = {
  DYNAMIC_CURRENT_ENV: 'fake-env',
  init: () => {},
  database: () => fakeDb,
  getWXContext: () => ({ OPENID: currentOpenid }),
};

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return fakeSdk;
  return origLoad.apply(this, arguments);
};

/** 造一个「双方已准备、刚开局」的房间：mines / numbers 都是空的 */
function makeRoom(id) {
  const total = 81;
  rooms[id] = {
    _id: id,
    roomCode: '123456',
    level: 'easy',
    rows: 9,
    cols: 9,
    mineCount: 10,
    timeLimit: 180,
    status: 'playing',
    mines: [],
    numbers: [],
    revealed: new Array(total).fill(0),
    mineMark: new Array(total).fill(0),
    version: 0,
    startAt: Date.now(),
    players: {
      A: { openid: 'userA', nickName: 'A', avatarUrl: '', score: 0, revealedCount: 0, elapsed: 0, bombed: false, ready: true },
      B: { openid: 'userB', nickName: 'B', avatarUrl: '', score: 0, revealedCount: 0, elapsed: 0, bombed: false, ready: true },
    },
  };
}

(async () => {
  const revealFn = require('../cloudfunctions/reveal/index.js');

  // 1) 每个位置都当一次首点：都不能是雷
  let mineHit = 0;
  for (let i = 0; i < 81; i++) {
    const id = 'r' + i;
    makeRoom(id);
    currentOpenid = 'userA';
    const res = await revealFn.main({ roomId: id, index: i, elapsed: 50 });
    if (res.code !== 0) { console.log(`  ✗ 首点第 ${i} 格返回错误: ${res.msg}`); fail++; continue; }
    if (res.data.hitMine) mineHit++;
    if (rooms[id].numbers.length !== 81) { console.log(`  ✗ 首点第 ${i} 格后没生成棋盘`); fail++; }
    if (rooms[id].numbers[i] !== 0) { console.log(`  ✗ 首点第 ${i} 格不是空白`); fail++; }
    if (rooms[id].mines.filter((m) => m === -1).length !== 10) { console.log(`  ✗ 第 ${i} 格雷数不对`); fail++; }
  }
  if (mineHit === 0) { pass++; console.log('  ✓ 联机 reveal：房间无雷区时，首点 81 个位置全都不是雷'); }
  else { fail++; console.log(`  ✗ 联机 reveal：首点仍踩雷 ${mineHit} 次`); }

  // 2) 棋盘只生成一次：第二个人点其他格子不会重新洗牌
  const id = 'r-shared';
  makeRoom(id);
  currentOpenid = 'userA';
  await revealFn.main({ roomId: id, index: 40, elapsed: 50 });
  const board = rooms[id].numbers.join(',');
  const other = rooms[id].revealed.findIndex((v) => !v);   // 找一个还没翻开的格子
  currentOpenid = 'userB';
  await revealFn.main({ roomId: id, index: other, elapsed: 80 });
  try {
    assert.strictEqual(rooms[id].numbers.join(','), board, '第二个人翻格时棋盘被重新生成了');
    assert.ok(rooms[id].version >= 2, '版本号应随每次翻格递增');
    pass++;
    console.log('  ✓ 联机 reveal：棋盘只生成一次，双方共用同一片雷区');
  } catch (e) {
    fail++;
    console.log('  ✗ 联机 reveal：棋盘只生成一次，双方共用同一片雷区\n    ' + e.message);
  }

  console.log(`\n结果: ${pass} 通过, ${fail} 失败\n`);
  process.exit(fail ? 1 : 0);
})();
