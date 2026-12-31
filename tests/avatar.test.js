/**
 * avatar.test.js —— 默认头像分配单元测试
 *   node tests/avatar.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { HEADS, defaultHead, avatarOf, hashPick } = require('../miniprogram/utils/format');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✓ ' + name); }
  catch (e) { fail++; console.log('  ✗ ' + name + '\n    ' + e.message); }
}

const MP = path.join(__dirname, '..', 'miniprogram');

console.log('\n[1] 头像资源完整性');
t('恰好 8 套默认头像', () => {
  assert.strictEqual(HEADS.length, 8, `实际 ${HEADS.length}`);
});

t('8 套头像互不重复', () => {
  assert.strictEqual(new Set(HEADS).size, 8, '存在重复路径');
});

t('每套头像的文件都真实存在', () => {
  for (const h of HEADS) {
    const p = path.join(MP, h.replace(/^\//, ''));
    assert.ok(fs.existsSync(p), `缺文件: ${h}`);
    assert.ok(fs.statSync(p).size > 1000, `文件异常小: ${h}`);
  }
});

console.log('\n[2] 散列稳定性');
t('同一 seed 每次得到同一张', () => {
  for (const seed of ['oABC123', '张三', 'user_9f2c', '']) {
    const a = defaultHead(seed);
    for (let k = 0; k < 50; k++) assert.strictEqual(defaultHead(seed), a);
  }
});

t('不同 seed 能分散到多张（不是全挤一张）', () => {
  const hit = new Set();
  // 模拟 200 个 openid
  for (let i = 0; i < 200; i++) hit.add(defaultHead('oUser_' + i + '_wx'));
  assert.strictEqual(hit.size, 8, `只命中 ${hit.size} 张，分布太集中`);
});

t('hashPick 结果落在 [0, len) 内', () => {
  for (const s of ['', 'a', '中文昵称', 'o' + 'x'.repeat(40)]) {
    for (const len of [1, 3, 8]) {
      const v = hashPick(s, len);
      assert.ok(v >= 0 && v < len, `${s} -> ${v} 越界 (len=${len})`);
    }
  }
});

t('空 seed 不抛错，返回第一张', () => {
  assert.strictEqual(hashPick('', 8), 0);
  assert.strictEqual(defaultHead(''), HEADS[0]);
});

console.log('\n[3] 兜底优先级');
t('有自定义头像时优先用自定义（不覆盖）', () => {
  const custom = 'cloud://prod-xxx/avatars/a.png';
  assert.strictEqual(avatarOf(custom, 'oABC'), custom);
});

t('没有自定义头像时退回默认头像', () => {
  const v = avatarOf('', 'oABC123');
  assert.ok(HEADS.includes(v), `返回值不在预设集合内: ${v}`);
  assert.strictEqual(avatarOf(null, 'oABC123'), defaultHead('oABC123'));
  assert.strictEqual(avatarOf(undefined, 'oABC123'), defaultHead('oABC123'));
});

t('路径可直接被 image 组件引用（以 / 开头）', () => {
  for (const h of HEADS) assert.ok(h.startsWith('/images/heads/'), h);
});

console.log('\n[4] 旧资源已清理');
t('废弃的 avatar-default.png 不再被引用', () => {
  const pagesDir = path.join(MP, 'pages');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  const files = [...walk(pagesDir), path.join(MP, 'app.js'), path.join(MP, 'app.json')];
  for (const f of files) {
    if (!/\.(js|wxml|json)$/.test(f)) continue;
    const s = fs.readFileSync(f, 'utf8');
    assert.ok(!s.includes('avatar-default'), `${path.relative(MP, f)} 仍引用 avatar-default`);
  }
});

console.log(`\n结果: ${pass} 通过, ${fail} 失败\n`);
process.exit(fail ? 1 : 0);
