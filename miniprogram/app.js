// app.js
const { avatarOf } = require('./utils/format');

App({
  globalData: {
    openid: '',
    user: null,
    env: 'YOUR_ENV_ID',      // ← 替换为你的云开发环境 ID
    lastRoom: null,
  },

  onLaunch() {
    if (!wx.cloud) {
      wx.showModal({
        title: '基础库版本过低',
        content: '请使用 2.2.3 及以上的基础库以使用云能力',
        showCancel: false,
      });
      return;
    }
    wx.cloud.init({
      env: this.globalData.env,
      traceUser: true,
    });
    this.ready = this.doLogin();
  },

  /** 静默登录，全 App 共用一次 */
  doLogin() {
    return new Promise((resolve) => {
      wx.cloud.callFunction({
        name: 'login',
        data: { profile: this.globalData.user ? {
          nickName: this.globalData.user.nickName,
          avatarUrl: this.globalData.user.avatarUrl,
        } : {} },
      }).then((res) => {
        const r = res.result || {};
        if (r.code === 0) {
          this.globalData.openid = r.data.openid;
          this.setUser(r.data.user);
          resolve(r.data.user);
        } else {
          resolve(null);
        }
      }).catch(() => resolve(null));
    });
  },

  /**
   * 更新本地缓存的用户资料（头像昵称）
   * 同时派生出 avatar —— 自定义头像优先，否则按 openid 稳定散列到 8 套预设之一。
   * 页面直接绑 user.avatar 即可，不用每个页面各写一遍兜底逻辑。
   */
  setUser(user) {
    this.globalData.user = user;
    if (user) {
      user.avatar = avatarOf(user.avatarUrl, user.openid || user.nickName);
      wx.setStorageSync('cached_profile', {
        nickName: user.nickName,
        avatarUrl: user.avatarUrl,
      });
    }
  },
});
