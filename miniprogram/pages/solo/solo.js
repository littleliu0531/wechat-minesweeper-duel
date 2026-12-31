/**
 * solo.js —— 单机对战控制器
 *
 * 一个 Page 覆盖三种单机玩法：
 *  1. 人机对战（easy / normal / hard AI）
 *  2. 计时挑战（无 AI，比谁清得快，破纪录）
 *  3. 自由练习（无对手、无倒计时，纯熟悉规则）
 *
 * 与联机的关键区别：
 *  - 状态全在内存，不走云函数 → 零网络延迟、断网可玩、不消耗配额
 *  - 结算只写本地存储，**不写云数据库**，因此不影响 Elo 与排行榜
 *    （这是刻意的设计：否则玩家可以反复打简单 AI 刷分）
 */
const E = require('../../utils/engine');
const AI = require('../../utils/ai');
const M = require('../../utils/minesweeper');
const { ms2clock } = require('../../utils/format');
const audio = require('../../utils/audio');

const MODE = {
  AI: 'ai',           // 人机对战
  TIMER: 'timer',     // 计时挑战
  FREE: 'free',       // 自由练习
};

const LEVEL_NAME = { easy: '入门', normal: '进阶', hard: '困难' };
const AI_NAME = { easy: '新手阿雷', normal: '老练工兵', hard: '拆弹专家' };
const AI_DESC = { easy: '经常踩雷，适合第一次玩', normal: '会推理，稳扎稳打', hard: '几乎不失误，慎入' };

