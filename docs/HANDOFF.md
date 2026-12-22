# 状态与交接（接手必读）

最后更新：2026-12-22。项目面向玩家主页见 [`../README.md`](../README.md)，贡献者指南与全局约定见 [`../CONTRIBUTING.md`](../CONTRIBUTING.md)，版本数据更新见 [`UPDATING-DATA.md`](UPDATING-DATA.md)，视觉色值/字体/坐标/音效参数详见 [`UI-BLUEPRINT.md`](UI-BLUEPRINT.md)，后端与 KV3/protobuf 细节见 [`../editor/README.md`](../editor/README.md)。

## 当前基线与最近变更

- **既有基线（2026-12-17..21）**：全链路读写验证通过；`shop.html` 全视口整合页（双侧折叠浮层、0–35 级技能加点、450px 装备卡与 560px 技能卡、66 个离线 `.mp3` 音效）与高级模式（`ui.advanced` 20 项持久化、默认「技能点余量」、`4x` 默认、0 魂魄起点、11 项缩放合成器、`Alt+滚轮` 比例尺、宽丝带正序覆盖、内角维持默认描边）已上线。
- **本轮变更（2026-12-22，分支 `dev/agy` 待提交）**：
  - **启动默认态、重载留态与操作栏**：首次启动/切换文件默认不选中出装（`selKey = null`、出装页留空）且底边抽屉默认收起（已移除 `ui.skillDockOpen`，仅保留 `dockHeightPx` 等 20 项 `ui.advanced`）；手动点「重新加载」若新存档仍含同 `heroId + buildId` 出装则自动重开并保留抽屉/高级编辑器展开态；「备份目录」移至操作栏最左；GitHub 右侧 `?` 弹窗定名「使用说明」（仅列编辑器特有鼠标操作）；全站「退出编辑」改名「完成编辑」，并在基础表与高级编辑器编辑态右侧补红框「取消编辑」。
  - **类别框体与描述**：`.build-cat-desc` 改按框体宽高与装备占高动态算 `--desc-lines`（`line-height: 18px`）末位省略，输入框禁止输入/粘贴回车换行。
  - **物品详情修复与英雄累积量联动**：修复 `bonus move speed` / `HealthThreshold` 本地化与 8 件被动冷却装备（秘术射击/能量迸发/健步疾射等）段类型；为 6 件 `BuildUpPerShot`（`EBuildUpRate`）装备实现随当前英雄主武器 `shots_per_second` 动态换算（`heroBuildupRates` 覆盖 44/44 可选英雄，6 实测英雄精确命中）。
  - **高级模式 `ABE2` 自动分片与回收**：单行紧凑二进制 `<<ABE2:...>>`（局部 `ability_id` 字典 + LEB128 Varint + Base64URL），单类安全上限 `980` UTF-8 字节（避开游戏 1024B 截断；超 `1000B` 弹告警）；超出时自动分片至 `Advance Build Editor Cache 2/3/...`（`<<ABE2#i/N:...>>`，读取与顺序无关），主类别被超长备注占满时自动溢出；缩小或清空时剥离标记并自动回收无装备无备注的空分片。
  - **音效缓存清理**：已将 `.local/sound-cache/` 中 66 个已实装 `.mp3` 与空目录移入回收站，仅余 12 个未实装文件待用户手动处理。
  - **技能加点去重、留点与同级合并**：`computeSkillPlacements` 对历史双套拼接存档按 `(aid, tier)` 首次出现去重（只读不动原字节、编辑时写回干净序列）；升级落位引入留点下界 `max(unlockLevel[aid], lastUpgradeLevel)`；`groupSkillPlacements` 将同技能同级「解锁 + 升级」合并为解锁紫 `#CE90FF` 菱形 + 合计点数（`.unlock-up`，不撑宽列）；轴上技能纯解锁去除「解」字标（仅紫框），合并格保留紫框 + 右下角 `T1/T2/T3`。
  - **技能详述卡、基础表悬停快照与全站防抖**：基础表 `.pk-cell` 悬停展示当时快照态详述卡；高级模式技能详述卡统一改置魂魄轴上方；详述卡底部左/右键条迁入 `?` 帮助弹窗；隔离 `.adv-skills-sticky`、`.adv-skill-cell`/`.adv-axis-skill`、`.mod-card-outer`/`.mod-card-inner`/`.mod-tier-cap` 合成层并取整轴/格坐标，`.adv-scale-slider` 改为纯 CSS 滑条，消除全站悬停抖动；移除根目录 2 个早期 `.kv3` 参考样本至回收站。
  - **物品与技能点实时预览拖放重排**：高级编辑器物品拖放按世界坐标 `wx` 插入两卡间，原位 DOM 实时重排并动态延展/回收受影响分支丝带（冻结子分支与无关分支至松手），拖出全部分支松手移除并播 `playQuickbuyRemove()`（受占用拦截）；出装页物品拖放改为原位 DOM 实时插位预览（`moveMod` `{ exactIndex: true }`），拖出全部类别移除并播 `playQuickbuyRemove()`；基础表与高级模式共用 `build-store.js` 技能点拖拽纯引擎（`reorderSkillUnlock` / `reorderSkillUpgrade` / `transferSkillNodeToRow` / `swapSkillRows` / `applySkillOrder`），支持起手 `>8px` 方向锁定、横拖（双模、`Shift` 拆最高阶、`useless_delay` 静默不生效）、纵拖（同阶互换自动拉前置、半成品守恒转移/退最高阶找零方案 α、自动补解锁）、左侧技能按钮上下拖整行互换（涉大招仅换升级并放行 7 级留点）。
  - **界面配色、限位、联动浮起与 11 项缩放**：主操作按钮改为方案 A 暖羊皮纸 `#B8AC99`（深墨字）、激活态深靛灰 `#273952`（暖白字）；高级顶栏 `.adv-chip-btn` 关闭态为减淡暖白不偏蓝；高级悬停拆分为交点魂魄胶囊（`document.body` `fixed z:235` 高于技能详述卡 `230`）与仅物品悬停的三系投入胶囊（`citadel_build_tag_{weapon,spirit,vitality}.svg`，无总魂魄）；空白区平移新增斑马纹左/右/下三边限位（`worldH = zebraBottom`、`worldW >= vpW`、`ResizeObserver` 重夹取）；悬停关联装备（`.rel-comp`/`.rel-up`/`.rel-sell`）同步浮起放大（`z-index: 20`），上下位前置/高阶描边统一绿色 `#99FFD6`（汰换保持红色 `#EE5945`）；元素缩放扩为 11 项（新增汰换角标/汰换分叉按钮/三系投资/4.8k 标记/价格增量/物品卡与技能点对应魂魄，并略微放大默认值）；基础表 `.ao2` 改为 `width: max-content; margin: 0 auto;` 居中收紧，`取消编辑` 浮动绝对定位不推表格。

