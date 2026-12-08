# Deadlock 离线配装编辑器

在游戏外读写 Deadlock 的 `cached_hero_builds.kv3`：查看/编辑配装内容、收藏、技能加点、装备，
写回后由游戏加载。

本地网页版：Node.js 起一个只监听 `127.0.0.1` 的 HTTP 服务 + 单页界面。
**无第三方依赖、无前端构建、不需要联网。**

> **状态：可用。** 读写全链路已在真实游戏上验证（写入 → 游戏读取 → 游戏回写后与原文件逐字节一致）。

---

## 1. 快速开始

1. **关闭游戏**（必须。游戏运行时内存数据会覆盖磁盘，退出时还会整个重写文件）
2. 双击 `start-editor.cmd`
3. 浏览器自动打开 http://127.0.0.1:4147 （没自动打开就手动访问）
4. 左侧选配装，右侧编辑，改完点「保存」

### 文件路径怎么来的

启动时按优先级决定要加载哪个 `cached_hero_builds.kv3`：

1. `config.json` 里的 `file`（如果该文件仍然存在）
2. **自动探测**：
   - Steam 根目录：注册表 `HKCU\Software\Valve\Steam\SteamPath`、
     `HKLM\SOFTWARE\WOW6432Node\Valve\Steam\InstallPath`、`HKLM\SOFTWARE\Valve\Steam\InstallPath`；
     读不到就扫 A:–Z: 的常见路径（`Steam`、`Program Files (x86)\Steam`、`SteamLibrary\Steam` …）
   - 遍历每个根下 `userdata\<SteamID3>\1422450\remote\cfg\cached_hero_builds.kv3`
   - 排序：**有配装文件的优先 → 修改时间最新优先**
   - 账号昵称从 `<账号>\config\localconfig.vdf` 的 `PersonaName` 读取（UTF-8）
   - 按 SteamID3 去重（同一账号可能出现在多个 Steam 根下）；跳过 `userdata\0` 占位目录

顶部「**选择文件…**」按钮可随时改：

- 列出检测到的账号（标出哪些还没生成配装文件）
- 最后一项「浏览本机文件…」调系统文件选择框
- 选中后路径写回 `config.json`，下次直接用

---

