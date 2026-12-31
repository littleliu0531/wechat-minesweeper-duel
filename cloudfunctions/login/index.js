/**
 * login —— 静默登录 / 拉取或初始化用户资料
 * 入参: { profile?: { nickName, avatarUrl } }
 * 出参: { user }
 */
const { ok, fail, getOpenId, ensureUser } = require('./lib/common');

exports.main = async (event = {}) => {
  const openid = getOpenId();
  if (!openid) return fail('未获取到用户身份，请在真机或开发者工具登录后重试', 401);
  try {
    const user = await ensureUser(openid, event.profile || {});
    return ok({ user, openid });
  } catch (e) {
    return fail('登录失败: ' + (e.message || e), 500);
  }
};
