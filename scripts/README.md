# Deadlock 数据抓取与同步管线（scripts/）

> 贡献者指南见 [`../CONTRIBUTING.md`](../CONTRIBUTING.md)，日常版本更新流程见 [`../docs/UPDATING-DATA.md`](../docs/UPDATING-DATA.md)。本目录产物（`data/`、`editor/public/assets/`、`editor/lib/`）均由脚本生成，**勿手改**。

## 0. 推荐总控入口

- **`node scripts/update-data.mjs --mode patch|major|full-ui [--refresh] [--offline]`** — 一键串联数据拉取（含 `schinese` 与四级中文名回退）、按需增量抓图标、生成商店/技能详情、同步至 `editor/lib/`、运行全部单测并输出变更与待本地化报告。
- **`node scripts/build-release.mjs [--version <ver>] [--skip-build]`** — 一键编译 `launcher/` WebView2 原生桌面壳并组装绿色便携版全量/核心/资源三层 `.zip`、`.sha256` 与 `update-manifest.json` 到 `.local/release/`。

## 1. 脚本总览与常用命令

| 脚本 | 常用参数 | 作用与输出 |
|---|---|---|
| `fetch-core.mjs` | `--cache <目录>`、`--force`、`--game <目录>` | 抓英雄/技能/装备基础数据 → `data/{heroes,abilities,items,items-excluded,snapshot}.json` + 三份对照表 `.md` |
| `fetch-item-icons.mjs` | `--force`、`--refetch`、`--normalize`、`--cache <目录>` | 抓 156 张装备商店图（200×200 PNG）→ `editor/public/assets/items/` + `data/icons.json` |
| `fetch-skill-icons.mjs` | `--force`、`--refetch`、`--cache <目录>` | 抓 179 张技能图标（44×4 主图 + 狼人 3 变体，137×137 PNG）→ `editor/public/assets/skills/` + `data/skill-icons{,-flat}.json` |
| `fetch-hero-avatars.mjs` | `--small`、`--force`、`--refetch`、`--proxy <url>` | 抓 44 可用英雄双套现行头像（默认 `*_mm.png` 50×50；`--small` `*_sm.png` 128×128）→ `editor/public/assets/heroes/` + `data/hero-{minimap,small}-icons.json` |
| `fetch-build-tags.mjs` | `--force`、`--cache <目录>`、`--game <目录>` | 抓 14 个标准标签 SVG + 346 条统一数字映射 → `editor/public/assets/builds/` + `data/build-{tags,icon-map}.json` |
| `fetch-shop-assets.mjs` | `--force`、`--refetch`、`--cache <目录>` | 抓 205 个 2026 现行商店背景/卡片/UI/信息卡片/公用属性图标 → `editor/public/assets/{shop/{bg,cards,ui},tooltips,properties}/` + `data/shop-assets.json` |
| `fetch-ability-ui.mjs` | `--force`、`--refetch`、`--cache <目录>` | 抓 37 个 2026 现行技能加点 UI/槽位框/技能卡片底纹 → `editor/public/assets/ability-ui/{upgrade,frames,tooltip}/` + `data/ability-ui-assets.json` |
| `extract-vpk-assets.mjs` | `--vpk` / `--from-preview` | 从本地 `pak01_dir.vpk` 补提 11 张 API 未收录 UI 贴图 → `editor/public/assets/{ability-ui,properties}/` + `data/vpk-exclusive-assets.json` |
| `fetch-sounds.mjs` | `--force`、`--refetch`、`--proxy <url>`、`--no-proxy` | 抓 66 个商店/加点/高级轴实装音效（64 双声道 + 2 单声道原版 MP3，排除 `ui_shop_purchase_item_01..04`）→ `editor/public/assets/sounds/` + `.local/sound-cache/` + `data/shop-sounds.json` |
| `build-shop-data.mjs` | 无（读取 `api-cache` 与可选 `abilities.vdata`） | 构建 156 装备中文详情（含 `elevated_properties`、`scaleMeta`、`statMods`、`PROVIDED_TYPE_ICON_TINT` 染色、`sanitizeDescHtml`、`buildupScale`、被动冷却与漏译修复、`disabledOnHeroes`、`requiresChargedAbility`）、`costBonuses`、65 英雄 `heroStatGrowth`、64 英雄 `heroBuildupRates` 与 46 项官方过滤 → `data/shop-items.json` |
| `build-skill-details.mjs` | 无（读取 `api-cache` 与技能清单） | 生成 179 技能（176 基础 + 3 狼人变体）离线中文详情（`subAbility`、`propertyUpgrades`、`hasCharges`、`scaleMeta`、内置漏译兜底，0 外部 URL）→ `data/skill-details.json` |
| `sync-to-editor.mjs` | 无 | 写入 `editor/lib/{heroes,items,skills,tag-icons,shop-items,skill-details}.json`（写前自动备份旧表） |

