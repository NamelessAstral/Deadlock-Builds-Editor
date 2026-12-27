# 状态与交接（接手必读）

最后更新：2026-12-27。贡献者入口与全局约定见 [`../CONTRIBUTING.md`](../CONTRIBUTING.md)，视觉/音效参数见 [`UI-BLUEPRINT.md`](UI-BLUEPRINT.md)，后端与 KV3/protobuf 细节见 [`../editor/README.md`](../editor/README.md)，数据更新见 [`UPDATING-DATA.md`](UPDATING-DATA.md)。

## 当前状态

- **分支与测试包**：分支 `main`（已发布 `v1.2.1`）。最新本地便携包位于 `.local/release/Deadlock-Builds-Editor`（约定：每次改完代码后在 `.local/release/` 递增打包新版本供验证；压缩包文件名带版本号，内部顶层文件夹固定为无版本号的 `Deadlock-Builds-Editor`）。
- **测试基线**：`npm test` 当前 **`smoke.mjs` 6/6** + **`advanced-model.test.mjs` 62/62** 全通过。
- **桌面壳编译**：仅改前端/脚本时可跑 `node scripts/build-release.mjs --version <ver> --skip-build`；改动 `launcher/`（如 `Program.cs`、`Updater.cs`、`app.ico`）时先跑 `dotnet build launcher/DeadlockBuildsEditor.csproj -c Release --no-restore --nologo`。

## 模块分工

