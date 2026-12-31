# 素材清单（手绘卡通风）

所有图标为**手绘线条 + 圆角描边**风格，统一墨线色 `#2B3A55`、描边 3.4/48、圆头圆角，底部带淡投影，形成「贴纸」质感。

## 目录结构

```
miniprogram/                        # 打进代码包；图片 + 音频合计 92 KB（开发者工具要求 ≤ 200 KB）
├── images/
│   ├── heads/                      # 8 套默认头像，仅 PNG（200×200，256 色量化）
│   ├── brand/                      # app-icon.png 144×144、share-card.png 500×400
│   └── icons/                      # 25 个图标，**只有 @3x PNG**
└── audio/                          # 4 个音效（mp3，共 6.6 KB）
    ├── tap.mp3
    ├── flag.mp3
    ├── boom.mp3
    └── win.mp3

assets/                             # 不进代码包，只在仓库里留档备查
├── icons-src/svg/                  # 25 个图标源文件（改色改形状用）
├── icons-src/@1x/ @2x/             # 图标低倍图
├── heads-src/svg/                  # 8 个头像源文件
└── brand/                          # splash.png 启动图（1125×2436）+ 若干 SVG 源
```

**为什么包里只留 `@3x`？**
微信的 `@2x/@3x` 自动适配，只在**引用时写不带后缀的名字**（`/images/icons/flag.png`）时生效——
框架才会按设备像素比自己挑 `@2x` 或 `@3x`。本项目 `<image src>` 全部写死 `flag@3x.png`，
那套机制从来没用上，`@1x`（35 KB）+ `@2x`（71 KB）+ SVG（27 KB）是纯占体积的死文件。

开发者工具「代码质量」扫描里有一条硬指标：**图片和音频资源大小应不超过 200 K**。
精简前是 282 KB（未通过），移出这些死文件 + 量化后降到 92 KB。

**那为什么不用 SVG 直接显示？**
小程序 `<image>` 支持 SVG，但安卓低版本兼容性不稳定（个别机型不渲染或糊边）；PNG 多倍图最保险。
SVG 保留在 `assets/` 里是为了你后续改色/改尺寸方便。

## 默认头像（8 套）

未设置微信头像的用户，按 `openid` 稳定散列到 8 套角色之一——同一用户在任何设备、任何页面看到的都是同一张脸。

| 文件 | 形象 | 底色 | 辨识特征 |
|---|---|---|---|
| `head-01` | 红帽工兵 | 蓝 `#4D8DFF` | 红色棒球帽 + 黄徽章（默认兜底） |
| `head-02` | 护目镜 | 青绿 `#22D3A6` | 双镜片蓝色护目镜 |
| `head-03` | 猫咪 | 黄 `#FFC94D` | 尖耳 + 胡须 + 弯笑眼 |
| `head-04` | 机器人 | 紫 `#C39BFF` | 方块脸 + 天线红灯 |
| `head-05` | 小熊 | 橙 `#FF9E3D` | 圆耳 + 内耳 + 深色鼻头 |
| `head-06` | 面罩工人 | 亮青 `#4DD0E1` | 呼吸面罩 + 侧管 |
| `head-07` | 兔子 | 珊瑚红 `#FF6B7A` | 长耳 + 粉色内耳 |
| `head-08` | 幽灵 | 灰蓝 `#8B99B3` | 波浪下摆 |

**分配逻辑**（`utils/format.js`）：

```js
defaultHead(seed)   // 稳定散列，seed 一般传 openid
avatarOf(url, seed) // 有自定义头像用自定义，否则 defaultHead(seed)
```

`app.js` 的 `setUser()` 会把结果写到 `user.avatar`，各页面直接绑 `{{user.avatar}}`，
不用每页各写一遍兜底。已接入：首页（本人 + 排行榜）、房间席位、对局对手、结算双方。

**选头像**：个人资料页点「选一张预设头像」展开九宫格，选中的带蓝色描边 + 对勾。
上传微信头像后自动取消预设高亮——两者是互斥的。

## 品牌资源

### 小程序图标 `app-icon.png`（144×144）

形状：蓝色渐变底 + 白色圆角格子 + 红旗。代表「在雷区插旗」。

设计要求（微信会加圆角方形遮罩）：

- 白色格子铺满到边缘 6–8 单位内，避免遮罩后出现「小方块浮在大蓝底上」
- 只保留**一个**主体元素（旗子）。初版做了「旗 + 雷」，在 48px 下糊成一团，已废弃
- 描边/元素不小于 7 单位，保证 36px 下不断裂
- 已实测 144 / 108 / 72 / 48 / 36px 五档均可辨认

### 启动图 `splash.png`（1125×2436）