## 2. config.json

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
    "openGroups": { "id64": true }
  }
}
```

> 注：`config.json` 仅作本机配置（已被 `.gitignore` 忽略）；仓库提供 `config.example.json` 作为干净模板（将 `file` / `backupDir` 留空即可自动探测）。

| 字段 | 说明 |
|---|---|
| `port` | 端口，默认 4147；`--port` 只影响本次运行，**不会**写回这里 |
| `file` | 配装文件路径；缺失或文件不存在时自动重新探测 |
| `backupDir` | 备份目录；缺失时默认 `editor/backups` |
| `ui.onlyOfficial` | 「仅显示可用英雄」（按英雄数据里的 `playable` 判定，= 游戏数据 `development_state = release`；旧数据没有该字段时退回看中文名） |
| `ui.onlyWithBuilds` | 「仅显示有配装的英雄」 |
| `ui.heroSort` | 0 编号↑ / 1 编号↓ / 2 英文↑ / 3 英文↓ |
| `ui.buildSort` | 0 编号↑ / 1 编号↓ / 2 时间↑ / 3 时间↓ |
| `ui.openGroups` | 已展开的英雄目录，键为 `id<英雄ID>`，只记录展开的 |

命令行：`node server.mjs [--port 4148] [--file <路径>] [--open]`

---

## 3. 界面功能

### 左侧列表
- 按**英雄分组**的折叠目录，默认折叠；展开状态持久化
- 目录标题：灰字英雄ID + 中文名 + 灰色英文名，右侧「N 条 · ★收藏数」
- 过滤器：`仅显示可用英雄`、`仅显示有配装的英雄`（都默认勾选，状态持久化）
  - 「可用英雄」= 英雄数据 `playable` 为真（当前 44 个）；未发布 / 已禁用 / 测试英雄默认隐藏
  - 例外：**未发布但有配装的英雄仍会出现在列表里**（避免配装凭空消失）
- 排序按钮：英雄 4 种、配装 4 种，点击循环切换（状态持久化）
- 搜索：匹配标题 / 英雄名 / 配装 ID
- 「上次使用」(`SavedLastUsed`) 分区**隐藏**：不展示不可改，但保存时原样写回
- 每条配装右侧 ☆/★：切换收藏
- **右键菜单**：复制 / 发送到其他英雄（二级菜单）/ 删除
  - 复制：留在原英雄，新配装 ID 从 **2** 开始向上找第一个空号（1 永不分配，游戏自身新建也从 2 起）
  - 发送到其他英雄：先弹确认框提示「会清空技能加点顺序，以及装备上设置的强化技能」，
    确认后改英雄归属，并把 `ability_order` 置为空消息（与「未加点」状态一致），
    同时删除所有装备上的 `imbue_target_ability_id`（强化技能指向）。
    **原因**：技能点和强化技能都是绑定具体英雄的——`ability_order` 里的 `ability_id`、
    装备上的 `imbue_target_ability_id` 存的是该英雄的技能 ID。原样带过去会让 B 英雄的配装里
    出现 A 英雄的技能点 / 强化指向，属于非法数据（游戏里可能直接不认或表现异常），
    所以跨英雄发送时统一清空；想保留原配装就先用「复制」留一份，再发送副本。
  - 子菜单里英雄的排列顺序跟随左侧的「英雄排序」按钮（编号正逆 / 英文正逆）

### 右侧编辑器（自上而下）
1. **出装名称 / 出装描述**，元信息行：分区[序号] · #配装ID · 英雄 · 版本 · 更新于 · 字节数 · 外壳字段
2. **技能点分配顺序**（横排表，见下）
3. **类别**：每个类别卡片含名称/可选/删除、描述、装备列表、`+ 添加装备`、右下角「宽 × 高」

> 英雄 ID / 配装 ID **不允许手改**（会被复制/发送/收藏等操作正确改写）；
> 图标（`tags` 三个数字）只读显示在标题行右侧。

### 技能点分配顺序（横排表）
- 顶部三行参考表头，**始终画满 0–35 级**（没加点也能当参考表）：
  `魂魄` / `恩赐等级` / `技能点总数`（后者标出「解锁1/解锁2/解锁3/大招」槽位）
- 左侧竖列是**技能名按钮**，点一下给该技能加下一级：解锁 → T1 → T2 → T3
- 单元格显示：
  - 解锁：圆角深底（`#181A1A`）+ 紫色（`#CE91FF`）技能点图标
  - 加点：同底 + 米色（`#BDB1A0`）图标 + 消耗点数（1 / 2 / 5）
  - 图标素材：`public/assets/ap_icon_unfilled.svg`，用 CSS `mask` 着色，换色只改 `color`
- 卡片右上角「清空」：确认后把该配装的 `ability_order` 清空
- 加点落位的算法：
  - 解锁槽：普通技能依次占 0 / 2 / 4 级，大招占 7 级
  - 加点：从 0 级向右找第一个满足 `该级技能点总数 - 已花费 ≥ 本次消耗` 的等级
  - 技能点不足或该技能已满级 → 拦下操作，写入会被拒绝，避免产生非法数据

### 装备编辑
- 每行：序号 + **装备名按钮（只读）** + 注释输入框（自动换行增高）+ 删除
- 点装备名 → 装备选择器：武器 / 元灵 / 活力 三个页签，各自配色，
  每页签按 Ⅰ Ⅱ Ⅲ Ⅳ 分级；单击选中、**双击直接确认**、确定/取消/✕/Esc/点遮罩关闭
  - **本配装已用过的装备会置灰禁用**（同一套配装里每件装备只能出现一次，跨类别也算）
  - 替换模式下当前那一格不算占用
  - 确定在左、取消在右（Windows 习惯）
- 装备名上**右键**：
  - **改变顺位**：列出本类别装备，选中目标位置后把当前装备移到该位置（后续依次后移）
  - **发送到其他类别**：列出所有类别，选中后连注释一起移动到目标类别**末位**
- 注释在替换装备时会**保留**（沿用原来的对象，只改 `ability_id`）——这是有意为之，
  如需改成"替换即清空注释"只需改 `applyPicker`

### 收藏的实现
收藏状态在外层外壳的 **field 2**（`CMsgHeroBuildPreference.favorited`）：

```
12 00            未收藏
12 02 08 01      已收藏
```