## 当前模块分工

| 职责模块 | 核心文件 | 职责定位（细则见对应 SSOT 文档） |
|---|---|---|
| 数据生产与离线同步 | `scripts/生成{商店,技能}数据.mjs`、`抓*.mjs`、`extract-vpk-assets.mjs`、`sync-to-editor.mjs` | 生产 156 装备、179 技能（含狼人变体/漏译兜底/0 外部 URL）、88 双套头像、11 VPK 独占素材与 66 音效并同步至 `editor/` |
| 服务端与接口 | `editor/server.mjs` | `/` 与 `/shop.html` 整合页；`/api/{state,shop-data,skill-details,ui}`（`ui.advanced` 20 项校验持久化与 `--config`，不含抽屉展开态）、`/game-fonts/*`、音频 MIME 与原子保存 |
| 状态与编解码规则 | `editor/public/js/build-store.js` | 存档模型、启动默认 `selKey = null`、快照回退、跨类查重、7 个官方类别双向映射、0–35 级加点/退点、技能点拖拽换序纯引擎及 `persistUi`（含 `sendBeacon`） |
| 三栏出装与底边加点 UI | `editor/public/shop.html`、`js/builds-view.js`、`css/builds.css` | 左右可折叠浮层、出装画布、帮助弹窗、类别描述动态省略、默认收起 `#skillDock` 与高级配置防抖同步 |
| 高级模式（高级编辑器） | `editor/public/js/{advanced-model,advanced-view}.js`、`css/advanced.css` | `0→76.8k` 魂魄轴、斑马纹限位、宽丝带分支图、前置/汰换/`4.8k` 双星/余量点推演、拖放重排、11 项缩放合成器与 `ABE2` 分片编解码 |
| 商店目录、详情卡与音效 | `editor/public/js/{shop-app,shop-audio,shop-filters,item-card,item-tooltip,ability-tooltip}.js`、`css/{shop,tooltip}.css` | 6 大类过滤、四象限、`ResizeObserver` 缩放、7 层卡片、450px（含 `BuildUpPerShot` 英雄联动）/560px 详情卡与 Web Audio 商店音效 |

