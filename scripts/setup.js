#!/usr/bin/env node
/**
 * setup.js —— 交互式填入 AppID 与云开发环境 ID
 *
 *   node scripts/setup.js
 *
 * 只改两个地方：project.config.json 的 appid、miniprogram/app.js 的 env。
 * 不会改其它内容；改完可以直接跑 node scripts/preflight.js 验证。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CFG = path.join(ROOT, 'project.config.json');
const APP = path.join(ROOT, 'miniprogram', 'app.js');

const major = parseInt(process.versions.node.split('.')[0], 10);
if (major < 17) {
  console.error(`Node 版本过低（当前 ${process.versions.node}），需要 17 以上。`);
  process.exit(1);
}

const readline = require('readline/promises');

const isAppId = (v) => /^wx[0-9a-f]{16}$/i.test(v);
const isEnv = (v) => !!v && v !== 'YOUR_ENV_ID' && v.length >= 4;

(async () => {
  // 也支持直接带参数：node scripts/setup.js wx0123... cloud1-xxxx
  let appid = (process.argv[2] || '').trim();
  let env = (process.argv[3] || '').trim();

  const needPrompt = !isAppId(appid) || !isEnv(env);
  let rl = null;

  if (needPrompt) {
    rl = readline.createInterface({ input: process.stdin, output: process.stdout });

    console.log('');
    console.log('  要填两个值，其它都不用管。');
    console.log('  AppID 在哪：mp.weixin.qq.com → 左侧「开发与服务」→「开发管理」→「开发设置」→ 第一项');
    console.log('  环境 ID 在哪：开发者工具顶部「云开发」→ 创建/进入环境 → 环境 ID');
    console.log('');

    while (!isAppId(appid)) {
      appid = (await rl.question('  1) 小程序 AppID（wx 开头 18 位，粘贴后回车）: ')).trim();
      if (!isAppId(appid)) {
        console.log('     格式不对。只应该有一个 wx + 16 位十六进制，不要带引号、空格、汉字的「AppID:」。');
      }
    }

    while (!isEnv(env)) {
      env = (await rl.question('  2) 云开发环境 ID（形如 cloud1-2gabc1234，粘贴后回车）: ')).trim();
      if (!isEnv(env)) {
        console.log('     这个还没填。它和「环境名称」不是一回事，通常以 cloud 开头。');
      }
    }

    rl.close();
  }

  const cfgRaw = fs.readFileSync(CFG, 'utf8');
  const appRaw = fs.readFileSync(APP, 'utf8');

  const cfgNew = cfgRaw.replace(/("appid"\s*:\s*")[^"]*(")/, `$1${appid}$2`);
  const appNew = appRaw.replace(/(env:\s*')[^']*(')/, `$1${env}$2`);

  if (cfgNew === cfgRaw) {
    console.error('\n  没在 project.config.json 里找到 appid 字段，先恢复这个文件。');
    process.exit(1);
  }
  if (appNew === appRaw) {
    console.error('\n  没在 miniprogram/app.js 里找到 env: \'...\' 这一行，先恢复这个文件。');
    process.exit(1);
  }

  fs.writeFileSync(CFG, cfgNew);
  fs.writeFileSync(APP, appNew);

  console.log('');
  console.log(`  project.config.json  appid = ${appid}`);
  console.log(`  miniprogram/app.js   env   = ${env}`);
  console.log('');
  console.log('  下一步：node scripts/preflight.js');
  console.log('');
})();
