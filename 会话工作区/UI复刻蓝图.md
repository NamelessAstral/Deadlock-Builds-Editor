# Deadlock (2026) UI 复刻蓝图（Panorama → Web CSS）

> 基于本地 `pak01_dir.vpk` 解包的 901 份 Panorama `.xml` / `.css`（`会话工作区/panorama-dump/`）与本地资产清单整理，用于 1:1 复刻商店、出装编辑器、装备卡片、悬浮详情卡与技能加点。业务状态机与交互不变量详见 [`状态与交接.md`](状态与交接.md)。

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
- **底图黑签贴纸实测中心**（原图 `1825×1618` 缩至 `1131×960` 画布，避开 T4 黑底，按 `y=800..835` 真轮廓测量）：
  - `Weapon`：T1 `(75.0, 165.5)` / T2 `(582, 38)` / T3 `(96.1, 508.5)` / T4 `(776.5, 501.0)`
  - `Spirit`：T1 `(77.5, 167.9)` / T2 `(581.3, 38.6)` / T3 `(94.8, 508.5)` / T4 `(593.7, 498.0)`
  - `Vitality`：T1 `(77.5, 167.3)` / T2 `(581.9, 38.6)` / T3 `(94.2, 508.5)` / T4 `(593.7, 498.0)`

### 2.2 全部物品视图（`showingAllItems`）
- **底图**：`catalog_shop_filter_bg.png`（`background-position: 0 75px`）。
- **顶部 `78px` 筛选栏**（`filter_nav_backer.png`）：
  - **布局与 6 大类按钮**：`.filters-root` 设 `align-items: flex-start; padding: 15px 16px 0 35px`（对齐原版 `margin-left: 20px + padding: 10px 15px`）；6 大类 `46px` 高按钮（`padding: 6px 30px 4px 36px`）采用带 `preserveAspectRatio="none"` 的内联 `top_level_filter_fill.svg`，无缝衔接下方 `top: calc(100% - 4px)` 无边框 `filter_backer_dot_pattern.png` 彩色下拉；`offWhite` 文字（`20px`）默认 `opacity: 0.3`，选中时仅文字亮至 `1`。
  - **`sigil` 徽章与 `#sigilLinear2x`**：sigil 独立居左 `left: 0`（`34×48px`，悬停/展开放大 `1.4` 倍斜转 `-5deg`），套用 SVG `#sigilLinear2x` 曲线还原 Source 2 线性混合 `opacity: 2`（核心 ~83.4% 实色同时保抗锯齿利落边缘）。
  - **下拉多选与右侧搜索**：下拉内中类别统一左侧复选框（全选 `✓` / 半选 `icon_dash.svg`），过滤图标统一 `.filter-ico-mask` 单色渲染，支持左键单选 / 右键或 `Ctrl+左键` 多选；右侧无放大镜纯输入搜索框（`margin-top: 5px` 顶对齐）。
- **底部覆盖层面包屑条**（`position: absolute; bottom: 0; z-index: 28`）：默认开关左「**或**」・右「**且**」（点击 `.and-or-switch` 切换）；条件芯片分层渲染（`.breadcrumb-chip-bg` 单独悬停提亮、左侧 `.breadcrumb-toggle` 可原位取消/恢复 `.toggle-disabled` 对比增减、右侧无圆底内联 SVG `×` 悬停变红 `#dc4a4a` 并 `scale(1.38) rotate(-10deg)`）。
- **三列抬头与 4 个档位行（`.tierRow`）**：抬头 `height: 90px; background: #10130D30; margin-top: -3px` + `padding: 0 5px 0 12px` 补偿右侧 `7px` 滚动条（`1107×90px`，使用 `shop_filtered_tree_header_full.png` 原生标题，不叠中文文字）；4 个档位行同设 `padding: 0 5px 0 12px`，上方均绘 `2px solid #10130D90` 横线并左压无底衬 `#10130D` + `5px #A49376` 描边价格数字；默认不常驻右上角三角等级标（仅悬停及出装/搜索显示）。