## 当前待办（按优先级）

1. **配装编辑器收尾与热门物品头像接入**：
   - 浏览器实测左侧栏折叠、类别拖拽/缩放与网格对齐、3 槽标签选择器、选中联动与保存体验；
   - 预留的 `*_mm.png` 小地图头像待后续**热门物品标签页**上线后，放在 **「XX%的比赛中在前/中/后期购买。」** 行首。
2. **底边技能加点、高级模式与 560px 技能详情卡**：
   - 浏览器端实测验证本轮高级模式全量配置持久化、分项缩放、宽丝带覆盖、物品/技能点横纵拖与整行互换、`useless_delay` 静默边界、重载留态及交点魂魄胶囊显示；
   - 高级模式预留对局时间轴扩展槽位（后续按需叠入兵线/裂隙/野怪/箱子时间轴与经济曲线）；
   - 逐批抽检各英雄 560px 技能详情卡 T1–T3 演算与排版边角 case。
3. **可选清理与真实游戏写回回归**：
   - `.local/sound-cache/` 仅余 12 个未实装 `.mp3`（及清单），待用户手动处理；
   - 关游戏后完成一轮完整读写回归（收藏、复制并发送到其他英雄、新建配装、标签、强化技能与游戏回写）。

## 不可破坏的关键不变量（精修必守）

### 1. 存档与数据安全
- **`SavedLastUsed` 分区**：前端树隐藏且禁止修改，`model.entries` 必须原样保留以在 `POST /api/save` 写回。
- **解锁槽 `0` 陷阱**：`UNLOCK_SLOTS = [0, 2, 4]` 的 `0` 为合法索引，判定必须用 `slot === undefined`（绝不用 `slot || ...`）；高级轴 `PROG_SOULS_NUM[0] = 0` 同样不得用真假值跳过。
- **`imbue_target_ability_id`**：未设置强化目标时必须 `delete` 该字段，绝不写入 `0`。
- **`editor/lib/*.json` 禁止手改**：改 `scripts/` 脚本后重跑 `sync-to-editor.mjs`。
- **官方类别 token 双向规则**：仅 `EarlyGame/MidGame/LateGame/Early/Mid/Late/Lane` 7 项与简体中文全等双向映射；严禁子串匹配、`trim` 或在未编辑条目上自动改写原值。

