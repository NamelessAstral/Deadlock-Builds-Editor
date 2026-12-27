# Deadlock (2026) UI 复刻蓝图（Panorama → Web CSS）

> 基于本地 `pak01_dir.vpk` 解包的 901 份 Panorama `.xml` / `.css`（`.local/panorama-dump/`）与本地资产清单整理，用于 1:1 复刻商店、出装编辑器、装备卡片、悬浮详情卡与技能加点。业务状态机与交互不变量详见 [`HANDOFF.md`](HANDOFF.md)。

---

## 1. 全量色值表与字体映射（已解析 Panorama `@define`）

> Panorama 透明语法：`token&XX` 表示末尾附加两位十六进制透明度（例如 `offBlack&aa` = `#10130DAA` = `rgba(16, 19, 13, 0.667)`；`offBlack&80` = `0x80/255 ≈ 0.50`，非 `0.8`）。

### 1.1 基础中性色 / 货币 / 状态色

| Panorama `@define` | 解析后色值 | 主要用途 |
|---|---|---|
| `offBlack` | `#10130D` | 卡片底/T1–T3 名称文字、悬浮卡/面板暗底、`ability_image` 染色 |
| `offBlack&80` / `&aa` / `&90` / `&ee` | `rgba(16,19,13,0.50)` / `0.667` / `0.565` / `0.933` | 类别顶栏底、加点容器底、悬浮卡段头底、冷却遮罩 |
| `offWhite` / `baseText` | `#FFEFD7` | 主文本、悬浮卡高亮文字、技能图标列底色、升级点默认染色 |
| `silvered` | `#C6C6C6` | 技能描述正文、配装备注次要文字 |
| `colorCommonOffWhite` | `#F3F0E7` | 商店根文字色 |
| `colorCommonDarkGray` | `#2E2C27` | 展开状态技能条底 |
| `colorCommonDarkestGray` | `#1A1A1A` | 胶囊暗底 |
| `keybindBGColor` | `#E8E4EA` | 默认 `ability_bg` 与 `ability_ring` 染色 |
| `shardColor` / `soulColor` | `#99FFD6` / `#70F8C1` | 魂魄价格文字、可升级闪烁、Boon 加成边框 |
| `brandGreen` / `deadlockGreen` | `#5FE69E` / `#69E799` | 滚动条、流行度标签、技能点闪光 |
| `deadlockGreenLight` / `Dark` / `Darker` | `#A8FFC9` / `#47A36C` / `#2B7047` | 技能可升级提示、已升级顶栏背景 |
| `colorEnemy` / `warningRed` | `#FF410D` / `#EE5945` | 不可负担/暴击/诅咒图标染色 |
| `buildsLightColor` / `buildsColor` / `buildsDarkColor` | `#85B5FF` / `#4D7EC8` / `#365B92` | 推荐出装提示、编辑区边框、`BuildInfoContainer` |
| `citadelBuildsColorDarkBlue` | `#3767AE` | 配装编辑面板背景 |
| `geistBookColor` | `#33A357` | `+N` 技能等级角标 |
| `werewolfColor` | `#BFBC9F` | 希尔芙（Silver）狼人形态副图标底框着色 |

### 1.2 三大分类配色（武器 / 活力 / 元灵 / 配装）

| 角色 | 武器 (`Weapon` / `Courage`) | 活力 (`Vitality` / `Fortitude`) | 元灵 (`Spirit` / `Tech`) | 配装 (`Builds`) |
|---|---|---|---|---|
| **Light** | `#FFD18D` | `#D3FC96` | `#E7C8FF` | `#85B5FF` |
| **Bright** | `#EC9719` | `#7BBA1D` | `#CE90FF` | `#4D7EC8` |
| **Main** | `#9D620B` | `#649717` | `#8A55B3` | `#3767AE` |
| **Dark** | `#7F540E` | `#4C7113` | `#613484` | `#365B92` |
| **Darker** | `#302306` | `#1F3400` | `#362147` | `#243650` |
| **属性图标专色** | `#EC9719` / `#E58A00` | `#00FF99` (`armorColor`) | `#CE90FF` / `#00DDFF` | — |
| **左侧书签底色（选中/未选）** | `#E4B20C` | `#A5CE3C` | `#B866DE` | `#5CA9B9` |
| **左侧书签悬浮色（仅未激活态）** | `#FDDE6F` | `#CBF85B` | `#E59DFF` | `#98E3F1` |
| **T4 卡片名称文字** | `#E4C5A1` | `#C2E7CD` | `#E3D4F2` | — |

> 注：原版 Panorama 中窄书签（`60px`）把 `75px` 底图右端 `85%..100%` 阴影裁在画布之下；Web 端全部书签未选态统一采用平面纯底色（`全部` 用 `#B2B2AF`），悬浮高亮严格限定在 `:not(.disabled):not(.active):hover`，避免“全部物品”切入后仍滞留悬停亮度。

### 1.3 过滤器 6 大类配色

| 分组 | 颜色 | 徽章文件 (`assets/shop/ui/`) |
|---|---|---|
| `Physical` 物理 | `#C0673B` | `sigil_physical.png` |
| `Spirit` 元灵 | `#B377E3` | `sigil_magic.png` |
| `Defense` 防御 | `#28AE4E` | `sigil_defense.png` |
| `Mobility` 灵动 | `#30ACE6` | `sigil_mobility.png` |
| `Disruption` 干扰 | `#E3B018` | `sigil_disruption.png` |
| `Misc` 杂项 | `#B38763` | `sigil_misc.png` |

### 1.4 字体族映射（依据 `citadel/panorama/fonts/fonts.conf` `zh-cn` 规则）

- **本地提供字体**：`editor/server.mjs` 自动探测本机 Deadlock 游戏目录下的 `game/citadel/panorama/fonts/` 并通过 `/game-fonts/<文件名>` 按需提供（未安装游戏时自动回退至系统无衬线字体）：
  - `Noto Sans SC`（`notosanssc-{regular,medium,semibold,bold,black}.ttf`）
  - `VALVEOracle`（`valveoracle-{medium,semibold}.ttf`）
  - `VALVEPulp`（`valvepulp-bold.ttf`）
  - `Radiance`（`radiance-{regular,semibold,bold}.otf`）
- **语言替换规则**：游戏在 `zh-cn` 环境下将 `VALVEOracle` 强替换为 **`Noto Sans SC`（Bold 700）**、将 `VALVEPulp` 强替换为 **`Noto Sans SC`（Black 900）**、正文 `sans` 为 `Radiance` + `Noto Sans SC`（中文均使用无衬线黑体，不用宋体/serif）；纯数字类 `numericOracle`（价签与属性数值）/`numericBlock`（四象限与浮动卡价格）在 `fonts.conf` 中映射回英文专有字体 `VALVEOracle` 与 `VALVEPulp`。

---

## 2. 商店外壳与标签页布局 (`CitadelHudHeroShop`)