### 2.3 出装页签（`showingFavorites` / `Builds`，`shop.html` + `css/builds.css` + `js/builds-view.js`）
- **顶栏 `BuildHeader`（`70px`）与底图**：底图 `catalog_shop_builds_header_bg.png` / `catalog_shop_generic_bg2.png`；`BuildHeader` 不加 `box-shadow` 使其撕裂纸边无缝融入下方背景（编辑态 `.view-builds.editing-builds::before` `inset: 60px 0 0 0` 压在顶栏下方避免露出褐边）；编辑态 `.editing-builds` 主色 `#85B5FF` / `#4D7EC8` / `#365B92` / `#3767AE`；顶栏含收藏星标（`icon_fave_{active,inactive}.svg`）、极简快捷切装下拉（下拉列表保留 `#ID` 与放大标签图标，主行仅出装名）、3 个标签图标展示位及最右侧「编辑出装/退出编辑」切换，编辑态紧邻左侧提供红框「取消编辑」`.b-btn.b-btn-cancel-edit`（`#EE5945` 边框配暗底，悬停亮红底 `#B83228` + `#FF6E5C` 框与浅色字）。
- **三栏浮层布局与检查器视觉规格**（交互行为见 [`状态与交接.md`](状态与交接.md)）：
  - **全视口缩放与双侧浮层**：`.workspace-shell` 占满 `100vh`，居中 `1200×960` 画布按 `Math.min(vw / 1200, vh / 960)` 缩放（无上限）；左可折叠英雄树 `#buildSidebarWrap`（`z-index: 60`，宽 `400px`、整体约 `1.3×` 放大，顶部 `.bs-file-bar` 首行左置 `#audioCtrl` / `#audioMuteBtn` `38×34px` 两态内联 SVG 喇叭开关——无多余提示仅写 `音量`/`已静音`/`音量 N%`，悬停经 `::before` 桥接向右展开 `176px` `#audioVolumeSlider` 并在 `.is-dragging`/`.is-editing` 时锁定显示，双击 `#audioVolumePct` 可原地手输 `0–100%`——旁接内联 SVG GitHub 主页外链按钮 `#githubRepoBtn`（指向 `https://github.com/NamelessAstral/Deadlock-Builds-Editor`）；保存按钮 `#saveBuildsBtn` 无修改灰态禁用 `#222731`、有修改 `#B4A896`；英雄条目底色 `#273142`、放大三角箭头、`34×34` `*_sm.png` 头像；出装条目 `#12161E` / `#1A202C` 斑马纹底色、最左 `#buildId` 编号接放大原色标签）与右可折叠全页签常驻检查器 `#buildInspectorWrap`（`z-index: 60`，宽 `408px`、整体约 `1.3×` 放大）均绝对定位覆盖其上不挤压画布。
  - **检查器样式细节**：出装描述、类别名称（单行起步 `min-height: 36px` 防 `Enter` 换行）、类别描述、物品注释 4 项 `.insp-textarea.auto-grow` 支持自动换行伸展与 `resize: vertical` 手动缩回；文案对齐游戏（`编辑类别` / `名称` / `描述` / `可选`、`编辑物品` / `物品注释`，无返回/取消按钮且副标题不含所属类别与序号）；`编辑物品` 卡片描边随装备系别切换（`.cat-weapon` `#EC9719` / `.cat-spirit` `#CE90FF` / `.cat-vitality` `#7BBA1D`）；「出装信息」右上角合并 `英雄名 · #ID`；加强装备底部左栏（`135–192px` 无「（大招）」后缀下拉）+ 右侧 `94×94` 深底技能图标（`rgba(16, 19, 13, 0.82)`），未指定时保留虚线空框 `.insp-imbue-ico.empty`。