```powershell
cd Deadlock-Builds-Editor\scripts
node .\fetch-core.mjs --cache ..\.local\api-cache   # 走 API 缓存更新数据表（不加 --cache 强制重拉）
node .\fetch-item-icons.mjs                                      # 装备图（加 --force 重写 / --normalize 规整 alpha）
node .\fetch-skill-icons.mjs                                  # 技能图
node .\fetch-hero-avatars.mjs                                  # 50×50 小地图头像 *_mm.png（可加 --proxy）
node .\fetch-hero-avatars.mjs --small                          # 128×128 高清小头像 *_sm.png
node .\fetch-build-tags.mjs                                 # 标签 SVG + 346 条映射
node .\fetch-shop-assets.mjs                                  # 商店 / 卡片 / 信息卡片 / 公用属性图标
node .\fetch-ability-ui.mjs                              # 技能加点 UI / 槽位框 / 卡片底纹
node .\extract-vpk-assets.mjs                                # VPK 独占 UI 素材
node .\fetch-sounds.mjs                                  # 商店与技能加点音效（优先复用本地，可配 HTTPS_PROXY 或 --proxy）
node .\build-shop-data.mjs                                # data/shop-items.json
node .\build-skill-details.mjs                                # data/skill-details.json
node .\sync-to-editor.mjs                                # 写入 editor/lib/*.json
```

