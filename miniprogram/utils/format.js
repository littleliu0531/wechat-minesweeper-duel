/**
 * format.js —— 展示层工具
 */
function pad2(n) { return n < 10 ? '0' + n : String(n); }

/** 毫秒 -> mm:ss */
function ms2clock(ms) {
  if (!ms || ms < 0) ms = 0;
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${pad2(m)}:${pad2(s)}`;
}

/** 相对时间 */
function timeAgo(ts) {
  const d = Date.now() - ts;
  if (d < 60000) return '刚刚';
  if (d < 3600000) return Math.floor(d / 60000) + ' 分钟前';
  if (d < 86400000) return Math.floor(d / 3600000) + ' 小时前';
  return Math.floor(d / 86400000) + ' 天前';
}

/** 段位名 */
function rankName(rating) {
  if (rating >= 1400) return '扫雷大师';
  if (rating >= 1250) return '拆雷专家';
  if (rating >= 1100) return '熟练工兵';
  if (rating >= 1000) return '见习拆除员';
  return '新兵';
}

/**
 * 默认头像：8 套手绘角色
 * 未设置微信头像的用户，按 openid / 昵称稳定散列到其中一张，
 * 保证同一用户每次进来看到同一个形象（换设备也不变）。
 */
const HEADS = [
  '/images/heads/head-01.png', // 红帽工兵
  '/images/heads/head-02.png', // 护目镜
  '/images/heads/head-03.png', // 猫咪
  '/images/heads/head-04.png', // 机器人
  '/images/heads/head-05.png', // 小熊
  '/images/heads/head-06.png', // 面罩
  '/images/heads/head-07.png', // 兔子
  '/images/heads/head-08.png', // 幽灵
];

/** 字符串稳定散列 -> [0, len) */
function hashPick(str, len) {
  if (!str) return 0;
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) % 100000007;
  }
  return h % len;
}

/** 根据种子（openid 或昵称）取默认头像 */
function defaultHead(seed) {
  return HEADS[hashPick(seed, HEADS.length)];
}

/**
 * 头像兜底：有自定义头像用自定义，否则用默认头像
 * @param {string} avatarUrl 云存储 fileID 或 https 链接
 * @param {string} seed openid / 昵称
 */
function avatarOf(avatarUrl, seed) {
  return avatarUrl || defaultHead(seed);
}

module.exports = { ms2clock, timeAgo, rankName, pad2, HEADS, defaultHead, avatarOf, hashPick };