### 2. 预览态、商店卡片与编辑交互
- **默认预览态、撤回/重做、取消编辑与保存退出**：首次启动/切换文件默认 `selKey = null`（不选中任何配装）且抽屉收起；手动点「重新加载」（`reloadFrom(..., { preserveCurrent: true })`）若新存档仍含同 `heroId + buildId` 出装则自动恢复选中与抽屉/高级编辑器展开态；初始化、`selectEntry`、`loadFile`、`deleteBuild` 及 `saveAll()` 成功后均退出编辑态；`Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z` 仅在编辑态生效（按配装独立快照栈，完成编辑后保留记录并在预览态按快捷键时提示先进入编辑模式，输入框内保留浏览器原生文本撤回），`cancelEditMode()` 退回本次当前配装改动并抛弃本次编辑会话的撤回/重做记录。非编辑态拦截画布、检查器与 `#skillDock` 改动（悬停查详情可用）。
- **选装与检查器联动**：`getActivePickState()` 在 `S.editMode` 下对 `category` 与 `mod` 均激活加装/移除（不自动切页签）；商店加装后 `focusMod(pm.ci, res.mi)`，删掉选中装回退 `focusCategory(ci)`；点击他类已占装备直接释放（不顺手加入当前类）；右侧检查器全页签常驻，仅出装画布选中时自动展开。
- **卡片标记、描述与详情规范**：商店/出装卡片左上角不加「轴」标记；类别描述禁止输入/粘贴回车换行，由 `applyCategoryBoxMetrics` 按框体宽高与装备占高动态计算 `--desc-lines` 并在末位省略；详情顶栏价格右侧不含阶位提示框（`.tt-tier-badge`）；描述内联图标染色与紧排及 `+X 元灵力量` 紫五角星由 `build-shop-data.mjs` + `tooltip.css` 保障；6 件 `BuildUpPerShot`（`buildupScale: true`）装备通过 `buildsApi.getCurrentHeroId()` 查 `heroBuildupRates` 动态换算并纳入详情卡缓存键（未选中出装时附加 `（随英雄变化）`）；商店/出装右键加减物品轴须保护 `#allTiersScroll`、`#buildCatContainer`、`#inspectorBody` 的 `scrollTop` 不回顶；卡片 `.mod-card-outer`（`will-change: transform`）、`.mod-card-inner`（`contain: layout paint; translateZ(0)`）与 `.mod-tier-layer`/`.mod-tier-cap`（`will-change: opacity`）须保持独立合成层以防商店图与出装名悬停抖动。
- **悬停与拖拽**：`.hover-dimmed` 仅在非 `builds` 页签生效（缩放统一 `1.12×`）；`moveCategory` 传 `{ beforeTarget: true }`，`moveMod` 传 `{ exactIndex: true }` 配合出装页原位实时 DOM 预览，拖出所有 `.build-cat` 松手移出并播 `playQuickbuyRemove()`（`Esc` 取消）；「复制并发送到其他英雄」置空 `ability_order` 与删除所有 `imbue_target_ability_id`；`parseVdataMeta` 无本地 `abilities.vdata` 时保留旧 `disabledOnHeroes`（7）/ `requiresChargedAbility`（3）。

### 3. 底边技能加点与 560px 技能详情卡
- **贴顶无顶栏与不挤压画布**：`.workspace-shell` 固定 `100vh`，`#skillDockScrollSpacer` 经 `ResizeObserver` 同步高度；`.ao2` 须保持 `width: max-content; margin: 0 auto;`（首列 `min-width: 196px`，浮动 `.ao-rowh-cancel-float` 绝对定位零列宽影响），避免宽屏多余空间塞进首列或编辑态推动 36 个固定 `44px` 等级列；技能按钮按未解锁 `#CE90FF` / 已解锁 `#99FFD6` 分态悬停。
- **右键退回与空加点**：`removeSkillTier` 按 `T3 → T2 → T1 → 解锁` 撤回，全撤回后重置 `ability_order = {}`。
- **去重、留点与同级合并**：`computeSkillPlacements` 按 `(aid, tier)` 首次出现去重（最多 3 普通解锁 + 1 大招解锁）；升级下界为 `max(unlockLevel[aid], lastUpgradeLevel)`（**绝不用**最后解锁等级，以免先排 4 解锁后排升级的出装被整体推到 7 级后）；`placementsToSkillOrder` 同级内固定按 `解锁 → T1 → T2 → T3` 稳定排序；同技能同级多操作经 `groupSkillPlacements` 合并渲染（`.unlock-up` 解锁紫 + 合计点数，不撑宽 `44px` 列）。
- **技能点双向拖拽与整行互换（基础表与高级模式共用）**：统一经 `build-store.js` 纯引擎（`reorderSkillUnlock` / `reorderSkillUpgrade` / `transferSkillNodeToRow` / `swapSkillRows` / `applySkillOrder`）计算写回；轨道格起手位移 `>8px` 锁轴（`|dy| > |dx| * 1.15` 锁纵拖，否则锁横拖；轴上技能仅横拖）；**横拖**时普通 `unlock-up` 按目标双模（`0/2/4` 解锁列/解锁格换解锁槽、其余拆升级）、大招解锁固定 7 级、动态 `Shift` 强拆且仅拆最高阶、`useless_delay`（`lv === prevUpgradeLevel && unlockLv < lv`）一律**静默回退不弹提示**、拖出技能区不退点；**纵拖**支持纯解锁换位、目标已有同阶对称互换+自动拉前置、半成品最高阶守恒转移与中间阶退最高阶找零（方案 α），缺解锁自动补解锁，无效静默回退；**左侧技能按钮上下拖**做整行互换（普通全换；涉大招锁解锁仅换升级且放行 7 级留点），并以 `justFinishedNodeDrag` / `justFinishedBasicSkillDrag` 屏蔽松手误加点，`Esc` 取消。
- **详情卡与变体**：基础表技能按钮与 `.pk-cell` 解锁/升级格悬停均在加点表上方显示 560px 详情卡（`.pk-cell` 按 `getSkillStateAtLevel` 显示当时快照态并居中对齐锚点，无底部左/右键操作条，提示统一收归 `?` 帮助弹窗）；`.ab-desc svg, .ab-up-desc svg` 限 `15×15px`；`.sk-frame` 保持 `bg(z0) → border(z1) → ico(z2)`，希尔芙 1/2/3 以 `hoveredSkillState` 区分主/副图标；`applyUpgradesToStat` 覆盖 5 类算子并隐藏 `x0`；底部 3 栏升级框区分未解锁/普通、`next-upgrade` 与 `has-upgrade`；`.ao2 th.rowh, .ao2 td.rowh` 与 `.pk-cell[data-skill-node-aid]` 须保留 `will-change: transform`（后者配 `translateZ(0)`）防悬停抖动。