- **遮罩背景与面板**：`#070B0BE8` + `backdrop-filter: blur(4px)`；主面板 `#MainPanel` 尺寸 **`1200×960px`**，内部横向 Flex（左 `#ShopNavigation` + 右 `#ShopModListsContainer`）。
- **左侧竖向书签标签（6 个）**：顺序为 `Builds(出装)`、`Recommended(热门)`、`Filtered(全部物品)`、`Weapon(武器)`、`Spirit(元灵)`、`Vitality(活力)`；
  - 宽标签 `70px`、武器/元灵/活力窄标签 `60px`（`.nav-icon` 宽 `55px`，**`background-size` 统一保持 `70px`**，**不加 `drop-shadow`**）；
  - 仅在光标悬浮时通过独立浮层气泡显示中文名称；悬停不做左移，整列通过 `margin-right: -3px` 压入无阴影透明底的 `.shop-canvas` 下方消除黑线接缝；高度平时 `75px`，选中展开至 **`200px`**（`gap: 8px`），三层叠合：
    1. `.ShopNavigationTabBackground`：`catalog_shop_tab_shape.png`（原图固定 `72×230px`，Web CSS 必须设 **`mask-size: 72px 230px; mask-position: top left`** 让底部 `205..230px` 斜切黑角落在按钮盒外裁剪掉，严禁 `100% 100%`）+ 对应类别纯色底（`全部` 选中态 `#B2B2AF → #9B957F`）。
    2. `.ShopNavigationTabEdgeOverlay`：`catalog_shop_tab_edge_overlay.png`（`background-size: 72px 230px; background-position: top left`）。
    3. `.ShopNavigationTabIcon`：`catalog_shop_tab_icon_{builds,recommendations,all,weapon,spirit,vitality}.png`。
- **现行档位价位与同档排序**：`T1 = 800`、`T2 = 1600`、`T3 = 3200`、`T4 = 6400`；同分类同档位内**不区分主被动**，严格按本地化中文名称 **UTF-8 / Unicode 码点字典序**（对应 C++ `strcmp`，非拼音序）排列。

### 2.1 单分类四象限视图（武器 / 元灵 / 活力）
- **底图**：`assets/shop/bg/catalog_shop_bg_{weapon,spirit,vitality}.png`（`100% 100%`）。
- **货架坐标**：`.quad-cards` 设 **`padding: 12px 11px 6px`**（使 T1 `500px` 每行精确排 **5** 张卡），含 `#ModTiers +12px` 左边距对齐 `1131×960` 画布底图：
  - **T1 (800)**：`left: 56px; top: 184px; width: 500px`（每行 5 张）
  - **T2 (1600)**：`left: 556px; top: 64px; width: 540px`（每行 6 张）
  - **T3 (3200)**：`left: 56px; top: 536px; width: 600px`（武器每行 7 张；活力/元灵 `width: 500px` 每行 5 张）
  - **T4 (6400)**：武器 `left: 722px; top: 536px; width: 400px`（每行 4 张）；活力 `left: 556px; top: 536px; width: 550px` / 元灵 `width: 560px`（每行 6 张）
- **象限左上角黑色贴纸价签**：正中仅显示 `#99FFD6` 价位数字（**无** `price_currency.png` 魂魄图标），相对各 `.quad-tier` 偏移：T1 `(20px, -17px)`、T2 `(26px, -26px)`、T3 `(39px, -27px)`、T4 `(35px, -38px)`（武器 T4 `(53px, -35px)`）。

### 2.2 全部物品视图（`showingAllItems`）
- **底图**：`catalog_shop_filter_bg.png`（`background-position: 0 75px`）。
- **顶部 `78px` 筛选栏**（`filter_nav_backer.png`）：
  - **布局与 6 大类按钮**：`.filters-root` 设 `align-items: flex-start; padding: 15px 16px 0 35px`（对齐原版 `margin-left: 20px + padding: 10px 15px`）；6 大类 `46px` 高按钮（`padding: 6px 30px 4px 36px`）采用带 `preserveAspectRatio="none"` 的内联 `top_level_filter_fill.svg`，无缝衔接下方 `top: calc(100% - 4px)` 无边框 `filter_backer_dot_pattern.png` 彩色下拉；`offWhite` 文字（`20px`）默认 `opacity: 0.3`，选中时仅文字亮至 `1`。
  - **`sigil` 徽章与 `#sigilLinear2x`**：sigil 独立居左 `left: 0`（`34×48px`，悬停/展开放大 `1.4` 倍斜转 `-5deg`），套用 SVG `#sigilLinear2x` 曲线还原 Source 2 线性混合 `opacity: 2`（核心 ~83.4% 实色同时保抗锯齿利落边缘）。
  - **下拉多选与右侧搜索**：下拉内中类别统一左侧复选框（全选 `✓` / 半选 `icon_dash.svg`），过滤图标统一 `.filter-ico-mask` 单色渲染，支持左键单选 / 右键或 `Ctrl+左键` 多选；右侧无放大镜纯输入搜索框（`margin-top: 5px` 顶对齐）。
- **底部覆盖层面包屑条**（`position: absolute; bottom: 0; z-index: 28`）：默认开关左「**或**」・右「**且**」（点击 `.and-or-switch` 切换）；条件芯片分层渲染（`.breadcrumb-chip-bg` 单独悬停提亮、左侧 `.breadcrumb-toggle` 可原位取消/恢复 `.toggle-disabled` 对比增减、右侧无圆底内联 SVG `×` 悬停变红 `#dc4a4a` 并 `scale(1.38) rotate(-10deg)`）。
- **三列抬头与 4 个档位行（`.tierRow`）**：抬头 `height: 90px; background: #10130D30; margin-top: -3px` + `padding: 0 5px 0 12px` 补偿右侧 `7px` 滚动条（`1107×90px`，使用 `shop_filtered_tree_header_full.png` 原生标题，不叠中文文字）；4 个档位行同设 `padding: 0 5px 0 12px`，上方均绘 `2px solid #10130D90` 横线并左压无底衬 `#10130D` + `5px #A49376` 描边价格数字；默认不常驻右上角三角等级标（仅悬停及出装/搜索显示）。