- **运行环境与缓存**：只用 Node.js 18+ 内置模块（`fetch` / `zlib` / `crypto`），**无第三方依赖**；API 缓存目录为 `..\.local\api-cache\`（7 天有效）；图标下载原始缓存默认在项目根目录 `..\.local\icon-cache\`（按需重建，确认与输出逐字节一致后已清理以节省空间）。
- **速率限制**：站点与 CDN 有速率限制，脚本采用 2–3 并发 + 间隔，遇 429 按 `Retry-After` 退避重试。

---

## 2. 数据来源与游戏目录自动探测

1. **deadlock-api.com**（资产接口，默认缓存 7 天）：`/v1/assets/items`、`/v1/assets/heroes`、`/v1/assets/build-tags`。提供数值 `ability_id`、`item_tier`、`shopable`、`development_state`、技能槽位（`signature1..4`）、图片地址等。
2. **本机游戏本地化文件**：提供英文 / 中文译名（「内部开发名」「译名」格式直解析）：
   - 装备：`resource/localization/citadel_gc_mod_names/citadel_gc_mod_names_{english,schinese}.txt`
   - 技能：`resource/localization/citadel_heroes/citadel_heroes_{english,schinese}.txt`
   - 英雄：`resource/localization/citadel_gc_hero_names/citadel_gc_hero_names_{english,schinese}.txt`
   - 标签：`resource/localization/citadel_main/citadel_main_schinese.txt`（`citadel_build_tag_*`）
3. **游戏目录自动探测优先级**：`--game` 参数 > 环境变量 `DEADLOCK_PATH` > 注册表 `SteamPath` / `libraryfolders.vdf` / 各盘常见 Steam 路径扫描；校验 `<目录>/resource/localization` 是否存在。

---

## 3. 核心数据表与筛选 / 兜底规则

### `data/heroes.json`（65 个英雄）
- 字段：`heroId / devName / englishName / zhName / playable / devState / status / flags / note`。
- **`playable` 判定**：`development_state === "release"`（当前 **44** 个）。不用站点 UI 的 “Playable only”（会多算 `TargetDummy`、漏掉 `Violet/Baba`）。中文名覆盖 64/65（仅缺测试英雄 `hero_testhero`）。

### `data/abilities.json`（可用英雄的 4 个技能）
- 字段：`heroId / heroDevName / heroEnglishName / playable / abilities[{ slot, devName, englishName, zhName, abilityId, isUltimate }]`。
- 176 条技能全部带数值 `abilityId`（来自 API，非哈希推算）；`isUltimate = slot 4`（供强化技能下拉过滤）；不可用英雄的 `abilities` 为空数组。

### `data/items.json`（标准模式装备 156 件）
- 字段：`abilityId / devName / englishName / zhName / category / categoryZh / tier / detail / shopable / cost / isActive / activation / imbue / imbueZh / imbueTargetRule / shopImage / modImage`。
- **筛选规则**：`type=upgrade 且 shopable=true 且 item_tier<=4`（武器 53 / 活力 54 / 元灵 49）。剔除 94 件（tier 5 街头乱斗 23 件 + 不可购买 71 件），明细见 `data/items-excluded.json`。
- **主动装备**：`isActive`（`is_active_item`）当前 **44 件**，`activation` 为 `press / instant_cast / instant_cast_toggle`。
- **强化类装备（`imbue`，当前 9 件）**：

| `imbue` 模式 | 含义 | 标准装备举例 |
|---|---|---|
| `imbue_modifier_value` | 把属性强化到技能（时长/范围/冷却） | Mystic Expansion、Compress Cooldown、Duration Extender |
| `imbue_active` | 强化主动技能 | Mystic Reverb、Surge of Power、Quicksilver Reload、Mercurial Magnum、Ballistic Enchantment |
| `imbue_active_non_ult` | 强化**非大招**主动技能 | Echo Shard（回音碎片） |

`imbueTargetRule` 给 UI 用：`signature` = 可选 1–4 技能；`signatureNonUlt` = 只能选 1–3（已用真实存档 9/9 验证）。

### `data/shop-items.json`（156 件中文商店详情与过滤表）
- 含完整中文描述、缩放系数、`scaleMeta`（`stats` / `statScale` / `rounded`，覆盖属性与冷却 `EItemCooldown`）、`statMods`（`global` / `imbue` 物品修正提取）、`costBonuses`（三系投入阈值奖励）、`heroStatGrowth`（65 英雄恩赐元灵与近战成长）、`elevated_properties`（53 件装备共 63 条高优词条）、46 项官方过滤标签（纯中文码点字典序）、本地属性图标映射与 VPK `abilities.vdata` 元数据（`disabledOnHeroes` 7 件、`requiresChargedAbility` 3 件）。
- **图标染色与描述清洗**：`PROVIDED_TYPE_ICON_TINT` 维护特殊属性染色（含 `MODIFIER_VALUE_TECH_POWER` / `MODIFIER_VALUE_TECH_POWER_PERCENT` → `assets/properties/spirit.svg` `#CE90FF`）；`sanitizeDescHtml` 将内联纯白武器/元灵伤害 `<svg>` 替换为预着色 `damage_bullet_color.svg` / `damage_magic_color.svg`，纯白眩晕 `<svg>` 改为 `#FFFF00`，纯白 `condition_slow.svg` 替换为 `#CE90FF` mask `.inline-attribute-ico-mask.Slow`，并移除图标后紧邻空白/换行。
- **漏译与段类型修复**：`bonus move speed` → `额外移动速度`、`HealthThreshold` → `生命值阈值` + `%`；API 省略 `section_type` 且含描述/冷却/蓄力的段归为 `passive`（修复秘术射击、能量迸发、健步疾射等 8 件装备冷却栏）。
- **「每次射击的累积量」（`BuildUpPerShot` / `EBuildUpRate`）公式与版本维护**：
  - **数据来源**：`.local/api-cache/api-items-schinese.json`（`BuildUpPerShot` 基数、`EBuildUpRate` 标记、主武器 `weapon_info.shots_per_second`）+ `api-heroes.json`（`items.weapon_primary`、`starting_stats.proc_build_up_rate_scale.value`）；脚本为命中属性标 `buildupScale: true`，并在顶层导出 `heroBuildupRates`（64 英雄，覆盖 44/44 可选英雄）。
  - **拟合公式**（6 个单发/连发/多弹丸霰弹实测英雄精确命中，霰弹不按弹丸数放大、连发直用 API `shots_per_second`）：`rate = (100 / (1.65 * shots_per_second + 1.60)) * proc_build_up_rate_scale`；前端 `>= 20` 取整、`< 20` 保留 1 位小数去末尾 `.0`。
  - **版本更新维护**：常规平衡补丁/新英雄/新装备只需刷新 `api-cache` 后重跑 `build-shop-data.mjs` 与 `sync-to-editor.mjs` 自动重算；若引擎调整底层公式，实测 2–3 个高/中/低射速英雄后更新脚本内该行公式再重跑即可。