| 职责模块 | 核心文件 | 职责定位 |
|---|---|---|
| 数据生产与同步 | `scripts/build-{shop-data,skill-details}.mjs`、`fetch-*.mjs`、`extract-vpk-assets.mjs`、`sync-to-editor.mjs`、`build-release.mjs` | 生产 156 装备（含 `scaleMeta`/`statMods`/`costBonuses`/`heroStatGrowth`/`heroBuildupRates`）、179 技能（含 `scaleMeta`、狼人变体、0 外部 URL）、88 双套头像、11 VPK 独占素材与 66 音效并同步至 `editor/` |
| Windows 桌面薄壳 | `launcher/Program.cs`、`launcher/Updater.cs`、`launcher/DeadlockBuildsEditor.csproj`、`launcher/app-icon.svg`、`launcher/app.ico` | `net48` WinForms + WebView2 桌面壳；纯三色矢量「星包眼」图标与 7 尺寸透明 ICO；`F11`/`Alt+Enter` 全屏切换、`Esc` 退出、窗口几何记忆，便携版 `config.json` 与默认 `backups\` 存 `%LOCALAPPDATA%\DeadlockBuildsEditor\`（首启自动迁移旧版同目录数据）；内置走系统代理的 GitHub Release 检查与三层增量自更新器（`--apply-update` 原地备份替换与回滚） |
| 服务端与接口 | `editor/server.mjs`、`editor/lib/backup-recovery.mjs` | `/` 与 `/shop.html` 整合页；`/api/{state,shop-data,skill-details,ui,update-check,recover-mod-meta}`（返回 `appVersion`，保存后额外原子写 `_last_saved.kv3` 快照供恢复备注/强化/出售优先级，`backupDir` 默认留空动态解析并自动迁移旧版带版本号目录，`ui.theme`、`ui.autoCheckUpdate`、`ui.ignoredUpdateVersion`、`ui.audio`、`ui.advanced` 22 项校验持久化，不含抽屉展开态）、`/game-fonts/*`、音频 MIME 与原子保存 |
| 状态与拖拽纯引擎 | `editor/public/js/build-store.js` | 存档模型、默认 `selKey = null`、跨类查重、7 个官方类别双向映射、0–35 级加点/退点、技能点双向拖拽与整行互换纯引擎、`persistUi`（含 `sendBeacon`） |
| 三栏出装与抽屉 UI | `editor/public/shop.html`、`js/builds-view.js`、`js/updater-utils.js`、`css/builds.css`、`assets/app-icon.svg` | 左右可折叠浮层、出装画布、帮助弹窗、`#updateBtn` 版本胶囊与三层增量更新弹层、`#themeBtn` 外围主题切换（暖炭墨/石墨灰/深海蓝，不改高级模式语义色与居中 `1200×960` 复刻商店画布）、SVG favicon、右键嵌套子菜单（右缘自动左展）、`Esc` 优先级、默认收起 `#skillDock` 与高级配置防抖同步 |
| 高级模式与实时演算 | `editor/public/js/{advanced-model,advanced-view}.js`、`css/advanced.css` | `0→76.8k` 魂魄轴、宽丝带分支与变体汇入/续接、`4.8k` 双星、拖放重排、左键多选替换、核心物品/技能重点标记、13 项缩放（含拖动隐藏元素临时预览）、进度游标（纯内存、双向推动）、技能/物品实时数值计算与 `ABE2` v2/v3/v4 分片编解码 |
| 商店目录、详情卡与音效 | `editor/public/js/{shop-app,shop-audio,shop-filters,item-card,item-tooltip,ability-tooltip}.js`、`css/{shop,tooltip}.css` | 6 大类过滤、四象限、7 层卡片、450px 物品卡（含 `BuildUpPerShot` 与实时修正）、560px 技能卡（含实时修正）与 Web Audio 音效 |

## 不可破坏的关键不变量

### 1. 存档与数据安全
- **`SavedLastUsed` 分区**：前端树隐藏且禁改，`model.entries` 必须原样保留以在 `POST /api/save` 写回。
- **0 值陷阱**：`UNLOCK_SLOTS = [0, 2, 4]` 的 `0` 与高级轴 `PROG_SOULS_NUM[0] = 0` 均为合法值，判定必须用 `=== undefined`。
- **`imbue_target_ability_id`**：无强化目标时必须 `delete` 字段，绝不写入 `0`。
- **`editor/lib/*.json` 禁止手改**：改 `scripts/` 后重跑 `sync-to-editor.mjs`。
- **官方类别 token**：仅 `EarlyGame/MidGame/LateGame/Early/Mid/Late/Lane` 7 项与简体中文全等双向映射；严禁子串匹配、`trim` 或自动改写未编辑条目。
- **临时探活隔离**：必传 `--port 0 --config <临时路径>`，用完即关，严禁污染本机 `editor/config.json` 或真实存档。

### 2. 桌面壳：全屏与增量自更新（`launcher/` + `build-release.mjs` + `builds-view.js`）
- `F11` / `Alt+Enter` 切换全屏，`Esc` 退出全屏（`WebView2.KeyDown`、`ProcessCmdKey`、`WebMessageReceived`、`NavigationCompleted` 同步 `window.__dbeFullScreen`）。
- 前端 `Esc` 优先级：先尊重 `defaultPrevented` → 关闭弹窗/菜单 → 退出全屏 → 收起 `#skillDock`。
- 全屏态关闭窗口时保留 `_savedBounds` / `_savedWindowState`；退出全屏重新应用深色标题栏。
- **禁止**把全屏快捷键写进 `?` 使用说明弹窗。
- **三层包与哈希双端一致**：`scripts/build-release.mjs` 产出 `win-x64.zip`（+ `.sha256`，内部顶层文件夹固定为无版本号的 `Deadlock-Builds-Editor/`，对应 `full.rootDir`）、`core.zip`（排除 `runtime/` 与 `app/public/assets/`）、`assets.zip`（`app/public/assets/**`）、`update-manifest.json`（`schemaVersion: 1`）并写入 `app/version.json`（由 `.github/workflows/release.yml` 一并上传）；`Updater.cs` 无 manifest 回退时按 `*` 自动剥离单一顶层目录；`build-release.mjs`（`computeAssetsContentHash`）与 `launcher/Updater.cs`（`ComputeAssetsContentHash`）必须保持严格一致（小写 POSIX 相对路径按 Ordinal/ASCII 排序，拼接 `${rel}:${sha256}\n` 后计算 UTF-8 SHA256），避免增量计划误退化。
- **更新子进程与单实例约束**：`Program.cs` 须在获取单实例 `Mutex` 之前处理 `--apply-update` 与 `--check-local-hashes`；`Updater.cs` 的静态替换路径不得引用 WebView2 类型；拉起新 exe 执行 `--apply-update` 时须脱离 `JobObjectGuard`，防止主进程退出连带中止更新。
- **网络代理与安全校验**：`net48` 必须保留 `ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12` 与 `UseProxy = true`（继承系统代理）；强制校验压缩包 SHA256、Zip-Slip 路径与仓库 URL 白名单（`NamelessAstral/Deadlock-Builds-Editor`）。
- **前端浮层与浏览器降级**：`#updatePop` 直挂 `.bs-file-row` 撑满宽度、与 `#themePop` 互斥并纳入 `Esc` 优先关闭链路；非桌面浏览器态自动降级至 `GET /api/update-check`（`canSelfUpdate: false`）。
- **版本号同步**：发版递增版本号须同步更新 `package.json` 与 `launcher/DeadlockBuildsEditor.csproj`（`<Version>`）。

### 3. 预览、商店、出装与卡片
- **默认态与重载留态**：首次启动/切换文件 `selKey = null` 且底边抽屉收起；手动「重新加载」若仍含同 `heroId + buildId` 则恢复选中与抽屉/高级模式展开态。
- **编辑态与历史**：初始化、`selectEntry`、`loadFile`、`deleteBuild`、`saveAll()` 成功后退出编辑态；`Ctrl+Z/Y/Shift+Z` 仅在编辑态生效（完成编辑后保留记录，输入框保留原生撤回）；`cancelEditMode()` 丢弃本次编辑会话的撤回/重做记录。
- **选装与检查器**：`getActivePickState()` 在编辑态对 `category` 与 `mod` 均生效；加装 `focusMod`，删选中装回退 `focusCategory`；点击他类已占装备直接释放；检查器全页签常驻。
- **卡片与详情**：商店/出装卡左上角无「轴」标；详情顶栏无 `.tt-tier-badge`；类别描述禁换行，按 `--desc-lines` 动态省略；`BuildUpPerShot` 经 `heroBuildupRates` 动态换算；出装区与商店保持独立合成层（`.mod-card-outer`/`.mod-card-inner`/`.mod-tier-cap`）防抖。
- **复制与离线回退**：「复制并发送到其他英雄」置空 `ability_order` 与删除 `imbue_target_ability_id`；`parseVdataMeta` 无本地 `abilities.vdata` 时保留旧 `disabledOnHeroes`（7）/ `requiresChargedAbility`（3）。
- **拖拽与滚轮保护**：`.hover-dimmed` 仅在非 `builds` 页签生效；`moveCategory` 用 `{ beforeTarget: true }`、`moveMod` 用 `{ exactIndex: true }`；右键增删须保护容器 `scrollTop`。

### 4. 技能加点与 560px 技能详述卡
- **去重、留点与合并**：`computeSkillPlacements` 按 `(aid, tier)` 首次出现去重；升级下界为 `max(unlockLevel[aid], lastUpgradeLevel)`（不用最后解锁等级）；写回同级内按 `解锁 → T1 → T2 → T3`；同技能同级合并为 `.unlock-up` 解锁紫 + 合计点数。
- **双向拖拽与整行互换**：基础表与高级模式共用 `build-store.js` 纯引擎（`reorderSkillUnlock` / `reorderSkillUpgrade` / `transferSkillNodeToRow` / `swapSkillRows` / `applySkillOrder`）；起手 `>8px` 锁轴；横拖双模/`Shift` 强拆最高阶/`useless_delay` 静默回退；纵拖同阶互换与方案 α 退高阶找零；左侧技能按钮上下拖整行互换（涉大招仅换升级并放行 7 级留点）。
- **定位、防抖与变体**：`.ao2` 保持 `width: max-content; margin: 0 auto;`（`取消编辑` 绝对定位）；详述卡无底栏操作提示，基础表在抽屉上方、高级模式在魂魄轴上方；`.sk-frame` 保持 `bg(z0) → border(z1) → ico(z2)`，希尔芙 1/2/3 悬停主/副图标独立切换；`.ao2 th.rowh/td.rowh` 与 `.pk-cell[data-skill-node-aid]` 保留 `will-change: transform`。

### 5. 高级模式、进度游标与实时数值计算
- **画布、缩放与顶边拖拽**：禁用 `.adv-world` 整体 `scale()`；默认滚轮调 `--adv-ui-scale`（`0.5–1.6`），`Alt+滚轮` 调 `axisZoom`（`0.12–3.2`）；音量合成器共 **13 条**纯 CSS 滑条（整体 + 12 子项，含 `branchNameScale`、`cursorSoulScale`，子项 `50%–200%`；拖动隐藏元素的滑块时仅在内存临时显现，松手恢复且不改设置文件；`soulsScale` 仅在单价/恩赐刻度全关时临时显现恩赐刻度），`ui.advanced` 共 **22 项**持久化（无 `skillDockOpen`）；`.adv-dock-resizer` 拖顶边时须补偿 `viewState.panY = startPanY + (startVpTop - curVpTop)` 保证画布元素屏幕静止；斑马纹左/右/下三边限位 `clampCameraPan`；「复位」不改元素大小。
- **合成层、宽丝带与胶囊**：`.adv-skills-sticky` 独立挂载 `.adv-viewport` 并整数像素 `translate3d` 定位；`.adv-skill-cell`/`.adv-axis-skill` 像素取整配 `will-change: transform`（不给 `.adv-skill-cells-layer` 加）；卡片阴影独立于 `.adv-shadows-layer`（`z:1`），物品垂线独立于 `.adv-stems-svg`（`z:2`，仅当前激活路径节点显示至魂魄轴垂线，不受卡片阴影遮挡）；`40px` 宽丝带按分支正序绘制；`fixedSoulPill` 挂 `document.body`（`fixed z:235` 高于技能详述卡 `230`）；三系投入胶囊仅物品卡或 `4.8k` 五角星悬停显示且不含总魂魄。
- **`ABE2` 分片与编辑保护**：一切路线改动受 `editMode` 保护；单行 `<<ABE2:...>>` 存 `Advance Build Editor Cache`，无变体且无标记时输出 v2、含变体无标记时输出 v3、含核心物品或技能标记时输出 v4（解码同时兼容 v2/v3/v4），单类安全上限 `980` UTF-8 字节（超 `1000B` 告警），超出自动分片 `Advance Build Editor Cache 2/3/...`，缩小或清空自动回收空片；`isPlanEmpty` 结合物品与技能标记判定（仅清空物品保留技能标记，不误删 Cache 载体）；高级模式移除/替换/删分支/清空物品时按 `prevPlan \ nextPlan` 自动清理 Cache 类别中不再使用的对应物品（不动常规类别与其他分支仍用物品）；方案 C：常规类别移出/替换/删除高级轴装备无损转存至 Cache，仅移出 Cache 本身才联动删轴或拦截占用；高级轴缺项按需显隐「补齐缺失暂存 (N)」并递归查 `_last_saved.kv3` 与备份恢复备注/强化/出售优先级；自动补前置、防同路径重复、占用拦截 `此物品已被「XXX」占用`、封顶 `76.8k`、`sellManual` 区分手动/自动汰换。
- **核心物品与技能升级标记（仅高级编辑器，金黄 `#F3C969` 主题）**：
  - 物品节点按 `node.core` 独立存储：仅在编辑态通过底部选中条「标为核心 / 取消核心」按钮或鼠标中键（`mousedown`+`auxclick` 均 `preventDefault()` 抑制 WebView2 滚屏圆标）切换；激活路径（`.is-core.is-active-path` 与 `.adv-stem-line.active-branch.is-core`）常显留隙金黄双层外光框与金黄垂线；未选中分支/变体平时保持静默，悬停（含中键标为核心后停留期间）以 `.adv-node.is-core.rel-self` 与 `.adv-stem-line.is-core.is-hover-core` 临时显现金框、金垂线与金准星，移开即恢复静默。
  - 技能升级按 `(abilityId, tier)` 4 位掩码存 `plan.skillMarks`（`解锁=1, T1=2, T2=4, T3=8`）：编辑态统一用**鼠标中键**点击底轨技能格或轴上技能图标切换（多阶合并格弹逐阶勾选菜单），避免与物品卡右键删除混淆；底轨格采用不透明暗底 `#171B20` + 金黄文字/图标 `#FFD875` + 纯外光晕（无内阴影以免发糊），技能垂线停在格顶 `1px` 处不捅入格内，悬停核心物品或重点技能时垂直准星 `.adv-crosshair.is-gold` 切换为金光；调序自然跟随，退点/清空加点/跨英雄复制/纵拖转移/整行互换（涉大招仅换升级位）同步维护。
- **变体（Variants）、多选替换与互换原轴**：
  - 数据与存储：分支扩展 `mergeAfterNodeId` / `continuationOfId`，节点扩展按变体 `choiceKey` 独立记忆的 `sellOverrides`；主轴「非手动」自动汰换在未满 12 格的变体下不误套，超 12 格时动态走自动汰换而不污染其他变体。
  - 汇入、续接与无损解绑：总价须精确对齐原轴（允许等长，禁空/超长/含子分支，支持嵌套父轴）；多组不重叠变体各自独立记忆生效项；仅当前变体有前置或与他变体冲突时自动在同轨道新建续接分支（同名、同行、同亮），仅原轴有前置时留在原轴且切他变体自动暗淡（`inactiveOnActiveVariant`）；取消汇入或删除变体时续接分支**无损解绑为独立分支并自动补齐前置**，手动「设为续接 / 作为已有变体汇入」自动去重前置；删改破坏对齐按方案 A 自动重吸附或解绑（触发解绑前 `willRemoveNodeDetachContinuations` 弹确认）。
  - 轨道装箱、互换与多选替换：`computeLayout` 按 `(深度, 最早 forkX, trackRootId)` 轨道原子性装箱（不重叠同行，重叠时最早分叉靠左者留低行，子分支严格 `row >= parentRow + 1`）；支持分支/变体右键「替换原轴」（普通分支连带迁移尾部子分支、多段变体整体与原轴互换物品与名称）；激活路径卡片支持左键单选 / `Ctrl` 多选 / `Shift` 区间选（跨段重选）→ 右键单件即时替换，或按住 `Ctrl`/`Shift` 多选商店/出装卡片后在底部提示栏点「确认替换」（或按 `Enter`）批量替换，亦可按 `Delete` 键直接批量删除（无确认弹窗并退出选中态，`planRemoveNodes` 原子校验未选中的前置占用）。`planReplaceNodes` 支持数组多目标、自动继承原节点绑定汰换（含 `sellOverrides` 与 1 对 1 入向重定向，先结算 `reconcileAutoSells` 再校验对齐，`positional → earliest → none` 回退），变体区间内只要维持成立条件即放行并允许自动重吸附汇入点。
  - 同轨重叠与跨分支校验：`hasTrackProgressOverlap` 禁止同一经济进度下存在相同变体的重叠续接/汇入（三段式先后续接放行）；`simulatePlan` 对紧贴已激活变体 `mergeAfterNodeId` 分叉的独立分支优先继承该变体 `branchEndStates`；`planMoveNode` 同步校验当前 `activeVariants` 的前置与重复（缺前置/重复直接红字拦截）。
  - 交互与丝带几何：编辑态点击非激活分支/变体卡片**一步激活并直接选中**；悬停/点击父轴平行变体段或截断尾段共用 `resolveParentVariantNodeAtX` 预览/切回主轴；`useCompositeActive` 仅在有效路径实际经过已合并变体时启用，且按结构索引（`sp.endIdx <= stopIdx`）筛选变体；`trimSharedVerticalHits` 裁剪共用竖线命中区；非根子分支缩回 `forkAfterNodeId: null`（`continuesParentRiser`）时直连父竖线呈 `F`/`E` 形；非选中分支/变体卡片不做半透明压暗，仅在丝带层区分激活色（原版 `#5C7FB3`/`#243A5E` 与 `#46536E`/`#202939`）。
- **进度游标（纯内存）**：全局唯一纵贯所有分支，`viewState.progressCursor = { itemSouls, soulSouls, separated }`（不入 `ABE2`、不标脏、切配装重置，预览/编辑双态可用）；全程强制 `soulSouls >= itemSouls`，拖拽与右键移动均支持**双向推动**（魂魄游标左推物品游标、物品游标右推魂魄游标）；支持拖入两卡间、拖出全部分支删除（`Esc` 取消）及右键游标/魂魄轴/物品轴菜单（放置/分离/合并/仅移动/同时删除）；挂载于 `.adv-cursor-overlay`（`.adv-viewport` 直接子元素 `z:32`），出界时隐藏竖线并**直接变形为 `<` / `>`**（顶栏不放游标胶囊）。
- **实时数值计算（技能 + 物品）**：数据层提供 `scaleMeta`（技能与物品，含 `statScale: 0` 免疫）、`statMods`（`global`/`imbue`）、`costBonuses` 与 `heroStatGrowth`（65 英雄）；纯计算引擎位于 `advanced-model.js`（`getBranchSnapshotAtSouls`、`computeAbilityModifiersAtSnapshot`、`soulsToBoonLevel`、`resolveItemHoverSnapshot`、`computeItemModifiersAtSnapshot`）。
  - 技能冷却按乘算叠加；强化装（`imbue`）仅对 `imbue_target_ability_id` 生效；`额外充能`/`火速充能` 在技能升级后判 `effCharges > 1`；**物品冷却（`EItemCooldown`）仅受超凡冷却（`itemCdr: 25`）影响，普通技能 CDR 不减物品 CD**。
  - 物品悬停取值：在手按游标（无游标按活跃分支末 12 格去除消耗/汰换）；已合成/汰换按移除前最后一刻；未购入按购入那一刻；共享主轴卡在 `activeBranchId` 路径上按活跃分支算。
  - 技能联动：轴/格技能节点按自身魂魄/等级算；左侧固定技能按钮按进度游标（无游标按 `activeBranchId` 末）算。
  - 增益数值高亮 `#A8FFC9`；**详情卡内不加额外上下文提示条**。

### 6. 音效与资产红线
- 66 个离线 `.mp3` 存于 `editor/public/assets/sounds/`（永久排除旧版 `ui_shop_purchase_item_01..04`）；出装右键删装与技能退点静音。
- `tooltip_backer_*_mask.png` 必用 `mask-mode: alpha`；`drop-shadow` 必套无 mask 外层；`fetch-hero-avatars.mjs` 硬拒 `_psd` 与 `.webp`。

## 当前待办

1. **后续功能与回归**：热门物品页签上线后接入预留的 `*_mm.png` 小地图头像；关游戏完成一轮真实存档读写回归；按需清理 `.local/sound-cache/` 中余下 12 个未实装 `.mp3`。

## 验证清单

```powershell
npm test                                                                     # 必过：smoke 6/6 + advanced-model 62/62
dotnet build launcher/DeadlockBuildsEditor.csproj -c Release --no-restore    # 改 launcher/ 时必跑（0 警告 0 错误）
node editor/server.mjs --file editor/test/binary.kv3 --port 0 --config .local/tmp-verify.json  # 临时探活（用完即删）
```

- `/api/state`：返回 `appVersion`；`ui.theme` 返回 `'warm'` / `'graphite'` / `'classic'`（默认 `'warm'`）；`ui.autoCheckUpdate` 默认 `true`、`ui.ignoredUpdateVersion` 默认 `""`；`ui.advanced` 完整返回 22 项（含 `branchNameScale`、`cursorSoulScale`），不含 `ui.skillDockOpen`。
- `node scripts/build-release.mjs --version <ver> [--skip-build]`：产出 `.local/release/` 下 `win-x64/core/assets.zip`、`.sha256` 与 `update-manifest.json`。
- `/api/shop-data`：`items=156`、`filterGroups=6`、`heroBuildupRates=64`、`costBonuses`、`heroStatGrowth`（65 英雄）、`statMods`、`scaleMeta`。
- `/api/skill-details`：`count=179`（含 `scaleMeta`，0 外部 URL）。

## 环境事实与保留结论

- **路径**：存档 `<Steam>\userdata\<SteamID3>\1422450\remote\cfg\cached_hero_builds.kv3`；游戏目录 `<Steam>\steamapps\common\Deadlock\game\citadel`；默认入口 `http://127.0.0.1:4147/`。
- **保留结论**：可用英雄 = `development_state = release`（44）；标准装备 = `type=upgrade && shopable=true && item_tier<=4`（156）。
