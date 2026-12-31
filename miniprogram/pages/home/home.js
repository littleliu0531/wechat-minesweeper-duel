const api = require('../../utils/cloud');
const { rankName, avatarOf, defaultHead } = require('../../utils/format');
const { LEVELS } = require('../../utils/minesweeper');

const LEVEL_META = [
  { key: 'easy', name: '入门', desc: '9×9 · 10雷' },
  { key: 'normal', name: '进阶', desc: '12×12 · 24雷' },
  { key: 'hard', name: '困难', desc: '16×16 · 48雷' },
];

Page({
  data: {
    user: null,
    defaultAvatar: '/images/heads/head-01.png',
    levels: LEVEL_META,
    level: 'easy',
    levelDesc: '9×9 · 10雷 · 180秒',
    levelDescLong: '规则：两人共享一片雷区，翻开安全格得分，先踩雷者判负；时间耗尽比分数。',
    levelName: '',
    winRate: 0,
    rankName: '',
    board: [],
    showJoin: false,
    joinCode: '',
    matching: false,
    matchSeconds: 0,

    // 单机
    showSolo: false,
    soloMode: 'ai',
    soloModes: [
      { key: 'ai', name: '人机对战', desc: '和 AI 抢同一片雷区', icon: '/images/icons/bolt@3x.png' },
      { key: 'timer', name: '计时挑战', desc: '限定时间尽量多翻，破纪录', icon: '/images/icons/clock@3x.png' },
      { key: 'free', name: '自由练习', desc: '无对手无倒计时，熟悉规则', icon: '/images/icons/hand@3x.png' },
    ],
    aiLevel: 'normal',
    aiLevels: [
      { key: 'easy', name: '新手', desc: '经常踩雷' },
      { key: 'normal', name: '老练', desc: '会推理' },
      { key: 'hard', name: '专家', desc: '几乎不失误' },
    ],
  },

  onLoad(q) {
    const lv = LEVELS[this.data.level];
    this.setData({
      levelDesc: `${lv.rows}×${lv.cols} · ${lv.mines}雷 · ${lv.timeLimit}秒`,
      levelName: LEVEL_META.find((x) => x.key === this.data.level).name,
    });
    // 从分享卡片进来，自动填充房间号
    if (q && q.roomCode) {
      this.setData({ showJoin: true, joinCode: String(q.roomCode).slice(0, 6) });
    }
    if (q && q.autoMatch === '1') {
      this.autoMatch = q.level || 'easy';
    }
  },

  onShow() {
    const app = getApp();
    const boot = () => this.refresh();
    if (app.globalData.user) {
      boot();
    } else if (app.ready) {
      app.ready.then(boot);
    } else {
      boot();
    }
    // 从结算页「再来一局」跳回时自动开匹配
    if (this.autoMatch && !this.data.matching) {
      const lv = this.autoMatch;
      this.autoMatch = null;
      this.setData({ level: lv }, () => {
        setTimeout(() => this.onQuickMatch(), 400);
      });
    }
  },

  onHide() {
    // 页面隐藏时若在匹配中，保留轮询（用户可能只是切后台）
  },

  onUnload() {
    this.clearMatchTimer();
  },

  async refresh() {
    const app = getApp();
    const user = app.globalData.user;
    // 老缓存可能没带 avatar，这里补一次
    if (user && !user.avatar) user.avatar = avatarOf(user.avatarUrl, user.openid || user.nickName);
    this.setData({
      user,
      rankName: user ? rankName(user.rating || 1000) : '',
      winRate: user && user.totalGames ? Math.round((user.win / user.totalGames) * 100) : 0,
    });
    this.loadBoard();
    // 若本地有未结束房间，提示恢复
    const last = wx.getStorageSync('lastRoomId');
    if (last && !this.data.matching) this.tryResume(last);
  },

  async tryResume(roomId) {
    try {
      const d = await api.getRoom(roomId);
      const room = d.room;
      if (room && (room.status === 'playing' || room.status === 'ready' || room.status === 'waiting')) {
        wx.showModal({
          title: '继续对局？',
          content: '检测到你有一局未结束的对战',
          confirmText: '继续',
          cancelText: '忽略',
          success: (r) => {
            if (r.confirm) {
              wx.navigateTo({
                url: room.status === 'playing'
                  ? `/pages/game/game?roomId=${roomId}`
                  : `/pages/room/room?roomId=${roomId}`,
              });
            } else {
              wx.removeStorageSync('lastRoomId');
            }
          },
        });
      } else {
        wx.removeStorageSync('lastRoomId');
      }
    } catch (e) {
      wx.removeStorageSync('lastRoomId');
    }
  },

  async loadBoard() {
    try {
      const d = await api.leaderboard('rating', 20);
      const list = (d.list || []).map((it) => ({
        ...it,
        avatar: avatarOf(it.avatarUrl, it.openid || it.nickName),
      }));
      this.setData({ board: list, me: d.me });
    } catch (e) { /* 静默 */ }
  },

  onLevelChange(e) {
    const key = e.currentTarget.dataset.key;
    const lv = LEVELS[key];
    if (!lv) return;
    this.setData({
      level: key,
      levelDesc: `${lv.rows}×${lv.cols} · ${lv.mines}雷 · ${lv.timeLimit}秒`,
      levelName: LEVEL_META.find((x) => x.key === key).name,
    });
  },

  async onCreateRoom() {
    const app = getApp();
    if (!app.globalData.user) {
      await app.ready;
    }
    const u = app.globalData.user;
    if (!u) return wx.showToast({ title: '登录失败，请重试', icon: 'none' });
    try {
      const d = await api.createRoom(this.data.level, { nickName: u.nickName, avatarUrl: u.avatarUrl });
      wx.setStorageSync('lastRoomId', d.roomId);
      wx.navigateTo({ url: `/pages/room/room?roomId=${d.roomId}&host=1` });
    } catch (e) { /* 已提示 */ }
  },

  onJoinRoom() {
    this.setData({ showJoin: true, joinCode: '' });
  },

  closeJoin() {
    this.setData({ showJoin: false });
  },

  onCodeInput(e) {
    this.setData({ joinCode: e.detail.value.replace(/\D/g, '').slice(0, 6) });
  },

  async confirmJoin() {
    const code = this.data.joinCode;
    if (code.length !== 6) return wx.showToast({ title: '请输入 6 位房间号', icon: 'none' });
    const app = getApp();
    await app.ready;
    const u = app.globalData.user;
    try {
      const d = await api.joinRoom(code, { nickName: u.nickName, avatarUrl: u.avatarUrl });
      this.setData({ showJoin: false });
      wx.setStorageSync('lastRoomId', d.room._id);
      wx.navigateTo({ url: `/pages/room/room?roomId=${d.room._id}` });
    } catch (e) { /* 已提示 */ }
  },

  /** ---------- 快速匹配 ---------- */
  async onQuickMatch() {
    const app = getApp();
    await app.ready;
    const u = app.globalData.user;
    if (!u) return wx.showToast({ title: '登录失败，请重试', icon: 'none' });

    this.setData({
      matching: true,
      matchSeconds: 0,
      levelName: LEVEL_META.find((x) => x.key === this.data.level).name,
    });
    this.matchStart = Date.now();
    this.tickMatch();
    this.pollMatch();
  },

  tickMatch() {
    this.matchTimer = setInterval(() => {
      this.setData({ matchSeconds: Math.floor((Date.now() - this.matchStart) / 1000) });
    }, 1000);
  },

  async pollMatch() {
    const app = getApp();
    const u = app.globalData.user;
    try {
      const d = await api.quickMatch(this.data.level, { nickName: u.nickName, avatarUrl: u.avatarUrl });
      if (!this.data.matching) return;   // 用户已取消
      if (d.status === 'matched' && d.roomId) {
        this.clearMatchTimer();
        this.setData({ matching: false });
        wx.setStorageSync('lastRoomId', d.roomId);
        wx.vibrateShort({ type: 'medium' });
        wx.navigateTo({ url: `/pages/game/game?roomId=${d.roomId}` });
        return;
      }
      // 继续轮询
      this.matchPollTimer = setTimeout(() => this.pollMatch(), 1500);
    } catch (e) {
      if (!this.data.matching) return;
      this.matchPollTimer = setTimeout(() => this.pollMatch(), 2500);
    }
  },

  async cancelMatch() {
    this.clearMatchTimer();
    this.setData({ matching: false });
    const app = getApp();
    const u = app.globalData.user;
    api.quickMatch(this.data.level, u ? { nickName: u.nickName } : {}, true).catch(() => {});
  },

  clearMatchTimer() {
    if (this.matchTimer) { clearInterval(this.matchTimer); this.matchTimer = null; }
    if (this.matchPollTimer) { clearTimeout(this.matchPollTimer); this.matchPollTimer = null; }
  },

  goProfile() {
    wx.navigateTo({ url: '/pages/profile/profile' });
  },

  /* ---------------- 单机模式 ---------------- */
  onSolo() {
    this.setData({ showSolo: true });
  },

  closeSolo() {
    this.setData({ showSolo: false });
  },

  onSoloMode(e) {
    this.setData({ soloMode: e.currentTarget.dataset.key });
  },

  onAiLevel(e) {
    this.setData({ aiLevel: e.currentTarget.dataset.key });
  },

  startSolo() {
    const { soloMode, level, aiLevel } = this.data;
    this.setData({ showSolo: false });
    wx.navigateTo({
      url: `/pages/solo/solo?mode=${soloMode}&level=${level}&ai=${aiLevel}`,
    });
  },

  noop() {},

  onShareAppMessage() {
    return {
      title: '扫雷对决 —— 和朋友实时对战谁先踩雷',
      path: '/pages/home/home',
      imageUrl: '/images/brand/share-card.png',
    };
  },

  onShareTimeline() {
    return {
      title: '扫雷对决 —— 双人共享雷区，谁先踩雷谁输',
      imageUrl: '/images/brand/share-card.png',
    };
  },
});