### 2.3 出装页签（`showingFavorites` / `Builds`，`shop.html` + `css/builds.css` + `js/builds-view.js`）
- **顶栏 `BuildHeader`（`70px`）与底图**：底图 `catalog_shop_builds_header_bg.png` / `catalog_shop_generic_bg2.png`；`BuildHeader` 不加 `box-shadow` 使其撕裂纸边无缝融入下方背景（编辑态 `.view-builds.editing-builds::before` `inset: 60px 0 0 0` 压在顶栏下方避免露出褐边）；编辑态 `.editing-builds` 主色 `#85B5FF` / `#4D7EC8` / `#365B92` / `#3767AE`；顶栏含收藏星标（`icon_fave_{active,inactive}.svg`）、极简快捷切装下拉（下拉列表保留 `#ID` 与放大标签图标，主行仅出装名）、3 个标签图标展示位及最右侧「编辑出装/完成编辑」切换，编辑态紧邻左侧提供红框「取消编辑」`.b-btn.b-btn-cancel-edit`（`#EE5945` 边框配暗底，悬停亮红底 `#B83228` + `#FF6E5C` 框与浅色字）。全站按钮采用暖羊皮纸主色（`.b-btn.primary` / `.util-btn.primary`：`#B8AC99` 底 + `#D6CCB9` 边 + `#10130D` 字）与深靛灰激活态（`.b-btn.active` / `.bm-sel-row.sel`：`#273952` 底 + `#6C89B2` 边 + `#FFEFD7` 字）。
- **三栏浮层布局与检查器视觉规格**（交互行为见 [`HANDOFF.md`](HANDOFF.md)）：
  - **全视口缩放与双侧浮层**：`.workspace-shell` 占满 `100vh`，居中 `1200×960` 画布按 `Math.min(vw / 1200, vh / 960)` 缩放（无上限）；左可折叠英雄树 `#buildSidebarWrap`（`z-index: 60`，宽 `400px`、整体约 `1.3×` 放大，顶部 `.bs-file-bar` 首行左置 `#audioCtrl` / `#audioMuteBtn` `38×34px` 两态内联 SVG 喇叭开关——无多余提示仅写 `音量`/`已静音`/`音量 N%`，悬停经 `::before` 桥接向右展开 `176px` `#audioVolumeSlider` 并在 `.is-dragging`/`.is-editing` 时锁定显示，双击 `#audioVolumePct` 可原地手输 `0–100%`——旁接内联 SVG GitHub 主页外链按钮 `#githubRepoBtn`（指向 `https://github.com/NamelessAstral/Deadlock-Builds-Editor`）、版本胶囊更新按钮 `#updateBtn`（点击展开撑满首行宽度的 `#updatePop`，侧栏收起有新版本时于 `#sideToggle` 显 `#sideUpdateDot`）、外围主题切换按钮 `#themeBtn`（展开 `#themePop`，经 `:root[data-ui-theme]` 切换 `暖炭墨` `warm`（默认）/ `石墨灰` `graphite` / `深海蓝` `classic` 三套外围壳子变量 `--ed-*` / `--th-*` / `--adv-*`，严格不改高级模式语义色与居中 `1200×960` 原版商店画布；网页 favicon 使用与 `launcher/app-icon.svg` / `launcher/app.ico` 同源的纯三色矢量 `assets/app-icon.svg`）及右侧 `?` 帮助按钮 `#helpBtn`（打开仅含编辑器特有鼠标操作的 `.help-dialog`）；文件操作行最左为「备份目录」`#backupDirBtn`；保存按钮 `#saveBuildsBtn` 无修改灰态禁用 `#222731`、有修改 `#B4A896`；英雄条目底色 `#273142`、放大三角箭头、`34×34` `*_sm.png` 头像；出装条目 `#12161E` / `#1A202C` 斑马纹底色、最左 `#buildId` 编号接放大原色标签）与右可折叠全页签常驻检查器 `#buildInspectorWrap`（`z-index: 60`，宽 `408px`、整体约 `1.3×` 放大）均绝对定位覆盖其上不挤压画布。
  - **检查器样式细节**：出装描述、类别名称（单行起步 `min-height: 36px` 防 `Enter` 换行）、类别描述、物品注释 4 项 `.insp-textarea.auto-grow` 支持自动换行伸展与 `resize: vertical` 手动缩回；文案对齐游戏（`编辑类别` / `名称` / `描述` / `可选`、`编辑物品` / `物品注释`，无返回/取消按钮且副标题不含所属类别与序号）；`编辑物品` 卡片描边随装备系别切换（`.cat-weapon` `#EC9719` / `.cat-spirit` `#CE90FF` / `.cat-vitality` `#7BBA1D`）；「出装信息」右上角合并 `英雄名 · #ID`；加强装备底部左栏（`135–192px` 无「（大招）」后缀下拉）+ 右侧 `94×94` 深底技能图标（`rgba(16, 19, 13, 0.82)`），未指定时保留虚线空框 `.insp-imbue-ico.empty`。
- **类别卡片精确排版与悬浮工具栏**：
  - 出装画布滚动条（`.build-cat-container::-webkit-scrollbar`）采用原版三态配色：光标在商店 `#mainPanel` 内时为 `#85B5FF`（`buildsLightColor`）；光标离开商店时，编辑态为蓝灰 `rgba(126, 152, 188, 0.46)`，预览态为暖灰 `rgba(150, 144, 135, 0.42)`（轨道 `8px`，`rgba(0, 0, 0, 0.44)`）。
  - 非可选类别（`.build-cat`）全透明无底色，边框按 Source 2 线性光等效为浅暗边 `border: 2px solid rgba(0, 0, 0, 0.20)`；可选类别（`.build-cat.optional`）保留 `rgba(54, 91, 146, 0.44)` 底色与更深的 `border-color: rgba(10, 18, 32, 0.44)`。
  - 类别顶栏 `.build-cat-hdr`：最小高 `32px`，背景等效 `offBlack&80` 线性光换算为 `rgba(16, 19, 13, 0.28)`；空名称自动隐藏，有描述时名称限 `max-width: 45%` 单行省略；`.build-cat-desc` 使用 `line-height: 18px` + `-webkit-line-clamp: var(--desc-lines)` 按框体宽高与装备占高动态计算行数并末位省略，输入框禁止输入/粘贴回车换行。
  - 1–12 列精确尺寸与高度缩放：`.build-cat { min-width: 100px; max-width: 100%; }`、渲染 `catEl.style.minHeight` 读取 `cat.height`（默认 `164.25px`）、`.build-cat-mods { padding: 4px; align-content: flex-start; flex: 1 1 auto; }`、`.view-builds .mod-card-outer { width: 75.5px; }`、`compactCategory` 按 `max(100, cols * 82 + 12) × (rows * 120 + 44.25)` 支持 1 件装备整理至 `100×164.25`；`.build-cat-tools`（`[⋮⋮] [倒等腰三角整理] [×]`）以绝对定位覆盖层悬浮右上角，不占顶栏宽度；右下角 `.build-cat-resize`（`nwse-resize`）支持同时等比拖拽调整宽度与高度（`dx / getStageScale()`、`dy / getStageScale()`）。
- **卡片样式、选装遮罩与英雄不可用灰态**：
  - 出装区卡片传入 `{ showTier: true }`（常驻阶位标，主动装圆角 `40px 2px 2px 2px`），带灌注技能图标 / `卖N` 覆盖徽标（无 `注` 角标）。
  - 商店「全部物品 / 单分类」对已在当前出装中的装备在 `.mod-card-inner` 内渲染全卡压暗遮罩 `.mod-in-build-overlay`（`rgba(8, 10, 10, 0.78)` + 居中 `#FFEFD7`「已在出装中」）。
  - 英雄不可用装备（`.hero-disabled`）：默认 `opacity: 0.36; filter: grayscale(1); box-shadow: none;`，悬停/`.rel-self` 变为 `opacity: 1; filter: grayscale(1)` 实心灰态且拦截选入。
- **英雄双套头像视觉占位**（88 张存于 `editor/public/assets/heroes/`）：左侧英雄列表已接入 `*_sm.png`（`34×34` 原样轮廓）；`*_mm.png` 预留待**热门物品页签**上线后置于「XX%的比赛中在前/中/后期购买。」行首（对应 `#HeaderHeroImage` `heroimagestyle="minimap_icon"`）。
- **Panorama 源码参考**：`.local/panorama-dump/panorama/{layout,styles}/citadel_shop_mods_build.{xml,css}`、`citadel_shop_mods_build_category.{xml,css}`、`citadel_hero_builds_shared.css`、`citadel_shop_mod_view.css`。

---

## 3. 2026 装备卡片精确叠层 (`CitadelShopMod`, `76×114px`)

