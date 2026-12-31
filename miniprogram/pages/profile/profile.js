const api = require('../../utils/cloud');
const { rankName, HEADS, defaultHead, avatarOf } = require('../../utils/format');

Page({
  data: {
    user: null,
    nickName: '',
    avatarUrl: '',
    defaultAvatar: '/images/heads/head-01.png',
    heads: HEADS,
    activeHead: '',
    showHeads: false,
    winRate: 0,
    rankName: '',
    dirty: false,
  },

  onLoad() {
    const app = getApp();
    const u = app.globalData.user || {};
    const cached = wx.getStorageSync('cached_profile') || {};
    const seed = u.openid || u._openid || u.nickName || cached.nickName || '';
    const avatarUrl = u.avatarUrl || cached.avatarUrl || '';
    this.setData({
      user: u,
      nickName: u.nickName || cached.nickName || '',
      avatarUrl,
      // 未设置头像时，高亮命中的那张，让用户知道自己"当前是哪只"
      activeHead: avatarUrl ? '' : defaultHead(seed),
      rankName: rankName(u.rating || 1000),
      winRate: u.totalGames ? Math.round(((u.win || 0) / u.totalGames) * 100) : 0,
    });
  },

  /** 展开 / 收起默认头像面板 */
  onToggleHeads() {
    this.setData({ showHeads: !this.data.showHeads });
  },

  /** 选中一张预设头像 */
  onPickHead(e) {
    const head = e.currentTarget.dataset.head;
    this.setData({ avatarUrl: head, activeHead: head, dirty: true, showHeads: false });
  },

  onChooseAvatar(e) {
    const url = e.detail.avatarUrl;
    // 云开发场景需先上传到云存储，否则本机临时路径无法跨端展示
    this.setData({ avatarUrl: url, dirty: true });
    wx.showLoading({ title: '上传中', mask: true });
    wx.cloud.uploadFile({
      cloudPath: `avatars/${Date.now()}-${Math.floor(Math.random() * 1e6)}.png`,
      filePath: url,
    }).then((res) => {
      wx.hideLoading();
      this.setData({ avatarUrl: res.fileID, activeHead: '', dirty: true });
    }).catch(() => {
      wx.hideLoading();
      wx.showToast({ title: '头像上传失败，将使用本地临时图', icon: 'none' });
    });
  },

  onNickInput(e) {
    this.setData({ nickName: e.detail.value, dirty: true });
  },

  onNickBlur(e) {
    this.setData({ nickName: e.detail.value, dirty: true });
  },

  async onSave() {
    const nickName = (this.data.nickName || '').trim();
    if (!nickName) return wx.showToast({ title: '请输入昵称', icon: 'none' });
    try {
      const d = await api.login({ nickName, avatarUrl: this.data.avatarUrl });
      getApp().setUser(d.user);
      this.setData({
        user: d.user,
        nickName: d.user.nickName,
        avatarUrl: d.user.avatarUrl,
        activeHead: d.user.avatarUrl ? '' : defaultHead(d.user.openid || d.user.nickName),
        dirty: false,
        rankName: rankName(d.user.rating || 1000),
      });
      wx.showToast({ title: '已保存', icon: 'success' });
      setTimeout(() => wx.navigateBack(), 600);
    } catch (e) { /* 已提示 */ }
  },
});
