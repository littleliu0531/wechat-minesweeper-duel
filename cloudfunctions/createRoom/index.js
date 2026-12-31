/**
 * createRoom —— 创建对战房间
 * 入参: { level: 'easy'|'normal'|'hard', profile: { nickName, avatarUrl } }
 * 出参: { room }
 */
const { db, COLL, ok, fail, getOpenId, genRoomCode, ensureUser, sanitizeRoom } = require('./lib/common');
const { LEVELS } = require('./lib/minesweeper');

exports.main = async (event = {}) => {
  const openid = getOpenId();
  if (!openid) return fail('未登录', 401);

  const levelKey = LEVELS[event.level] ? event.level : 'easy';
  const level = LEVELS[levelKey];

  try {
    const user = await ensureUser(openid, event.profile || {});

    // 同一用户同时只能在一个未结束房间里 —— 先清理旧房间
    const old = await db.collection(COLL.ROOMS)
      .where({ status: db.command.in(['waiting', 'playing']), _openid: openid })
      .limit(5).get();
    for (const r of old.data) {
      await db.collection(COLL.ROOMS).doc(r._id).update({
        data: { status: 'closed', endAt: Date.now() },
      });
    }

    const now = Date.now();
    const roomCode = genRoomCode();
    const doc = {
      _openid: openid,            // 房主，便于按用户查房间
      roomCode,
      hostSide: 'A',
      level: levelKey,
      rows: level.rows,
      cols: level.cols,
      mineCount: level.mines,
      timeLimit: level.timeLimit,
      status: 'waiting',          // waiting -> playing -> finished / closed
      players: {
        A: {
          openid,
          nickName: user.nickName,
          avatarUrl: user.avatarUrl || '',
          rating: user.rating || 1000,
          ready: false,
          score: 0,
          revealedCount: 0,
          elapsed: 0,
          bombed: false,
          finished: false,
          online: true,
        },
        B: null,
      },
      // 开局后才生成，避免提前泄露
      mines: [],
      numbers: [],
      revealed: [],
      mineMark: [],               // 0 无标记 / 1 旗帜
      startAt: 0,
      endAt: 0,
      winner: null,
      version: 0,                 // 乐观锁版本号，reveal 每次写入 +1
      createdAt: now,
      updatedAt: now,
      heartbeatA: now,
      heartbeatB: 0,
    };

    const add = await db.collection(COLL.ROOMS).add({ data: doc });
    doc._id = add._id;
    return ok({ room: sanitizeRoom(doc, openid), roomId: add._id });
  } catch (e) {
    return fail('创建房间失败: ' + (e.message || e), 500);
  }
};