### 4. 高级模式（高级编辑器）不变量
- **滚轮、11 项缩放、平移限位与复位**：全画布禁用 `.adv-world` 整体 `scale()`；鼠标滚轮默认缩放整体元素大小（`--adv-ui-scale ∈ [0.5, 1.6]`），`Alt + 滚轮` 以指针处魂魄为锚点缩放横轴比例尺（`axisZoom ∈ [0.12, 3.2]`）；音量合成器式 11 项滑条独立控制整体及 10 个子项（魂魄、技能/等级、技能图标、物品、汰换角标、汰换分叉按钮、三系投资、4.8k 标记、价格增量、物品卡与技能点对应魂魄，均 `50%–200%`）；4 个挂在 `.adv-node` 内的子项 CSS 变量须除以 `itemScale` 以独立于物品缩放（`.adv-origin-fork-btn` 仅跟 `--adv-ui-scale`）；`.adv-scale-pop`（宽 `348px`，内部 `.adv-scale-pop-list` 纵向滚动）禁用 `transform` 缩放过渡且 `.adv-scale-slider` 采用纯 CSS 自定义滑条（防滑块圆点抖动）；「复位」仅重置 `axisZoom` 与居中视口，不改元素大小；点击元素缩放主按钮**不**重置所有元素大小（仅点击单项标签复位单项、双击百分比输入数值）；`worldH = zebraBottom` 且 `worldW >= vpW`，`clampCameraPan` 将斑马纹左/右/下边缘限制在视口内（`panX ∈ [minPanX, 0]`、`panY >= Math.ceil(vpH - zebraBottom)`，拖拽触边重锚起点防反向死区，配 `ResizeObserver` 重夹取）。
- **合成层隔离与技能详述卡定位**：`.adv-skills-sticky` 必须独立挂载为 `.adv-viewport` 直接子元素（与 `.adv-world` 同级，配 `will-change: transform`、`backface-visibility: hidden`、`translate3d` 取整像素定位并同步 `--adv-ui-scale`），以免 `.adv-world` 内物品卡/技能点/丝带的 GPU 合成动画导致左侧技能名抖动；`.adv-skill-cell` 与 `.adv-axis-skill` 须保留 `translate3d(-50%,-50%,0)`、`will-change: transform`、`backface-visibility: hidden` 及 `axisY`/`rowY`/`x` 像素取整（切勿给宽画布 `.adv-skill-cells-layer` 加 `will-change`），防 `1/2/5` 数字悬停抖动；高级模式所有技能详述卡统一置于魂魄轴上方（`ceilingY = axisScreenY - Math.max(16, Math.round(18 * uiScale * hoverSoulScale))`，轴拖出视口顶时贴 `vpRect.top - 8`，允许覆盖物品卡片与魂魄数字，绝不置于左右两侧或遮挡魂魄轴、交点魂魄胶囊、轴下技能点余量数字）。
- **配置持久化与相机保护**：底边抽屉启动默认收起且不持久化展开态（已移除 `ui.skillDockOpen`）；仅 `ui.advanced`（20 项字段，含 `dockHeightPx`）经 `/api/ui` 写入 `config.json`（连续调整 250ms 防抖，`pagehide`/`beforeunload`/切文件前通过 `sendBeacon` 刷新）；首次打开与切换配装调 `centerCamera()`，绝不覆写持久化的 `axisZoom`；临时探活必传 `--config <临时路径>` 严禁污染本机 `config.json`。
- **轴坐标、刻度与顶栏默认态**：高级轴 `PROG_SOULS_NUM[0] = 0`（首个恩赐与技能解锁点在 `0` 魂魄；基础技能表 `PROG_SOULS[0]` 仍为 `'600'` 不变）；单价/恩赐重合刻度自动去重，关闭「恩赐刻度」不隐藏轴底数字；默认 `技能点余量`（循环 `技能点余量 → 技能点总数 → 恩赐等级`）、`4x · 6.4k`（`4→3→2→1` 循环，不改缩放与平移）、`单价刻度` 关、`恩赐刻度` 开、`轴上技能` 关、`价格增量` 开。
- **宽丝带图层与双胶囊**：`40px` 宽丝带采用中心线二次贝塞尔描边 + 独立箭头多边形（内角维持描边默认态，勿改回闭合内圆角路径），**按分支正序绘制**使后开/上层分支覆盖主轴与已有分支，`0` 魂魄起点分叉左边框与主轴齐平；卡片与丝带阴影统一右上→左下；分支悬停仅经 `.adv-hover-ribbon-layer` 高亮各祖先分叉点前路段；`.adv-lane-ribbon` 须保留 `.adv-lane-line` 类，`.adv-lane-hit` 须自带 `data-branch-id`；交点魂魄胶囊 `fixedSoulPill`（`.adv-crosshair-pill.is-soul`）须挂于 `document.body`（`fixed z:235` 高于技能详述卡 `230`，经 `syncFixedSoulPillPosition` 同步 `--adv-hover-soul-scale` 并视口裁剪，收起抽屉/重绘/清理时调 `hideCrosshair()`），三系投入胶囊仅物品悬停显示且不含总魂魄（图标用 `citadel_build_tag_{weapon,spirit,vitality}.svg`）。
- **权限、Cache 分片与经济规则**：一切路线改动受 `editMode` 保护；工具栏 `[data-dock-act]` / `[data-adv-act]` 点击须 `ev.stopPropagation()`，无效/空配装仍保留可退出的「高级模式」按钮；左/右键加退技能点须调 `onPlanCommitted`；配置以单行无换行 `<<ABE2:...>>` 存于 `Advance Build Editor Cache`（`optional: true`，仅支持 `ABE2`），单类安全上限 `980` UTF-8 字节（超 `1000B` 前端弹告警），超出自动分片至 `Advance Build Editor Cache 2/3/...`（`<<ABE2#i/N:...>>`，读取与顺序无关），缩小或清空时自动回收无装备无备注的空分片；「清理暂存物品」与 `cat-del` 须经 `isCacheCategory` / `findAllCacheCategoryIndices` 覆盖全部分片，`removeAidFromBuildSync` 后须按类别对象引用重定位下标防止偏移；自动补前置、防同路径重复、占用拦截 `此物品已被「XXX」占用`；节点单调不掉头封顶 `76.8k`，`sellManual` 区分自动/手动汰换，轴上直选绑定（无下拉框，被售卡不做静态标记），`4.8k` 支持失效斜杠星与达标实心星并列；悬停绝不压暗无关物品，关联卡（`.rel-comp`/`.rel-up`/`.rel-sell`）同步浮起放大（`z-index: 20`），上下位前置/高阶描边统一绿色 `#99FFD6`（汰换保持红色 `#EE5945`），点击分叉/分支须调 `clearNodeHover(); applyBranchHover(null);`。
- **高级轴物品实时拖拽预览**：按世界坐标 `wx` 插入两卡间；`applyItemDragPreview` + `applyRibbonGeometryToDom` 原位重排受影响卡片与分支丝带（冻结子分支与无关分支至松手，松手再全量 `render` 同步子分支/双星/弧线）；拖出全部分支经 `findOccupyingUpgradeForNode` 校验后移除并播 `playQuickbuyRemove()`；`Esc` 取消；拖拽期间屏蔽 `viewport` `mouseover`。

