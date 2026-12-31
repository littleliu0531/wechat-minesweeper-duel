const api = require('../../utils/cloud');
const { LEVELS } = require('../../utils/minesweeper');
const { ms2clock, rankName, avatarOf } = require('../../utils/format');
const audio = require('../../utils/audio');

const POLL_INTERVAL = 900;
const HEARTBEAT_INTERVAL = 8000;

Page({
  data: {
    room: null,
    roomId: '',
    defaultAvatar: '/images/heads/head-01.png',
    cells: [],               // { i, num, state, mine }
    rows: 0,
    cols: 0,
    boardStyle: '',
    mineCount: 0,
    flagCount: 0,
    elapsedText: '00:00',
    remainText: '03:00',
    remainPercent: 100,
    me: null,
    opp: null,
    mySide: '',
    levelLabel: '',
    flagMode: false,
    finished: false,
    oppOffline: false,
    timeUp: false,
    revealAll: false,
    soundOn: true,
  },

  onLoad(q) {
    if (!q.roomId) {
      wx.showToast({ title: '参数缺失', icon: 'none' });
      return setTimeout(() => wx.navigateBack(), 800);
    }
    this.setData({ roomId: q.roomId, soundOn: audio.enabled() });
    this.startAt = 0;
    this.pending = false;
    this.startTimers();
    this.poll();
  },

  onShow() {
    if (!this.timersOn) this.startTimers();
  },

  onHide() {
    this.stopTimers();
  },

  onUnload() {
    this.stopTimers();
    audio.dispose();
  },

  startTimers() {
    this.stopTimers();
    this.timersOn = true;
    this.poller = setInterval(() => this.poll(), POLL_INTERVAL);
    this.ticker = setInterval(() => this.tickClock(), 1000);
    this.hb = setInterval(() => {
      api.heartbeat(this.data.roomId).catch(() => {});
    }, HEARTBEAT_INTERVAL);
  },

  stopTimers() {
    if (this.poller) { clearInterval(this.poller); this.poller = null; }
    if (this.ticker) { clearInterval(this.ticker); this.ticker = null; }
    if (this.hb) { clearInterval(this.hb); this.hb = null; }
    this.timersOn = false;
  },

  /* ---------------- 时钟 ---------------- */
  tickClock() {
    const room = this.data.room;
    if (!room || room.status !== 'playing') return;
    const now = Date.now();
    const elapsed = this.startAt ? now - this.startAt : 0;
    const total = room.timeLimit * 1000;
    const remain = Math.max(0, total - elapsed);
    const pct = Math.min(100, Math.max(0, (remain / total) * 100));
    this.setData({
      elapsedText: ms2clock(elapsed),
      remainText: ms2clock(remain),
      remainPercent: pct,
      timeWarn: remain < 30000,
    });
    if (remain <= 0 && !this.data.timeUp) {
      this.setData({ timeUp: true });
      this.onTimeUp();
    }
  },

  async onTimeUp() {
    try {
      const d = await api.settle(this.data.roomId, 'timeout');
      this.applyRoom(d.room, false);
    } catch (e) { /* 让对手或轮询触发 */ }
  },

  /* ---------------- 拉状态 ---------------- */
  async poll() {
    if (this.polling) return;
    this.polling = true;
    try {
      const d = await api.getRoom(this.data.roomId);
      if (d.room) this.applyRoom(d.room, true);
    } catch (e) {
      // 房间不存在等，忽略
    } finally {
      this.polling = false;
    }
  },

  applyRoom(room, allowReveal) {
    if (!room) return;
    const me = room.me;
    const oppSide = me === 'A' ? 'B' : 'A';
    const meP = room.players[me] || null;
    const oppP = room.players[oppSide] || null;
    const lv = LEVELS[room.level];

    // 头像兜底：自定义头像优先，否则按 openid 散列到 8 套预设
    if (meP) meP.avatar = avatarOf(meP.avatarUrl, meP.openid || meP.nickName);
    if (oppP) oppP.avatar = avatarOf(oppP.avatarUrl, oppP.openid || oppP.nickName);

    if (room.startAt && !this.startAt) this.startAt = room.startAt;

    // 构建棋盘
    const masked = room.numbersMasked || [];
    const revealed = room.revealed || [];
    const mineMark = room.mineMark || [];
    const total = room.rows * room.cols;
    const cells = new Array(total);
    const finalShow = room.status === 'finished';
    const mineMap = finalShow && room.mines ? room.mines : null;

    for (let i = 0; i < total; i++) {
      const isRevealed = !!revealed[i];
      const isFlag = mineMark[i] === 1;
      let num = isRevealed ? masked[i] : -2;
      let mine = false;
      if (finalShow && mineMap) {
        // 结算后揭晓全部雷区
        if (mineMap[i] === -1) { mine = true; num = -1; }
        else if (num === -2) num = room.numbers ? room.numbers[i] : -2;
      }
      cells[i] = {
        i,
        num,
        mine,
        state: mine ? 'mine' : (isRevealed ? (num === 0 ? 'empty' : 'num') : (isFlag ? 'flag' : 'hidden')),
      };
    }

    const cellSize = this.getCellSize(room.rows, room.cols);
    const gap = 4;

    let flagCount = 0;
    for (let i = 0; i < total; i++) if (mineMark[i] === 1) flagCount++;

    this.setData({
      room,
      me: meP,
      opp: oppP,
      mySide: me,
      cells,
      rows: room.rows,
      cols: room.cols,
      mineCount: room.mineCount,
      flagCount,
      levelLabel: lv ? lv.label : '',
      boardStyle: `width:${room.cols * (cellSize + gap) - gap}rpx;grid-template-columns:repeat(${room.cols}, ${cellSize}rpx);gap:${gap}rpx;`,
      oppOffline: oppP && oppP.online === false && room.status === 'playing',
      finished: room.status === 'finished',
    });

    this.tickClock();

    if (room.status === 'finished') {
      this.stopTimers();
      wx.removeStorageSync('lastRoomId');
      wx.redirectTo({ url: `/pages/result/result?roomId=${this.data.roomId}` });
    }
  },

  /** 依屏幕宽度算格子尺寸（rpx） */
  getCellSize(rows, cols) {
    const usable = 690; // 750 - 左右各 30
    const gap = 4;
    const size = Math.floor((usable - (cols - 1) * gap) / cols);
    return Math.max(28, Math.min(size, 88));
  },

  toggleFlagMode() {
    audio.play('tap');
    this.setData({ flagMode: !this.data.flagMode });
    wx.vibrateShort({ type: 'light' });
  },

  /* ---------------- 点击格子 ---------------- */
  onCellTap(e) {
    const i = Number(e.currentTarget.dataset.i);
    const cell = this.data.cells[i];
    if (!cell || this.data.finished) return;
    const room = this.data.room;
    if (!room || room.status !== 'playing') return;
    if (cell.state === 'num' || cell.state === 'empty') return;

    if (this.data.flagMode) {
      this.doFlag(i);
      return;
    }

    // 长按行为：已插旗的格子再次点击 => 取消旗
    if (cell.state === 'flag') {
      wx.showToast({ title: '已插旗，先取消标记', icon: 'none' });
      return;
    }
    this.doReveal(i);
  },

  onCellLongPress(e) {
    const i = Number(e.currentTarget.dataset.i);
    const cell = this.data.cells[i];
    if (!cell || this.data.finished) return;
    if (cell.state === 'num' || cell.state === 'empty' || cell.state === 'mine') return;
    wx.vibrateShort({ type: 'medium' });
    this.doFlag(i);
  },

  async doFlag(i) {
    if (this.pending) return;
    audio.play('flag');
    this.pending = true;
    const cells = this.data.cells.slice();
    const prev = cells[i].state;
    // 乐观更新
    cells[i] = { ...cells[i], state: prev === 'flag' ? 'hidden' : 'flag' };
    this.setData({ cells });
    try {
      const d = await api.flag(this.data.roomId, i);
      this.applyRoom(d.room, false);
    } catch (e) {
      // 回滚
      const rb = this.data.cells.slice();
      rb[i] = { ...rb[i], state: prev };
      this.setData({ cells: rb });
      wx.showToast({ title: e.message || '操作失败', icon: 'none' });
    } finally {
      this.pending = false;
    }
  },

  async doReveal(i) {
    if (this.pending) return;
    this.pending = true;
    const now = Date.now();
    const elapsed = this.startAt ? now - this.startAt : 0;

    audio.play('tap');

    // 乐观更新：先让手感跟手
    const cells = this.data.cells.slice();
    const num = cells[i].num;
    if (num !== -1) {
      cells[i] = { ...cells[i], state: num === 0 ? 'empty' : 'num' };
      this.setData({ cells });
    }

    try {
      const d = await api.reveal(this.data.roomId, i, elapsed);
      if (d.hitMine) {
        audio.play('boom');
        wx.vibrateShort({ type: 'heavy' });
        wx.showToast({ title: '踩雷了！', icon: 'none' });
      }
      if (d.cleared) {
        wx.showToast({ title: '雷区已清空！', icon: 'none' });
      }
      this.applyRoom(d.room, false);
      // 如果踩雷或清空，触发结算
      if (d.hitMine || d.cleared) {
        setTimeout(() => this.settle(), 300);
      }
    } catch (e) {
      // 回滚乐观更新
      const rb = this.data.cells.slice();
      rb[i] = { ...rb[i], state: 'hidden' };
      this.setData({ cells: rb });
      wx.showToast({ title: e.message || '操作失败', icon: 'none' });
    } finally {
      this.pending = false;
    }
  },

  async settle() {
    try {
      const d = await api.settle(this.data.roomId);
      if (d.room) this.applyRoom(d.room, false);
    } catch (e) { /* 对手可能已结算 */ }
  },

  async onSurrender() {
    const ok = await new Promise((res) => {
      wx.showModal({
        title: '认输',
        content: '确定要认输吗？本局将判负。',
        confirmText: '认输',
        confirmColor: '#ff5d6c',
        success: (x) => res(x.confirm),
      });
    });
    if (!ok) return;
    this.stopTimers();
    await api.leaveRoom(this.data.roomId).catch(() => {});
    wx.removeStorageSync('lastRoomId');
    wx.redirectTo({ url: `/pages/result/result?roomId=${this.data.roomId}` });
  },

  toggleSound() {
    const next = !this.data.soundOn;
    audio.setEnabled(next);
    this.setData({ soundOn: next });
    if (next) audio.play('tap');
  },

  onShareAppMessage() {
    return {
      title: '扫雷对决 —— 双人在线对战',
      path: '/pages/home/home',
      imageUrl: '/images/brand/share-card.png',
    };
  },
});
