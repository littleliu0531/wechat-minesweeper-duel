/**
 * leaderboard —— 排行榜 + 个人战绩
 * 入参: { type: 'rating'|'win', size?: number }
 */
const { db, COLL, ok, fail, getOpenId } = require('./lib/common');

exports.main = async (event = {}) => {
  const openid = getOpenId();
  const size = Math.min(Math.max(Number(event.size) || 20, 1), 50);
  const type = event.type === 'win' ? 'win' : 'rating';

  try {
    const sortField = type === 'win' ? 'win' : 'rating';
    const res = await db.collection(COLL.USERS)
      .where({ totalGames: db.command.gte(1) })
      .orderBy(sortField, 'desc')
      .orderBy('updatedAt', 'asc')
      .limit(size)
      .field({ nickName: true, avatarUrl: true, rating: true, win: true, lose: true, draw: true, totalGames: true })
      .get();

    const list = res.data.map((u, i) => ({
      rank: i + 1,
      nickName: u.nickName,
      avatarUrl: u.avatarUrl,
      rating: u.rating,
      win: u.win || 0,
      lose: u.lose || 0,
      draw: u.draw || 0,
      totalGames: u.totalGames || 0,
      winRate: u.totalGames ? Math.round(((u.win || 0) / u.totalGames) * 100) : 0,
    }));

    let me = null;
    if (openid) {
      const q = await db.collection(COLL.USERS).where({ _openid: openid }).limit(1).get();
      if (q.data.length) {
        const u = q.data[0];
        me = {
          nickName: u.nickName,
          avatarUrl: u.avatarUrl,
          rating: u.rating,
          win: u.win || 0,
          lose: u.lose || 0,
          draw: u.draw || 0,
          totalGames: u.totalGames || 0,
          winRate: u.totalGames ? Math.round(((u.win || 0) / u.totalGames) * 100) : 0,
        };
      }
    }

    return ok({ list, me, type });
  } catch (e) {
    return fail('获取排行榜失败: ' + (e.message || e), 500);
  }
};
