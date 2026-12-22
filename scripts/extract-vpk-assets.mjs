#!/usr/bin/env node
// 收编 API 未收录的 11 张本地 VPK 独占 UI 素材到 editor/public/assets/
//
// 用法：
//   node extract-vpk-assets.mjs --from-preview "..\.local\panorama-dump\vpk-exclusive-preview"
//   node extract-vpk-assets.mjs --vpk "<Steam>\steamapps\common\Deadlock\game\citadel\pak01_dir.vpk"
//
// 说明：
//   这 11 张贴图在 deadlock-api 上没有收录，只能从本地游戏 pak01_dir.vpk 用 Source2Viewer-CLI 解包得到。
//   Source2Viewer-CLI 查找顺序：--cli > 环境变量 SOURCE2VIEWER_CLI > .local/tools/Source2Viewer-CLI/Source2Viewer-CLI.exe > PATH

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const EDITOR_PUBLIC = path.join(REPO_ROOT, 'editor', 'public');
const MANIFEST_OUT = path.join(__dirname, 'data', 'vpk-exclusive-assets.json');
const DEFAULT_CLI = path.join(REPO_ROOT, '.local', 'tools', 'Source2Viewer-CLI', 'Source2Viewer-CLI.exe');
const DEFAULT_PREVIEW = path.join(REPO_ROOT, '.local', 'panorama-dump', 'vpk-exclusive-preview');

function resolveCliPath(explicit) {
  if (explicit) return path.resolve(explicit);
  if (process.env.SOURCE2VIEWER_CLI) return path.resolve(process.env.SOURCE2VIEWER_CLI);
  if (fs.existsSync(DEFAULT_CLI)) return DEFAULT_CLI;
  const pathEnv = process.env.PATH || '';
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, 'Source2Viewer-CLI.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return DEFAULT_CLI;
}

const ASSETS = [
  // 高优先级 4 张：技能悬浮卡底图 & T1/T2/T3 升级框底图
  { priority: 'high', vpkPath: 'panorama/images/tooltips/ability/ability_tooltip_bg_png.vtex_c', previewRel: 'panorama/images/tooltips/ability/ability_tooltip_bg_png.png', dest: 'assets/ability-ui/tooltip/ability_tooltip_bg.png', role: '技能悬浮卡主体底图 (.TexturePanel)' },
  { priority: 'high', vpkPath: 'panorama/images/tooltips/ability/ap_rect_default_png.vtex_c', previewRel: 'panorama/images/tooltips/ability/ap_rect_default_png.png', dest: 'assets/ability-ui/tooltip/ap_rect_default.png', role: '技能悬浮卡 T1/T2/T3 默认底图' },
  { priority: 'high', vpkPath: 'panorama/images/tooltips/ability/ap_rect_available_png.vtex_c', previewRel: 'panorama/images/tooltips/ability/ap_rect_available_png.png', dest: 'assets/ability-ui/tooltip/ap_rect_available.png', role: '技能悬浮卡 T1/T2/T3 可升级底图' },
  { priority: 'high', vpkPath: 'panorama/images/tooltips/ability/ap_rect_cant_afford_png.vtex_c', previewRel: 'panorama/images/tooltips/ability/ap_rect_cant_afford_png.png', dest: 'assets/ability-ui/tooltip/ap_rect_cant_afford.png', role: '技能悬浮卡 T1/T2/T3 点数不足底图' },
  // 中优先级 7 张：轮盘升级底图 + 带闪电菱形 + 核心属性标
  { priority: 'medium', vpkPath: 'panorama/images/tooltips/ability/ap_backer_default_png.vtex_c', previewRel: 'panorama/images/tooltips/ability/ap_backer_default_png.png', dest: 'assets/ability-ui/tooltip/ap_backer_default.png', role: '轮盘技能详情默认底图' },
  { priority: 'medium', vpkPath: 'panorama/images/tooltips/ability/ap_backer_available_png.vtex_c', previewRel: 'panorama/images/tooltips/ability/ap_backer_available_png.png', dest: 'assets/ability-ui/tooltip/ap_backer_available.png', role: '轮盘技能详情可升级底图' },
  { priority: 'medium', vpkPath: 'panorama/images/tooltips/ability/ap_backer_cantafford_png.vtex_c', previewRel: 'panorama/images/tooltips/ability/ap_backer_cantafford_png.png', dest: 'assets/ability-ui/tooltip/ap_backer_cantafford.png', role: '轮盘技能详情点数不足底图' },
  { priority: 'medium', vpkPath: 'panorama/images/tooltips/ability/ap_backer_owned_png.vtex_c', previewRel: 'panorama/images/tooltips/ability/ap_backer_owned_png.png', dest: 'assets/ability-ui/tooltip/ap_backer_owned.png', role: '轮盘技能详情已拥有横向底图' },
  { priority: 'medium', vpkPath: 'panorama/images/hud/hero_ability_pip_psd.vtex_c', previewRel: 'panorama/images/hud/hero_ability_pip_psd.png', dest: 'assets/ability-ui/upgrade/hero_ability_pip_psd.png', role: '原版带闪电菱形技能点图标' },
  { priority: 'medium', vpkPath: 'panorama/images/hud/core/icon_courage.vsvg_c', previewRel: 'panorama/images/hud/core/icon_courage.svg', dest: 'assets/properties/icon_courage.svg', role: '武器核心属性矢量图标 (与 icon_spirit 同套)' },
  { priority: 'medium', vpkPath: 'panorama/images/hud/core/icon_fortitude.vsvg_c', previewRel: 'panorama/images/hud/core/icon_fortitude.svg', dest: 'assets/properties/icon_fortitude.svg', role: '活力核心属性矢量图标 (与 icon_spirit 同套)' },
];

