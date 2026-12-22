# 游戏版本数据更新指南

本文档说明在 *Deadlock* 发布补丁或大版本后，如何以最低成本维护本项目的英雄、技能、装备数值、中文译名与素材。

---

## 1. 按更新类型选择模式

所有更新统一通过总控脚本 [`scripts/update-data.mjs`](../scripts/update-data.mjs) 执行（零第三方依赖）：

| 游戏更新类型 | 推荐命令 | 是否需要 `Source2Viewer-CLI` | 说明 |
|---|---|---|---|
| **常规数值/冷却/价格平衡补丁** | `node scripts/update-data.mjs --mode patch --refresh` | ❌ 不需要 | 刷新中英文 API 缓存 → 更新基础数据 → 重新生成商店与技能详情 → 同步 `editor/lib/` → 自动跑全部单测并输出 Diff 报告 |
| **新英雄 / 新装备大版本** | `node scripts/update-data.mjs --mode major --refresh` | ❌ 不需要 | 在 `patch` 基础上自动增量补抓新装备图、技能图、双套英雄头像与 build 标签 |
| **商店 UI / 贴图 / 音效大改版** | `node scripts/update-data.mjs --mode full-ui --refresh --vpk "<Steam>\...\pak01_dir.vpk"` | ⚠️ 仅加 `--vpk` 重提 11 张独占图时需要 | 额外更新商店背景、技能 UI 框体、音效与（可选）VPK 独占素材 |

> 快捷别名：`npm run update:patch`、`npm run update:major`（加 `-- --refresh` 强制忽略 7 天缓存重拉 API）。

---

## 2. 应对大版本初期「本地化滞后 / 英文生肉」

*Deadlock* 大版本刚上线时非常常见的情况是：
- 客户端刚更新，但 `deadlock-api` 的 `language=schinese` 还没同步；
- 或者游戏客户端本身也只推了英文描述，中文译名/文案滞后 1 到几天才补齐。

本项目的管线已针对这种情况做了 **四级中文回退 + 无阻塞容错**：

1. **名称优先级**（`scripts/fetch-core.mjs`）：
   1. 本机游戏客户端 `resource/localization/*.txt`（最新最准，若本机装有游戏优先采用）；
   2. `deadlock-api` `?language=schinese`（GitHub Actions 与无客户端环境的主力源）；
   3. 上一版 `scripts/data/{heroes,abilities,items}.json` 中已有的中文名（**防止接口滞后导致已有中文退化为英文**）；
   4. 若确实是全新内容且暂无中文，优雅留空并回退显示英文名，**不报错中断**。
2. **详情描述容错**（`scripts/build-shop-data.mjs`、`scripts/build-skill-details.mjs`）：
   - 若某件新装备或新技能暂时缺席 `api-items-schinese.json`，自动回退读取 `api-items.json` 的英文数据并打印 `[警告]`，保证数值与结构先同步到位。
3. **待本地化清单报告**：
   - 每次运行 `update-data.mjs` 末尾会自动列出：缺少中文名的装备/技能、以及描述疑似纯英文的长文本条目（可通过 `--report <路径>` 保存为 Markdown）。
4. **后续补齐流程**：
   - 等官方或 `deadlock-api` 推送中文补丁后（通常 1–3 天），只需再跑一次 `node scripts/update-data.mjs --mode patch --refresh`，所有新译名与中文描述会自动覆盖更新；若你在本地有已更新的客户端，直接本地跑一次会比云端更快拿到最新本地化。

---

## 3. GitHub Actions 自动检测与 PR 工作流

仓库内置 [`.github/workflows/update-game-data.yml`](../.github/workflows/update-game-data.yml)：

- **定时触发**：每周一、周四 UTC 04:00 自动拉取 `deadlock-api`（`patch` 模式）。
- **手动触发**：在 GitHub 仓库的 **Actions → Update Game Data → Run workflow** 中可手动选择 `patch` 或 `major` 立即运行。
- **自动开 PR**：只有当 `editor/`、`scripts/data/` 或 `scripts/reference/` 确有实际变动且全部单元测试通过时，才会自动创建/更新分支 `chore/update-game-data` 并提交 Pull Request，PR 正文会附上完整的 Diff 摘要与「待本地化提醒」。
- **人工审核合并**：维护者只需扫一眼 PR 里的数量变化与变更摘要，确认不是异常残缺数据，点 Merge 即可完成更新。

> **注意**：GitHub 云端 runner 没有安装 *Deadlock* 客户端，所以云端自动 PR 仅使用 `deadlock-api` 的 `schinese` 数据。如遇大版本 API 尚未同步但你本机客户端已更新，在本地运行一次 `node scripts/update-data.mjs --mode major --refresh` 并提交即可。

---

## 4. 少数需要人工跟进的情况

- **新出现的属性漏译词条**：在 `scripts/build-skill-details.mjs` 维护着 `PROP_FALLBACK_ZH` / `INLINE_ATTR_ZH` / `DESC_OVERRIDE_ZH` 兜底映射；若发现某技能新词条残留英文，补充映射后重跑 `build-skill-details.mjs` + `sync-to-editor.mjs`。
- **`BuildUpPerShot`（每次射击累积量）公式变动**：常规新英雄/新射速改动会在重跑 `build-shop-data.mjs` 时自动重算 `heroBuildupRates`；只有在 Valve 调整底层换算公式时，才需要实测 2–3 个高/中/低射速英雄并更新脚本内拟合公式。
- **数量熔断触发**：为防止 API 异常返回空/残缺数据，`fetch-core.mjs` 与 `sync-to-editor.mjs` 保留了最低数量熔断（可用英雄 `< 30`、标准装备 `< 100`、标准标签 `< 10`）。常规增减新英雄/新装备**不会**中断流程。
- **需要发新版桌面端**：数据更新并合并后，推送 `v*` 标签（如 `git tag v1.0.1 && git push --tags`），[`.github/workflows/release.yml`](../.github/workflows/release.yml) 会自动构建并发布包含最新数据的 Windows 便携包。
