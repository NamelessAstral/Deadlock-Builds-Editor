# Deadlock 离线配装编辑器

在游戏外读写 Deadlock 的 `cached_hero_builds.kv3`：查看/编辑配装内容、收藏、技能加点、装备与标签图标，写回后由游戏加载。

本地网页版：Node.js 起一个只监听 `127.0.0.1` 的 HTTP 服务 + 原生前端界面。**无第三方依赖、无前端构建、不需要联网。**

> **状态：可用。** 读写全链路已在真实游戏验证（写入 → 游戏读取 → 游戏回写后与原文件逐字节一致）。视觉色值/坐标详见 [`../会话工作区/UI复刻蓝图.md`](../会话工作区/UI复刻蓝图.md)，业务不变量与当前待办详见 [`../会话工作区/状态与交接.md`](../会话工作区/状态与交接.md)。

---

## 1. 快速开始与文件路径探测

1. **关闭游戏**（必须。游戏运行时内存数据会覆盖磁盘，退出时还会整个重写文件）
2. 双击 `start-editor.cmd`（或执行 `node server.mjs --open`）
3. 浏览器打开 `http://127.0.0.1:4147`
4. 左侧选配装，点击出装顶栏或技能加点抽屉左上「编辑出装」开始编辑，改完点左侧栏「保存」

### 文件路径探测优先级

1. `config.json` 里的 `file`（如果该文件仍然存在）
2. **自动探测**：
   - Steam 根目录：注册表 `HKCU\Software\Valve\Steam\SteamPath`、`HKLM\SOFTWARE\WOW6432Node\Valve\Steam\InstallPath`、`HKLM\SOFTWARE\Valve\Steam\InstallPath`；读不到则扫 `A:–Z:` 常见路径（`Steam`、`Program Files (x86)\Steam`、`SteamLibrary\Steam` …）
   - 遍历每个根下 `userdata\<SteamID3>\1422450\remote\cfg\cached_hero_builds.kv3`
   - 排序：**有配装文件的优先 → 修改时间最新优先**
   - 账号昵称从 `<账号>\config\localconfig.vdf` 的 `PersonaName` 读取（UTF-8）
   - 按 SteamID3 去重（同一账号可能出现在多个 Steam 根下）；跳过 `userdata\0` 占位目录

左侧栏顶部「**选择文件…**」按钮可随时改：列出检测到的账号（标出哪些还没生成配装文件），最后一项「浏览本机文件…」调系统文件选择框，选中后路径写回 `config.json`。

---

## 2. `config.json` 与 CLI

```json
{
  "port": 4147,
  "file": "<Steam>\\userdata\\<SteamID3>\\1422450\\remote\\cfg\\cached_hero_builds.kv3",
  "backupDir": "<project>\\editor\\backups",
  "ui": {
    "onlyOfficial": true,
    "onlyWithBuilds": true,
    "heroSort": 2,
    "buildSort": 0,
    "openGroups": { "id64": true },
    "sideCollapsed": false
  }
}
```

> 注：`config.json` 仅作本机配置（已被 `.gitignore` 忽略）；仓库提供 [`config.example.json`](config.example.json) 作为干净模板（将 `file` / `backupDir` 留空即可自动探测）。

| 字段 | 说明 |
|---|---|
| `port` | 端口，默认 `4147`；`--port` 只影响本次运行，**不会**写回这里 |
| `file` | 配装文件路径；缺失或文件不存在时自动重新探测 |
| `backupDir` | 备份目录；缺失时默认 `editor/backups` |
| `ui.onlyOfficial` | 「仅显示可用英雄」（按 `playable` 判定，= `development_state = release`；旧数据缺该字段时退回看中文名） |
| `ui.onlyWithBuilds` | 「仅显示有配装的英雄」 |
| `ui.heroSort` | `0` 编号↑ / `1` 编号↓ / `2` 英文↑ / `3` 英文↓ |
| `ui.buildSort` | `0` 编号↑ / `1` 编号↓ / `2` 时间↑ / `3` 时间↓ |
| `ui.openGroups` | 已展开的英雄目录，键为 `id<英雄ID>`，只记录展开的 |
| `ui.sideCollapsed` | 左侧英雄列表是否折叠（默认 `false`；右侧 `inspectorCollapsed` 仅内存态，不写回 `/api/ui`） |

命令行：`node server.mjs [--port 4148] [--file <路径>] [--open]`

---

## 3. 界面与业务规则