- **外框（`.mod-card-outer`）**：`width: 76px; height: 114px; margin: 3px; border-radius: 2px; box-shadow: 2px 2px 12px rgba(0,0,0,0.47)`，预置 `transform: translateZ(0) scale(1); backface-visibility: hidden; will-change: transform;` 稳定合成层，锁定悬停 `scale(1.12)` 光栅化倍率以防图片与名称基线回弹抖动。
- **主动装备圆拱顶（`.isActiveItem`）**：分类网格与「全部物品」默认视图 `border-radius: 50px 50px 2px 2px`（图标区 `.mod-icon-shadow` 与 `.mod-icon-img` 同步 `border-radius: 50px`）；带右上角档位角标时（出装/搜索/悬停）切换为 `40px 2px 2px 2px`。
- **内卡 `#ModCard`**（用 `card_backer.png` 做整体轮廓 `mask-image`，配 `contain: layout paint; transform: translateZ(0); backface-visibility: hidden;` 独立合成层，隔离外部角标显隐与描边变化重绘），叠层如下：
  1. **`#CardBacker`**：`card_backer_{weapon|vitality|spirit}_t{1..4}.png`。
  2. **`.modIconContainer`（`76×70px`，无内边距挤压）**：
     - `.mod-icon-shadow`：`box-shadow: 2px 2px 4px rgba(16, 19, 13, 0.58)`（紧实边缘对齐原版 `#ModIconImage` `box-shadow`，主动卡同步 `border-radius: 50px`，避免嵌套 `drop-shadow` 滤镜发散及遮罩微偏）。
     - `#ModIconImage`：`assets/items/{devName}.png`，被动装按序号轮换 `icon_mask01..03.png` 并采用双层合成遮罩（`linear-gradient(rgba(255,255,255,0.5)...) + luminance`，等效 Panorama `opacity-mask: url(...) 0.5` 柔和边缘不吃边）。
     - `.imbue_tag`（「加强」，居中图标底边，`12px` 非斜体 `var(--font-sans)` `800` 粗细——与「主动」同字体，`#E7C8FF`, `3px #10130D` 黑描边 + `0 1px 2px #10130D` 阴影；主动装备上移避让 `.active_tag`）。
  3. **`.paperTexture`**：按 `3n+1..3` 轮换 `shopitem_papertexture01..03.png`，混合模式 **`mix-blend-mode: multiply`**（`opacity: 1`）。
  4. **`.mod-name-area`（底高 `44px`）**：`oracle 15px bold`（未知 ID 占位卡保留 `12px`），`line-height: 1.02`，居中；T1–T3 用 `#10130D`（T3 武器加 `0 0 10px #AA8470` 阴影），T4 用 `#E4C5A1 / #C2E7CD / #E3D4F2`。
  5. **`.mod-tier-layer` + `.mod-tier-cap`（`z-index: 6`，独立于 `.mod-card-inner` 遮罩之外，带 `contain: layout paint; isolation: isolate; transform: translateZ(0); backface-visibility: hidden;`，`.mod-tier-cap` 另配 `will-change: opacity`）**：出装/搜索常驻或任意卡片悬停显示，右上角 **`31×31px`**（对齐 Panorama `ui-scale: 140%`），在独立合成层纯 GPU 切换 `opacity` 显隐以消除角标 `drop-shadow` 触发内卡重绘与微移；`filter: drop-shadow(-4px 1px 5px rgba(0,0,0,0.93))` 写在 `.mod-tier-cap` 上，内含 `tier_corner_cap.svg`（染 Bright 色）+ `tier_numbers_small_0{1..4}.svg`（`#10130D` I–IV，`11.2px` 高）。
  6. **`#Outline`（位于 `.mod-card-outer` 内）**：`2px` 描边（悬停关联组件/升级目标时高亮白/`#99FFD6`）。
  7. **`.active_tag`**：`bottom: 39px` 跨界黑底 `#181818` + `#FFEFD7`（`10px bold`），采用 `left: 0; right: 0; width: max-content; margin: 0 auto` 居中（避免 `translateX(-50%)` 半像素微偏），显示「主动」。
- **网格联动高亮**：悬停强调自身（`.rel-self`）、前置组件（`.rel-component`）、可升级目标（`.rel-upgrade`）三者放大倍率统一为 `1.12×`，并压暗同系（武器/元灵/活力）不同价位无关装备（`.hover-dimmed`, `opacity: 0.22`），该效果**仅在出装页之外的商店页签生效**；出装页不触发任何联动高亮，悬停卡片仅显示自身白框放大（`1.12×`）与详情浮卡。

---

## 4. 装备悬浮详情卡 (`CitadelTooltipModDetails`, `450px`)

- **外框 & 纸边遮罩**：`width: 450px`，背景 `tooltip_backer_{weapon|vitality|spirit}.png` + `mask-image: url(..._mask.png)`（**必须用 `mask-mode: alpha`**，因遮罩图 RGB 为深炭且 `Alpha=255`，误用 `luminance` 会半透明）。
- **顶栏（`.HeaderContainer`, `min-height: 96px; padding: 20px 25px`）**：底图 `catalog_tooltip_header_{weapon|vitality|spirit}.png`；`.ModName`（`36px bold #FFEFD7`）+ `.ModCostContainer`（`icon_soul.svg` `16×22px` + 价格 `#99FFD6`；价格右侧**无**阶位提示框，已移除 `.tt-tier-badge`）。
- **正文段（`#SectionsContainer`, `padding: 10px 20px 0`）**：按 `tooltip_sections` 顺序渲染 **Innate / Passive / Active**，每段 `section_attributes` 按 `important_properties` → `elevated_properties` → `properties` 生成（跳过空数值无用继承项，`{s:sign}` 解析为 `+`）：
  - **Innate**：隐藏标题栏，属性背景透明（带 `cooldown` / `chargeUp` 的段渲染兜底补出「被动」栏头）；**Passive / Active**：栏高 `32px`，背景 `#10130D90` / `#10130DAA`，左「被动/主动」，右冷却/充能间隔胶囊。
  - **描述文字**：`18px medium #CDCDCD`，支持 `.highlight`（`#F8F8F8`）、`.diminish`（`15px italic #BFBBB090`）、`.highlight_weapon/_courage`（`#EC9719`）、`.highlight_armor/_fortitude`（`#7BBA1D`）、`.highlight_tech/_spirit`（`#CE90FF`）、`.isNegative`（`#FF6A6A`）；描述内联图标（`.tt-desc svg, .tt-desc img, .tt-desc .inline-attribute-ico-mask`）间距收紧为 `margin: 0 1px 0 2px`，`.tt-desc .inline-attribute-label` 加粗并按系染色；`build-shop-data.mjs` 将内联纯白武器/元灵伤害 `<svg>` 替换为预着色 `damage_bullet_color.svg` / `damage_magic_color.svg`，纯白眩晕 `<svg>` 染 `#FFFF00`，纯白 `condition_slow.svg` 替换为 `#CE90FF` mask `.inline-attribute-ico-mask.Slow`，并剔除图标后紧邻空白/换行。
  - **属性网格**：左重点属性卡（`130px` / 横排 / 2×2，底色 `#00000060`，含 `keystat_*_arrow.png` 角标）+ 右常规属性行（底色 `#00000066`，`18×18px` 图标 + 数值统一 `#FFEFD7`；`elevated` 词条仅加粗并提亮属性名，不用橘黄覆盖数值；`MODIFIER_VALUE_TECH_POWER` 与 `MODIFIER_VALUE_TECH_POWER_PERCENT` 数值框左侧均配 `#CE90FF` `spirit.svg` 紫五角星图标；`buildupScale` 词条按当前所选英雄 `heroBuildupRates` 动态换算，≥ 20 取整、< 20 保留 1 位小数去尾零，未选出装时附加 `（随英雄变化）`）。受实时修正影响的重点值、常规值与冷却胶囊加 `.is-buffed`（`#A8FFC9`），详情卡内不加额外上下文提示条。
