# Deadlock-Builds-Editor 项目总览（交接用）

最后更新：2026-12-09（接手或参与协作时，建议先浏览本文件）

## 这是什么

两大部分：

1. **editor/** — Deadlock 离线配装编辑器：Node 起本地 HTTP 服务（仅 127.0.0.1）+ 单页界面，
   读写游戏的 `cached_hero_builds.kv3`（二进制 KV3 v5 + 链式 LZ4 + protobuf）。
   无第三方依赖、无前端构建、不联网。
2. **游戏信息抓取/** — 数据与图标生产管线：从 deadlock-api + 本机游戏本地化生成英雄/技能/装备数据，
   从 API CDN 抓装备图 / 技能图 / 配装标签图，再同步进编辑器。

## 当前状态（2026-12-09）

- 编辑器功能可用：读写全链路已在真实游戏验证；`node editor/test/smoke.mjs` 6/6 通过
- 实测读取真实存档：entries=32 / heroes=65 / items=156 / skills=44
- 数据表为 2026-12-05 快照（65 英雄 / 44 可用 / 156 标准装备 / 176 技能，含数值 ability_id 与中英文名）
- 三套图标素材 + 数字映射已就位：装备 156 PNG / 技能 179 PNG / 标签 14 SVG / 统一映射 346 条
- **未完成**：图标还没接进编辑器 UI；强化技能（imbue）下拉未做。详见「当前待办」

## 目录结构

```
Deadlock-Builds-Editor/
  README.md                    本文件（总览 / 交接约定）
  editor/                      配装编辑器
    server.mjs                 HTTP 服务、Steam 路径探测、模型构建、保存流程
    config.json                端口 / 存档路径 / 备份目录 / 界面状态
    start-editor.cmd           双击启动
    public/index.html          全部 UI（HTML + CSS + 原生 JS 内联，无构建）
    public/assets/items/       156 张装备商店图（PNG）
    public/assets/skills/      179 张技能图标（PNG；狼人开大变体 3 张）
    public/assets/builds/      14 张配装标准标签（SVG）
    lib/{kv3,proto,entries}.mjs   KV3 编解码 / protobuf / 条目解析
    lib/{heroes,items,skills,tag-icons}.json   ← 自动生成，勿手改
    test/smoke.mjs             自检
  游戏信息抓取/                数据与图标生产（详见其 README）
    data/                      数据表 + 图标清单 / 映射
    抓取脚本 / 抓图标 / 抓技能图标 / 抓build标签 / 同步到编辑器 .mjs
  会话工作区/                  本地临时区（.gitignore）：API 缓存、旧表备份、会话笔记、KV3 小工具
  技能与装备参考 cached_hero_builds.kv3   参考配装（物品中文名来源）
  强化类装备对比 cached_hero_builds.kv3   强化技能写法样本
```

## 数据链路

```
deadlock-api  /v1/assets/{items,heroes,build-tags}  ─┐
本机本地化    resource/localization/**/*.txt        ─┴─→ 抓取脚本.mjs   → data/{heroes,abilities,items,items-excluded}.json
                                                       抓图标.mjs      → editor/public/assets/items/ + data/icons.json
                                                       抓技能图标.mjs   → editor/public/assets/skills/ + data/skill-icons{,-flat}.json
                                                       抓build标签.mjs  → editor/public/assets/builds/ + data/build-tags.json
                                                                        + data/build-icon-map.json（346 条数字映射）
                                                       同步到编辑器.mjs → editor/lib/{heroes,items,skills,tag-icons}.json
