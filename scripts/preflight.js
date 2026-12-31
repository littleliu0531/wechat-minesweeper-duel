#!/usr/bin/env node
/**
 * preflight.js —— 上传前的本地自检，不依赖微信环境
 *
 *   node scripts/preflight.js
 *
 * 退出码 0 = 可以上传；1 = 有必修项没通过。
 * 只读，不会改任何文件。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const MP = path.join(ROOT, 'miniprogram');
const CF = path.join(ROOT, 'cloudfunctions');

const rows = [];
const add = (title, ok, detail = '') => rows.push({ title, ok, detail });

function read(p) {
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
}

/* 1. AppID */
{
  const cfg = JSON.parse(read(path.join(ROOT, 'project.config.json')) || '{}');
  const appid = cfg.appid || '';
  const valid = /^wx[0-9a-f]{16}$/.test(appid);
  add(
    'project.config.json 的 appid',
    valid,
    valid ? appid : `当前「${appid}」，需替换为 wx 开头的 18 位 AppID`
  );
}

/* 2. 云开发环境 ID */
{
  const s = read(path.join(MP, 'app.js'));
  const m = s.match(/env:\s*'([^']*)'/);
  const env = m ? m[1] : '';
  const valid = !!env && env !== 'YOUR_ENV_ID';
  add('app.js 的云开发环境 ID', valid, valid ? env : `当前「${env}」，需替换为真实环境 ID`);
}

/* 3. 页面文件齐全 */
{
  const app = JSON.parse(read(path.join(MP, 'app.json')) || '{}');
  const pages = app.pages || [];
  const missing = [];
  for (const p of pages) {
    for (const ext of ['.js', '.wxml']) {
      if (!fs.existsSync(path.join(MP, p + ext))) missing.push(p + ext);
    }
  }
  add(`app.json 注册的 ${pages.length} 个页面`, missing.length === 0, missing.join('、'));
}

/* 4. 主包体积（上限 2 MB） */
{
  const LIMIT = 2 * 1024 * 1024;
  let total = 0;
  const biggest = [];
  (function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) {
        walk(p);
      } else {
        total += st.size;
        biggest.push({ p: path.relative(MP, p), size: st.size });
      }
    }
  })(MP);
  biggest.sort((a, b) => b.size - a.size);
  const mb = (total / 1024 / 1024).toFixed(2);
  add(
    `主包体积 ${mb} MB / 2 MB`,
    total < LIMIT,
    total < LIMIT
      ? `最大的三个文件：${biggest.slice(0, 3).map((x) => `${x.p} ${(x.size / 1024).toFixed(0)}KB`).join('、')}`
      : '超限，把大图移到云存储或做 PNG 量化'
  );
}

/* 5. 云函数结构 */
{
  const dirs = fs
    .readdirSync(CF)
    .filter((d) => d !== '_shared' && fs.statSync(path.join(CF, d)).isDirectory());
  const bad = [];
  for (const d of dirs) {
    const p = path.join(CF, d);
    if (!fs.existsSync(path.join(p, 'index.js'))) bad.push(`${d}: 缺 index.js`);
    if (!fs.existsSync(path.join(p, 'package.json'))) bad.push(`${d}: 缺 package.json`);
  }
  add(`${dirs.length} 个云函数结构完整`, bad.length === 0, bad.join('；'));
}