- **底部组件与合成**：`#ComponentsContainer` 与 `#ComponentOfContainer`（`30×30px` 装备图 + 名称）；支持可选 `{ alignTop: true, avoidRect }` 定位参数，高级模式下顶边与物品卡片齐平，触底上移时自动水平外扩避开三系投入胶囊。
- **出装注释外部卡片（`.tt-build-info` / `BuildInfoContainer`）**：仅在出装视图/高级路线且存在注释 / 加强建议 / 出售优先级 / 高级模式汰换说明（`.tt-build-replace`，暗红底 `#441616` + `#FFD1CB`）时，作为 `.mod-tooltip-card` **外部下方**的兄弟节点渲染于 `#itemTooltipRoot`（无「出装指南信息」标题）；`margin: 5px 10px 0; padding: 8px 12px; border-radius: 6px; background: rgba(54, 91, 146, 0.86); backdrop-filter: blur(4px)`，浅色文字 `#FFEFD7` / `#E2DED6` 配轻微投影，「加强建议：」行内 `24×24px` `.tt-build-imbue-ico` 配深底（`rgba(16, 19, 13, 0.72)`）承托白剪影技能 PNG。

---

## 5. 技能加点抽屉与 560px 技能悬浮卡

### 5.1 底边覆盖抽屉（`#skillDock` + `#skillDockScrollSpacer`）
- **非挤压覆盖结构**：`.workspace-shell` 固定 `100vh`，`#skillDockPanel`（`max-height: 52vh`）自底边向上覆盖商店/出装视图；`ResizeObserver` 同步 `#skillDockScrollSpacer` 高度为 `#skillDockPanel.offsetHeight`，使网页可向下滚动露出被遮挡内容。
- **贴顶抽屉、右对齐首列与三按钮纵列**：移除原顶栏 `.sdp-head`，抽屉上边框直接贴齐表格上缘；`.ao2` 采用 `width: max-content; margin: 0 auto;` 居中按内容定宽（防止宽屏多余宽度全塞进首列，并使 35 级技能点右侧留白均衡）；首列 `.rowh`（`min-width: 196px; box-sizing: border-box;`）内 `魂魄 / 恩赐等级 / 技能点总数` 与 4 个技能按钮统一**右对齐**，左侧纵列排布紧凑等宽按钮（`.ao2 .sd-tool-btn` `min-width: 60px`）：「编辑出装/完成编辑」（编辑态右侧以绝对定位 `.ao-rowh-cancel-float` 浮动红框「取消编辑」，零列宽影响）、「高级模式」（切换至 §5.3「高级编辑器」自由画布并播开关音效）、「清空」；全站编辑器按钮悬停保持浅色字（改为底色/边框微提亮，不再变蓝字）。
- **字体与表头三行/技能名放大**：数字统一使用游戏数值字体 `--font-numeric-oracle`（`VALVEOracle`），中文与技能名称使用 `--font-oracle`；三行表头数字与标签整体放大（「魂魄 / 恩赐等级 / 技能点总数」数字 `16px`、行标题 `15px`、「解锁1/2/3 / 大招」`13.5px` 紫色 `#E7C8FF`，技能名 `15.5px`），`36` 个等级列锁定 `44px` 宽且收紧首列间距（`gap: 8px`），增高表格行而不撑宽列宽；「恩赐等级」「技能点总数」标题与数字提亮至 `#FFEFD7`（与技能名一致）；「魂魄」标签左侧单置 1 枚 `assets/properties/icon_soul.svg`（`.ao-soul-ico-wrap` 加 `drop-shadow` 包裹 `#99FFD6` mask 的 `.ao-soul-ico` `12×20px`），标签与数值采用 `#99FFD6` + `#10130D` 黑描边（数值 `16px`、`3px #10130D` 描边，`paint-order: stroke fill`）。
- **技能按钮悬停分状态变色**：技能按钮 `.ao2 .skill-btn` 未解锁悬停呈解锁紫（`#CE90FF` + 紫框暗紫底），已解锁悬停呈魂魄绿（`#99FFD6` + 绿框暗绿底）。
- **0–35 级时间轴格子与菱形图标**：所有等级列固定 `width: 44px; min-width: 44px; max-width: 44px; padding: 4px 1px;`（`tbody td:not(.rowh)` 设 `line-height: 0`），格内 `.pk-cell` 固定 `38×36px`，使用原版带闪电菱形 `assets/ability-ui/upgrade/hero_ability_pip_psd.png`（解锁 `#CE90FF` `22×22px`；升级 `#FFEFD7` `16×16px` + `15px` `VALVEOracle` `1/2/5`；同技能同级解锁+升级合并为 `.pk-cell.unlock-up`，保持 `16×16px` 菱形 + `15px` 合计点数并整体染解锁紫 `#CE90FF`，不撑宽 `44px` 列，悬停 `title` 展示明细）；带 `data-skill-node-aid` / `data-skill-node-level` 的 `.pk-cell` 具轻量悬停缩放与亮框（`z-index: 2` 低于粘性首列 `3`，配 `translateZ(0); backface-visibility: hidden; will-change: transform` 防抖），悬停即显示该等级当时技能状态的 560px 详述卡；粘性首列 `.ao2 th.rowh, .ao2 td.rowh` 配 `will-change: transform` 防抖。
- **左侧 `.sk-frame` 三层叠层与狼人副图标**：首列 `width: 1px; min-width: 196px; white-space: nowrap;`，`.skill-btn { width: auto; }` 贴合文字收缩（长技能名如鼠王大招可直接延伸至左侧功能按钮下方）；`36×36px` `.sk-frame` 显式三层叠层：
  1. `.sk-frame-bg`（`z-index: 0`，未学 `#9A989E` / 已学 `#E8E4EA` / 悬停 `#FFEFD7` 的 `ability_frame_{passive_}0..3.svg`）
  2. `.sk-frame-border`（`z-index: 1`，`ability_static_frame_border.svg`）
  3. `.sk-ico`（`z-index: 2`，`#10130D` 单色 mask 剪影置顶）
  - **希尔芙（Silver）1/2/3 技能（`.sk-frame.has-sub`）**：主图缩至 `17×17px` 并偏移 `(-4px, -4px)`，右下角嵌 `18×18px` `.sk-sub`（`ability_sub_frame.png` + `#BFBC9F` + `#10130D` 切口及 `12×12px` 狼人图标），悬停主图/副图标独立切换 560px 详情卡。