- **离线回退**：`parseVdataMeta` 在无本地 `abilities.vdata` 时自动保留旧 `data/shop-items.json` 中的 `disabledOnHeroes`、`requiresChargedAbility` 与状态过滤。

### `data/skill-details.json`（179 条技能离线中文详情）
- 涵盖 **176 基础技能 + 3 希尔芙狼人变体**（`subAbility` 关联、`headerStats`、分段文本、`hasCharges`、`scaleMeta`、`propertyUpgrades` 与 T1–T3 升级文案，0 外部 URL）。
- **API 简体中文漏译兜底**：内置 `resolvePropLabel` / `resolvePropPostfix` 与 `PROP_FALLBACK_ZH` / `INLINE_ATTR_ZH` / `DESC_OVERRIDE_ZH` 兜底映射（修复已知英文属性名、`.inline-attribute-label` 残留与未汉化描述）；重抓 API 后若出现新漏译需同步扩充。

---

## 4. 图标与 UI 素材规则（口径与约束）

### 原样字节原则 & 禁用第三方重压图
- **默认原样模式**：直接将 API/CDN 下载的 PNG 原始字节写入目标文件，不解码、不重编码、不改色、不改 alpha；调色板 PNG 只校验签名 + IHDR 尺寸（一律以 API 原图为准，禁用常带 8×8 JPEG 块状重压缩的 wiki/截图副本）。
- **可选 `--normalize`**（`lib/png.mjs`，暂不作为默认）：解码后将 `alpha >= 200` 的薄边拉为不透明、保留真实透明区域，再无损重编码。

### 装备商店图（`fetch-item-icons.mjs`，156 张）
- 全部 200×200 PNG（1 张 200×201），共 6.77 MB，输出至 `editor/public/assets/items/<devName>.png`，清单 `data/icons.json`。
- 路径不能从 `class_name` 推导（例如 `upgrade_close_range` 对应 `close_quarters.png`），必须取 `items.json` 的 `shopImage`（固定用 `shop_image` 编码变体）。
- 已知透明像素：98 张带半透明边，仅 2 张含真正透明像素（`upgrade_counterspell`、`upgrade_rapid_rounds` 各 399 px）。