### 3.1 主界面：复刻商店与「出装」整合页（`/` 与 `/shop.html`）
- **无顶栏全视口画布**：默认 `/` 与 `/shop.html` 进入无顶栏 `100vh` 整合页，居中 `1200×960` 复刻商店仅按浏览器窗口等比缩放，左右可折叠浮层边栏覆盖其上不挤压画布。
- **默认预览态**：加载或切换配装均默认只读预览态（`editMode: false`），点击出装顶栏或底边技能抽屉左上「编辑出装」进入编辑态；非编辑态拦截画布、检查器与技能加点改动，悬停查详情保持可用。
- **三栏模块分工**：左栏集成存档文件/保存控件（含左上角音量/静音控件）、GitHub 占位按钮与英雄配装树；中栏承载「出装（Builds）」1–12 列出装画布，以及「全部物品」6 大类过滤、武器/元灵/活力四象限与 450px 中文详情卡；右栏为全页签常驻可折叠属性检查器（出装页选类/选装自动展开，商店加装保持折叠）。
- **原版商店音效（Web Audio API）**：内置 **66** 个离线 `.mp3`（`public/assets/sounds/`）与 `js/shop-audio.js` 混音引擎，按游戏内 Source 2 dB 音量差、音高及双轨规则复刻三色悬停、页签+翻书双轨切换、搜索框点击、购买/大件叠层、技能加点、文件读写（`UI.Shop.Enter` / `Exit`）、高级模式开关（`shop_activate` / `shop_deactivate`）及高级轴增删/拖放（`shop_open` / `shop_close`）音效；左上角 GitHub 按钮左侧提供悬停展开音量条与点击静音按钮（记忆于 `localStorage`）。
- **底边 `#skillDock` 抽屉**：贴顶无顶栏结构，基础视图左侧纵列排布「编辑出装 / 高级模式 / 清空」、右侧为 0–35 级技能加点时间轴；点击「高级模式」切换至「高级编辑器」可拉高自由画布（连续 `0→76.8k` 魂魄横轴、思维导图分支、自动补前置与防重、12 格 `sellManual` 区分汰换、`4.8k` 双星、轴上拖放排序及时间快照 560px 详情卡；具体机制见 [`../会话工作区/状态与交接.md`](../会话工作区/状态与交接.md) 与 [`../会话工作区/UI复刻蓝图.md`](../会话工作区/UI复刻蓝图.md)）。
- **游戏原版字体**：`server.mjs` 自动探测本机 Deadlock `panorama/fonts/` 并通过 `/game-fonts/*` 按需提供 `Noto Sans SC` / `VALVEOracle` / `VALVEPulp` / `Radiance`（缺省自动回退系统无衬线字体）。
- **细则分工**：视觉色值、像素尺寸与卡片叠层见 [`../会话工作区/UI复刻蓝图.md`](../会话工作区/UI复刻蓝图.md)，预览态/选装/拖拽与加点交互不变量见 [`../会话工作区/状态与交接.md`](../会话工作区/状态与交接.md)。

> 注：旧版纯文字编辑页原 `public/index.html` 已脱钩归档至 `会话工作区/_归档-旧版编辑页/index.html`（已忽略，不再服务或上传）。

### 3.2 核心业务规则
- **英雄过滤例外**：勾选「仅显示可用英雄」时，未发布但已有配装的英雄仍会出现在列表里（避免配装凭空消失）。
- **`SavedLastUsed` 分区**：前端树隐藏且不可改，但 `POST /api/save` 时原样写回。
- **右键复制**：留在原英雄，新配装 ID 从 **2** 开始向上找第一个空号（1 永不分配，游戏自身新建也从 2 起）。
- **复制并发送到其他英雄**：保留原配装不动，直接复制生成新副本并改英雄归属，同时将副本的 `ability_order` 置为空消息并**删除**所有装备上的 `imbue_target_ability_id`，通过无需确认的系统 toast 提示已清空技能加点顺序与强化技能指向。**原因**：`ability_order` 与 `imbue_target_ability_id` 存的是原英雄技能 ID，原样带给新英雄会产生非法数据。子菜单英雄排序跟随左侧英雄排序。
- **收藏实现**：外层外壳 field 2（`CMsgHeroBuildPreference.favorited`：`12 00` 未收藏 / `12 02 08 01` 已收藏），切换时同时把整条配装在 `Unpublished` 与 `Favorites` 两个数组之间移动。
- **0–35 级技能加点落位算法**：
  - 解锁槽：普通技能依次占 `0 / 2 / 4` 级，大招占 `7` 级；
  - 升级加点：从 0 级向右找第一个满足 `该级技能点总数 - 已花费 ≥ 本次消耗` 的等级；点数不足或已满级拦截；
  - 加点格子图标使用 `public/assets/ability-ui/upgrade/hero_ability_pip_psd.png`（CSS `mask` 着色）。