### 5.2 技能悬浮详情卡（`560px` `CitadelTooltipAbilityDetails`, `ability-tooltip.js` + `tooltip.css`）
- **定位与尺寸约束**：基础模式统一置于 `#skillDockPanel` 上方（`bottom = vh - dockRect.top + 10px`，`maxHeight = vh - bottomPx - 12px`，`.pk-cell` 悬停居中对齐锚点）；高级模式统一置于魂魄轴上方（`ceilingY = axisScreenY - Math.max(14, Math.round(16 * uiScale))`，轴拖出视口顶时贴 `vpRect.top - 8`，允许覆盖物品卡片与魂魄数字，绝不放在左右两侧或遮挡魂魄轴、轴下技能点余量数字及技能轨道）；`.ab-desc svg, .ab-up-desc svg` 限 `15×15px` 约束 API 原生 `128×128` 内联 SVG；已移除底部「左键加点 · 右键退点」提示条，相关说明统一迁入 `?` 使用说明弹窗。
- **视觉与数据渲染**：底图 `assets/ability-ui/tooltip/ability_tooltip_bg.png`，数据源自 `/api/skill-details`（179 条，0 外部 URL）；右侧状态徽章仅保留「已解锁 / 未解锁」；顶栏 `36px` 名称 + 距离/半径/持续/引导与动态充能/冷却胶囊；`applyUpgradesToStat` 支持 5 类引擎升级算子（隐藏 `x0` 零缩放，充能 `> 1` 时显示充能数与充能冷却），受升级影响的数值与系数加 `.is-upgraded`（`#A8FFC9` + 发光）。
- **底部 T1/T2/T3 三栏升级框原版三态逻辑**：使用 VPK 独占 `ap_rect_{default,available,cant_afford}.png` + `ap_icon.svg` + `ability_upgrade_check.png`：
  - **未解锁 / 非下一级**：暗边框 + `#10130D` 黑底顶栏（`ap_icon.svg` + `1/2/5`）+ `ap_rect_default.png` 暗底 + 柔和浅色字；
  - **下一级（`.next-upgrade`，仅在技能已解锁后的最低未升档位生效）**：`#69E799` 绿边框 + 黑底顶栏（眼睛图标 + 点数）+ `ap_rect_available.png` 绿底 + `#FFEFD7` 浅色字（绝不变黑）；
  - **已升级（`.has-upgrade`）**：边框与描述框恢复原样（暗边框 + `ap_rect_default.png` 暗底 + `#FFEFD7` 浅色字），顶栏背景变绿（`#2B7047`），隐藏眼睛与所需点数并替换为 `#69E799` mask 渲染的 `ability_upgrade_check.png`（绿色圆角菱形中间镂空对勾）。

### 5.3 高级模式（高级编辑器，`advanced.css` + `advanced-view.js`）
- **抽屉与三栏顶栏**：开启后页签文字切换为「高级编辑器」，顶边设 `8px` `.adv-dock-resizer`（`ns-resize`）支持 `320px ~ 86vh`（默认 `536px`）；`.adv-toolbar` 为三列 Grid（`<=1120px` 折行）：
  - 左组：`编辑出装/完成编辑 /（编辑态）取消编辑 / 高级模式 / 复位 / 清理暂存物品 / 清空物品 / 清空加点`（「复位」仅重置 `axisZoom` 与居中视口，不改元素大小）。
  - 中组：`X/12` 徽标、`技能点余量 → 技能点总数 → 恩赐等级`（默认「技能点余量」）、`4x · 6.4k → 1x · 0.8k`（默认 `4x`）、`单价刻度`（默认关）/ `恩赐刻度`（默认开，关闭不隐藏轴底数字）/ `轴上技能`（默认关）/ `价格增量`（默认开，控制 `.adv-node-foot`）——`.adv-chip-btn` 关闭态为减淡暖白 `rgba(255, 239, 215, 0.56)`（与开启态同色相不偏蓝），开启态 `.on` 为 `rgba(49, 71, 102, 0.62)` + `#6C89B2` 边 + `#FFEFD7` 字——及 `.adv-scale-ctrl` 音量合成器式下拉弹层（宽 `348px`，内部 `.adv-scale-pop-list` 随面板高度纵向滚动，无 `scale` 展开动画以防滑块圆点抖动；共 13 条纯 CSS 滑条：**整体** `50%–160%`，以及**魂魄 / 技能/等级 / 技能图标 / 物品 / 汰换角标 / 汰换与分叉按钮 / 三系投资 / 4.8k 标记 / 价格增量 / 分支名称 / 物品卡与技能点对应魂魄 / 游标魂魄数值** 12 项 `50%–200%`；拖动对应隐藏元素时仅临时显现预览、松手即恢复且不改写开关设置，其中魂魄滑块仅在单价与恩赐刻度均关闭时临时显现恩赐刻度；点击标签复位单项、双击百分比输入数值，点击主按钮不重置）。
  - 底边抽屉启动默认收起（不持久化展开态）；仅 `ui.advanced` 22 项经 `/api/ui` 持久化到 `config.json`（开关、高度 `dockHeightPx`、比例尺、13 项缩放与顶栏开关；详情见 [`../editor/README.md`](../editor/README.md) §2）；`.adv-dock-resizer` 拖顶边时同步补偿 `viewState.panY` 保持画布元素屏幕静止。
- **双独立缩放、坐标轴、限位与斑马纹**：
  - 禁用 `.adv-world` 整体 `scale()`；`.adv-skills-sticky` 独立挂载于 `.adv-viewport`（与 `.adv-world` 同级、`will-change: transform` + `backface-visibility: hidden` + `translate3d` 整数像素定位），隔离 GPU 合成层防左侧技能名抖动；鼠标滚轮默认缩放整体元素（`--adv-ui-scale`），`Alt + 滚轮` 以指针魂魄为锚点缩放横轴比例尺（`0.12x ~ 3.2x`）；分项 CSS 变量：`--adv-souls-scale` / `--adv-boon-scale` / `--adv-skill-icon-scale` / `--adv-item-scale` / `--adv-branch-name-scale` / `--adv-cat-spend-scale` / `--adv-hover-soul-scale`（以及挂于 `.adv-node` 内并除以 `itemScale` 解耦的 `--adv-sell-chip-scale` / `--adv-node-tool-scale` / `--adv-star-scale` / `--adv-price-delta-scale`），同步重算 `computeLayout` 间距、错层与弧线端点。
  - 空白区平移受斑马纹边界限位：`worldH = zebraBottom`（紧贴网页下边缘）、`worldW >= vpW`，`clampCameraPan` 约束 `panX ∈ [minPanX, 0]` 与 `panY >= Math.ceil(vpH - zebraBottom)`（拖拽触边重锚起点，`ResizeObserver` 同步重夹取）。
  - 首个恩赐与技能解锁点位于 `0` 魂魄（`PROG_SOULS_NUM[0] = 0`，单价/恩赐重合刻度去重）；「技能点余量」下 `0` 余量加 `.is-zero` 柔和样式（`rgba(226, 234, 245, 0.45)`）。
  - 视觉基准：魂魄/恩赐数字 `16px`、轴上技能图标 `36×36px`（纯解锁仅保留紫色底框、无「解」字角标；留点合并 `.adv-axis-skill.unlock-up` 取升级最高阶紫色底框配右下角 `T1/T2/T3` 角标）、`BASE_SKILL_AREA_OFFSET = 48`、`BASE_SKILL_ROW_H = 58`、`BASE_LANE_H = 158`、技能按钮 `row-reverse` 靠右自适应（`44×44px` 框 / `16px` 名）、`42×38px` 加点格（同级合并 `.adv-skill-cell.unlock-up` 以解锁紫 + 合计点数呈现）、SVG 底层无边框双色淡蓝斑马纹；`.adv-skill-cell` 与 `.adv-axis-skill` 采用 `translate3d(-50%,-50%,0)` + `will-change: transform` + `backface-visibility: hidden` 及 `axisY`/`rowY`/`x` 整数坐标防 `1/2/5` 抖动（不给 `.adv-skill-cells-layer` 加 `will-change`）。