### 英雄双套现行头像（`fetch-hero-avatars.mjs`，88 张）
- 仅抓取 `development_state === 'release'` 的 **44 个可用英雄**现行资产（同属 `2026-05-25` 资产，代码硬校验拒绝 `_psd` 与 `.webp`，严禁抓取 `2025-05-28` 改版前 `150×151` 旧图 `*_mm_psd.png`）：
  - **高清小头像**（`--small`，`images.icon_image_small` = `*_sm.png`，44 张 `128×128` / 859 KB，清单 `data/hero-small-icons.json`）：已同步至 `editor/lib/heroes.json` `smallIcon` 并接入左侧英雄列表（编号右侧、英雄名左侧）。
  - **小地图头像**（默认，`images.minimap_image` = `*_mm.png`，44 张 `50×50`（极少数 `50×51`/`50×52`）/ 194 KB，清单 `data/hero-minimap-icons.json`）：已同步至 `minimapIcon`，预留待后续**热门物品页签**上线后，放在 **「XX%的比赛中在前/中/后期购买。」** 行首。

### 技能图标（`fetch-skill-icons.mjs`，179 张）
- **硬性口径**：只抓 44 个可用英雄 × 4 主图（`176` 张，全部 `137×137`）+ **唯一例外希尔芙（Silver）狼人开大 1/2/3 技能变体（3 张）**：
  - `werewolf_bite` = Go For The Throat 直击要害（1 技能）
  - `werewolf_wolfforward` = Mauling Leap 撕咬跃击（2 技能）
  - `werewolf_tailwhack` = Tail Whack 长尾猛击（3 技能）
- 其他英雄派生/状态图（还击触发、标记命中、魔术师棋子等）**一律不抓**。清单见 `data/skill-icons.json` 与 `data/skill-icons-flat.json`，输出目录不得有清单外文件。

### 配装图标位（`fetch-build-tags.mjs`，346 条）
- 映射 `tags`（3 个数字）至三类素材：`14` 标准标签 SVG（英文来自 API `label`，中文来自 `citadel_main_schinese.txt` 的 `citadel_build_tag_*`）+ `176` 技能 PNG + `156` 装备 PNG → `data/build-tags.json` + `data/build-icon-map.json`。
- 真实存档验证 32 条配装去重 42 个 tag 全部命中（10 标签 + 20 技能 + 12 装备）；旧版本未知数字界面回退显示数字。

### 商店与属性素材（`fetch-shop-assets.mjs`，205 文件 / 31.58 MB）
- **只抓 2026 现行无后缀版**（过滤 `*_psd.png` / `*_png.png` / `*.webp` / `*_unfilled.svg`、测试/活动/腐化变体、已确认无用的 `shopitem_paperwear01..04.png` 及核查 0 引用的 36 个旧图）；清单 `data/shop-assets.json`：
  - `shop/bg/`（14 个，13.08 MB）、`shop/cards/`（19 个，192.8 KB）、`shop/ui/`（62 个，5.82 MB）、`tooltips/`（22 个，13.08 MB，含装备与技能共用底图/页眉/箭头）、`properties/`（88 个 API 文件，162.3 KB；装备引用的 23 种属性与技能引用的 21 种属性 100% 命中且共用同一套库）。

### 技能界面素材（`fetch-ability-ui.mjs`，37 文件）与 VPK 独占素材（`extract-vpk-assets.mjs`，11 文件）
- **API 技能界面素材（37 个 / 785.5 KB，清单 `data/ability-ui-assets.json`）**：已剔除 0 引用的 17 个旧图及仅用于 `#UpgradeLevel` 的纯灰菱形 `hero_ability_pip.png`；API 中技能信息卡无整张底图，需由斜纹瓦片 + 共用 `properties/` + `tooltips/` 箭头 + 下述 VPK 独占图组合：
  - `ability-ui/upgrade/`（12 个 API）、`ability-ui/frames/`（14 个 API）、`ability-ui/tooltip/`（11 个 API）。
