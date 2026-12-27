# Deadlock-Builds-Editor

**Deadlock 高级配装编辑器**：在游戏外直接浏览、编辑并写回 *Deadlock* 的 `cached_hero_builds.kv3` 配装文件，1:1 复刻游戏内 2026 版商店、装备/技能详情卡与音效，并提供可视化「高级模式」魂魄时间轴与分支出装路线编辑器。

<details>
<summary>English Summary</summary>

**Deadlock-Builds-Editor** is an offline desktop & local web editor for *Deadlock*'s `cached_hero_builds.kv3` hero builds file. It features a replicated 2026 shop UI, item/ability tooltips, Web Audio SFX, and an Advanced Mode souls-timeline route editor with branching paths.

- **End users (Windows x64)**: Download the latest portable `.zip` from [GitHub Releases](https://github.com/NamelessAstral/Deadlock-Builds-Editor/releases), extract it, **close Deadlock first**, and run `DeadlockBuildsEditor.exe` (no Node.js required; native WebView2 window).
- **Developers / Contributors**: See [`CONTRIBUTING.md`](CONTRIBUTING.md) for setup, architecture, data update pipeline, and when `Source2Viewer-CLI` is needed.
- **License**: MIT License (game icons, UI textures, and SFX belong to Valve Corporation).

</details>

---

## 核心特性 - 高级模式

- **魂魄坐标轴**：直观展示关键技能升级、核心物品获取与各系投入 `4.8k` 的达成时点，物品卡片与技能点均支持实时拖放重排，不必再埋头苦算，也能轻松对齐强势期。
- **出装方案分叉与变体**：市面上从左到右的出装实在太过粗糙，高级编辑器支持自由分支不同出装路线。这套成长平滑刷的快，那套核心物品出的早？不必再冥思苦想，也能直观对比不同方案的异同优劣。
- **支持官方渠道分享**：高级编辑器的配置以紧凑编码存入配装末尾的 `Advance Build Editor Cache` 类别描述中，可通过游戏内的出装分享方式发给其他玩家，只要同样使用本项目打开出装文件，就能在高级模式中看到出装方案详情。哪怕有人真的写出了分叉无数的复杂配装，编辑器还支持自动分片保存，绝对存的下。


## 其余特性

- **官方过滤器**：在 `全部物品` 页，完整复刻了游戏原版的 6 大类 46 项官方过滤器，并且还添加了“且”式过滤，方便你找到多项需求的交集。
- **右键发送至其他英雄**：想练出装类似的新英雄，但游戏中无法在英雄之间转移出装再为不同英雄单独优化，而在本编辑器中，在左侧列表中的出装上右键，可将已有出装复制并发送至其他英雄。
- **汰换时点自动计算**：自动计算在需要汰换物品时，应在总魂魄显示多少时进店。
- **安全存档**：每次保存自动创建带时间戳的备份，并执行原子替换与回读校验。
- **内置增量更新**：启动时静默检查新版本，点击左侧栏顶部的版本号胶囊即可一键增量更新（常规功能迭代与修复仅需下载不足 1 MB 的核心包）。

---

## 下载与使用

1. 前往 **[GitHub Releases](https://github.com/NamelessAstral/Deadlock-Builds-Editor/releases)** 页面，下载最新的 `Deadlock-Builds-Editor-v*-win-x64.zip`。
2. **完整解压**到任意文件夹（不要直接在压缩包里双击运行）。右键文件夹中的 **`DeadlockBuildsEditor.exe`**，选择发送到>桌面快捷方式，之后启动编辑器会更方便。
3. **关闭 Deadlock 游戏客户端**：游戏只在启动时读取一次 `cached_hero_builds.kv3`，运行期间不会重新加载外部改动；而且游戏内一旦对配装做任何修改（或触发回写/云同步），就会用内存里的旧数据覆盖磁盘文件。
4. 双击 **`DeadlockBuildsEditor.exe`** 启动编辑器。程序会自动探测 Steam 账号与 `cached_hero_builds.kv3`（也可在左侧栏顶部点「选择文件…」手动切换）。
5. 选中英雄与配装 → 点击「编辑出装」进行修改 → 改完点击左侧栏「**保存**」，再启动游戏即可加载。

> **关于首次启动的 Windows SmartScreen 提示**
>
> 本工具免费开源，未购买商业代码签名证书。首次双击 `DeadlockBuildsEditor.exe` 时，Windows 可能会弹出「Windows 已保护你的电脑」蓝色提示框，点击 **「更多信息」→「仍要运行」** 即可。每次发布都附带 `.sha256` 校验文件，所有源代码与 GitHub Actions 构建流程均公开透明。

> **版本升级提示**
>
> 个人配置 `config.json` 与自动备份目录 `backups/` 统一存放在 `%LOCALAPPDATA%\DeadlockBuildsEditor\`，不随版本文件夹变化（首次启动会自动迁移旧版同目录的配置与备份）。从 v1.2.1 起，可直接在编辑器左侧栏顶部点击版本号按钮检查并一键增量更新；手动覆盖解压新版同样无需搬运配置。

> **系统要求**：Windows 10 / 11（64 位），系统自带的 Microsoft Edge WebView2 运行时（绝大多数设备已预装；若缺失启动时会弹窗引导至微软官网下载）。

---

## 从源码运行（面向开发者）

```powershell
git clone https://github.com/NamelessAstral/Deadlock-Builds-Editor.git
cd Deadlock-Builds-Editor
npm start   # 启动本地服务并在默认浏览器打开 http://127.0.0.1:4147
npm test    # 运行 KV3/protobuf 与高级模式引擎自检
```

- 环境要求：**Node.js 18+**（零第三方 npm 依赖）。
- 修改代码、维护游戏版本数据或参与打包构建，请阅读 **[`CONTRIBUTING.md`](CONTRIBUTING.md)**。

---

## 项目目录一览

```text
Deadlock-Builds-Editor/
  editor/              离线配装编辑器（Node.js 本地服务 + 原生前端 + 离线素材）
  launcher/            Windows WebView2 桌面薄壳源码（C# / .NET Framework 4.8）
  scripts/             游戏数据更新管线、总控脚本与 Release 打包脚本
    data/              自动生成的结构化数据与素材清单
    reference/         自动生成的英雄 / 技能 / 装备对照表
  docs/                开发者文档（交接状态、UI 蓝图、数据更新指南、素材核查）
  .github/workflows/   自动数据更新 PR 与 Release 打包工作流
```

---

## 参与贡献与数据维护

- **参与开发 / 了解架构 / 环境准备（含 `Source2Viewer-CLI` 说明）**：[`CONTRIBUTING.md`](CONTRIBUTING.md)
- **游戏版本更新与本地化滞后处理**：[`docs/UPDATING-DATA.md`](docs/UPDATING-DATA.md)
- **当前状态、核心不变量与待办**：[`docs/HANDOFF.md`](docs/HANDOFF.md)
- **后端 API 与二进制格式说明**：[`editor/README.md`](editor/README.md)

---

## 免责声明与开源协议

- 本项目源代码采用 **[MIT License](LICENSE)** 开源。
- 本项目为非官方社区爱好者工具，与 Valve Corporation 无关。`editor/public/assets/` 中包含的游戏图标、UI 贴图、矢量图标与音效版权均归 **Valve Corporation** 所有。
