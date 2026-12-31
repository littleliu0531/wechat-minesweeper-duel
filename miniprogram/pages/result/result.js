const api = require('../../utils/cloud');
const { ms2clock, avatarOf } = require('../../utils/format');
const audio = require('../../utils/audio');

Page({
  data: {
    roomId: '',
    result: {},
    mySide: 'A',
    otherSide: 'B',
    mine: {},
    other: {},
    isWin: false,
    isDraw: false,
    delta: 0,
    myRating: 0,
    durationText: '00:00',
    defaultAvatar: '/images/heads/head-01.png',
    level: 'easy',
  },

  onLoad(q) {
    this.setData({ roomId: q.roomId || '', level: q.level || 'easy' });
    this.load();
  },

  async load() {
    try {
      const d = await api.getRoom(this.data.roomId);
      const room = d.room;
      if (!room) return this.fail();

      // 若尚未结算（例如对手先退出但未写 result），主动触发一次
      let result = room.result;
      if (!result && room.status !== 'finished') {
        try {
          const s = await api.settle(this.data.roomId);
          result = s.result;
        } catch (e) { /* ignore */ }
      }
      if (!result) {
        // 兜底：再取一次
        const d2 = await api.getRoom(this.data.roomId);
        result = d2.room && d2.room.result;
      }
      if (!result) return this.fail();

      const mySide = room.me || 'A';
      const otherSide = mySide === 'A' ? 'B' : 'A';
      const mine = result[mySide] || {};
      const other = result[otherSide] || {};
      const isDraw = result.winner === 'draw';
      const isWin = result.winner === mySide;

      // 头像兜底（结算记录里可能没有 avatarUrl，从房间玩家信息补）
      const rp = room.players || {};
      mine.avatar = avatarOf(
        mine.avatarUrl || (rp[mySide] && rp[mySide].avatarUrl),
        mine.openid || (rp[mySide] && rp[mySide].openid) || mine.nickName
      );
      other.avatar = avatarOf(
        other.avatarUrl || (rp[otherSide] && rp[otherSide].avatarUrl),
        other.openid || (rp[otherSide] && rp[otherSide].openid) || other.nickName
      );

      this.setData({
        result,
        mySide,
        otherSide,
        mine,
        other,
        isWin,
        isDraw,
        delta: mine.ratingDelta || 0,
        myRating: mine.newRating || mine.rating || 0,
        durationText: ms2clock(result.duration || 0),
        level: room.level,
      });

      if (isWin) {
        audio.play('win');
        wx.vibrateShort({ type: 'medium' });
      } else if (!isDraw) {
        audio.play('boom');
      }
    } catch (e) {
      this.fail();
    }
  },

  fail() {
    wx.showToast({ title: '对局记录不存在', icon: 'none' });
    setTimeout(() => wx.reLaunch({ url: '/pages/home/home' }), 1000);
  },

  onUnload() {
    audio.dispose();
  },

  onRematch() {
    // 回到大厅并自动进入匹配，避免再点一次
    wx.reLaunch({ url: `/pages/home/home?autoMatch=1&level=${this.data.level}` });
  },

  onHome() {
    wx.reLaunch({ url: '/pages/home/home' });
  },

  onShareAppMessage() {
    return {
      title: this.data.isWin ? '我刚刚在扫雷对决里赢了一局，来试试？' : '扫雷对决 —— 双人在线对战',
      path: '/pages/home/home',
      imageUrl: '/images/brand/share-card.png',
    };
  },
});
