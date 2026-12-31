/**
 * quickMatch —— 快速匹配（匹配池排队 + 撮合）
 * 入参: { level, profile, cancel?: boolean }
 * 出参: { status: 'matched'|'waiting'|'canceled', room? }
 *
 * 实现思路（云开发无长连接，用「队列文档 + 定时/轮询撮合」）：
 *  1. 先查队列里是否有同难度、未被占用、等待中的对手
 *  2. 有 -> 原子占用对手 -> 建房间 -> 双方置为 matched
 *  3. 无 -> 自己入队等下一轮（客户端继续轮询本函数）
 *
 * 队列集合 matchQueue: { _openid, level, status: 'waiting'|'matched'|'canceled', roomId, ts }
 */
const { db, COLL, ok, fail, getOpenId, ensureUser, sanitizeRoom } = require('./lib/common');
const { LEVELS } = require('./lib/minesweeper');

const MATCH_TIMEOUT = 90 * 1000;   // 排队超时

exports.main = async (event = {}) => {
  const openid = getOpenId();
  if (!openid) return fail('未登录', 401);

  const levelKey = LEVELS[event.level] ? event.level : 'easy';
  const level = LEVELS[levelKey];
  const now = Date.now();
  const queue = db.collection('matchQueue');

  try {
    if (event.cancel) {
      await queue.where({ _openid: openid, status: db.command.in(['waiting', 'matched']) })
        .update({ data: { status: 'canceled', updatedAt: now } }).catch(() => {});
      return ok({ status: 'canceled' });
    }

    // 0. 自己是否已经被撮合
    const mine = await queue.where({ _openid: openid, level: levelKey, status: 'matched' })
      .orderBy('updatedAt', 'desc').limit(1).get();
    if (mine.data.length && mine.data[0].roomId) {
      const r = await db.collection(COLL.ROOMS).doc(mine.data[0].roomId).get().catch(() => null);
      if (r && r.data) {
        return ok({ status: 'matched', room: sanitizeRoom(r.data, openid), roomId: r.data._id });
      }
    }

    const user = await ensureUser(openid, event.profile || {});

    // 1. 找对手
    const cands = await queue
      .where({
        level: levelKey,
        status: 'waiting',
        _openid: db.command.neq(openid),
        updatedAt: db.command.gt(now - MATCH_TIMEOUT),
      })
      .orderBy('createdAt', 'asc').limit(5).get();

    for (const cand of cands.data) {
      // 原子占用：只有当它仍为 waiting 时才能改写成功
      const lock = await queue.where({ _id: cand._id, status: 'waiting' })
        .update({ data: { status: 'locked', updatedAt: now } });
      if (lock.stats.updated === 0) continue;  // 被别人抢走

      // 建房间，候选人为 A（房主），我为 B
      const roomCode = String(Math.floor(100000 + Math.random() * 900000));
      const candUserRes = await db.collection(COLL.USERS).where({ _openid: cand._openid }).limit(1).get();
      const candUser = candUserRes.data[0] || { nickName: '神秘玩家', rating: 1000, avatarUrl: '' };

      const doc = {
        _openid: cand._openid,
        roomCode,
        hostSide: 'A',
        level: levelKey,
        rows: level.rows,
        cols: level.cols,
        mineCount: level.mines,
        timeLimit: level.timeLimit,
        status: 'ready',
        matchType: 'quick',
        players: {
          A: {
            openid: cand._openid, nickName: candUser.nickName, avatarUrl: candUser.avatarUrl || '',
            rating: candUser.rating || 1000, ready: true, score: 0, revealedCount: 0,
            elapsed: 0, bombed: false, finished: false, online: true,
          },
          B: {
            openid, nickName: user.nickName, avatarUrl: user.avatarUrl || '',
            rating: user.rating || 1000, ready: true, score: 0, revealedCount: 0,
            elapsed: 0, bombed: false, finished: false, online: true,
          },
        },
        mines: [], numbers: [], revealed: [], mineMark: [],
        startAt: 0, endAt: 0, winner: null,
        createdAt: now, updatedAt: now,
        heartbeatA: now, heartbeatB: now,
      };
      const add = await db.collection(COLL.ROOMS).add({ data: doc });
      doc._id = add._id;

      await queue.doc(cand._id).update({ data: { status: 'matched', roomId: add._id, updatedAt: now } });

      // 自己也入队记录（标记 matched），便于下次直接命中
      const mineWaiting = await queue.where({ _openid: openid, level: levelKey, status: 'waiting' }).get();
      for (const m of mineWaiting.data) {
        await queue.doc(m._id).update({ data: { status: 'matched', roomId: add._id, updatedAt: now } });
      }
      if (!mineWaiting.data.length) {
        await queue.add({
          data: { _openid: openid, level: levelKey, status: 'matched', roomId: add._id, createdAt: now, updatedAt: now },
        });
      }

      return ok({ status: 'matched', room: sanitizeRoom(doc, openid), roomId: add._id });
    }

    // 2. 没匹配到 -> 入队（同一个人同难度保留一条 waiting 记录）
    const exist = await queue.where({ _openid: openid, level: levelKey, status: 'waiting' }).get();
    if (exist.data.length) {
      await queue.doc(exist.data[0]._id).update({ data: { updatedAt: now } });
    } else {
      // 清掉历史记录防止堆积
      await queue.where({ _openid: openid, status: db.command.in(['canceled', 'matched']) })
        .remove().catch(() => {});
      await queue.add({
        data: { _openid: openid, level: levelKey, status: 'waiting', createdAt: now, updatedAt: now },
      });
    }

    return ok({ status: 'waiting', waitedMs: 0 });
  } catch (e) {
    return fail('匹配失败: ' + (e.message || e), 500);
  }
};