- **类别卡片精确排版与悬浮工具栏**：
  - 出装画布滚动条（`.build-cat-container::-webkit-scrollbar`）采用原版三态配色：光标在商店 `#mainPanel` 内时为 `#85B5FF`（`buildsLightColor`）；光标离开商店时，编辑态为蓝灰 `rgba(126, 152, 188, 0.46)`，预览态为暖灰 `rgba(150, 144, 135, 0.42)`（轨道 `8px`，`rgba(0, 0, 0, 0.44)`）。
  - 非可选类别（`.build-cat`）全透明无底色，边框按 Source 2 线性光等效为浅暗边 `border: 2px solid rgba(0, 0, 0, 0.20)`；可选类别（`.build-cat.optional`）保留 `rgba(54, 91, 146, 0.44)` 底色与更深的 `border-color: rgba(10, 18, 32, 0.44)`。
  - 类别顶栏 `.build-cat-hdr`：最小高 `32px`（随长描述自动增高），背景等效 `offBlack&80` 线性光换算为 `rgba(16, 19, 13, 0.28)`；空名称自动隐藏，有描述时名称限 `max-width: 45%` 单行省略，`.build-cat-desc` 支持 `white-space: pre-wrap` 多行自动换行。
  - 1–12 列精确尺寸与高度缩放：`.build-cat { min-width: 100px; max-width: 100%; }`、渲染 `catEl.style.minHeight` 读取 `cat.height`（默认 `164.25px`）、`.build-cat-mods { padding: 4px; align-content: flex-start; flex: 1 1 auto; }`、`.view-builds .mod-card-outer { width: 75.5px; }`、`compactCategory` 按 `max(100, cols * 82 + 12) × (rows * 120 + 44.25)` 支持 1 件装备整理至 `100×164.25`；`.build-cat-tools`（`[⋮⋮] [倒等腰三角整理] [×]`）以绝对定位覆盖层悬浮右上角，不占顶栏宽度；右下角 `.build-cat-resize`（`nwse-resize`）支持同时等比拖拽调整宽度与高度（`dx / getStageScale()`、`dy / getStageScale()`）。
- **卡片样式、选装遮罩与英雄不可用灰态**：
  - 出装区卡片传入 `{ showTier: true }`（常驻阶位标，主动装圆角 `40px 2px 2px 2px`），带灌注技能图标 / `卖N` 覆盖徽标（无 `注` 角标）。
  - 商店「全部物品 / 单分类」对已在当前出装中的装备在 `.mod-card-inner` 内渲染全卡压暗遮罩 `.mod-in-build-overlay`（`rgba(8, 10, 10, 0.78)` + 居中 `#FFEFD7`「已在出装中」）。
  - 英雄不可用装备（`.hero-disabled`）：默认 `opacity: 0.36; filter: grayscale(1); box-shadow: none;`，悬停/`.rel-self` 变为 `opacity: 1; filter: grayscale(1)` 实心灰态且拦截选入。
- **英雄双套头像视觉占位**（88 张存于 `editor/public/assets/heroes/`）：左侧英雄列表已接入 `*_sm.png`（`34×34` 原样轮廓）；`*_mm.png` 预留待**热门物品页签**上线后置于「XX%的比赛中在前/中/后期购买。」行首（对应 `#HeaderHeroImage` `heroimagestyle="minimap_icon"`）。
- **Panorama 源码参考**：`会话工作区/panorama-dump/panorama/{layout,styles}/citadel_shop_mods_build.{xml,css}`、`citadel_shop_mods_build_category.{xml,css}`、`citadel_hero_builds_shared.css`、`citadel_shop_mod_view.css`。

---

## 3. 2026 装备卡片精确叠层 (`CitadelShopMod`, `76×114px`)