切换时同时把整条配装在 `Unpublished` 与 `Favorites` 两个数组之间移动，并标记未保存。

---

## 4. 目录结构

```
editor/
  server.mjs               本地 HTTP 服务、路径探测、模型构建、保存流程
  config.json              端口 / 文件路径 / 备份目录 / 界面状态
  start-editor.cmd         双击启动（chcp 65001 + node server.mjs --open）
  public/
    index.html             单页界面（HTML + CSS + 原生 JS 全内联，无构建）
    assets/
      ap_icon_unfilled.svg 技能点图标（CSS mask 着色）
      items/               156 张装备商店图（PNG，按 devName 命名，由 游戏信息抓取/抓图标.mjs 生成）
      skills/              179 张技能图标（44 可用英雄 × 4 主图 + 狼人开大变体 3 张，由 游戏信息抓取/抓技能图标.mjs 生成）
      builds/              14 张配装标准标签 SVG（由 游戏信息抓取/抓build标签.mjs 生成）
  lib/
    kv3.mjs                KV3 文本读写 + 二进制 v5 解码/编码（含 LZ4）
    proto.mjs              CMsgHeroBuild 与外壳的 protobuf 编解码（保留未知字段）
    entries.mjs            从 blob 中提取 buildId / heroId / 标题 / 外壳字段
    heroes.json            65 个英雄：heroField / heroKey / englishName / zhName / playable / devState
    items.json             156 件标准装备：id(数值 ability_id) / devName / englishName / zhName / name / cat(中文类别) / category / tier / isActive / activation / imbue / imbueZh / imbueTargetRule
    skills.json            44 个英雄 × 4 技能：abilityId(数值) / devName / englishName / name(中文) / isUltimate
    tag-icons.json         346 条配装图标位映射：id -> { kind: tag|ability|item, class_name, englishName, zhName, file }
  backups/                 默认备份目录（保留最近 20 份）
  test/
    smoke.mjs              自检脚本
    binary.kv3             自检样本（游戏写出的二进制 KV3）
    expected-text.kv3      自检基准（游戏验证过的文本 KV3）
```

---

## 5. 服务端 API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/` | 返回 index.html |
| GET | `/assets/<文件>` | 静态素材（仅 public/assets，带路径穿越防护） |
| GET | `/api/state?file=...` | 解析文件并返回完整模型（entries / heroes / items / skills / ui / backupDir） |
| POST | `/api/save` | 接收整个模型，校验后写回 |
| POST | `/api/ui` | 保存界面状态（过滤器 / 排序 / 展开的目录） |
| GET | `/api/profiles` | 检测到的 Steam 账号列表（persona / steamId3 / file / exists） |
| GET | `/api/browse` | 弹系统文件选择框，返回所选文件路径 |
| GET | `/api/pick-folder` | 弹系统文件夹选择框，返回所选目录 |
| POST | `/api/backupdir` | 设置备份目录，并把旧目录里的备份迁移过去 |
| GET | `/api/text` | 以文本 KV3 形式 dump 当前文件（调试用） |

> **弹系统对话框的实现坑**：用 `powershell -EncodedCommand`（脚本 UTF-16LE + base64）而不是写 `.ps1` 文件。
> Windows PowerShell 5.1 读**无 BOM 的 .ps1** 会按系统 ANSI 代码页（GBK）解码，中文会变成「閫夋嫨」。
> 选择结果写在 UTF-8 临时文件里再读回，避免控制台输出编码问题。

---

## 6. 保存流程（server.mjs → saveModel）

1. 校验：检查**同一配装内是否有重复装备**（跨类别），有则拒绝保存并列出
   「英雄 · #配装ID · 名字 → 哪件装备出现在哪几个类别」
2. 逐条重建 blob
   - 可解析：`encodeProto({ hero_build, __unknown: extras 的 hex }, BUILD_ENTRY)`（未知字段逐字节还原）
   - 不可解析：用加载时缓存的原始字节
3. 覆盖三个数组；若前端带回 `lastUsed` 则一并覆盖
4. `encodeBinaryKV5(root, { compress: true })` 整体序列化
5. **安全检查**：输出不足原文件 50%，或所有 blob 总字节为 0 → 中止，原文件不动
6. **带时间戳备份**到 `backupDirPath()`（默认 `editor/backups`，保留最近 20 份）
7. **原子写入**：写 `<文件>.tmp` → 回读解析校验 → `rename` 替换；校验失败删临时文件、原文件不动
8. 返回分区计数与备份路径

