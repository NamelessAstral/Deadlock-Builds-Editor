# 贡献者与开发者指南（CONTRIBUTING）

欢迎参与 **Deadlock-Builds-Editor**！本文档从原交接版 README 重构而来，面向希望修改编辑器功能、维护游戏版本数据或打包桌面版的开发者。

> 普通玩家请返回 [`README.md`](README.md)。

---

## 1. 环境准备（按参与场景分级）

本仓库**不包含**任何第三方大体积工具（如 `Source2Viewer-CLI`）、运行时环境或临时缓存；这些目录均已在 `.gitignore` 中忽略（本地统一放在 `.local/` 下）。

| 你的参与场景 | 需要准备什么 | 是否需要 Deadlock 客户端 | 是否需要 `Source2Viewer-CLI` |
|---|---|---:|---:|
| **修改编辑器前后端 / 修复 UI 或逻辑** | Node.js 18+（零 npm 依赖） | ❌ 不需要 | ❌ 不需要 |
| **常规数值补丁更新（`patch`）** | Node.js 18+ | ⚠️ 可选（无客户端时回退 API `schinese`） | ❌ 不需要 |
| **新英雄 / 新装备大版本更新（`major`）** | Node.js 18+ | ⚠️ 推荐（用于最新中文译名） | ❌ 不需要 |
| **重提 11 张 VPK 独占 UI 贴图或解析 `abilities.vdata`** | Node.js 18+ + **`Source2Viewer-CLI`** | ✅ 需要 | ✅ **需要额外准备** |
| **编译桌面壳 / 打包 Windows Release** | Windows 10/11 + .NET SDK（8/10）+ Node.js 18+ | ❌ 不需要 | ❌ 不需要 |

### 额外准备 `Source2Viewer-CLI` 的方式（仅 VPK 解包场景）

`scripts/extract-vpk-assets.mjs` 用于从本机 `pak01_dir.vpk` 提取 11 张 `deadlock-api` 未收录的 UI 贴图（约 160 MB 工具体积，**绝不提交进 Git**）。

1. 前往官方 Releases 下载 `Source2Viewer-CLI`（Windows x64）：
   <https://github.com/ValveResourceFormat/ValveResourceFormat/releases>
2. 选择以下**任一**方式让脚本自动发现：
   - 解压到仓库内的 `.local/tools/Source2Viewer-CLI/Source2Viewer-CLI.exe`（已被 `.gitignore` 忽略，推荐）；
   - 设置环境变量 `SOURCE2VIEWER_CLI=<Source2Viewer-CLI.exe 完整路径>`；
   - 将所在目录加入系统 `PATH`；
   - 或运行脚本时显式传入 `--cli <路径>`。

---

## 2. 目录结构与数据链路

```text
Deadlock-Builds-Editor/
  README.md                 面向玩家与访客的项目主页
  CONTRIBUTING.md           本文件（开发者与贡献者入口）
  package.json              零依赖命令别名（start / test / update / build）
  LICENSE                   MIT 协议 + Valve 资产版权声明
  editor/                   离线配装编辑器（Node.js HTTP 服务 + 原生前端）
    server.mjs              HTTP 服务、Steam 探测、模型构建、原子保存
    config.example.json     配置模板（本机 config.json 已忽略）
    start-editor.cmd        Windows 开发调试用双击启动脚本
    public/                 shop.html、css/、js/、assets/（离线图片与 66 个 mp3）
    lib/{kv3,proto,entries}.mjs
    lib/*.json              自动生成的数据表（禁止手改！）
    test/                   smoke.mjs（6 项）与 advanced-model.test.mjs（62 项）
  launcher/                 Windows x64 WebView2 原生薄壳（C# / net48）
  scripts/                  数据抓取、详情生成、同步与打包管线
    update-data.mjs         一键总控（支持 patch / major / full-ui + Diff 报告）
    build-release.mjs       一键编译桌面壳 + 组装全量/核心/资源三层 Zip、SHA256 与 update-manifest.json
    data/                   结构化数据、清单与 snapshot.json
    reference/              自动生成的英雄 / 技能 / 装备对照表 Markdown
  docs/                     深度文档（见文末文档路由）
  .local/                   本地忽略目录（api-cache / tools / icon-cache / release 等）
```

### 数据生产链路

```text
deadlock-api /v1/assets/{items,heroes,build-tags} ─┐
本机本地化   resource/localization/**/*.txt       ─┴─→ scripts/fetch-core.mjs           → scripts/data/{heroes,abilities,items,snapshot}.json
本机 VPK     pak01_dir.vpk (Source2Viewer-CLI)     ───→ scripts/extract-vpk-assets.mjs → editor/public/assets/{ability-ui,properties}/
                                                        scripts/fetch-*.mjs            → editor/public/assets/ + 清单
                                                        scripts/build-{shop-data,skill-details}.mjs → scripts/data/{shop-items,skill-details}.json
                                                        scripts/sync-to-editor.mjs     → editor/lib/*.json（写前自动备份至 .local/legacy-editor-lib/）
```