- **VPK 独占素材（11 张，清单 `data/vpk-exclusive-assets.json`）**：通过 `Source2Viewer-CLI` 从本地 `pak01_dir.vpk` 补提：
  - 高优先级 4 张（`ability-ui/tooltip/`）：`ability_tooltip_bg.png`、`ap_rect_default.png`、`ap_rect_available.png`、`ap_rect_cant_afford.png`；
  - 中优先级 7 张：`ap_backer_{default,available,cantafford,owned}.png`（`ability-ui/tooltip/`）、`hero_ability_pip_psd.png`（`ability-ui/upgrade/`）、`icon_{courage,fortitude}.svg`（`properties/`）。
  - 叠加后磁盘实存：`ability-ui/` 46 文件（`upgrade` 13 / `frames` 14 / `tooltip` 19）、`properties/` 90 文件。

### 商店与加点音效（`fetch-sounds.mjs`，66 个文件 / 3.87 MB）
- **原版 44.1kHz / 128kbps MP3**（64 个 `JointStereo` 双声道 + `shop_{activate,deactivate}` 2 个原版 3D 单声道 `Mono`）：`ui_shop_mod_hover_{weapon,vitality,spirit}`（32）、`ui_shop_panel_{starred,weapon,magic,vitality}`（4）+ `ui_shop_panel_page_01..06`（6）、`ui_shop_autobuy_01` + `t4_*`（4）、`shop_{activate,deactivate}`（2）、`shop_{open,close}`（2，快捷队列/高级轴加删与拖放）、`ui_hud_upgrade_ability_01..04`（4）、`ui_shop_{open,close}_01..06`（12），输出至 `editor/public/assets/sounds/` 与 `.local/sound-cache/`（`.gitignore` 已忽略 `.local/`），清单 `data/shop-sounds.json`。
- **已永久排除**：旧版 `ui_shop_purchase_item_01..04` 经实测与确认不再抓取。

---

## 5. 同步到编辑器与内置校验

```powershell
node .\sync-to-editor.mjs
```

- 将数据表与头像/标签路径写回 **`editor/lib/` 全部 6 个文件**：`heroes.json`、`items.json`、`skills.json`、`tag-icons.json`、`shop-items.json`、`skill-details.json`。
- 覆盖前自动将旧文件备份至 `..\.local\legacy-editor-lib\<时间戳>\`。
- **内置硬校验**：
  - `fetch-core.mjs`：可用英雄=44、每人恰好 4 条 `signature` 技能且 ID/英文齐全、装备按标准模式筛选、样例逐字核对（Echo Shard / Silencer / Napalm）。
  - `fetch-item-icons.mjs`：156/156 PNG 可解码，原样模式字节一致，`--normalize` 回读像素一致。
  - `fetch-skill-icons.mjs`：主图 176/176（每人 4 张）、狼人变体 3/3（槽位 1/2/3）、总数 179，输出目录不得有清单外文件。
  - `fetch-build-tags.mjs`：标准标签 14/14、统一映射 346 条（14+176+156）、14 张合法 SVG。

---

## 6. 目录结构与待决项

```text
scripts/
  fetch-core.mjs / fetch-item-icons.mjs / fetch-skill-icons.mjs / fetch-hero-avatars.mjs / fetch-build-tags.mjs
  fetch-shop-assets.mjs / fetch-ability-ui.mjs / extract-vpk-assets.mjs / fetch-sounds.mjs
  build-shop-data.mjs / build-skill-details.mjs / sync-to-editor.mjs
  lib/png.mjs                纯 Node PNG 编解码（--normalize 用）
  data/                      JSON 数据表、各素材清单与 snapshot.json
  reference/heroes.md / reference/abilities.md / reference/items.md   ← fetch-core.mjs 自动生成
```

- **本管线待决项**：图标 alpha 规整策略待定（当前保持 API 原样字节，待确认后决定是否启用 `--normalize`）。