- **外框（`.mod-card-outer`）**：`width: 76px; height: 114px; margin: 3px; border-radius: 2px; box-shadow: 2px 2px 12px rgba(0,0,0,0.47)`，预置 `transform: translateZ(0) scale(1); backface-visibility: hidden;` 稳定合成层，避免悬停 `scale(1.12)` 时触发半像素微跳。
- **主动装备圆拱顶（`.isActiveItem`）**：分类网格与「全部物品」默认视图 `border-radius: 50px 50px 2px 2px`（图标区 `.mod-icon-shadow` 与 `.mod-icon-img` 同步 `border-radius: 50px`）；带右上角档位角标时（出装/搜索/悬停）切换为 `40px 2px 2px 2px`。
- **内卡 `#ModCard`**（用 `card_backer.png` 做整体轮廓 `mask-image`），叠层如下：
  1. **`#CardBacker`**：`card_backer_{weapon|vitality|spirit}_t{1..4}.png`。
  2. **`.modIconContainer`（`76×70px`，无内边距挤压）**：
     - `.mod-icon-shadow`：`box-shadow: 2px 2px 4px rgba(16, 19, 13, 0.58)`（紧实边缘对齐原版 `#ModIconImage` `box-shadow`，主动卡同步 `border-radius: 50px`，避免嵌套 `drop-shadow` 滤镜发散及遮罩微偏）。
     - `#ModIconImage`：`assets/items/{devName}.png`，被动装按序号轮换 `icon_mask01..03.png` 并采用双层合成遮罩（`linear-gradient(rgba(255,255,255,0.5)...) + luminance`，等效 Panorama `opacity-mask: url(...) 0.5` 柔和边缘不吃边）。
     - `.imbue_tag`（「加强」，居中图标底边，`12px` 非斜体 `var(--font-sans)` `800` 粗细——与「主动」同字体，`#E7C8FF`, `3px #10130D` 黑描边 + `0 1px 2px #10130D` 阴影；主动装备上移避让 `.active_tag`）。
  3. **`.paperTexture`**：按 `3n+1..3` 轮换 `shopitem_papertexture01..03.png`，混合模式 **`mix-blend-mode: multiply`**（`opacity: 1`；原版 `.paperWear` 未设宽高实际 `0×0` 不显示，已移除并清理 `shopitem_paperwear01..04.png`）。
  4. **`.mod-name-area`（底高 `44px`）**：`oracle 15px bold`（未知 ID 占位卡保留 `12px`），`line-height: 1.02`，居中；T1–T3 用 `#10130D`（T3 武器加 `0 0 10px #AA8470` 阴影），T4 用 `#E4C5A1 / #C2E7CD / #E3D4F2`。
  5. **`.mod-tier-layer` + `.mod-tier-cap`（`z-index: 6`，独立于 `.mod-card-inner` 遮罩之外，带 `contain: layout paint; isolation: isolate`）**：出装/搜索常驻或任意卡片悬停显示，右上角 **`31×31px`**（对齐 Panorama `ui-scale: 140%`），仅用 `opacity` 显隐以彻底消除悬停触发绘制边界重排导致的微移；`filter: drop-shadow(-4px 1px 5px rgba(0,0,0,0.93))` 写在 `.mod-tier-cap` 上，内含 `tier_corner_cap.svg`（染 Bright 色）+ `tier_numbers_small_0{1..4}.svg`（`#10130D` I–IV，`11.2px` 高）。
  6. **`#Outline`（位于 `.mod-card-outer` 内）**：`2px` 描边（悬停关联组件/升级目标时高亮白/`#99FFD6`）。
  7. **`.active_tag`**：`bottom: 39px` 跨界黑底 `#181818` + `#FFEFD7`（`10px bold`），采用 `left: 0; right: 0; width: max-content; margin: 0 auto` 居中（避免 `translateX(-50%)` 半像素微偏），显示「主动」。