不同机型按**中心裁切**，所以图标 + 标题 + 副标题全部压缩在 `y ∈ [1000, 1500]` 内
（中心 1218 上下各 375 的安全区）。已用裁切预览验证过：图标不被切顶。

> 微信开发者工具「设置 → 基本设置 → 启动图」上传此图。若不做，微信会用小程序图标 + 名称的
> 默认样式（也能用，但视觉不统一）。

### 分享卡片 `share-card.png`（500×400，5:4）

九宫格 + 中心红旗 + 应用名 + 一句引导语。

转发到会话时微信会**按中心裁成 1:1 正方形**，所以主视觉必须在中心 400×400 内。
已模拟裁切验证：标题、副标题都完整保留。

接入位置（均带 `imageUrl`）：

| 页面 | 触发 | 标题 |
|---|---|---|
| 首页 | 底部「邀请好友来对战」+ 右上角菜单 | 扫雷对决 —— 和朋友实时对战谁先踩雷 |
| 房间 | 房主「分享给好友」 | 来和我打一局扫雷对决！房间号 xxxxxx |
| 对局 | 右上角菜单 | 扫雷对决 —— 双人在线对战 |
| 结算 | 右上角菜单 | 我刚刚在扫雷对决里赢了一局，来试试？ |


## 图标一览

### 游戏核心

| 文件 | 尺寸 | 用途 | 出现位置 |
|---|---|---|---|
| `flag` | 48 | 旗帜（已插旗格 / 插旗模式按钮） | 对局棋盘、底部模式按钮 |
| `mine` | 48 | 地雷（带卡通眼睛） | 首页 logo、HUD 剩余雷数 |
| `boom` | 48 | 爆炸（踩雷） | 对局踩雷格、失败结算 |
| `clock` | 48 | 秒表 | HUD「我的分数」、计时区 |
| `hand` | 48 | 手指（翻格模式） | 底部模式按钮 |

### 奖励与状态

| 文件 | 尺寸 | 用途 | 出现位置 |
|---|---|---|---|
| `trophy` | 48 | 奖杯 | 胜利结算 |
| `crown` | 48 | 皇冠 | 首页排行榜标题 |
| `draw` | 48 | 握手（平局） | 平局结算 |
| `bolt` | 48 | 闪电 | 对手掉线提示 |
| `user` | 48 | 用户头像占位 | 未设头像时的席位/对手条 |

### 导航与操作

| 文件 | 尺寸 | 用途 | 出现位置 |
|---|---|---|---|
| `target` | 48 | 靶心（彩色） | 「选择难度」标题 |
| `targetWhite` | 48 | 靶心（白色） | 「快速匹配」主按钮 |
| `door` | 48 | 门（彩色） | — |
| `doorWhite` | 48 | 门（白色） | 「创建房间」按钮 |
| `keypad` | 48 | 数字键盘（彩色） | — |
| `keypadWhite` | 48 | 数字键盘（白色） | 「输入房间号」按钮 |
| `refresh` | 48 | 刷新箭头 | 排行榜「刷新」 |
| `share` | 48 | 分享 | 备用（当前用 `open-type="share"`） |
| `back` | 48 | 返回箭头 | 备用 |

### 棋盘与反馈

| 文件 | 尺寸 | 用途 |
|---|---|---|
| `cellEmpty` | 48 | 已翻开的空白格底（浅色） |
| `cellDown` | 48 | 未翻开的凸起格（浅色，可作主题切换备用） |
| `ripple` | 48 | 点击涟漪（可做点击动画叠加） |
| `empty` | 48 | 空态插图（排行榜无数据） |

### 音效

| 文件 | 时长 | 大小 | 触发时机 |
|---|---|---|---|
| `tap.mp3` | 0.09s | 854 B | 翻开格子、切换模式 |
| `flag.mp3` | 0.12s | 958 B | 插旗 / 取消插旗 |
| `boom.mp3` | 0.45s | 2.8 KB | 踩雷、失败结算 |
| `win.mp3` | 0.28s | 2.1 KB | 胜利结算 |

音效由 ffmpeg 合成（正弦波 + 衰减包络），已做音量归一化，避免刺耳。
可在对局页右下角喇叭按钮开关，状态持久化到 `wx.setStorageSync('sound_enabled')`。

## 已替换的位置

| 原实现 | 现实现 | 文件 |
|---|---|---|
| `<view class="logo">💣</view>` | `<image src="/images/icons/mine@3x.png">` | home.wxml |
| `💥`（踩雷格） | `boom@3x.png` | game.wxml |
| `🚩`（插旗格） | `flag@3x.png` | game.wxml |
| `🚩 / 👆`（模式按钮） | 动态切换 `flag` / `hand` | game.wxml + game.js |
| `🏆 / 🤝 / 💥`（结算大图） | `trophy` / `draw` / `boom` | result.wxml |
| `avatar-default.png`（1 张通用占位） | 8 套 `heads/` 按 openid 散列 | home / room / game / result |
| `?`（头像占位） | 同上，不再需要占位图 | home / room / game.wxml |
| 纯文字按钮 | 文字 + 图标 | home.wxml |
| 分享无缩略图 | `brand/share-card.png` | home / room / game / result |