- **宽丝带大箭头、悬浮投影与交互元素**：
  - `40px` 宽丝带与变体汇入：轨道为 `40px` 宽丝带大箭头（中心线二次贝塞尔描边 + 独立箭头多边形，未激活 `#46536E/#202939`、激活 `#5C7FB3/#243A5E`、悬停/拖放 `#4FB89C/#99FFD6`），**按分支正序绘制**使后开/上层分支盖在主轴与已有分支上，`0` 魂魄起点分叉左边框对齐主轴，横穿 `railY = laneY - 60 * effItemScale`。已汇入变体省略末端箭头、以镜像 S 弯拐回原轴；轨道按 `(深度, 最早 forkX, trackRootId)` 原子性装箱（不重叠同行，重叠整组上移）；仅当存在激活的合并变体时由 `.adv-active-ribbon-layer` 沿用原版 `#5C7FB3/#243A5E` 绘制复合激活路径（无激活变体时仅当前选中单分支高亮，主轴与其他未选分支同色），非选中分支/变体的卡片保持原透明度不压暗；激活路径左键选中卡加 `.is-selected`（`#99FFD6` 魂魄绿描边），底部浮出 `.adv-replace-banner` 提示右键替换。拖动物品/技能时原位残影采用虚线描边（`.is-drag-source` `#99FFD6` / 移出态 `.is-drag-remove` `#EE5945`），受影响分支丝带在拖拽期间原位动态延展/回收。
  - 投影统一**右上 → 左下**且卡片阴影独立于 `.adv-shadows-layer`（`z-index: 1`），物品垂线独立置于 `.adv-stems-svg`（`z-index: 2`，仅当前激活路径上的物品卡显示至魂魄轴垂线，未选中分支/变体不显示垂线）避免被阴影压暗，卡片本体在 `z-index: 4+`。卡片常态 `box-shadow: -6px 10px 18px rgba(0,0,0,0.78), -3px 4px 6px rgba(0,0,0,0.64), -6px 6px 0 rgba(0,0,0,0.42)`（悬停自身与关联卡 `.rel-self/.rel-comp/.rel-up/.rel-sell` 均抬起放大 `translateY(-3px) scale(1.1)` + `-9px 16px 26px...`，关联卡 `z-index: 20`，悬停卡 `z-index: 25`；前置与高阶 `.rel-comp/.rel-up` 描边统一白色 `rgba(255, 255, 255, 0.9)`，汰换 `.rel-sell` 红色 `#EE5945`），丝带阴影 `.adv-ribbon-shadow` 使用 `translate(-4 * uiScale, 4 * uiScale)`；分支悬停仅经 `.adv-hover-ribbon-layer` 高亮各祖先分叉点前路段。
  - **核心物品与技能重点标记（金黄 `#F3C969`）与批量替换高亮**：激活路径上的核心物品（`.adv-node.is-core.is-active-path`）绘制 `2.5px` 留隙双层金黄外光框 + 柔光并点亮活动垂线（`.adv-stem-line.active-branch.is-core`，后绘压在蓝垂线之上），不与内层魂魄绿选中框/白关联框/红卖出框冲突；未选中分支核心物品平时保持静默，悬停期间（含中键标记后停留）通过 `.adv-node.is-core.rel-self` 与 `.adv-stem-line.is-core.is-hover-core` 临时显现金框与金垂线，移开即恢复静默。商店/出装卡片在批量替换多选态加 `.adv-replace-picked`（魂魄绿框 + `::after` 左上角顺序号），底部 `.adv-replace-banner` 提供暖金 `.adv-core-toggle-btn` 与魂魄绿主确认按钮 `.adv-replace-confirm-btn`。底轨技能格（`.adv-skill-cell.is-marked`）采用不透明暗底 `#171B20` + 金黄边框 + 纯外光晕（无内阴影）+ 清晰金字金图标 `#FFD875`，轴上技能（`.adv-axis-skill.is-marked`）仅对底框 `.adv-axis-skill-bg` 施金黄光环以免角标发糊，技能垂线停在格顶 `1px` 处且 `.is-marked` 同步加粗染金；悬停核心物品或重点技能时垂直准星 `.adv-crosshair.is-gold` 切换为金光。
  - `.adv-branch-chip.is-root` 右对齐紧贴 `originX - 16 * uiScale`，子分支胶囊位于 `lm.forkX + (lm.ribbon ? lm.ribbon.r * 2 : 60 * uiScale) + 6 * uiScale`（单击重命名，独立缩放 `--adv-branch-name-scale`）；卡片上方 `.adv-star-row`（`bottom: calc(100% + 7px)`，`25×25px` 星标）显示 `4.8k` 双星，卡片悬停或被前置/升级/汰换连带浮起时与 `.adv-sold-chip` 同步浮起放大 `1.1x`；单独悬停五角星标记时仅标记自身浮起放大 `1.22x`（不抬起卡片、不弹详情卡、不显示卡角按钮）并同步显示三系投资胶囊；买方左上角（`-12px, -12px`）常驻 `34×34px` `.adv-sold-chip`（内图 `30×30px`）配 `45deg` 红斜杠（无「汰」字，被售卡不做静态标记）；卡角 `.adv-node-tool`（`26×26px`，不影响主轴起点 `.adv-origin-fork-btn`）；底沿 `.adv-diff-tag`（`15px`、`padding: 1px 7px`）；底部 `.adv-sell-pick-banner` 支持轴上直选；悬停拆分双胶囊：**交点魂魄胶囊** `.adv-crosshair-pill.is-soul`（挂 `document.body`，`position: fixed; z-index: 235` 高于技能详述卡 `230`，`18px`、`padding: 3px 12px`，精准落于 `(x, axisY)`，悬停技能点与物品卡均显示）与**三系投入胶囊** `.adv-crosshair-pill`（`z-index: 28`，`16px`、`padding: 4px 12px`，悬停物品卡或五角星时显示于其上方、不含总魂魄，三系图标用 `assets/builds/citadel_build_tag_{weapon,spirit,vitality}.svg` `18×18px` 原色 SVG）；同系合成弧线、上拱汰换虚弧线与源卡 `.adv-pulse`（不压暗无关物品，卡片左上角无「轴」标记）。
  - **进度游标（`.adv-cursor-overlay`，`.adv-viewport` 直接子元素，`z-index: 32`）**：常态为贯穿所有分支的竖线 `|` 配顶部 `18px` 胶囊把手（`padding: 3px 12px; border-radius: 999px`，独立缩放变量 `--adv-cursor-soul-scale`）；游标超出左右视口边缘时隐藏竖线并**直接变形为 `<` / `>`**（顶栏不放游标提示胶囊）；合并/分离与双向推动交互见 [`HANDOFF.md`](HANDOFF.md) §5。

---

## 6. 属性图标 `css_class` → 本地素材与染色表

> 目录统一在 `editor/public/assets/properties/`；标记 `(pre-colored)` 或位图直接用 `<img>`，其余用 `background-color: var(--tint); mask-image: url(...)`。

| `css_class` | 本地文件 (`assets/properties/...`) | 染色 (`wash-color`) |
|---|---|---|
| `souls` | `icon_soul.svg` | `#99FFD6` |
| `cast` | `property_cast.png` | 无 (位图原色) |
| `distance` | `range.svg` | `#FFEFD7` |
| `range` | `property_range.svg` | `#FFEFD7` |
| `health` | `health.svg` | `#00FF99` |
| `healing` | `heal.svg` | `#00FF99` |
| `bullet_armor_up`, `bullet_armor_down` | `armor_bullet_color.svg` | 无 (pre-colored) |
| `combat_barrier` | `armor_alt.svg` | `#00FF99` |
| `bullet_damage` | `damage_bullet_color.svg` | 无 (pre-colored) |
| `melee_damage` | `melee.svg` | `#EC9719` |
| `tech_damage` | `damage_magic_color.svg` | 无 (pre-colored) |
| `tech_power` | `spirit.svg` | `#CE90FF` |
| `spirit` | `icon_spirit.svg` | `#CE90FF` |
| `damage` | `damage_crit.svg` | `#FF410D` |
| `fire_rate` | `fire_rate.svg` | `#EC9719` |
| `tech_armor_up`, `tech_armor_down` | `armor_spirit_color.svg` | 无 (pre-colored) |
| `duration` | `duration.svg` | `#FFEFD7` |
| `slow` | `condition_slow.svg` | `#CE90FF` |
| `move_speed`, `movement_speed` | `move_speed.svg` | `#00FF99` |
| `clipsize` | `ammo_clip_size.svg` | `#EC9719` |
| `reload_speed` | `ammo_reload.svg` | `#EC9719` |
| `cooldown` | `cooldown.svg` | `#FFEFD7` |
| `charge_cooldown` | `recharge.svg` | `#FFEFD7` |