- **网格联动高亮**：悬停强调自身（`.rel-self`）、前置组件（`.rel-component`）、可升级目标（`.rel-upgrade`）三者放大倍率统一为 `1.12×`，并压暗同系（武器/元灵/活力）不同价位无关装备（`.hover-dimmed`, `opacity: 0.22`），该效果**仅在出装页之外的商店页签生效**；出装页不触发任何联动高亮，悬停卡片仅显示自身白框放大（`1.12×`）与详情浮卡。

---

## 4. 装备悬浮详情卡 (`CitadelTooltipModDetails`, `450px`)

- **外框 & 纸边遮罩**：`width: 450px`，背景 `tooltip_backer_{weapon|vitality|spirit}.png` + `mask-image: url(..._mask.png)`（**必须用 `mask-mode: alpha`**，因遮罩图 RGB 为深炭且 `Alpha=255`，误用 `luminance` 会半透明）。
- **顶栏（`.HeaderContainer`, `min-height: 96px; padding: 20px 25px`）**：底图 `catalog_tooltip_header_{weapon|vitality|spirit}.png`；`.ModName`（`36px bold #FFEFD7`）+ `.ModCostContainer`（`icon_soul.svg` `16×22px` + 价格 `#99FFD6`）。
- **正文段（`#SectionsContainer`, `padding: 10px 20px 0`）**：按 `tooltip_sections` 顺序渲染 **Innate / Passive / Active**，每段 `section_attributes` 按 `important_properties` → `elevated_properties` → `properties` 生成（跳过空数值无用继承项，`{s:sign}` 解析为 `+`）：
  - **Innate**：隐藏标题栏，属性背景透明；**Passive / Active**：栏高 `32px`，背景 `#10130D90` / `#10130DAA`，左「被动/主动」，右冷却/充能间隔胶囊。
  - **描述文字**：`18px medium #CDCDCD`，支持 `.highlight`（`#F8F8F8`）、`.diminish`（`15px italic #BFBBB090`）、`.highlight_weapon/_courage`（`#EC9719`）、`.highlight_armor/_fortitude`（`#7BBA1D`）、`.highlight_tech/_spirit`（`#CE90FF`）、`.isNegative`（`#FF6A6A`）。
  - **属性网格**：左重点属性卡（`130px` / 横排 / 2×2，底色 `#00000060`，含 `keystat_*_arrow.png` 角标）+ 右常规属性行（底色 `#00000066`，`18×18px` 图标 + 数值统一 `#FFEFD7`；`elevated` 词条仅加粗并提亮属性名，不用橘黄覆盖数值）。
- **底部组件与合成**：`#ComponentsContainer` 与 `#ComponentOfContainer`（`30×30px` 装备图 + 名称）；支持可选 `{ alignTop: true, avoidRect }` 定位参数，高级模式下顶边与物品卡片齐平，触底上移时自动水平外扩避开三系投入胶囊。
- **出装注释外部卡片（`.tt-build-info` / `BuildInfoContainer`）**：仅在出装视图/高级路线且存在注释 / 加强建议 / 出售优先级 / 高级模式汰换说明（`.tt-build-replace`，暗红底 `#441616` + `#FFD1CB`）时，作为 `.mod-tooltip-card` **外部下方**的兄弟节点渲染于 `#itemTooltipRoot`（无「出装指南信息」标题）；`margin: 5px 10px 0; padding: 8px 12px; border-radius: 6px; background: rgba(54, 91, 146, 0.86); backdrop-filter: blur(4px)`，浅色文字 `#FFEFD7` / `#E2DED6` 配轻微投影，「加强建议：」行内 `24×24px` `.tt-build-imbue-ico` 配深底（`rgba(16, 19, 13, 0.72)`）承托白剪影技能 PNG。

---

## 5. 技能加点抽屉与 560px 技能悬浮卡