/* 6. 云函数 require 的 lib 模块必须齐全，且与 _shared 内容一致
      （少一个文件，云函数会在运行时直接挂掉，调用端只看到 -501000 / 函数执行失败） */
{
  const sharedDir = path.join(CF, '_shared');
  const shared = fs.existsSync(sharedDir) ? fs.readdirSync(sharedDir).filter((f) => f.endsWith('.js')) : [];
  const names = new Set(shared.map((f) => f.replace(/\.js$/, '')));
  const hash = (p) => crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex');
  const missing = [];
  const drift = [];
  let checked = 0;
  for (const d of fs.readdirSync(CF)) {
    if (d === '_shared') continue;
    const entry = path.join(CF, d, 'index.js');
    if (!fs.existsSync(entry)) continue;
    const src = fs.readFileSync(entry, 'utf8');
    const re = /require\(\s*['"]\.\/lib\/([\w.-]+?)(?:\.js)?['"]\s*\)/g;
    const need = new Set();
    let m;
    while ((m = re.exec(src))) need.add(m[1]);
    for (const name of need) {
      checked++;
      if (!names.has(name)) {
        missing.push(`${d} 需要 lib/${name}.js，_shared 里没有`);
        continue;
      }
      const target = path.join(CF, d, 'lib', `${name}.js`);
      if (!fs.existsSync(target)) {
        missing.push(`${d}/lib/${name}.js`);
      } else if (hash(path.join(sharedDir, `${name}.js`)) !== hash(target)) {
        drift.push(`${d}/${name}.js`);
      }
    }
  }
  const ok = missing.length === 0 && drift.length === 0;
  add(
    `云函数 lib 依赖齐全且与 _shared 一致（共校 ${checked} 处引用）`,
    ok,
    ok
      ? ''
      : [
          missing.length ? `缺失：${missing.slice(0, 6).join('、')}${missing.length > 6 ? ' …' : ''}` : '',
          drift.length ? `不一致：${drift.slice(0, 6).join('、')}${drift.length > 6 ? ' …' : ''}` : '',
        ]
          .filter(Boolean)
          .join('；') + ' → 跑 node scripts/sync-shared.js，然后重新上传这些云函数'
  );
}

/* 7. 图片引用完整性 */
{
  const missing = new Set();
  (function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) {
        walk(p);
        continue;
      }
      if (!/\.(wxml|js|wxss|json)$/.test(name)) continue;
      const s = fs.readFileSync(p, 'utf8');
      const re = /['"](\/images\/[^'"\s]+\.(?:png|jpg|svg))['"]/g;
      let m;
      while ((m = re.exec(s))) {
        if (!fs.existsSync(path.join(MP, m[1].slice(1)))) missing.add(`${path.relative(MP, p)} → ${m[1]}`);
      }
    }
  })(MP);
  add('静态图片引用全部存在', missing.size === 0, [...missing].slice(0, 4).join('；'));
}

/* 8. 隐私接口清单（需要在公众平台配置《用户隐私保护指引》） */
{
  const hits = [];
  (function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) {
        walk(p);
        continue;
      }
      if (!/\.(wxml|js)$/.test(name)) continue;
      const s = fs.readFileSync(p, 'utf8');
      for (const api of ['setClipboardData', 'chooseAvatar', 'getUserProfile', 'chooseImage', 'getLocation']) {
        if (s.includes(api)) hits.push(`${api}（${path.relative(MP, p)}）`);
      }
    }
  })(MP);
  add(
    `用到 ${new Set(hits.map((h) => h.split('（')[0])).size} 个需声明的隐私接口`,
    true,
    hits.length ? `${[...new Set(hits)].join('、')} —— 公众平台「设置→服务内容声明→用户隐私保护指引」需逐项声明` : '无'
  );
}

/* 9. 图片与音频资源（开发者工具「代码质量」规则：合计 ≤ 200 KB） */
{
  const LIMIT = 200 * 1024;
  const MEDIA = /\.(png|jpe?g|gif|webp|svg|mp3|wav|m4a|aac)$/i;
  let total = 0;
  const list = [];
  (function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) {
        walk(p);
        continue;
      }
      if (!MEDIA.test(name)) continue;
      total += st.size;
      list.push({ p: path.relative(MP, p), size: st.size });
    }
  })(MP);
  list.sort((a, b) => b.size - a.size);
  const kb = (total / 1024).toFixed(1);
  add(
    `图片音频合计 ${kb} KB / 200 KB`,
    total <= LIMIT,
    total <= LIMIT
      ? `最大的三个：${list.slice(0, 3).map((x) => `${x.p} ${(x.size / 1024).toFixed(0)}KB`).join('、')}`
      : '会触发「代码质量」的图片和音频资源未通过。把大图移出 miniprogram/ 或做 PNG 量化'
  );
}

/* 10. 包内不应混入 @1x / @2x / SVG 源文件（代码里全部写死 @3x，这些只占体积） */
{
  const extra = [];
  (function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) {
        walk(p);
        continue;
      }
      if (/@2x\.[a-z]+$/i.test(name) || /\.svg$/i.test(name)) {
        extra.push(p);
        continue;
      }
      const rel = path.relative(MP, p).split(path.sep).join('/');
      if (/\.png$/i.test(name) && !/@3x\.png$/i.test(name) && /^images\/icons\//.test(rel)) extra.push(p);
    }
  })(MP);
  add(
    '未混入 @1x/@2x/SVG 源文件',
    extra.length === 0,
    extra.length
      ? `${extra.length} 个无用文件，例如 ${extra.slice(0, 3).map((x) => path.relative(MP, x).split(path.sep).join('/')).join('、')}（应放到 miniprogram/ 之外的 assets/）`
      : ''
  );
}

/* 输出 */
let failed = 0;
console.log('');
for (const r of rows) {
  if (!r.ok) failed++;
  console.log(`  ${r.ok ? '✓' : '✗'} ${r.title}`);
  if (r.detail) console.log(`      ${r.detail}`);
}
console.log('');
if (failed) {
  console.log(`  ${failed} 项未通过，先处理再上传。`);
  process.exit(1);
}
console.log('  自检通过，可以上传。');
