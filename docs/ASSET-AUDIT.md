# Deadlock 已抓素材现行 UI 引用核查报告

> **清理状态（已完成）**：下方统计中的 **53 个 0 引用旧文件（17.61 MB）** 已移入 Windows 回收站并固化于 [fetch-shop-assets.mjs](../scripts/fetch-shop-assets.mjs) 与 [fetch-ability-ui.mjs](../scripts/fetch-ability-ui.mjs) 排除清单（不再重复抄录明细）。随后又陆续移除了仅用于 `#UpgradeLevel` 角标的 `hero_ability_pip.png` 与未在现版本商店卡片显示的 4 张 `shopitem_paperwear01..04.png`，最终 API 现行 UI 素材保留 **242 个**（商店与属性 205 + 技能界面 37）；叠加 11 个 VPK 独占素材（`extract-vpk-assets.mjs`）后，磁盘实存 UI 素材共 **253 个**（其中 `shop/cards/` 19 个，`ability-ui/` 46 个 = `upgrade` 13 / `frames` 14 / `tooltip` 19，`properties/` 90 个）。

- 核查基准：本机客户端 `panorama/layout` + `panorama/styles` 共 **901** 个反编译文件
- 初始待核查 API 素材：`shop-assets.json`（245 个）+ `ability-ui-assets.json`（55 个）= **300** 个

## 总览统计（初始核查快照）

| 分组 | 总数 | 已确认现行引用 | 疑似动态拼名命中 | 0 引用（已清理） | 0 引用占空间 |
|---|---:|---:|---:|---:|---:|
| `shop/shopBg` | 19 | 14 | 0 | 5 | 14916.9 KB |
| `shop/shopCards` | 27 | 23 | 0 | 4 | 285.7 KB |
| `shop/shopUi` | 73 | 60 | 2 | 11 | 143.2 KB |
| `shop/tooltips` | 25 | 22 | 0 | 3 | 2593.8 KB |
| `shop/properties` | 101 | 86 | 2 | 13 | 46.3 KB |
| `ability-ui/upgrade` | 20 | 12 | 1 | 7 | 38.5 KB |
| `ability-ui/frames` | 23 | 14 | 0 | 9 | 8.9 KB |
| `ability-ui/tooltip` | 12 | 11 | 0 | 1 | 0.5 KB |
| **合计** | **300** | **242** | **5** | **53** | **17.61 MB** |

## 疑似动态拼名命中白名单（5 项，未来审计勿误删）

以下 5 个文件在 Panorama CSS/XML 中通过前缀/语言后缀动态拼接引用，静态全名检索易误判为 0 引用，审计时必须保留：

- `assets/shop/ui/sticker_sold_english.png`（60.7 KB）← 前缀 `sticker_sold` 出现在 `panorama/styles/citadel_shop_mod_view.css`
- `assets/shop/ui/sticker_sold_schinese.png`（61.6 KB）← 前缀 `sticker_sold` 出现在 `panorama/styles/citadel_shop_mod_view.css`
- `assets/properties/damage_crit_color.svg`（0.8 KB）← 前缀 `damage_crit` 出现在 `panorama/styles/ability_property_icons.css`
- `assets/properties/health_stealing_melee_color.svg`（2.8 KB）← 前缀 `health_stealing_melee` 出现在 `panorama/styles/ability_property_icons.css`
- `assets/ability-ui/upgrade/hero_ability_pip_upgraded.png`（0.3 KB）← 前缀 `hero_ability_pip` 出现在 `panorama/styles/citadel_hud_ability_button.css` 等 6 个文件