### 5.1 底边覆盖抽屉（`#skillDock` + `#skillDockScrollSpacer`）
- **非挤压覆盖结构**：`.workspace-shell` 固定 `100vh`，`#skillDockPanel`（`max-height: 52vh`）自底边向上覆盖商店/出装视图；`ResizeObserver` 同步 `#skillDockScrollSpacer` 高度为 `#skillDockPanel.offsetHeight`，使网页可向下滚动露出被遮挡内容。
- **贴顶抽屉、右对齐首列与三按钮纵列**：移除原顶栏 `.sdp-head`，抽屉上边框直接贴齐表格上缘；首列（`魂魄 / 恩赐等级 / 技能点总数` 与 4 个技能按钮）统一**右对齐**贴齐表格内容，左侧纵列排布等宽按钮（`min-width: 72px`）：「编辑出装/退出编辑」（复用 `toggleEditMode`）、「高级模式」（切换至 §5.3「高级编辑器」自由画布并播开关音效）、「清空」；全站编辑器按钮悬停保持浅色字（改为底色/边框微提亮，不再变蓝字）。
- **字体与表头三行/技能名放大**：数字统一使用游戏数值字体 `--font-numeric-oracle`（`VALVEOracle`），中文与技能名称使用 `--font-oracle`；三行表头数字与标签整体放大（「魂魄 / 恩赐等级 / 技能点总数」数字 `16px`、行标题 `15px`、「解锁1/2/3 / 大招」`13.5px` 紫色 `#E7C8FF`，技能名 `15.5px`），`36` 个等级列锁定 `44px` 宽且收紧首列间距（`gap: 8px`），增高表格行而不撑宽列宽；「恩赐等级」「技能点总数」标题与数字提亮至 `#FFEFD7`（与技能名一致）；「魂魄」标签左侧单置 1 枚 `assets/properties/icon_soul.svg`（`.ao-soul-ico-wrap` 加 `drop-shadow` 包裹 `#99FFD6` mask 的 `.ao-soul-ico` `12×20px`），标签与数值采用 `#99FFD6` + `#10130D` 黑描边（数值 `16px`、`3px #10130D` 描边，`paint-order: stroke fill`）。
- **技能按钮悬停分状态变色**：技能按钮 `.ao2 .skill-btn` 未解锁悬停呈解锁紫（`#CE90FF` + 紫框暗紫底），已解锁悬停呈魂魄绿（`#99FFD6` + 绿框暗绿底）。
- **0–35 级时间轴格子与菱形图标**：所有等级列固定 `width: 44px; min-width: 44px; max-width: 44px; padding: 4px 1px;`（`tbody td:not(.rowh)` 设 `line-height: 0`），格内 `.pk-cell` 固定 `38×36px`，使用原版带闪电菱形 `assets/ability-ui/upgrade/hero_ability_pip_psd.png`（解锁 `#CE90FF` `22×22px`；升级 `#FFEFD7` `16×16px` + `15px` `VALVEOracle` `1/2/5`）。
- **左侧 `.sk-frame` 三层叠层与狼人副图标**：首列 `width: 1px; white-space: nowrap;`，`.skill-btn { width: auto; }` 贴合文字收缩；`36×36px` `.sk-frame` 显式三层叠层：
  1. `.sk-frame-bg`（`z-index: 0`，未学 `#9A989E` / 已学 `#E8E4EA` / 悬停 `#FFEFD7` 的 `ability_frame_{passive_}0..3.svg`）
  2. `.sk-frame-border`（`z-index: 1`，`ability_static_frame_border.svg`）
  3. `.sk-ico`（`z-index: 2`，`#10130D` 单色 mask 剪影置顶）
  - **希尔芙（Silver）1/2/3 技能（`.sk-frame.has-sub`）**：主图缩至 `17×17px` 并偏移 `(-4px, -4px)`，右下角嵌 `18×18px` `.sk-sub`（`ability_sub_frame.png` + `#BFBC9F` + `#10130D` 切口及 `12×12px` 狼人图标），悬停主图/副图标独立切换 560px 详情卡。