---

## 7. Web CSS 转换规则与素材审计结论

1. **`wash-color` 转换**：纯白 SVG / 单色透明图标用 `background-color: <color>; mask: url(...) center/contain no-repeat;`；预着色图标（`*_color.svg`、`*.png`）直接 `<img>` 或 `background-image`，禁止套单色 mask。
2. **`opacity-mask` 通道选择**：灰阶不透明底图（`icon_mask01..03.png`、`card_backer.png`）用 `mask-mode: luminance`；深炭实心轮廓透明外缘图（`tooltip_backer_*_mask.png`）必须用 **`mask-mode: alpha`**。
3. **`-s2-mix-blend-mode`**：直接对应 CSS `mix-blend-mode`（`.paperTexture` 用 `multiply`）。
4. **VPK `_psd` vs `_png` 全包审计**：对本地 `pak01_dir.vpk` `panorama/images/` 扫描确认，同时存在 `_psd.vtex_c` 与 `_png.vtex_c` 的同名素材全包仅有 3 组：`hero_ability_pip`、`card_backer`、`textures/paper_tile_1k_01`，无因排除 `_psd` 而漏抓的图标。
5. **VPK 独占素材**：已收编 11 张 API 未收录的 UI 素材至 `editor/public/assets/`（清单 `scripts/data/vpk-exclusive-assets.json`，脚本 `extract-vpk-assets.mjs`）。
6. **SVG 异比拉伸 / `opacity > 1` / 滚动条占宽**：
   - `top_level_filter_fill.svg`（`viewBox="0 0 285 64"`）必须以内联 `<svg preserveAspectRatio="none">` 全宽高拉伸（`mask-image` 会锁比例）。
   - Panorama 对 `sigil_*.png`（`RGB=0,0,0` 且实心笔画 `maxA=125/255 ≈ 0.49`）在 CSS 设置 `opacity: 2` 且位于 Source 2 线性光空间混合；Web sRGB 直贴只有 49% 会显得过淡，线性 `slope="2"` 会令抗锯齿边缘翻倍发粗（“墨迹过浓”）。应使用 `#sigilLinear2x` 查表曲线 `a_css(x) = 1 - (1 - min(1, 2x))^(1/2.2)`，使主笔画约 `83.4%` 扎实显色同时保持边缘利落。
   - Web 经典纵向滚动条占右侧 `7px`（Panorama 浮层不占宽），全宽对齐贴图需用不对称内边距（`padding: 0 5px 0 12px`）抵消。
7. **`mask-image` 裁剪 `drop-shadow` 约束**：CSS `filter: drop-shadow(...)` 写在带 `mask-image` 的元素自身上会被遮罩裁掉；必须写在无 mask 的外层父容器上（例如 `.mod-tier-cap` 包裹 `.mod-tier-cap-bg`、`.ao-soul-ico-wrap` 包裹 `.ao-soul-ico`）。

---

## 8. 商店与技能交互音效规格（Web Audio API）

> 主音量经 `Math.pow(volume, 1.5)` 感知曲线缩放并记忆于 `localStorage`（`dl_shop_audio_v1`）；各音轨增益按 `Math.pow(10, dB / 20)` 换算，随机池启用非重复抽取。

| 触发场景 | 音频池 / 资产（`assets/sounds/`） | 音量 (`dB`) | 音高 (`pitch`) | 声像 / 并发限制 / 淡出 |
|---|---|---|---|---|
| 武器卡片悬停（含出装页） | `ui_shop_mod_hover_weapon_01..11` | `-14` | `1.2 ± 0.01` | `StereoPannerNode ±0.85`；组 `hover` 上限 `5`，淡出 `0.05s` |
| 活力卡片悬停（含出装页） | `ui_shop_mod_hover_vitality_01..10` | `-15` | `1.0 ± 0.01` | `StereoPannerNode ±0.85`；组 `hover` 上限 `5`，淡出 `0.05s` |
| 元灵卡片悬停（含出装页） | `ui_shop_mod_hover_spirit_01..11` | `-12` | `1.0 ± 0.01` | `StereoPannerNode ±0.85`；组 `hover` 上限 `5`，淡出 `0.05s` |
| 左侧 6 页签切换（双轨） | 轨1 `ui_shop_panel_{starred\|weapon\|magic\|vitality}` + 轨2 `ui_shop_panel_page_01..06` | 轨1 `-6` / 轨2 `-9` | `1.0` | 居中；组 `tab` 上限 `0`（打断前声），淡出 `0.10s` |
| 全部物品搜索框点击 | `ui_shop_panel_page_01..06` | `-9` | `1.25` | 居中；组 `tab` 上限 `0`，淡出 `0.10s` |
| 商店内买装 / 替换 / 点击移出（T1–T3） | `ui_shop_autobuy_01` | `-8` | `1.0` | 居中；组 `activate` 上限 `0`，淡出 `0.25s` |
| 商店内买装 / 替换 / 点击移出（T4 6400 双轨） | 轨1 `ui_shop_autobuy_01` + 轨2 `ui_shop_mod_purchase_t4_{weapon\|vitality\|spirit}` | 轨1 `-4` / 轨2 `-1`（武器）或 `-4` | `1.0` | 居中；组 `activate` 上限 `0`，淡出 `0.25s` |
| 技能解锁（`Train`）/ 升级（`Upgrade`，含拖拽换序） | `ui_hud_upgrade_ability_01..04` | `-4`（按实听上调与升级齐平） | 解锁 `1.0` / 升级 `1.5` | 居中；组 `ability` 上限 `2`，淡出 `0.15s` |
| 手动加载 / 重新加载存档 | `ui_shop_open_01..06`（`UI.Shop.Enter`） | `-3` | `1.0` | 居中；组 `file` 上限 `0`，淡出 `0.25s` |
| 保存存档成功 | `ui_shop_close_01..06`（`UI.Shop.Exit`） | `-4` | `1.0` | 居中；组 `file` 上限 `0`，淡出 `0.25s` |
| 「高级模式」开关开 / 关 | `shop_activate` / `shop_deactivate`（单声道） | `-6` | `1.0` | 居中；组 `advanced` 上限 `0`，淡出 `0.15s` |
| 高级轴添加物品 / 左键拖放落位 | `shop_open`（`UI.Quickbuy.Add / DragDrop`） | `-4` | `1.0` | 居中；组 `quickbuy` 上限 `0`，淡出 `0.12s` |
| 出装页拖出全部类别移出 / 高级轴右键或拖出移出 / 清空物品路线 | `shop_close`（`UI.Quickbuy.Remove / DragMove`） | `-4` | `1.0` | 居中；组 `quickbuy` 上限 `0`，淡出 `0.12s` |