---

## 4. 目录结构

```text
editor/
  server.mjs               本地 HTTP 服务、路径探测、模型构建、保存流程
  config.example.json      配置模板（本机 config.json 已忽略）
  start-editor.cmd         双击启动（chcp 65001 + node server.mjs --open）
  public/
    shop.html              复刻商店与「出装」整合页（默认 `/`）
    css/{shop,tooltip,builds,advanced}.css
    js/{build-store,builds-view,advanced-model,advanced-view,ability-tooltip,item-card,item-tooltip,shop-audio,shop-filters,shop-app}.js
    assets/
      ability-ui/{upgrade,frames,tooltip}/  技能加点 UI 46（upgrade 13 / frames 14 / tooltip 19）
      heroes/              88 张可用英雄双套现行头像（44 `*_mm.png` + 44 `*_sm.png`）
      items/               156 张装备商店图（PNG，按 devName 命名）
      skills/              179 张技能图标（44×4 主图 + 希尔芙狼人变体 3 张）
      builds/              14 张配装标准标签（SVG）
      shop/{bg,cards,ui}/  商店背景 14 / 卡片底图 19 / 商店 UI 62
      sounds/              66 个离线原版商店/加点音效（.mp3）
      tooltips/            信息卡片底图 / 页眉 / 箭头 22
      properties/          公用属性图标 90（88 API + 2 VPK 独占）
  lib/
    kv3.mjs                KV3 文本读写 + 二进制 v5 解码/编码（含 LZ4）
    proto.mjs              CMsgHeroBuild 与外壳的 protobuf 编解码（保留未知字段）
    entries.mjs            从 blob 中提取 buildId / heroId / 标题 / 外壳字段
    heroes.json            65 英雄（含 playable / minimapIcon / smallIcon，勿手改）
    items.json             156 标准装备（含 id / cat / imbue / imbueTargetRule，勿手改）
    skills.json            44 可用英雄 × 4 技能（含 numerical abilityId / isUltimate，勿手改）
    tag-icons.json         346 条配装图标位映射（14 标签 + 176 技能 + 156 装备，勿手改）
    shop-items.json        156 装备中文详情、disabledOnHeroes/requiresChargedAbility 与 46 过滤标签（勿手改）
    skill-details.json     179 技能离线中文详情、hasCharges、subAbility 与 propertyUpgrades（勿手改）
  backups/                 默认备份目录（保留最近 20 份，已忽略）
  test/
    smoke.mjs              编解码自检
    advanced-model.test.mjs 高级模式引擎单元测试（16 项）
    binary.kv3             自检样本（游戏写出的二进制 KV3）
    expected-text.kv3      自检基准（游戏验证过的文本 KV3）
```

---

## 5. 服务端 API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/` | 默认返回整合页 `shop.html` |
| GET | `/shop.html` | 返回商店复刻与「出装」编辑器整合页 `shop.html` |
| GET | `/css/<文件>` / `/js/<文件>` | 模块化静态样式与脚本（带路径穿越防护） |
| GET | `/assets/<文件>` | 静态素材（含 `.svg/.png/.jpg/.webp` 图片与 `.mp3/.ogg/.wav` 音频，仅限 `public/assets` 并带路径穿越防护） |
| GET | `/game-fonts/<文件名>` | 按需从本机 Deadlock 目录提供原版 `.ttf/.otf` 字体（白名单单段文件名，未装游戏返回 404） |
| GET | `/api/shop-data` | 返回中文商店全量装备、46 项过滤树与染色表（读取 `lib/shop-items.json`） |
| GET | `/api/skill-details` | 返回 179 条技能（176 基础 + 3 狼人变体）离线中文详情与升级文案（读取 `lib/skill-details.json`） |
| GET | `/api/state?file=...` | 解析文件并返回完整模型（entries / heroes / items / skills / tagIcons / ui / backupDir） |
| POST | `/api/save` | 接收整个模型，校验后写回 |
| POST | `/api/ui` | 保存界面状态（`onlyOfficial` / `onlyWithBuilds` / `heroSort` / `buildSort` / `openGroups` / `sideCollapsed`） |
| GET | `/api/profiles` | 检测到的 Steam 账号列表（`persona` / `steamId3` / `file` / `exists`） |
| GET | `/api/browse` | 弹系统文件选择框，返回所选文件路径 |
| GET | `/api/pick-folder` | 弹系统文件夹选择框，返回所选目录 |
| POST | `/api/backupdir` | 设置备份目录，并把旧目录里的备份迁移过去 |
| GET | `/api/text` | 以文本 KV3 形式 dump 当前文件（调试用） |