Page({
  data: {
    mode: MODE.AI,
    modeLabel: '',
    level: 'easy',
    levelName: '',
    levelDesc: '',
    aiLevel: 'normal',
    aiName: '',
    aiDesc: '',

    cells: [],
    boardStyle: '',
    rows: 0,
    cols: 0,
    mineCount: 0,
    flagCount: 0,
    remainMinesText: '',

    elapsedText: '00:00',
    remainText: '03:00',
    remainPercent: 100,
    timeWarn: false,

    me: null,
    opp: null,
    myScore: 0,
    oppScore: 0,
    showOpp: true,

    flagMode: false,
    soundOn: true,
    status: 'playing',        // playing | finished
    finishedOverlay: false,
    resultTitle: '',
    resultSub: '',
    resultWin: false,
    bestText: '',
    progressText: '',
  },

  /* ================= 生命周期 ================= */
  onLoad(q) {
    const mode = q.mode || MODE.AI;
    const level = M.LEVELS[q.level] ? q.level : 'easy';
    const aiLevel = ['easy', 'normal', 'hard'].includes(q.ai) ? q.ai : 'normal';

    this.setData({
      mode,
      level,
      aiLevel,
      soundOn: audio.enabled(),
      modeLabel: mode === MODE.AI ? '人机对战' : mode === MODE.TIMER ? '计时挑战' : '自由练习',
      levelName: LEVEL_NAME[level],
      levelDesc: M.LEVELS[level].label,
      aiName: AI_NAME[aiLevel],
      aiDesc: AI_DESC[aiLevel],
      showOpp: mode === MODE.AI,
    });

    wx.setNavigationBarTitle({ title: this.data.modeLabel });
    this.startGame();
  },

  onUnload() {
    this.clearTimers();
    audio.dispose();
  },

  onHide() {
    this.clearTimers();
  },

  onShow() {
    if (this.state && this.state.status === 'playing' && !this.ticker) {
      this.startTimers();
    }
  },

  /* ================= 开局 ================= */
  startGame() {
    const level = M.LEVELS[this.data.level];
    const state = E.newGame(level, undefined, 'A');

    // 首个安全格：随机翻开一格作为起始点，避免开局瞪眼
    const first = Math.floor(Math.random() * level.rows * level.cols);
    state.startAt = Date.now();
    E.reveal(state, 'A', first);

    this.state = state;
    this.aiPending = false;
    this.aiTimer = null;
    this.startAtMs = state.startAt;
    this.initialMineCells = this.countMineCells(state);

    this.syncView();
    this.startTimers();
  },

  countMineCells(state) {
    let n = 0;
    for (let i = 0; i < state.numbers.length; i++) if (state.numbers[i] === -1) n++;
    return n;
  },

  restart() {
    this.clearTimers();
    this.setData({
      finishedOverlay: false,
      status: 'playing',
      flagMode: false,
      timeWarn: false,
      resultTitle: '',
    });
    this.startGame();
  },

  /* ================= 计时 ================= */
  startTimers() {
    this.clearTimers();
    this.ticker = setInterval(() => this.tick(), 200);
  },

  clearTimers() {
    if (this.ticker) { clearInterval(this.ticker); this.ticker = null; }
    if (this.aiTimer) { clearTimeout(this.aiTimer); this.aiTimer = null; }
  },

  tick() {
    const st = this.state;
    if (!st || st.status !== 'playing') return;
    const now = Date.now();

    if (this.data.mode !== MODE.FREE) {
      const remain = E.remainMs(st, now);
      const total = st.timeLimit * 1000;
      this.setData({
        elapsedText: ms2clock(E.elapsedMs(st, now)),
        remainText: ms2clock(remain),
        remainPercent: Math.min(100, Math.max(0, (remain / total) * 100)),
        timeWarn: remain < 30000,
      });
      if (remain <= 0) {
        this.finish('timeout');
      }
    } else {
      this.setData({ elapsedText: ms2clock(E.elapsedMs(st, now)) });
    }
  },

  /* ================= 视图渲染 ================= */
  syncView() {
    const st = this.state;
    if (!st) return;

    const cells = E.toCells(st, { showAll: st.status === 'finished' });
    const cellSize = this.cellSize(st.cols);
    const gap = 4;

    const flagCount = (() => {
      let n = 0;
      for (let i = 0; i < st.mineMark.length; i++) if (st.mineMark[i] === 1) n++;
      return n;
    })();

    const safeTotal = st.rows * st.cols - st.mineCount;
    const progress = Math.round((st.players.A.revealedCount / safeTotal) * 100);

    this.setData({
      cells,
      rows: st.rows,
      cols: st.cols,
      mineCount: st.mineCount,
      flagCount,
      remainMinesText: String(E.remainingMines(st)),
      myScore: st.players.A.score,
      oppScore: st.players.B.score,
      boardStyle: `width:${st.cols * (cellSize + gap) - gap}rpx;grid-template-columns:repeat(${st.cols}, ${cellSize}rpx);gap:${gap}rpx;`,
      progressText: `${Math.min(100, progress)}%`,
      me: { score: st.players.A.score, revealedCount: st.players.A.revealedCount },
      opp: {
        score: st.players.B.score,
        revealedCount: st.players.B.revealedCount,
        name: this.data.aiName,
      },
    });
  },

  /** 依屏宽算格子尺寸，16 列也能放下 */
  cellSize(cols) {
    const usable = 690;
    const gap = 4;
    return Math.max(26, Math.min(Math.floor((usable - (cols - 1) * gap) / cols), 92));
  },

  /* ================= 玩家操作 ================= */
  toggleFlagMode() {
    audio.play('tap');
    this.setData({ flagMode: !this.data.flagMode });
  },

  toggleSound() {
    const next = !this.data.soundOn;
    audio.setEnabled(next);
    this.setData({ soundOn: next });
    if (next) audio.play('tap');
  },

  onCellTap(e) {
    const i = Number(e.currentTarget.dataset.i);
    this.act(i, this.data.flagMode ? 'flag' : 'reveal');
  },

  onCellLongPress(e) {
    const i = Number(e.currentTarget.dataset.i);
    this.act(i, 'flag');
  },

  act(i, action) {
    const st = this.state;
    if (!st || st.status !== 'playing') return;
    const cell = st.revealed[i];
    if (cell) return;
    if (st.mineMark[i] === 1 && action === 'reveal') {
      wx.showToast({ title: '已插旗，先取消标记', icon: 'none' });
      return;
    }

    if (action === 'flag') {
      audio.play('flag');
      E.toggleFlag(st, i);
      this.syncView();
      wx.vibrateShort({ type: 'light' });
      return;
    }

    audio.play('tap');
    const r = E.reveal(st, 'A', i);
    if (!r.ok) return;

    if (r.hitMine) {
      audio.play('boom');
      wx.vibrateShort({ type: 'heavy' });
      this.syncView();
      this.finish(r.cleared ? 'clear' : 'mine');
      return;
    }
    if (r.cleared) {
      this.syncView();
      this.finish('clear');
      return;
    }

    this.syncView();
    this.scheduleAI();
  },

  /* ================= AI 回合 ================= */
  scheduleAI() {
    if (this.data.mode !== MODE.AI) return;
    if (!this.state || this.state.status !== 'playing') return;
    if (this.aiPending) return;

    this.aiPending = true;
    const delay = AI.thinkDelay(this.data.aiLevel);

    this.aiTimer = setTimeout(() => {
      this.aiPending = false;
      this.runAI();
    }, delay);
  },

  runAI() {
    const st = this.state;
    if (!st || st.status !== 'playing') return;
    if (this.data.mode !== MODE.AI) return;

    // 防死循环：AI 一步内最多尝试 6 次有效动作
    let attempts = 0;
    while (attempts < 6) {
      attempts++;
      const d = AI.decide(st, this.data.aiLevel);
      if (!d) break;

      if (d.action === 'flag') {
        if (st.mineMark[d.index] === 1 || st.revealed[d.index]) continue;
        E.toggleFlag(st, d.index);
        this.syncView();
        // 插旗后可能立刻有安全格，继续下一轮决策
        continue;
      }

      const r = E.reveal(st, 'B', d.index);
      if (!r.ok) continue;

      if (r.hitMine) {
        audio.play('boom');
        this.syncView();
        this.finish('mine');
        return;
      }
      if (r.cleared) {
        this.syncView();
        this.finish('clear');
        return;
      }
      this.syncView();
      break;
    }

    // 轮到玩家，等下一次点格触发 scheduleAI
  },

  /* ================= 结算 ================= */
  finish(cause) {
    const st = this.state;
    if (!st || st.status === 'finished') return;
    this.clearTimers();

    const now = Date.now();
    if (cause === 'timeout') {
      st.startAt = now - st.timeLimit * 1000;
    }
    // 记录双方用时，供平局时比较
    st.players.A.elapsed = E.elapsedMs(st, now);
    st.players.B.elapsed = st.players.A.elapsed;

    const verdict = E.judge(st, now) || { winner: 'draw', reason: '时间到' };
    E.applyJudge(st, verdict);

    this.syncView();

    const safeTotal = st.rows * st.cols - st.mineCount;
    const isDraw = verdict.winner === 'draw';
    const isWin = verdict.winner === 'A';

    // 自由练习不判胜负，只看是否清完
    let title, sub, win;
    if (this.data.mode === MODE.FREE) {
      const cleared = M.isCleared(st.numbers, st.revealed);
      title = cleared ? '清空完成' : '练习结束';
      sub = `用时 ${ms2clock(st.players.A.elapsed)} · 翻开 ${st.players.A.revealedCount}/${safeTotal} 格`;
      win = cleared;
    } else if (this.data.mode === MODE.TIMER) {
      const cleared = M.isCleared(st.numbers, st.revealed);
      title = cleared ? '挑战成功' : '时间到';
      sub = cleared
        ? `用时 ${ms2clock(st.players.A.elapsed)}，翻 ${st.players.A.revealedCount} 格`
        : `只翻了 ${st.players.A.revealedCount}/${safeTotal} 格`;
      win = cleared;
    } else {
      if (isDraw) { title = '平局'; win = false; }
      else { title = isWin ? '胜利' : '失败'; win = isWin; }
      sub = verdict.reason;
    }

    if (win) audio.play('win');
    else if (!isDraw) audio.play('boom');

    const bestText = this.saveRecord(st, cause);

    this.setData({
      status: 'finished',
      finishedOverlay: true,
      resultTitle: title,
      resultSub: sub,
      resultWin: win,
      bestText,
    });
    wx.vibrateShort({ type: win ? 'medium' : 'light' });
  },

  /**
   * 记录成绩 —— 只写本地，不碰云端
   * 返回可展示的「最佳成绩」文案
   */
  saveRecord(st, cause) {
    try {
      const rec = wx.getStorageSync('solo_records') || {};
      const key = `${this.data.mode}_${this.data.level}${this.data.mode === MODE.AI ? '_' + this.data.aiLevel : ''}`;
      const r = rec[key] || { plays: 0, wins: 0, bestTime: 0 };
      r.plays++;

      const cleared = M.isCleared(st.numbers, st.revealed);
      const isWin = this.data.mode === MODE.AI
        ? st.winner === 'A'
        : cleared;

      if (isWin) {
        r.wins++;
        const t = st.players.A.elapsed;
        if (t > 0 && (!r.bestTime || t < r.bestTime)) {
          r.bestTime = t;
          rec[key] = r;
          wx.setStorageSync('solo_records', rec);
          return `新纪录！${ms2clock(t)}`;
        }
      }
      rec[key] = r;
      wx.setStorageSync('solo_records', rec);

      if (r.bestTime) return `最佳 ${ms2clock(r.bestTime)}`;
      return `第 ${r.plays} 次挑战`;
    } catch (e) {
      return '';
    }
  },

  /* ================= 页面操作 ================= */
  onExit() {
    if (this.state && this.state.status === 'playing') {
      wx.showModal({
        title: '退出对局',
        content: '本局进度不会保存，确定退出？',
        confirmText: '退出',
        confirmColor: '#ff5d6c',
        success: (r) => { if (r.confirm) wx.navigateBack(); },
      });
    } else {
      wx.navigateBack();
    }
  },

  onRematch() {
    this.restart();
  },

  onBackHome() {
    wx.navigateBack({ delta: 2, fail: () => wx.reLaunch({ url: '/pages/home/home' }) });
  },

  noop() {},
});
