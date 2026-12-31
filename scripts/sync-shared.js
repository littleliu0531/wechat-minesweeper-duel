#!/usr/bin/env node
/**
 * sync-shared.js —— 把 cloudfunctions/_shared 的共享模块同步到各云函数的 lib/
 *
 *   node scripts/sync-shared.js
 *
 * 只同步被 index.js 里 require('./lib/xxx') 实际用到的模块；
 * 缺文件会补上、内容不一致会覆盖，并逐条打印结果。
 * Windows / macOS / Linux 通用，不依赖 bash。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CF = path.resolve(__dirname, '..', 'cloudfunctions');
const SHARED = path.join(CF, '_shared');

const hash = (p) => crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex');

if (!fs.existsSync(SHARED)) {
  console.error('找不到 cloudfunctions/_shared 目录');
  process.exit(1);
}

const sharedFiles = fs.readdirSync(SHARED).filter((f) => f.endsWith('.js'));
const sharedNames = new Set(sharedFiles.map((f) => f.replace(/\.js$/, '')));

const fns = fs
  .readdirSync(CF)
  .filter((d) => d !== '_shared' && fs.statSync(path.join(CF, d)).isDirectory());

let added = 0;
let updated = 0;
let same = 0;
let errors = 0;

for (const fn of fns) {
  const dir = path.join(CF, fn);
  const entry = path.join(dir, 'index.js');
  if (!fs.existsSync(entry)) continue;

  const src = fs.readFileSync(entry, 'utf8');
  const re = /require\(\s*['"]\.\/lib\/([\w.-]+?)(?:\.js)?['"]\s*\)/g;
  const need = new Set();
  let m;
  while ((m = re.exec(src))) need.add(m[1]);

  if (need.size === 0) continue;

  const libDir = path.join(dir, 'lib');
  if (!fs.existsSync(libDir)) fs.mkdirSync(libDir, { recursive: true });

  for (const name of need) {
    if (!sharedNames.has(name)) {
      console.log(`  ✗ ${fn}: index.js 需要 lib/${name}.js，但 _shared 里没有`);
      errors++;
      continue;
    }
    const from = path.join(SHARED, `${name}.js`);
    const to = path.join(libDir, `${name}.js`);
    if (!fs.existsSync(to)) {
      fs.copyFileSync(from, to);
      console.log(`  + ${fn}/lib/${name}.js（新增）`);
      added++;
    } else if (hash(from) !== hash(to)) {
      fs.copyFileSync(from, to);
      console.log(`  ~ ${fn}/lib/${name}.js（更新）`);
      updated++;
    } else {
      same++;
    }
  }
}

console.log('');
console.log(`  同步完成：新增 ${added}，更新 ${updated}，已是最新 ${same}${errors ? `，错误 ${errors}` : ''}`);
process.exit(errors ? 1 : 0);