> **弹系统对话框的实现坑**：用 `powershell -EncodedCommand`（脚本 UTF-16LE + base64）而不是写 `.ps1` 文件。Windows PowerShell 5.1 读**无 BOM 的 `.ps1`** 会按系统 ANSI 代码页（GBK）解码，中文会变成「閫夋嫨」。选择结果写在 UTF-8 临时文件里再读回，避免控制台输出编码问题。

---

## 6. 保存流程（`server.mjs → saveModel`）

1. **校验**：检查**同一配装内是否有重复装备**（跨类别），有则拒绝保存并列出「英雄 · #配装ID · 名字 → 哪件装备出现在哪几个类别」。
2. **逐条重建 blob**：
   - 可解析：`encodeProto({ hero_build, __unknown: extras 的 hex }, BUILD_ENTRY)`（未知字段逐字节还原）
   - 不可解析：用加载时缓存的原始字节
3. **覆盖数组**：覆盖三个数组；若前端带回 `lastUsed` 则一并覆盖。
4. **KV3 编码**：`encodeBinaryKV5(root, { compress: true })` 整体序列化。
5. **安全检查**：输出不足原文件 50%，或所有 blob 总字节为 0 → 中止，原文件不动。
6. **带时间戳备份**到 `backupDirPath()`（默认 `editor/backups`，保留最近 20 份）。
7. **原子写入**：写 `<文件>.tmp` → 回读解析校验 → `rename` 替换；校验失败删临时文件、原文件不动。
8. 返回分区计数与备份路径。

> 编辑器写出的文件比游戏写的大（因为游戏引擎跨 blob 共享 LZ4 压缩窗口）。游戏启动读入后会用自身压缩器重写，体积恢复正常。

---

## 7. 文件格式笔记（KV3 / protobuf，接手必读）

### KV3 容器
- 二进制 **KV3 v5**，LZ4 压缩；未压缩变体引擎也接受（实测）。
- 布局：120 字节头 + buffer1（字符串表）+ buffer2（lane / 类型流 / blob 长度表）+ blob 数据 + trailer `0xFFEEDD00`。

### ⚠ blob 的 LZ4 是「跨段链式」的
所有 blob 的压缩帧共用一个历史窗口，**后面的 blob 可以回引用前面 blob 已解压的字节**。必须把所有 blob 解到同一块连续缓冲区（`lz4FrameInto(frame, dst, dstOffset)`），否则每条 blob 只能解出开头几个字节、后面全是 0——这个 bug 曾导致「文件损坏」「配装读不出」的一连串误判。

### 每条 blob = 外壳 + `CMsgHeroBuild`
```text
0a <len>              field 1：CMsgHeroBuild
  08 <hero_build_id>  field 1
  10 <hero_id>        field 2
  18 <author>         field 3
  20 <timestamp>      field 4  ← 编辑器里的「更新于」
  2a <name>           field 5
  32 <description>    field 6
  40 <version>        field 8（编辑器里的「版本」）
  48 <origin_build_id> field 9（复制来源的配装 ID）
  52 <details>        field 10（类别 / 装备 / 加点）
  58 <tags>           field 11：图标，3 个数字
12 00 | 12 02 08 01   field 2（外壳）：收藏状态 0 / 1
18 00                 field 3（外壳）
40 00                 field 8（外壳）
```

- 外壳 field 2/3/8 未建模，按原始 hex 字节保留（`extras`）。
- 字段 11（`tags`）= 界面上的 3 槽图标位；无该字段时显示空/无，`[0,0,0]` 原样保留。
- 类别尺寸：`BuildModCategory.width / height`（浮点，像素，支持拖拽缩放/整理/编辑）。
- 高级模式内嵌配置：`Advance Build Editor Cache`（`optional: true`）类别的 `description`（UTF-8 protobuf 字符串）末尾承载 `[高级编辑器数据]\n<<ABE1:<Base64URL>>>` 路线与分支编码，可随配装完整保存并在上传分享后继续还原，无需外置侧车文件。
- 技能加点：`details.ability_order.currency_changes[]`
  - `currency_type` `1` = 升级，`2` = 解锁
  - `delta` `-1` / `-2` / `-5` = T1 / T2 / T3
  - **等级不落盘**，由数组顺序 + 第 3.2 节算法反推
  - 「未加点」= 保留一个空的 `ability_order` 消息

