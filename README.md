# Deadlock-Builds-Editor 项目总览

最后更新：2026-12-17（新接手请先读本文件，再按需阅读文末对应文档）

## 这是什么

两大部分：

1. **editor/** — Deadlock 离线配装编辑器：Node.js 本地 HTTP 服务（仅 `127.0.0.1`）+ 原生前端，读写游戏 `cached_hero_builds.kv3`（二进制 KV3 v5 + 链式 LZ4 + protobuf）。**无第三方依赖、无前端构建、不联网。**
2. **游戏信息抓取/** — 数据与素材生产管线：从 `deadlock-api`、本机游戏本地化 txt 与本地 VPK 生成英雄/技能/装备数据，抓取并校验图标与 2026 商店/技能 UI 素材，再同步进编辑器。

## 当前状态（2026-12-17）

- **全链路可用**：`node editor/test/smoke.mjs` 6/6 与 `node editor/test/advanced-model.test.mjs` 16/16 全通过；读写已在真实游戏客户端验证，已合并发布至 `main` 分支。
- **全高整合界面**：`GET /` 与 `/shop.html` 进入「Deadlock 高级出装编辑器 - Bili UID 675652」无顶栏全视口（`100vh`）复刻商店与「出装」整合页（含约 `1.3×` 放大左右可折叠浮层、GitHub 主页链接与悬停展开音量条、保存按钮 `#B4A896` 脏态指示与红框「取消编辑」、类别二维缩放/三态滚动条、无顶栏贴顶 0–35 级技能加点与可切入的「高级编辑器」魂魄轴分支画布、450px 装备卡与 560px 技能卡，默认只读预览）；旧版纯文字页已脱钩归档至 `会话工作区/_归档-旧版编辑页/`（`.gitignore` 忽略）。
- **原版离线音效**：集成 Web Audio API 混音引擎（`shop-audio.js`）与 **66** 个本地 `.mp3` 音效，复刻三色悬停（含 `StereoPannerNode ±0.85` 声像偏移）、6 页签双轨切页+翻书声、搜索框点击、购买与 6400 大件双轨叠层、技能解锁/升级、文件读写（`UI.Shop.Enter/Exit`）、高级模式切换音及高级轴物品增删/拖放音（`shop_open` / `shop_close`）。
- **数据与素材快照（2026-12-17）**：65 英雄 / 44 可用 / 156 标准装备 / 176 基础技能 + 3 希尔芙狼人变体；装备图 156、技能图 179、双套现行英雄头像 88（`*_sm.png` 已接入左侧列表，`*_mm.png` 预留热门物品页签）、标签 SVG 14、统一映射 346 条、现行 UI 素材 **253**（242 API + 11 VPK 独占，已移除 4 张无用 `.paperWear`）及离线音效 **66** 个均已就位。
- 当前待办明细与业务不变量见 [`会话工作区/状态与交接.md`](会话工作区/状态与交接.md)。

## 目录结构

```text
Deadlock-Builds-Editor/
  README.md                              本文件（冷启动总览与文档路由）
  editor/                                离线配装编辑器
    server.mjs                           HTTP 服务、Steam 探测、模型构建、原子保存
    config.example.json                  干净配置模板（本机 config.json 已忽略）
    start-editor.cmd                     Windows 双击启动
    public/
      shop.html                          复刻商店与「出装」整合页（默认 `/`）
      css/{shop,tooltip,builds,advanced}.css 商店、详情卡、出装与高级编辑器样式
      js/*.js                            前端模块（shop-app / shop-audio / shop-filters / item-card / item-tooltip / ability-tooltip / build-store / builds-view / advanced-model / advanced-view）
      assets/                            本地离线资产（items / skills / heroes / builds / shop / tooltips / properties / ability-ui / sounds）
    lib/{kv3,proto,entries}.mjs          KV3 编解码 / protobuf / 条目解析
    lib/*.json                           自动生成的数据表（勿手改）
    test/{smoke,advanced-model.test}.mjs 编解码与高级模式引擎自检
  游戏信息抓取/                          数据、图标、UI 素材抓取与 VPK 补提管线
    data/                                JSON 数据表、清单与快照（snapshot.json）
    *.mjs                                抓取、生成与同步脚本（详见其 README）
  会话工作区/                            交接文档、UI 蓝图、素材核查报告及缓存/解包目录（ignored）
  图标素材/cache/                        图标下载原始缓存（按需重建，ignored）
  音效素材/cache/                        音效试听与分类缓存（按需重建，ignored）
  技能与装备参考 cached_hero_builds.kv3  参考配装样本
  强化类装备对比 cached_hero_builds.kv3  强化技能写法样本
```

## 数据链路

```text
deadlock-api  /v1/assets/{items,heroes,build-tags}  ─┐
本机本地化    resource/localization/**/*.txt        ─┴─→ 抓取脚本.mjs       → data/{heroes,abilities,items,items-excluded}.json
本机 VPK      pak01_dir.vpk (Source2Viewer-CLI)     ───→ 解包独占素材.mjs   → assets/{ability-ui,properties}/ + data/vpk-exclusive-assets.json
                                                         抓*.mjs            → assets/{items,skills,heroes,builds,shop,tooltips,properties,ability-ui,sounds}/ + 清单
                                                         生成商店/技能数据  → data/{shop-items,skill-details}.json
                                                         同步到编辑器.mjs   → editor/lib/{heroes,items,skills,tag-icons,shop-items,skill-details}.json
