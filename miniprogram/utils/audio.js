/**
 * audio.js —— 音效播放（可开关，默认开启）
 *
 * 设计要点：
 * 1. 复用 InnerAudioContext 实例池，避免每次点击都新建对象（微信有 10 个上限）
 * 2. 播放失败静默忽略 —— 音效不是核心功能，不能因它阻断交互
 * 3. 首次播放需用户手势触发，所以 tap 音在第一次点击时才真正生效
 * 4. 开关持久化到本地存储
 */
const KEY = 'sound_enabled';
const FILES = {
  tap: '/audio/tap.mp3',
  flag: '/audio/flag.mp3',
  boom: '/audio/boom.mp3',
  win: '/audio/win.mp3',
};

const pool = {};

function enabled() {
  const v = wx.getStorageSync(KEY);
  return v === '' ? true : !!v;
}

function setEnabled(on) {
  wx.setStorageSync(KEY, !!on);
}

function getCtx(name) {
  if (pool[name]) return pool[name];
  const ctx = wx.createInnerAudioContext({ useWebAudioImplement: false });
  ctx.src = FILES[name];
  ctx.volume = name === 'boom' ? 0.7 : 0.55;
  ctx.onError(() => { /* 静默 */ });
  pool[name] = ctx;
  return ctx;
}

/**
 * @param {'tap'|'flag'|'boom'|'win'} name
 */
function play(name) {
  if (!enabled() || !FILES[name]) return;
  try {
    const ctx = getCtx(name);
    ctx.stop();
    ctx.seek(0);
    ctx.play();
  } catch (e) { /* 忽略 */ }
}

/** 页面卸载时释放，避免内存泄漏 */
function dispose() {
  Object.keys(pool).forEach((k) => {
    try { pool[k].destroy(); } catch (e) { /* ignore */ }
    delete pool[k];
  });
}

module.exports = { play, enabled, setEnabled, dispose };