### 游戏行为
- 编辑前必须关游戏；游戏启动时读该文件并用自身压缩器重写；
- 实测：写入内容等价、仅压缩流不同的文件，游戏能完整读取，退出后写回**与原文件逐字节一致**。

---

## 8. 数据表契约（`editor/lib/*.json`）

`editor/lib/` 下 6 张数据文件均由 [`../游戏信息抓取/`](../游戏信息抓取/README.md) 生成，**不要手改**（跑 `node .\同步到编辑器.mjs` 会先备份到 `会话工作区/legacy-editor-lib/` 再覆盖）。

| 文件 | 内容 | 来源 |
|---|---|---|
| `heroes.json` | 65 英雄：`heroField`(id) / `heroKey` / `englishName` / `zhName` / `playable` / `devState` / `minimapIcon` / `smallIcon` | `deadlock-api` `/v1/assets/heroes` + 本地化 + 头像清单 |
| `items.json` | 156 标准装备：`id` / `devName` / `englishName` / `zhName` / `name` / `cat` / `category` / `tier` 1–4 / `isActive` / `activation` / `imbue` / `imbueZh` / `imbueTargetRule` | `deadlock-api` `/v1/assets/items` + 本地化 |
| `skills.json` | 44 可用英雄 × 4 技能：`abilityId` / `devName` / `englishName` / `name`(中文) / `isUltimate` | `deadlock-api` heroes `signature1..4` + 本地化 |
| `tag-icons.json` | 346 条配装图标位映射（14 标准标签 + 176 技能 + 156 装备） | `/v1/assets/build-tags` + 本地化 + 图标清单 |
| `shop-items.json` | 156 装备中文详情、属性映射、缩放大招、`disabledOnHeroes` / `requiresChargedAbility` 与 46 项官方过滤（纯中文码点序） | 简体中文 API 缓存 + `items.json` + `shop-assets.json` + 可选 VPK `abilities.vdata` |
| `skill-details.json` | 179 技能离线中文详情（176 基础 + 3 希尔芙狼人变体）、`headerStats`、分段文本、`hasCharges`、`subAbility` 与 `propertyUpgrades` | 简体中文 API 缓存 + `abilities.json` + 技能与商店素材清单 |

---

## 9. 自检（`smoke.mjs` & `advanced-model.test.mjs`）

```powershell
cd Deadlock-Builds-Editor\editor
node test\smoke.mjs
node test\advanced-model.test.mjs
```

- `smoke.mjs`（6/6 全通过，**改 `kv3.mjs` / `proto.mjs` 后必跑**）：二进制 KV3 解码 → 文本比对、文本再解析一致性、blob protobuf 往返字节一致。
- `advanced-model.test.mjs`（16/16 全通过，**改 `advanced-model.js` 后必跑**）：基于真实 156 装备与 `KV3 + Protobuf` 往返验证复合前置补全、防同路径重复前置、子分支占用拦截、跨系 `4.8k` 双星、12 格 `sellManual` 区分汰换与拖放排序不变量。

---

## 10. 结构性约束与历史坑

- **结构性约束**：
  - 「上次使用」（`SavedLastUsed`）分区前端隐藏、保存时原样写回；
  - 被剔除的旧版/街头乱斗装备（`tier 5` / 不可购买）在加载历史存档时保留 `.mod-card-unknown` 只读展示以防丢失引用；
  - 当前待办事项统一维护在 [`../会话工作区/状态与交接.md`](../会话工作区/状态与交接.md)。
- **历史坑（编辑器核心）**：
  1. **blob 必须链式解压**（第 7 节），这是之前所有「数据损坏」误判的根源
  2. **保存时注意外壳**：早期版本把内层 `CMsgHeroBuild` 当外层编码，会把每条 blob 编成空
  3. **写入前必须备份 + 原子替换**：目标是 Steam `userdata` 下的真实存档
  4. **测试服务器要及时关**：`--port` 起的实例不会自动退出，容易占端口
  （跨模块全局坑见 [`../README.md`](../README.md)：「不要按 UTF-16/UTF-32 强转打印二进制」「PowerShell 5.1 无 BOM `.ps1` 中文乱码用 `-EncodedCommand`」「`UNLOCK_SLOTS[0] = 0` 必须用 `=== undefined` 判断」）

---

## 11. 环境

- Windows + Node.js（PATH 里可直接 `node`）
- 无 npm 依赖，不联网
- 默认端口 `4147`（仅监听 `127.0.0.1`）