### 5. 商店与加点音效不变量（参数见 [`UI-BLUEPRINT.md`](UI-BLUEPRINT.md) §8）
- 66 个离线 `.mp3` 全数存于 `editor/public/assets/sounds/`（64 `JointStereo` + 2 `Mono`），永久排除旧版 `ui_shop_purchase_item_01..04`。
- 悬停带 `StereoPannerNode ±0.85`；左侧 6 页签切页播分类音+翻书双轨；商店内买装/替换/释放播购买音（T4 叠双轨）；出装右键删装与技能退点**静音**；出装拖出全部类别移出与高级轴增删/拖放播 `shop_open` / `shop_close`；技能加点与拖拽换序播 `playAbilityTrain` / `playAbilityUpgrade`；手动载入/保存播 `UI.Shop.Enter` / `Exit`；高级模式开关播 `shop_activate` / `shop_deactivate`。

### 6. 关键资产与编码红线
- `tooltip_backer_*_mask.png` 必用 `mask-mode: alpha`；`mask-image` 会裁剪 `filter: drop-shadow`，阴影须套无 mask 外层；`build-skill-details.mjs` 维护漏译兜底表；`fetch-hero-avatars.mjs` 硬拒 `_psd` 与 `.webp`。

## 验证清单

```powershell
cd Deadlock-Builds-Editor\editor
node test\smoke.mjs                                                    # 必须 6/6
node test\advanced-model.test.mjs                                      # 必须 32/32
node server.mjs --file test\binary.kv3 --port 4199 --config <临时路径>  # 临时探测（用完即关，不动真实存档与 config.json）
```