### 5.2 技能悬浮详情卡（`560px` `CitadelTooltipAbilityDetails`, `ability-tooltip.js` + `tooltip.css`）
- **定位与尺寸约束**：优先置于 `#skillDockPanel` 上方且预留窗口顶部安全边距（`bottom = vh - dockRect.top + 10px`，`maxHeight = dockRect.top - 16px`）；当高级编辑器拉高导致 `dockTop < 320px` 时，自动改为视口内锚点侧上方定位（`maxHeight = vh - 24px`）防止压扁；`.ab-desc svg, .ab-up-desc svg` 限 `15×15px` 约束 API 原生 `128×128` 内联 SVG；底部操作提示简写为「左键加点 · 右键退点」。
- **视觉与数据渲染**：底图 `assets/ability-ui/tooltip/ability_tooltip_bg.png`，数据源自 `/api/skill-details`（179 条，0 外部 URL）；右侧状态徽章仅保留「已解锁 / 未解锁」；顶栏 `36px` 名称 + 距离/半径/持续/引导与动态充能/冷却胶囊；`applyUpgradesToStat` 支持 5 类引擎升级算子（隐藏 `x0` 零缩放，充能 `> 1` 时显示充能数与充能冷却），受升级影响的数值与系数加 `.is-upgraded`（`#A8FFC9` + 发光）。
- **底部 T1/T2/T3 三栏升级框原版三态逻辑**：使用 VPK 独占 `ap_rect_{default,available,cant_afford}.png` + `ap_icon.svg` + `ability_upgrade_check.png`：
  - **未解锁 / 非下一级**：暗边框 + `#10130D` 黑底顶栏（`ap_icon.svg` + `1/2/5`）+ `ap_rect_default.png` 暗底 + 柔和浅色字；
  - **下一级（`.next-upgrade`，仅在技能已解锁后的最低未升档位生效）**：`#69E799` 绿边框 + 黑底顶栏（眼睛图标 + 点数）+ `ap_rect_available.png` 绿底 + `#FFEFD7` 浅色字（绝不变黑）；
  - **已升级（`.has-upgrade`）**：边框与描述框恢复原样（暗边框 + `ap_rect_default.png` 暗底 + `#FFEFD7` 浅色字），顶栏背景变绿（`#2B7047`），隐藏眼睛与所需点数并替换为 `#69E799` mask 渲染的 `ability_upgrade_check.png`（绿色圆角菱形中间镂空对勾）。