## 设计规范（后续扩展素材时遵循）

```
画布     48 × 48 viewBox
墨线     #2B3A55，宽度 3.4，linecap/linejoin = round
主色     蓝 #4D8DFF / 红 #FF5D6C / 黄 #FFC94D / 绿 #22D3A6 / 青 #9DD9F3
皮肤色   #FFD9A0（手、脸）
投影     椭圆 fill=#2B3A55 opacity=0.12，位于主体下方 2px
高光     白色 opacity 0.3–0.7，1–2 条弧线
圆角     矩形统一 rx = 宽度的 20%–25%
```

**小尺寸禁区**（在 35px 格子内必须可辨）：
- 描边不得细于 1.5（换算后约 1.1px），否则缩小后断裂
- 主体占画布比例 ≥ 70%，留白不超过 15%
- 细节层次不超过 3 层（描边 + 主体 + 高光）
- 深色背景上的图标需加 **白色描边** 做分离（`flag`、`boom` 已如此处理）

## 重新生成

所有素材都由脚本生成，改样式后重跑即可：

```bash
node gen-icons.js     # 25 个图标 → miniprogram/images/icons/（SVG + @1x/@2x/@3x）
node gen-avatars.js   # 8 套默认头像 → miniprogram/images/heads/
node gen-brand.js     # 图标 / 启动图 / 分享卡片 → miniprogram/images/brand/ + assets/brand/
```

生成器会输出全部倍率。**跑完后要把 `@1x`、`@2x` 和 `.svg` 移出包**，否则「代码质量」又会亮红：

```bash
# 图标：只留 @3x 在包内
mkdir -p assets/icons-src/{svg,@1x,@2x} 2>/dev/null
mv miniprogram/images/icons/*.svg   assets/icons-src/svg/
mv miniprogram/images/icons/*@2x.png assets/icons-src/@2x/
for f in miniprogram/images/icons/*.png; do
  case "$f" in *@3x.png) ;; *) mv "$f" assets/icons-src/@1x/ ;; esac
done
# 头像 / 品牌的 SVG 同理
mv miniprogram/images/heads/*.svg assets/heads-src/svg/
mv miniprogram/images/brand/*.svg assets/brand/
```

再跑 `node scripts/preflight.js`，最后两行会告诉你体积有没有回到 200 KB 以内。

**压缩**：PNG 量化，256 色足够（扁平色块看不出差别），实测能省 80%

```bash
python3 -c "
from PIL import Image; import glob
for f in glob.glob('miniprogram/images/**/*.png', recursive=True):
    Image.open(f).convert('RGBA').quantize(256, Image.FASTOCTREE).save(f, optimize=True)
"
```

生成器需要 `playwright` + `chromium`（用 `deviceScaleFactor: 1` + viewport 尺寸控制输出，
不要用 dsf 缩放，否则截图区域会错位）。

## 体积

| 目录 | 数量 | 体积 | 说明 |
|---|---|---|---|
| `images/icons/` | 25 | 100 KB | 仅 `@3x`，已量化 |
| `images/heads/` | 8 | 32 KB | 200×200，已量化 |
| `images/brand/` | 2 | 12 KB | 图标 + 分享卡片 |
| `audio/` | 4 | 16 KB | |
| **图片+音频合计** | | **92 KB** | 开发者工具要求 ≤ 200 KB |
| 主包全部 | | **352 KB** | 上限 2 MB |

**两个「包外」目录**：

- `assets/brand/splash.png`（1.2 MB）——只在「开发者工具 → 设置 → 启动图」上传一次，不进包。放进主包会吃掉 60% 额度
- `assets/icons-src/`、`assets/heads-src/` —— 源 SVG 与低倍图。代码里没引用，进包只是白占 133 KB

> PNG 保存时用 256 色量化（`Image.FASTOCTREE`）。头像和图标都是扁平色块，
> 量化后肉眼看不出差异，体积却降了 80%+。校验方法是把原图与量化图合成到真实深色背景上做像素比对，
> 平均差 < 1/255 即视为无损。

## 未包含（按需再补）

- 段位徽章（新兵 / 见习拆除员 / 熟练工兵 / 拆雷专家 / 扫雷大师五个等级图形）
- 连胜 / 连击特效动画（可用 `ripple` + `boom` 组合做序列帧）
- 音效自定义（当前 4 个够用；若要「倒计时滴答」「最后 10 秒心跳」，需另加 mp3）