```

- 数值 ability_id、图标、英文名 → deadlock-api（图标全部来自其 CDN，原样字节保存）
- 中文名 → 只能来自本机游戏本地化 txt（API 没有 i18n 接口）；游戏目录自动探测，可用 `--game` 或 `DEADLOCK_PATH` 覆盖
- 数据快照详情见 `游戏信息抓取/data/snapshot.json`；API 响应缓存在 `会话工作区/api-cache`（7 天）

## 关键约定

1. **`editor/lib/*.json` 是生成物，不要手改**：改 `游戏信息抓取/data/` 后跑 `同步到编辑器.mjs`（写前自动备份到 `会话工作区/legacy-editor-lib/`）。
2. **图标只存原样字节**：不缩放、不解码重编码、不转 JPEG；调色板 PNG 只校验签名 + IHDR 尺寸。
3. **技能图标规则**：只抓确认可用（`development_state = release`）的 44 个英雄 × 4 主图；唯一例外是狼人开大后 1/2/3 技能的 3 张变体。其他派生/状态图标不抓。
4. **真实存档写回**：写之前必须关游戏；`saveModel` 自带备份 + 原子替换 + 回读校验，改动保存逻辑需谨慎并跑 smoke。
5. **删除要可恢复**：Windows 上用回收站（`Microsoft.VisualBasic.FileIO.FileSystem` + `SendToRecycleBin`），不要直接永久删除；删前先列清单、算大小、确认路径。
6. 编辑器运行时不联网、不依赖游戏目录；所有数据在 `editor/lib` + `editor/public/assets`。
7. 默认端口 4147；测试起服务后记得关，避免占端口。

## Git 工作流

- 仓库：https://github.com/NamelessAstral/Deadlock-Builds-Editor.git
- 集成分支：**`dev/dsh`**；功能/个人分支用 `dev/<名字>`，合并或变基前先沟通，不要互相强推
- **动手前**：`git pull --ff-only origin dev/dsh`，确认 `git status` 干净
- **改完**：跑自检 → `git add -A && git commit -m "..." && git push origin dev/dsh`
- 生成物要一起提交：`editor/lib/*.json`、`游戏信息抓取/data/`、`editor/public/assets/` 图标；保证协作方拿到一致数据
- `.kv3` 二进制由 `.gitattributes` 保护（`-text`），不要改它的换行/编码
- 提交信息风格：`Fix:` / `Feat:` / `Docs:` / `Data:` 前缀
- **本地私人内容不提交**：本机配置（`editor/config.json`）、缓存与备份（`会话工作区/api-cache/`、`legacy-editor-lib/`）、`*.lnk` 都在 `.gitignore` 里；会话笔记/临时记录放 `会话工作区/` 并加进 `.gitignore`，不要混进公开文档
- **文档面向所有读者**（人类与其他协作 agent）：不要写本地绝对路径、个人机器环境、会话历史或临时决定；这类内容放本地笔记

## 常用命令

```powershell
# Git（每次动手前 / 收尾时）
git pull --ff-only origin dev/dsh
git add -A; git commit -m "Docs: ..."; git push origin dev/dsh

# 编辑器
cd Deadlock-Builds-Editor\editor
node test/smoke.mjs          # 自检（改 kv3/proto 后必跑）
node server.mjs --open       # 或双击 start-editor.cmd

# 数据与图标（在 游戏信息抓取 目录）
cd ..\游戏信息抓取
node .\抓取脚本.mjs --cache ..\会话工作区\api-cache   # 更新数据表
node .\同步到编辑器.mjs                                # 写进 editor/lib
node .\抓图标.mjs          # 装备图
node .\抓技能图标.mjs      # 技能图
node .\抓build标签.mjs     # 标签 + 统一映射
```

## 当前待办（按优先级）

1. **配装三个图标位（tags）显示真实图标**：`editor/lib/tag-icons.json` 有 346 条 `id -> file`；
   id 可能是标准标签 / 技能图标 / 装备图标；查表渲染，查不到回退数字，悬停显示中英文名。
2. **装备选择器 / 装备行显示图标**：`public/assets/items/<devName>.png`。
3. **技能加点表显示技能图标**：`public/assets/skills/` + `data/skill-icons.json` 的 role+slot；
   狼人开大后切换 1/2/3 技能变体（Go For The Throat 直击要害 / Mauling Leap 撕咬跃击 / Tail Whack 长尾猛击）。
4. **强化类装备「强化技能」下拉**：`items.imbue / imbueTargetRule` + `skills.isUltimate`；
   按规则过滤可选技能；未选 = 整个字段不写（不是写 0）。
5. 其他：图标 alpha 策略待定；装备/类别拖拽排序；新建配装；类别尺寸编辑（见 `editor/README.md` §10）。

## 已知坑

1. KV3 的 blob 必须**链式解压**到同一块连续缓冲区（跨 blob 共享 LZ4 历史窗口），否则数据会被误判为损坏。
2. 不要按 UTF-16/32 强转打印二进制（会产生不成对代理字符，导致请求体 JSON 解析失败）。
3. Windows PowerShell 读无 BOM 的 .ps1 会按 GBK 解码 → 中文乱码；用 `-EncodedCommand`。
4. deadlock-api / 站点有速率限制：脚本已做 2–3 并发 + 间隔 + 429 退避；不要并发狂拉。
5. `(0 || 兜底)` 陷阱：技能解锁槽位 0 是合法值，判断要用 `=== undefined`。
6. 读取的存档可能含**旧版本遗留**的 tag id，映射不到时回退显示数字即可。

## 文档索引

- `editor/README.md` — 编辑器细节 + KV3/protobuf 格式 + 历史坑
- `游戏信息抓取/README.md` — 抓取管线、数据字段、图标规则、校验、增量/缓存
- `游戏信息抓取/{英雄,英雄技能,装备}对照表.md` — 脚本生成的数据表（不要手改）
- `会话工作区/` — 本地临时目录（API 缓存、旧表备份、会话笔记），**不随仓库发布**