### 5.3 高级模式（高级编辑器，`advanced.css` + `advanced-view.js`）
- **页签、可变高度画布与三栏居中顶栏**：开启后页签文字切换为「高级编辑器」，顶边设 `8px` `.adv-dock-resizer`（`ns-resize`）支持 `320px ~ 86vh`（默认 `536px`）拖拽拉高；`.adv-toolbar` 采用三列 Grid（`minmax(max-content, 1fr) auto minmax(0, 1fr)`，`<=1120px` 折行）：左组放「编辑出装 / 高级模式 / 复位 / 清理暂存物品 / 清空物品 / 清空加点」，正中组放激活分支 `X/12` 徽标、`1x · 0.8k` → `4x · 6.4k` 步长循环、`恩赐等级` ⇄ `技能点总数`、`单价刻度 / 恩赐刻度 / 轴上技能` 过滤器及 `.adv-scale-ctrl` 独立元素缩放条（悬停展开 `50%–160%` 滑条，双击缩放数字可原地输入数值，单击图标重置 `100%`）。
- **双独立缩放与大气布局（高可读 & 淡蓝斑马纹）**：全画布禁用 `.adv-world` 整体 `scale()`；滚轮仅以指针魂魄为锚点缩放横轴比例尺（`0.12x ~ 3.2x`），元素大小由滑条 `--adv-ui-scale` 独立控制（同步重算轨道间距与防重叠错层）。默认字号/图标看齐并高于基础技能表：魂魄/恩赐数字 `16px`、轴上技能图标 `36×36px`、贴左浮动技能区紧邻魂魄轴（`BASE_SKILL_AREA_OFFSET = 48`、`BASE_SKILL_ROW_H = 58`），下段技能按钮采用 `flex-direction: row-reverse` 靠右贴轴缩窄并按技能名自适应展宽（`44×44px` 图标框、`16px` 名称），`42×38px` 技能加点格；SVG 最底层绘制无边框双色淡蓝横向斑马纹（`.adv-skill-zebra.even/odd` 与左侧浮动列渐变无缝衔接）。
- **主轴横穿卡片、4.8k 双星、上拱汰换线与直选模式**：抬高主轴间隙（`BASE_AXIS_TO_LANE0_GAP = 66`），轨线沿卡片中部 `railY = laneY - 60 * uiScale` 横穿，`.adv-branch-chip.is-root` 右对齐紧贴 `originX` 左侧空白区以避开双排魂魄数字与首张卡片；子分支以贝塞尔曲线引出配单击重命名胶囊。卡片上方 `.adv-star-row`（`bottom: calc(100% + 6px)`）支持 `4.8k` 实心星与失效斜杠星；买方左上角（`top: -10px; left: -10px`）常驻 `28×28px` 纯图标 `.adv-sold-chip` 配 `45deg` 左上到右下红斜杠（无「汰」字，被售卡不做静态标记），点击角 `⇄` 或该图标即在视口底部弹出 `.adv-sell-pick-banner`（「左键选择要出售的装备」）直接在轴上左键点选持有装备；卡片底沿仅保留升级差价标签；悬停触发独立 `z-index: 28` 胶囊 `.adv-crosshair-pill`（统一悬于 `bottomY - 148 * uiScale` 露出分叉/汰换角按钮且不被五角星上挤，三系按 **武 / 灵 / 活** 排序）、同系合成弧线、**上拱**汰换虚弧线及源卡 `.on-adv-axis` / `.adv-pulse`（绝不压暗无关物品），点击分支自动清悬停收详情卡；编辑态左键拖放支持同轴重排与跨轴移动，`.adv-skill-cell` 悬停弹出对应时刻快照 `560px` 技能详情卡。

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
5. **VPK 独占素材**：已收编 11 张 API 未收录的 UI 素材至 `editor/public/assets/`（清单 `游戏信息抓取/data/vpk-exclusive-assets.json`，脚本 `解包独占素材.mjs`；原 `backer_star_test.png` 已移除）。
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
| 技能解锁（`Train`）/ 升级（`Upgrade`） | `ui_hud_upgrade_ability_01..04` | `-4`（按实听上调与升级齐平） | 解锁 `1.0` / 升级 `1.5` | 居中；组 `ability` 上限 `2`，淡出 `0.15s` |
| 手动加载 / 重新加载存档 | `ui_shop_open_01..06`（`UI.Shop.Enter`） | `-3` | `1.0` | 居中；组 `file` 上限 `0`，淡出 `0.25s` |
| 保存存档成功 | `ui_shop_close_01..06`（`UI.Shop.Exit`） | `-4` | `1.0` | 居中；组 `file` 上限 `0`，淡出 `0.25s` |
| 「高级模式」开关开 / 关 | `shop_activate` / `shop_deactivate`（单声道） | `-6` | `1.0` | 居中；组 `advanced` 上限 `0`，淡出 `0.15s` |
| 高级轴添加物品 / 左键拖放落位 | `shop_open`（`UI.Quickbuy.Add / DragDrop`） | `-4` | `1.0` | 居中；组 `quickbuy` 上限 `0`，淡出 `0.12s` |
| 高级轴移除物品 / 清空物品路线 | `shop_close`（`UI.Quickbuy.Remove / DragMove`） | `-4` | `1.0` | 居中；组 `quickbuy` 上限 `0`，淡出 `0.12s` |