界面在保存前会弹确认框（目标路径 + 各分区条数）。保存后状态栏提示「启动游戏后生效」。

> 我们写出的文件比游戏写的大（我们的 LZ4 压缩率不如引擎，因为引擎跨 blob 共享压缩窗口）。
> 游戏启动读入后会用自己的压缩器重写，体积恢复正常。

---

## 7. 文件格式笔记（接手必读）

### KV3 容器
- 二进制 **KV3 v5**，LZ4 压缩；未压缩变体引擎也接受（实测）
- 布局：120 字节头 + buffer1（字符串表）+ buffer2（lane / 类型流 / blob 长度表）+ blob 数据 + trailer `0xFFEEDD00`

### ⚠ blob 的 LZ4 是「跨段链式」的
所有 blob 的压缩帧共用一个历史窗口，**后面的 blob 可以回引用前面 blob 已解压的字节**。
必须把所有 blob 解到同一块连续缓冲区（`lz4FrameInto(frame, dst, dstOffset)`），
否则每条 blob 只能解出开头几个字节、后面全是 0——这个 bug 曾导致「文件损坏」「配装读不出」的一连串误判。

### 每条 blob = 外壳 + CMsgHeroBuild
```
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

- 外壳 field 2/3/8 未建模，按原始 hex 字节保留（`extras`）
- 字段 11（tags）= 界面上的「图标」；实测与游戏里改图标一一对应；无该字段时显示「无」，`[0,0,0]` 原样显示
- 类别尺寸：`BuildModCategory.width / height`（浮点，像素），编辑器只读显示
- 技能加点：`details.ability_order.currency_changes[]`
  - `currency_type` 1 = 升级，2 = 解锁
  - `delta` -1 / -2 / -5 = T1 / T2 / T3
  - **等级不落盘**，由数组顺序 + 上面的算法反推
  - 「未加点」= 保留一个空的 `ability_order` 消息

### 游戏行为
- 编辑前必须关游戏
- 游戏启动时读这个文件并用自身压缩器重写（体积会变回正常）
- 实测：写入内容等价、仅压缩流不同的文件，游戏能完整读取，退出后写回**与原文件逐字节一致**

---

## 8. 数据表来源与更新

`editor/lib/` 下的四张数据文件（`heroes.json` / `items.json` / `skills.json` / `tag-icons.json`）都由 `Deadlock-Builds-Editor/游戏信息抓取/` 自动生成，**不要手改**（会被下次同步覆盖）。

改数据请改 `游戏信息抓取/data/` 或抓取脚本，再跑 `同步到编辑器.mjs`。项目总览与协作约定见 [`../README.md`](../README.md)。

| 文件 | 内容 | 来源 |
|---|---|---|
| `heroes.json` | 65 个英雄：heroField(id) / heroKey(内部开发名) / englishName / zhName / playable / devState | deadlock-api `/v1/assets/heroes` + 本机游戏本地化 |
| `items.json` | 156 件标准模式装备：id(数值 ability_id) / devName / englishName / zhName / name / cat(武器·活力·元灵) / category(Weapon·Vitality·Spirit) / tier 1–4 / isActive / activation / imbue / imbueZh / imbueTargetRule | deadlock-api `/v1/assets/items` + 本地化 |
| `skills.json` | 44 个可用英雄 × 4 技能：abilityId(数值) / devName / englishName / name(中文) | deadlock-api heroes 的 signature1..4 + 本地化 |
| `tag-icons.json` | 346 条配装图标位映射（14 标准标签 + 176 技能 + 156 装备） | deadlock-api `/v1/assets/build-tags` + 本地化 + 图标清单 |

更新流程：

```powershell
cd Deadlock-Builds-Editor\游戏信息抓取
node .\抓取脚本.mjs        # 更新 data\*.json（API 2 个请求 + 读本机本地化）
node .\同步到编辑器.mjs     # 转换并覆盖 editor/lib\*.json（旧文件自动备份到 会话工作区\legacy-editor-lib）
```

说明：
- 「可用英雄」按 `playable` 字段判断（旧数据没有该字段时退回按 `zhName`）
- 装备类别显示用 `cat`（中文），`category` 保留英文原名
- 装备数值 ID 与技能数值 ID 均来自 deadlock-api，与游戏存档里的 `ability_id` 一致（旧 156 个 ID 已 156/156 核对）
- 被剔除的装备（tier 5 / 不可购买）不在 items.json 里，明细见 `游戏信息抓取/data/items-excluded.json`

---

## 9. 自检

```
cd Deadlock-Builds-Editor\editor
node test/smoke.mjs
```

三件事：
1. 二进制 KV3 解码 → 写出文本 → 与 `expected-text.kv3` 逐字节比对
2. 文本再解析回结构，比对一致性
3. 每条 blob 的 protobuf 往返字节一致

当前 6 项全部通过。**改 `kv3.mjs` / `proto.mjs` 后务必跑一次。**

---

## 10. 已知问题 / TODO

- 装备/类别**拖拽**排序（现在只有右键「改变顺位」和类别的上下移动）
- 新增配装（现在只能靠复制或游戏里新建）
- 配装图标位（tags）目前只读显示数字；数字→图标映射已就绪：`editor/lib/tag-icons.json`（346 条，14 标签 + 176 技能 + 156 装备），待接入 UI；将来做图标选择器也可基于它
- 类别尺寸只读，未允许编辑
- 「上次使用」分区只做了隐藏
- **图标已就位但界面还没用**：装备图 `public/assets/items/<devName>.png` 156 张（清单 `游戏信息抓取/data/icons.json`）；
  技能图 `public/assets/skills/<文件名>.png` 179 张（清单 `游戏信息抓取/data/skill-icons.json`，按英雄分组、含 role=base/variant + slot）。
  装备选择器/装备行/技能加点表目前仍是纯文字
- **强化技能下拉（待做，数据已就绪）**：`items.json` 已有 `imbue`（三种强化模式）/ `imbueZh` / `imbueTargetRule`，
  `skills.json` 有 `isUltimate`；现在 UI 仍把已有的 `imbue_target_ability_id` 只读显示成紫色标签，
  需要做成下拉（按 `imbueTargetRule` 过滤，未选 = 整个字段不写，不是写 0）
- **技能图标（已抓取，待接入 UI）**：179 张已就位（44 可用英雄 × 4 主图 + 狼人开大变体 3 张），
  规则已定：其他英雄的派生/状态图不抓。技能加点表接入时按 `data/skill-icons.json` 的 role+slot 取图，
  狼人开大后切换 1/2/3 技能变体（Go For The Throat 直击要害 / Mauling Leap 撕咬跃击 / Tail Whack 长尾猛击）
- **配装三个图标位（tags）显示真实图标（待做，数据已就绪）**：`editor/lib/tag-icons.json` 有 346 条 `id -> file` 映射
  （14 标准标签 SVG + 176 技能 PNG + 156 装备 PNG）；界面现在只显示数字，接入后按 id 查表显示图标 + 悬停中英文名，查不到时回退数字
- 收藏状态、发送到其他英雄等改动建议在游戏里做一次回归验证

---

## 11. 历史坑（血泪）

1. **blob 必须链式解压**（第 7 节），这是之前所有「数据损坏」误判的根源
2. **不要按 UTF-16/UTF-32 强转打印二进制**：会产生不成对代理字符，导致会话请求体 JSON 解析失败
3. **保存时注意外壳**：早期版本把内层 CMsgHeroBuild 当外层编码，会把每条 blob 编成空
4. **写入前必须备份 + 原子替换**：目标是 Steam userdata 下的真实存档
5. **PowerShell 中文**：无 BOM 的 .ps1 会被 GBK 误读，改用 `-EncodedCommand`
6. **(0 || 兜底) 的坑**：`UNLOCK_SLOTS[0] = 0` 被 `||` 当成假值兜底成 4，导致「解锁」错位；用 `=== undefined` 判断
7. **测试服务器要及时关**：`--port` 起的实例不会自动退出，容易占端口

---

## 12. 环境

- Windows，Node.js（PATH 里可直接 `node`）
- 无 npm 依赖，不需要联网
- 端口默认 4147（仅监听 127.0.0.1）
