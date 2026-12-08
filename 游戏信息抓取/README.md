# Deadlock 游戏信息抓取（deadlock-api + 本机本地化）

> 项目总览与协作约定见 [`../README.md`](../README.md)。本目录产物（`data/`、`editor/public/assets/`、`editor/lib/`）由脚本生成，**勿手改**。

抓取并生成配装编辑器需要的全部素材：

| 脚本 | 作用 | 输出 |
|---|---|---|
| 抓取脚本.mjs | 英雄 / 技能 / 装备数据（含数值 ID、中英文名） | data/*.json + 三份 Markdown 对照表 |
| 抓图标.mjs | 装备商店图（156 张 PNG） | editor/public/assets/items/*.png + data/icons.json |
| 抓技能图标.mjs | 英雄技能图标（44 可用英雄 × 4 主图 + 狼人开大变体 3 张 = 179） | editor/public/assets/skills/*.png + data/skill-icons.json |
| 抓build标签.mjs | 配装图标位（14 个标准标签 + 统一数字映射） | editor/public/assets/builds/*.svg + data/build-tags.json + data/build-icon-map.json |
| 同步到编辑器.mjs | 把数据表写进编辑器 lib/ | editor/lib/{heroes,items,skills}.json |

## 数据来源

1. **deadlock-api.com**（资产接口，2 个请求，默认缓存 7 天）：
   /v1/assets/items、/v1/assets/heroes。提供数值 ability_id、item_tier、shopable、development_state、
   技能槽位（signature1-4）、shop_image 图片地址等。
2. **本机游戏目录的本地化文件**（自动探测，见下）：英文 / 中文译名。
   - 装备：resource/localization/citadel_gc_mod_names/citadel_gc_mod_names_{english,schinese}.txt
   - 技能：resource/localization/citadel_heroes/citadel_heroes_{english,schinese}.txt
   - 英雄：resource/localization/citadel_gc_hero_names/citadel_gc_hero_names_{english,schinese}.txt
   格式是「内部开发名」「译名」一行一条，直接解析。

### 游戏目录自动探测

不写死路径。优先级：--game 参数 > 环境变量 DEADLOCK_PATH > 注册表 SteamPath / libraryfolders.vdf /
各盘常见 Steam 安装位置扫描；校验 <目录>/resource/localization 是否存在。游戏换盘、多库都能适应。

## 用法

    cd Deadlock-Builds-Editor\游戏信息抓取
    node .\抓取脚本.mjs --cache ..\会话工作区\api-cache     # 更新数据表（走 API 缓存，几秒）
    node .\抓取脚本.mjs                                      # 强制重新拉取 API
    node .\抓图标.mjs                                        # 抓装备图标（原样，默认）
    node .\抓图标.mjs --force                                # 强制重新下载并覆盖
    node .\抓图标.mjs --normalize                            # 可选：alpha 规整模式（见下）
    node .\抓技能图标.mjs                                    # 抓技能图标（主图 + 已知变体 + 额外图）
    node .\抓技能图标.mjs --force                            # 强制重新下载并覆盖
    node .\抓build标签.mjs                                   # 配装图标位：标准标签 SVG + 统一数字映射

- 只用 Node.js 18+ 内置模块（fetch / zlib / crypto），**无第三方依赖**、不需要浏览器。
- API 缓存 7 天；图标原始文件默认缓存在 图标素材/cache/ 下（脚本自动创建/按需重建；缓存与输出逐字节一致，确认无误后已清理，不占空间）。
  该缓存与 editor/public/assets/items 内容逐字节一致，确认后已删除；需要离线重建时脚本会重新下载。
- 站点/桶有速率限制：脚本为 2–3 并发 + 间隔，遇 429 按 Retry-After 退避重试。

## 数据表

### data/heroes.json（65 个英雄）

heroId / devName / englishName / zhName / playable / devState / status / flags / note

- playable = 英雄 development_state 为 release（当前 44 个）。站点 UI 的 “Playable only” 有偏差
  （会把 TargetDummy 算进来、漏掉 Violet/Baba），不用它。
- 中文名 64/65（缺的只有 hero_testhero 测试英雄）。

### data/abilities.json（可用英雄的 4 个技能）

heroId / heroDevName / heroEnglishName / playable / abilities[{ slot, devName, englishName, zhName, abilityId, isUltimate }]

- 176 条技能全部带数值 abilityId（来自 API，不需要自己算哈希）。
- `isUltimate` = slot 4（大招），供强化技能下拉过滤用。
- 不可用英雄的 abilities 为空数组。

### data/items.json（标准模式装备 156 件）

abilityId / devName / englishName / zhName / category / categoryZh / tier / detail / shopable / cost /
isActive / activation / imbue / imbueZh / imbueTargetRule / shopImage / modImage

- 筛选规则：type=upgrade 且 shopable=true 且 item_tier<=4。
- 剔除 94 件（tier5 街头乱斗 23 件 + 不可购买 71 件），剔除清单在 data/items-excluded.json。
- 156 件与旧编辑器数据完全一致（数量、ID、类别、等级全部对得上）。
- tier5 是 Street Brawl 限定，标准模式拿不到，所以不抓。

**主动装备**：`isActive`（API 的 is_active_item）当前 **44 件**；`activation` 是使用方式
（press / instant_cast / instant_cast_toggle），仅作展示参考。

**强化类装备（imbue）**：当前 **9 件**，三种模式写在 `imbue`，中文说明在 `imbueZh`：

| imbue 模式 | 含义 | 标准装备里 |
|---|---|---|
| imbue_modifier_value | 把属性强化到技能（时长/范围/冷却） | Mystic Expansion、Compress Cooldown、Duration Extender |
| imbue_active | 强化主动技能 | Mystic Reverb、Surge of Power、Quicksilver Reload、Mercurial Magnum、Ballistic Enchantment |
| imbue_active_non_ult | 强化**非大招**主动技能 | Echo Shard（回音碎片） |

`imbueTargetRule` 给 UI 用：`signature` = 可用该英雄 4 个技能中任意一个；
`signatureNonUlt` = 只能选 1–3（回音碎片不能强化大招）。该规则已用真实存档验证（32 条配装里
9 件强化类装备的 imbue 设置与 API 标记 9/9 吻合）。

### data/icons.json（图标清单）

每条：devName / englishName / zhName / category / tier / file / sourceUrl / srcBytes / srcSha256 /
outBytes / outSha256 / width / height / alphaMode / alphaStats{minAlpha, semiTransparentPixels, fullyTransparentPixels}

## 图标

**默认是原样模式**：直接把服务器 PNG 原始字节存成 editor/public/assets/items/<开发名>.png，
不解码、不重编码、不改色、不改 alpha。当前 156 张全部 200×200（1 张 200×201），源图与输出字节完全一致。

已知情况：

- API 同一张图有多个编码变体（41 KB / 48 KB 等），像素完全一致，只是 PNG 压缩不同；我们固定用 shop_image。
- 有 98 张带半透明边缘像素；只有 2 张有真正透明像素：upgrade_counterspell、upgrade_rapid_rounds（各 399 px）。
- 图片路径不能从 class_name 推导（upgrade_close_range 的商店图叫 close_quarters.png），必须用 JSON 里的 shopImage。
- 英雄图标暂不处理；以后只抓技能图标（技能的 image 字段），不抓英雄卡片/头像。

**可选 --normalize（暂不作为默认）**：解码后把 alpha>=200 的薄边拉为不透明、真实透明区域保留（RGBA），
再无损重编码；RGB 不变。该能力由 lib/png.mjs（纯 Node PNG 编解码）提供，等确认 alpha 策略后再启用。

### 技能图标（抓技能图标.mjs）

规则（2026-12-05 定稿）：

- **只抓已发布（playable=true）的 44 个英雄**，每人 4 张主图（signature1..4 技能的 image 字段），共 176 张，全部 137×137。
- **唯一例外：狼人 Silver**。开大后 1/2/3 技能会换成一套新图标，额外保留 3 张：
  - `werewolf_bite` = Go For The Throat 直击要害（开大后 1 技能）
  - `werewolf_wolfforward` = Mauling Leap 撕咬跃击（开大后 2 技能）
  - `werewolf_tailwhack` = Tail Whack 长尾猛击（开大后 3 技能）
- 其他英雄的派生图/状态图（如阿波罗还击触发、孤猎标记命中、魔术师棋子等）**一律不抓**，以节省空间；
  它们本质上是原技能的派生形态，不是换了一套技能。
- 合计 44×4 + 3 = **179 张**，校验是硬性的：主图 176/176、狼人变体 3/3、每人恰好 4 张、槽位 1/2/3。
- 有调色板 PNG（color type 3），脚本只校验 PNG 签名 + IHDR 尺寸、原样保存字节，不做解码/重编码。
- 清单：`data/skill-icons.json`（按英雄分组，role=base/variant、slot、中英文名、来源、尺寸、哈希）与 `data/skill-icons-flat.json`（扁平）。
- 输出目录里如果有清单之外的 PNG 会给出警告（用于发现历史遗留）。

### 配装图标位（抓build标签.mjs）

配装存档里每条配装有一个 tags 字段（3 个数字），对应界面上的三个图标位。这些数字可能是三类：

| 类别 | 数量 | 数字来源 | 图标素材 |
|---|---|---|---|
| 标准标签 | 14 | deadlock-api /v1/assets/build-tags 的 id | editor/public/assets/builds/*.svg |
| 技能图标 | 176 | 技能资产的 id | editor/public/assets/skills/*.png |
| 装备图标 | 156 | 装备资产的 id | editor/public/assets/items/*.png |

- 标准标签中英文名：英文来自 API label，中文来自本机 citadel_main_schinese.txt 的 citadel_build_tag_* token
- 统一映射 data/build-icon-map.json：346 条 { id, kind: tag|ability|item, class_name, englishName, zhName, file }，
  同步脚本会写成 editor/lib/tag-icons.json
- 真实存档验证：32 条配装的 93 个 tag 数字，去重后 42 个 = 10 标准标签 + 20 技能 + 12 装备，全部命中，无未知 id
- 其他数字（如旧版本标签）在映射里查不到时，界面回退显示数字

### 关于第三方来源的图标对比

从 wiki / 截图等渠道拿到的同款图，和 API 原图做过逐像素对比：几何完全一致（亚像素位移 0、缩放 1.00），
但第三方副本常有 8×8 块状的 JPEG 类重压缩痕迹（块效应指标 1.06 vs 原生 0.59），所以「看起来微妙不同」是正常的。
编辑器请以 API 原图为准。

## 同步到编辑器

    node .\同步到编辑器.mjs

- 生成 editor/lib/heroes.json（含 playable 字段）、editor/lib/items.json（含数值 ID）、editor/lib/skills.json
- 旧表自动备份到 会话工作区/legacy-editor-lib/<时间>/
- 编辑器左侧过滤器已改为按 playable 判定（44 个可用英雄），不再看有没有中文名

## 内置校验

抓取脚本：可用英雄数=44、每个可用英雄恰好 4 条 signature 技能且 ID/英文名齐全、装备按规则筛选、
样例逐字核对（Echo Shard / Silencer / Napalm 等）。

抓图标：数量=156、PNG 可解码、原样模式下输出与源字节一致；--normalize 模式下回读校验像素一致。

抓技能图标：可用英雄主图 176/176（每人恰好 4 张）、狼人变体 3/3、总数 179、PNG 签名与尺寸校验通过；输出目录不得有清单外文件。

抓build标签：标准标签 14/14（id/英文/中文/SVG 齐全）、统一映射 346 条（14 + 176 + 156）、14 张 SVG 均为合法 SVG。

## 当前快照

- API 数据：65 英雄（可用 44）/ 176 条技能（ID 全覆盖）/ 156 件标准装备 / 94 件剔除
- 中文名：英雄 64/65、技能 176/176、装备 156/156
- 图标：156 张 200×200 PNG，共 6.77 MB，无重编码
- 技能图标：179 张 137×137 PNG（176 主图 + 狼人 3 变体），无重编码
- 标签图标：14 张 SVG（29 KB），14 个标准标签 id / 中英文名齐全
- 配装图标映射：346 条（14 标签 + 176 技能 + 156 装备）→ `editor/lib/tag-icons.json`
- 本地化来源：<Steam>\steamapps\common\Deadlock\game\citadel（本机自动探测，不写死盘符）
- 图标缓存：`图标素材/cache`（已 gitignore）与输出逐字节一致，确认后清理，脚本按需重建

## 目录

    游戏信息抓取/
      抓取脚本.mjs           数据表（API + 本地化）
      抓图标.mjs             装备图标（原样 / --normalize）
      抓技能图标.mjs         技能图标（主图 + 狼人变体）
      抓build标签.mjs       配装图标位（标准标签 SVG + 统一映射）
      同步到编辑器.mjs       写入 editor/lib
      README.md
      lib/png.mjs            纯 Node PNG 编解码（图标规整用）
      data/
        heroes.json          65 个英雄
        abilities.json       44×4 技能（含数值 ID）
        items.json           156 件标准装备（含 shopImage）
        items-excluded.json  94 件剔除条目及原因
        icons.json           156 张装备图标清单
        skill-icons.json     179 张技能图标清单（按英雄分组）
        skill-icons-flat.json 技能图标扁平清单
        build-tags.json      14 个标准标签（id / 中英文名 / SVG 文件）
        build-icon-map.json  346 条配装图标位映射（标签 + 技能 + 装备）
        snapshot.json        抓取元信息 / 计数
      英雄对照表.md
      英雄技能对照表.md
      装备对照表.md
      _旧版(deadlock.coach)/  早期数据源归档（已停用，仅存档）

## 后续

1. alpha 策略定稿（是否统一不透明 / 保留透明）—— 等看图确认
2. 图标接进编辑器：装备选择器（assets/items/<devName>.png）、技能加点表（assets/skills/*.png，按 role/slot 取图；狼人开大时切变体）、配装三个图标位（editor/lib/tag-icons.json -> assets/builds|skills|items 的对应 file）
3. 编辑器功能：强化类装备的「强化技能」下拉（数据已就绪：items.imbue / imbueTargetRule + skills.isUltimate）
