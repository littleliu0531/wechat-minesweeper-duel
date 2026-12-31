const api = require('../../utils/cloud');
const { LEVELS } = require('../../utils/minesweeper');
const { avatarOf } = require('../../utils/format');

const POLL_INTERVAL = 1000;

Page({
  data: {
    room: null,
    roomId: '',
    defaultAvatar: '/images/heads/head-01.png',
    myReady: false,
    levelLabel: '',
  },

  onLoad(q) {
    this.setData({ roomId: q.roomId || '' });
    if (!q.roomId) {
      wx.showToast({ title: '参数缺失', icon: 'none' });
      return setTimeout(() => wx.navigateBack(), 800);
    }
    this.poll();
    this.startPolling();
  },

  onShow() {
    if (this.data.roomId && !this.poller) this.startPolling();
  },

  onHide() {
    this.stopPolling();
  },

  onUnload() {
    this.stopPolling();
  },

  startPolling() {
    this.stopPolling();
    this.poller = setInterval(() => this.poll(), POLL_INTERVAL);
  },

  stopPolling() {
    if (this.poller) { clearInterval(this.poller); this.poller = null; }
  },

  async poll() {
    if (this.polling) return;
    this.polling = true;
    try {
      const d = await api.getRoom(this.data.roomId);
      const room = d.room;
      if (!room) return;
      const me = room.me;
      const myReady = me && room.players[me] ? !!room.players[me].ready : false;
      const lv = LEVELS[room.level];

      // 为每位玩家解析最终展示头像（自定义优先，否则按 openid 散列到 8 套预设）
      ['A', 'B'].forEach((s) => {
        const p = room.players && room.players[s];
        if (p) p.avatar = avatarOf(p.avatarUrl, p.openid || p.nickName);
      });

      this.setData({
        room,
        myReady,
        levelLabel: lv ? lv.label : '',
      });

      if (room.status === 'playing') {
        this.stopPolling();
        wx.redirectTo({ url: `/pages/game/game?roomId=${this.data.roomId}` });
      } else if (room.status === 'finished') {
        this.stopPolling();
        wx.redirectTo({ url: `/pages/result/result?roomId=${this.data.roomId}` });
      } else if (room.status === 'closed') {
        this.stopPolling();
        wx.removeStorageSync('lastRoomId');
        wx.showToast({ title: '房间已关闭', icon: 'none' });
        setTimeout(() => wx.navigateBack(), 900);
      }
    } catch (e) {
      // 房间被清理等场景
    } finally {
      this.polling = false;
    }
  },

  async onReady() {
    const room = this.data.room;
    if (room && !room.players.B) {
      wx.showToast({ title: '等对手进入房间后再准备', icon: 'none' });
      return;
    }
    try {
      wx.vibrateShort({ type: 'light' });
      await api.ready(this.data.roomId);
      this.setData({ myReady: true });
      this.poll();
    } catch (e) {
      wx.showToast({ title: e.message || '准备失败', icon: 'none' });
    }
  },

  copyCode() {
    wx.setClipboardData({
      data: this.data.room.roomCode,
      success: () => wx.showToast({ title: '房间号已复制', icon: 'none' }),
    });
  },

  async onLeave() {
    const r = await new Promise((res) => {
      wx.showModal({
        title: '离开房间',
        content: '确定要离开吗？',
        success: (x) => res(x.confirm),
      });
    });
    if (!r) return;
    this.stopPolling();
    await api.leaveRoom(this.data.roomId).catch(() => {});
    wx.removeStorageSync('lastRoomId');
    wx.navigateBack();
  },

  onShareAppMessage() {
    const code = this.data.room ? this.data.room.roomCode : '';
    return {
      title: `来和我打一局扫雷对决！房间号 ${code}`,
      path: `/pages/home/home?roomCode=${code}`,
      imageUrl: '/images/brand/share-card.png',
    };
  },
});
