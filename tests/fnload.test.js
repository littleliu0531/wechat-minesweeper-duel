/**
 * fnload.test.js —— 云函数加载自检
 *
 * 云函数在云端 require 失败（比如少了一个 lib 文件）时，前端只会收到
 * 一句 "cloud.callFunction:fail errCode: -501000"，很难定位。
 * 这里用一个假的 wx-server-sdk 把每个云函数的 index.js 真正 require 一遍，
 * 把「缺 lib 文件 / require 路径写错 / 语法错误」提前挡在本地。
 *
 *   node tests/fnload.test.js
 */
const Module = require('module');
const path = require('path');
const fs = require('fs');

const CF = path.resolve(__dirname, '..', 'cloudfunctions');

// 万能假对象：任何属性访问、调用都返回它自己，足够骗过模块顶层初始化
const anything = new Proxy(function () {}, {
  get: (t, k) => (k === 'then' || k === Symbol.toPrimitive ? undefined : anything),
  apply: () => anything,
  construct: () => anything,
});

const fakeSdk = {
  DYNAMIC_CURRENT_ENV: 'fake-env',
  init: () => anything,
  database: () => anything,
  getWXContext: () => anything,
  callFunction: () => anything,
  uploadFile: () => anything,
};

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return fakeSdk;
  return origLoad.apply(this, arguments);
};

const fns = fs
  .readdirSync(CF)
  .filter((d) => d !== '_shared' && fs.statSync(path.join(CF, d)).isDirectory());

let pass = 0;
let fail = 0;

for (const fn of fns) {
  const entry = path.join(CF, fn, 'index.js');
  try {
    delete require.cache[require.resolve(entry)];
    const mod = require(entry);
    if (typeof mod.main !== 'function') throw new Error('没有导出 main 函数');
    pass++;
    console.log(`  ✓ ${fn}`);
  } catch (e) {
    fail++;
    console.log(`  ✗ ${fn} —— ${e.message.split('\n')[0]}`);
  }
}

console.log(`\n结果: ${pass} 通过, ${fail} 失败\n`);
process.exit(fail ? 1 : 0);
