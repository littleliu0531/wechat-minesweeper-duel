/**
 * cloud.js —— 云函数调用统一封装
 * 统一处理：重试、错误提示、loading
 */
const app = () => getApp();

function call(name, data = {}, opts = {}) {
  const { loading = false, loadingText = '加载中', retry = 1 } = opts;
  if (loading) wx.showLoading({ title: loadingText, mask: true });

  const invoke = (left) => wx.cloud.callFunction({ name, data }).then((res) => {
    const r = res.result || {};
    if (r.code === 0) return r.data;
    const err = new Error(r.msg || '操作失败');
    err.code = r.code;
    throw err;
  }).catch((e) => {
    if (left > 0) return invoke(left - 1);
    throw e;
  });

  return invoke(retry).then((d) => {
    if (loading) wx.hideLoading();
    return d;
  }).catch((e) => {
    if (loading) wx.hideLoading();
    if (opts.silent !== true) {
      wx.showToast({ title: e.message || '网络异常', icon: 'none', duration: 2000 });
    }
    throw e;
  });
}

module.exports = {
  call,
  login: (profile) => call('login', { profile }),
  createRoom: (level, profile) => call('createRoom', { level, profile }, { loading: true, loadingText: '创建中' }),
  joinRoom: (roomCode, profile) => call('joinRoom', { roomCode, profile }, { loading: true, loadingText: '加入中' }),
  ready: (roomId) => call('ready', { roomId }, { silent: true }),
  reveal: (roomId, index, elapsed) => call('reveal', { roomId, index, elapsed }, { silent: true }),
  flag: (roomId, index) => call('flag', { roomId, index }, { silent: true }),
  getRoom: (roomId) => call('getRoom', { roomId }, { silent: true }),
  heartbeat: (roomId) => call('heartbeat', { roomId }, { silent: true }),
  leaveRoom: (roomId) => call('leaveRoom', { roomId }, { silent: true }),
  settle: (roomId, reason) => call('settle', { roomId, reason }, { silent: true }),
  leaderboard: (type = 'rating', size = 20) => call('leaderboard', { type, size }),
  quickMatch: (level, profile, cancel) => call('quickMatch', { level, profile, cancel }, { silent: true }),
};
