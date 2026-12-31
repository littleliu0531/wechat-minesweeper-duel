/**
 * 云函数公共工具（每个函数目录内各放一份，云函数独立部署）
 */
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;
const $ = db.command.aggregate;

const COLL = {
  USERS: 'users',
  ROOMS: 'rooms',
  GAMES: 'games',
  MATCHES: 'matches',
};

/** 统一返回体 */
function ok(data = {}) {
  return { code: 0, msg: 'ok', data, ts: Date.now() };
}
function fail(msg, code = -1) {
  return { code, msg, ts: Date.now() };
}

/** 根据 context 取 openid（云函数内唯一可靠的身份来源） */
function getOpenId() {
  const ctx = cloud.getWXContext();
  return ctx.OPENID;
}

/** 房间号：6 位数字，避免 0 开头 */
function genRoomCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

/** 昵称兜底 */
function safeNickName(nickName) {
  const n = String(nickName || '').trim();
  if (!n) return '神秘玩家';
  return n.slice(0, 12);
}

/** 确保用户记录存在，返回用户文档 */
async function ensureUser(openid, profile = {}) {
  const res = await db.collection(COLL.USERS).where({ _openid: openid }).limit(1).get();
  if (res.data.length) {
    const user = res.data[0];
    // 资料有变化才更新，减少写操作
    const patch = {};
    if (profile.nickName && profile.nickName !== user.nickName) patch.nickName = safeNickName(profile.nickName);
    if (profile.avatarUrl && profile.avatarUrl !== user.avatarUrl) patch.avatarUrl = profile.avatarUrl;
    if (Object.keys(patch).length) {
      await db.collection(COLL.USERS).doc(user._id).update({ data: { ...patch, updatedAt: Date.now() } });
      Object.assign(user, patch);
    }
    return user;
  }
  const doc = {
    _openid: openid,
    nickName: safeNickName(profile.nickName),
    avatarUrl: profile.avatarUrl || '',
    rating: 1000,          // 排位分
    win: 0,
    lose: 0,
    draw: 0,
    totalGames: 0,
    maxCombo: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  const add = await db.collection(COLL.USERS).add({ data: doc });
  return { ...doc, _id: add._id };
}

/**
 * 把房间文档裁剪成客户端可消费的视图：
 * - 不泄露未翻开的雷
 * - 只返回自己那半边的数字盘
 */
function sanitizeRoom(room, openid) {
  const isA = room.players.A && room.players.A.openid === openid;
  const isB = room.players.B && room.players.B.openid === openid;
  const me = isA ? 'A' : isB ? 'B' : null;

  const view = {
    _id: room._id,
    roomCode: room.roomCode,
    level: room.level,
    rows: room.rows,
    cols: room.cols,
    mineCount: room.mineCount,
    timeLimit: room.timeLimit,
    status: room.status,
    me,
    seedAt: room.createdAt,
    startAt: room.startAt || 0,
    endAt: room.endAt || 0,
    players: {
      A: room.players.A ? {
        nickName: room.players.A.nickName,
        avatarUrl: room.players.A.avatarUrl,
        rating: room.players.A.rating,
        ready: !!room.players.A.ready,
        score: room.players.A.score || 0,
        revealedCount: room.players.A.revealedCount || 0,
        elapsed: room.players.A.elapsed || 0,
        bombed: !!room.players.A.bombed,
        finished: !!room.players.A.finished,
        online: !!room.players.A.online,
      } : null,
      B: room.players.B ? {
        nickName: room.players.B.nickName,
        avatarUrl: room.players.B.avatarUrl,
        rating: room.players.B.rating,
        ready: !!room.players.B.ready,
        score: room.players.B.score || 0,
        revealedCount: room.players.B.revealedCount || 0,
        elapsed: room.players.B.elapsed || 0,
        bombed: !!room.players.B.bombed,
        finished: !!room.players.B.finished,
        online: !!room.players.B.online,
      } : null,
    },
    // 共享进度：只暴露已翻开格子的数值，未翻开的用 -2 表示「未知」
    revealed: room.revealed || [],
    mineMark: room.mineMark || [],
    numbersMasked: (room.numbers || []).map((n, i) => (room.revealed && room.revealed[i]) ? n : -2),
    winner: room.winner || null,
    result: room.result || null,
  };
  return view;
}

module.exports = {
  cloud, db, _, $, COLL,
  ok, fail, getOpenId, genRoomCode, safeNickName, ensureUser, sanitizeRoom,
};