const args = process.argv.slice(2);
let previewDir = DEFAULT_PREVIEW;
let vpkPath = '';
let cliPath = '';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--from-preview') previewDir = path.resolve(args[++i]);
  else if (args[i] === '--vpk') vpkPath = path.resolve(args[++i]);
  else if (args[i] === '--cli') cliPath = path.resolve(args[++i]);
}
cliPath = resolveCliPath(cliPath);

if (vpkPath) {
  if (!fs.existsSync(cliPath)) {
    throw new Error([
      `未找到 Source2Viewer-CLI: ${cliPath}`,
      '请按以下任一方式准备 Source2Viewer-CLI（仅重提 VPK 独占素材时需要）：',
      '  1. 下载地址：https://github.com/ValveResourceFormat/ValveResourceFormat/releases',
      `  2. 解压至：${DEFAULT_CLI}`,
      '  3. 或设置环境变量 SOURCE2VIEWER_CLI=<Source2Viewer-CLI.exe 路径>',
      '  4. 或通过参数传入：--cli <Source2Viewer-CLI.exe 路径>',
    ].join('\n'));
  }
  if (!fs.existsSync(vpkPath)) throw new Error('VPK 不存在: ' + vpkPath);
  fs.mkdirSync(previewDir, { recursive: true });
  for (const a of ASSETS) {
    execFileSync(cliPath, ['-i', vpkPath, '-o', previewDir, '-d', '-f', a.vpkPath], { stdio: 'inherit' });
  }
}

const records = [];
let copied = 0;
for (const a of ASSETS) {
  const src = path.join(previewDir, a.previewRel);
  if (!fs.existsSync(src)) throw new Error('缺少源文件（请先解包到预览目录或加 --vpk）: ' + src);
  const dst = path.join(EDITOR_PUBLIC, a.dest);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const buf = fs.readFileSync(src);
  fs.writeFileSync(dst, buf);
  copied++;
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  records.push({
    priority: a.priority,
    file: a.dest,
    vpkPath: a.vpkPath,
    bytes: buf.length,
    sha256,
    source: 'local-vpk-only',
    role: a.role,
  });
}

const manifest = {
  generatedAt: new Date().toISOString(),
  note: '以下 11 张素材未在 deadlock-api 收录，系通过 Source2Viewer-CLI 从本地游戏 pak01_dir.vpk 解包收编（原字节落盘）。',
  count: records.length,
  assets: records,
};
fs.mkdirSync(path.dirname(MANIFEST_OUT), { recursive: true });
fs.writeFileSync(MANIFEST_OUT, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`已收编 VPK 独占素材 ${copied} 张 -> editor/public/assets/，清单写入 ${MANIFEST_OUT}`);