```

- **数值 ID 与图标**：来自 `deadlock-api`（图标原样字节保存）；**中文译名**：仅来自本机游戏本地化 txt（自动探测目录，支持 `--game` / `DEADLOCK_PATH`）。
- **缓存与快照**：API 响应缓存在 `会话工作区/api-cache/`（7 天有效）；快照统计见 [`游戏信息抓取/data/snapshot.json`](游戏信息抓取/data/snapshot.json)。

## 全局关键约定（改代码前必读）

1. **`editor/lib/*.json` 是生成物，禁止手改**：改 `游戏信息抓取/` 脚本或 `data/` 后跑 `同步到编辑器.mjs`（写前自动备份到 `会话工作区/legacy-editor-lib/`）。
2. **图标只存原样字节**：不缩放、不解码重编码、不转 JPEG；调色板 PNG 只校验签名 + IHDR 尺寸。
3. **技能图标口径**：只抓 `development_state = release` 的 44 个可用英雄 × 4 主图；唯一例外是希尔芙（Silver）狼人开大 1/2/3 技能 3 张变体。其他派生/状态图标不抓。
4. **真实存档写回铁律**：写回前必须关游戏；`saveModel` 自带备份 + 原子替换 + 回读校验，改动保存或编解码逻辑后必跑 `node editor/test/smoke.mjs`。
5. **清理文件一律走回收站**：使用 `Microsoft.VisualBasic.FileIO.FileSystem` + `SendToRecycleBin`；必须在具备 `$RECYCLE.BIN` 写权限的环境执行，删前先列清单、算大小、确认路径，删后核验 `$I*`/`$R*` 记录以防 Win32 静默退回永久删除。
6. **编辑器离线独立运行**：运行时不联网、不依赖游戏目录（仅原版字体 `/game-fonts/*` 按需读取本机游戏字体，缺失时自动回退）；业务数据全在 `editor/lib/` + `editor/public/assets/`。
7. **端口与探活规范**：默认端口 `4147`；临时探测或接口校验使用 `node server.mjs --file test\binary.kv3 --port 4199`，测试完毕务必关闭进程。

## 全局已知坑

1. KV3 的 blob 必须**跨段链式解压**到同一块连续缓冲区（跨 blob 共享 LZ4 历史窗口），否则会被误判为文件损坏。
2. 禁止按 UTF-16/UTF-32 强转打印二进制数据（会产生不成对代理字符，导致会话请求体 JSON 解析失败）。
3. Windows PowerShell 5.1 读无 BOM 的 `.ps1` 会按 GBK 解码导致中文乱码；脚本调用需用 `-EncodedCommand`。
4. `deadlock-api` 与 CDN 有速率限制：脚本已做 2–3 并发 + 间隔 + 429 退避，不要并发狂拉。
5. `(0 || 兜底)` 陷阱：技能解锁槽位 `0` 是合法等级索引，判定必须用 `=== undefined`。
6. 读取真实存档可能遇到**旧版本遗留**的 tag id，映射不到时前端回退显示数字。

## 常用命令

```powershell
# 编辑器（在 editor 目录）
cd Deadlock-Builds-Editor\editor
node test\smoke.mjs                                # 编解码自检（必过 6/6）
node test\advanced-model.test.mjs                  # 高级模式经济与分支引擎自检（必过 16/16）
node server.mjs --open                             # 或双击 start-editor.cmd
node server.mjs --file test\binary.kv3 --port 4199 # 临时探活实例（用完即关）

# 数据与素材更新（在 游戏信息抓取 目录，完整参数见其 README）
cd ..\游戏信息抓取
node .\抓取脚本.mjs --cache ..\会话工作区\api-cache
node .\生成商店数据.mjs
node .\生成技能数据.mjs
node .\同步到编辑器.mjs
```

## 文档路由（按任务按需读取）

| 你的任务 | 必读文档 | 说明 |
|---|---|---|
| 接手项目 / 查进度、待办与核心不变量 | [`会话工作区/状态与交接.md`](会话工作区/状态与交接.md) | **接手必读**（模块路由、当前待办、行为不变量、验证清单与历史结论；视觉细节不在此重复） |
| 修改 `editor/` 后端、KV3/protobuf、保存、API | [`editor/README.md`](editor/README.md) | 架构、配置、API、业务规则、保存流程与 KV3/protobuf 二进制格式（UI 样式不在此重复） |
| 修改商店/出装/详情卡 UI、色值、字体、坐标 | [`会话工作区/UI复刻蓝图.md`](会话工作区/UI复刻蓝图.md) | Panorama → Web CSS 视觉唯一真相源（色值、字体、坐标、卡片叠层、详情卡与加点抽屉样式） |
| 更新数据表、抓取图标/头像/UI/音效、解包 VPK | [`游戏信息抓取/README.md`](游戏信息抓取/README.md) | 12 个脚本用法、数据筛选/漏译兜底、图标/头像/音效口径与内置校验 |
| 核对 0 引用旧素材清理与防误删白名单 | [`会话工作区/素材引用核查报告.md`](会话工作区/素材引用核查报告.md) | 按需查阅；53 项旧素材清理快照 + 5 个动态拼名防误删白名单 |