- `/api/state`：真实存档 `entries=32 / heroes=65 / items=156 / skills=44 / tagIcons=346`；`ui.advanced` 20 项字段完整返回且 `POST /api/ui` 越界值被正确夹取、重启可完整读回（不含 `ui.skillDockOpen`）。
- `/api/shop-data`：`items=156`、`filterGroups=6`、`heroBuildupRates=64`（覆盖 44/44 可选英雄，6 件 `buildupScale: true` 装备；`disabledOnHeroes` 7 / `requiresChargedAbility` 3）。
- `/api/skill-details`：`count=179`（0 外部 URL）。
- 静态资产 200：`/css/advanced.css`、`/js/advanced-{model,view}.js`、`/assets/heroes/hero_werewolf_{mm,sm}.png`、`/assets/items/upgrade_ability_power_shard.png`、`/assets/skills/inferno_molotov.png`、`/assets/builds/citadel_build_tag_spirit.svg`、`/assets/properties/icon_soul.svg`、`/assets/ability-ui/tooltip/ability_tooltip_bg.png`、`/assets/sounds/{ui_shop_panel_starred,shop_activate,shop_open,shop_close}.mp3`。

## 环境事实与保留结论

- **路径**：存档 `<Steam>\userdata\<SteamID3>\1422450\remote\cfg\cached_hero_builds.kv3`；游戏目录 `<Steam>\steamapps\common\Deadlock\game\citadel`；Panorama 解包 `.local\panorama-dump\`（901 份）；VPK 工具 `.local\tools\Source2Viewer-CLI\Source2Viewer-CLI.exe`；分支 `dev/agy`（工作区有未提交改动）；默认入口 `http://127.0.0.1:4147/`。
- **保留结论**：数值 `ability_id` 来自 `deadlock-api` 原生资产字段；可用英雄 = `development_state = release`（44，非站点 43）；标准装备 = `type=upgrade && shopable=true && item_tier<=4`；`m_flStatScale` 多位小数为 `abilities.vdata` 真实历次乘算调参结果。