---

## 3. 常用命令

```powershell
# 编辑器与自检
npm start                                                      # 启动服务并打开 http://127.0.0.1:4147
npm test                                                       # 必过：smoke.mjs 6/6 + advanced-model.test.mjs 62/62
node editor/server.mjs --file editor/test/binary.kv3 --port 0 --config .local/tmp-config.json  # 临时探活（不污染本机 config.json）

# 数据更新（详细说明见 docs/UPDATING-DATA.md）
npm run update:patch                                           # 常规数值补丁（复用缓存；加 -- --refresh 强制重拉）
npm run update:major                                           # 新英雄/新装备大版本（自动增量抓缺失图标）
node scripts/update-data.mjs --mode patch --offline            # 纯离线重生成并自检

# 桌面版打包
dotnet build launcher/DeadlockBuildsEditor.csproj -c Release   # 仅编译桌面壳
npm run build:release                                          # 产出 .local/release/ 下的便携目录、三层 .zip（win-x64/core/assets）、.sha256 与 update-manifest.json
```

---

## 4. 全局关键约定（改代码前必读）

1. **`editor/lib/*.json` 是生成物，禁止手改**：改 `scripts/` 后运行 `node scripts/sync-to-editor.mjs`（覆盖前自动备份到 `.local/legacy-editor-lib/`）。
2. **图标只存原样字节**：不缩放、不重编码、不转 JPEG；调色板 PNG 只校验签名与 IHDR 尺寸。
3. **技能图标口径**：只抓 `development_state = release` 的可用英雄 × 4 主图；唯一例外是希尔芙（Silver）狼人开大 1/2/3 技能 3 张变体。
4. **真实存档写回铁律**：写回前必须关游戏；改动保存或编解码逻辑后必跑 `node editor/test/smoke.mjs` 与 `node editor/test/advanced-model.test.mjs`。
5. **核心编辑离线独立运行**：编辑过程不联网、不依赖游戏目录（仅 `/game-fonts/*` 按需读取本机字体，缺失时回退系统字体）；联网仅限于可选的检查与下载 GitHub Release 更新。
6. **端口与配置隔离**：临时探测务必传 `--config <临时路径>`（推荐 `--port 0` 自动分配端口），测试完立即关闭进程，严禁污染本机 `editor/config.json`。
7. **清理文件走回收站**（Windows 本地维护约定）：使用 `Microsoft.VisualBasic.FileIO.FileSystem` + `SendToRecycleBin`，删前确认路径与大小，删后核验 `$RECYCLE.BIN`。

---

## 5. 全局已知坑

1. **KV3 跨段链式解压**：所有 blob 的压缩帧共用一个 LZ4 历史窗口，必须解压到同一块连续缓冲区，否则会被误判为文件损坏。
2. **禁止按 UTF-16/UTF-32 强转打印二进制数据**：会产生不成对代理字符，导致 JSON 解析异常。
3. **Windows PowerShell 5.1 编码**：读无 BOM 的 `.ps1` 会按 GBK 解码导致中文乱码；`editor/server.mjs` 调系统对话框使用 `-EncodedCommand`。
4. **`deadlock-api` 与 CDN 限流**：脚本已内置 2–3 并发 + 间隔 + 429 退避，不要强开高并发。
5. **`(0 || 兜底)` 陷阱**：技能解锁槽位 `0` 与高级轴 `PROG_SOULS_NUM[0] = 0` 都是合法值，判定必须用 `=== undefined`。
6. **旧版本遗留 tag id**：读取真实存档可能遇到未知 tag id，映射不到时前端回退显示数字。

---

## 6. 文档路由

| 你的任务 | 必读文档 | 说明 |
|---|---|---|
| 了解当前进度、待办与业务不变量 | [`docs/HANDOFF.md`](docs/HANDOFF.md) | 接手必读：模块分工、最近变更、不变量与验证清单 |
| 更新游戏版本数据 / 处理本地化滞后 | [`docs/UPDATING-DATA.md`](docs/UPDATING-DATA.md) | `patch` / `major` / `full-ui` 流程、Actions PR、生肉英文处理 |
| 修改 `editor/` 后端、配置、KV3/protobuf、API | [`editor/README.md`](editor/README.md) | 架构、`config.json`、`ui.advanced`、保存流程与二进制格式 |
| 修改商店/出装/详情卡/高级轴 UI 与音效 | [`docs/UI-BLUEPRINT.md`](docs/UI-BLUEPRINT.md) | Panorama → Web CSS 视觉与 Web Audio 音效参数唯一真相源 |
| 使用单个抓取脚本 / 核对筛选与染色规则 | [`scripts/README.md`](scripts/README.md) | 各脚本参数、数据源、兜底与校验口径 |
| 核对 0 引用旧素材清理与防误删白名单 | [`docs/ASSET-AUDIT.md`](docs/ASSET-AUDIT.md) | 按需查阅 |
