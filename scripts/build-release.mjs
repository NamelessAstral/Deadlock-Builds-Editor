#!/usr/bin/env node
// 打包 Windows x64 绿色便携版（WebView2 原生薄壳 + 便携 node.exe + 精简 editor 运行时）
//
// 用法：
//   node scripts/build-release.mjs [--version <semver>] [--node <node.exe 路径>] [--out <输出目录>] [--skip-build]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));

const args = process.argv.slice(2);
let version = pkg.version || '1.0.0';
let nodeExe = process.execPath;
let outDir = path.join(REPO_ROOT, '.local', 'release');
let skipBuild = false;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--version') version = String(args[++i] || version).replace(/^v/i, '');
  else if (a === '--node') nodeExe = path.resolve(args[++i]);
  else if (a === '--out') outDir = path.resolve(args[++i]);
  else if (a === '--skip-build') skipBuild = true;
}

if (!fs.existsSync(nodeExe) || path.basename(nodeExe).toLowerCase() !== 'node.exe') {
  throw new Error(`--node 必须指向有效的 Windows node.exe，当前为: ${nodeExe}`);
}

const csproj = path.join(REPO_ROOT, 'launcher', 'DeadlockBuildsEditor.csproj');
if (!skipBuild) {
  console.log('1/4 编译 WebView2 桌面壳...');
  execFileSync('dotnet', ['build', csproj, '-c', 'Release', '--nologo'], { cwd: REPO_ROOT, stdio: 'inherit' });
} else {
  console.log('1/4 跳过编译（--skip-build）');
}

const launcherOut = path.join(REPO_ROOT, 'launcher', 'bin', 'Release', 'net48');
const requiredBins = [
  'DeadlockBuildsEditor.exe',
  'Microsoft.Web.WebView2.Core.dll',
  'Microsoft.Web.WebView2.WinForms.dll',
  'WebView2Loader.dll',
];
for (const f of requiredBins) {
  const fp = path.join(launcherOut, f);
  if (!fs.existsSync(fp)) throw new Error(`缺少编译产物: ${fp}`);
}

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function walkFilesRecursive(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFilesRecursive(full, out);
    else if (ent.isFile()) out.push(full);
  }
  return out;
}

// 与 launcher/Updater.cs ComputeAssetsContentHash 严格对齐：
// 小写 POSIX 相对路径按码点序（Ordinal）排序，拼接 "${rel}:${sha256}\n" 后计算 UTF-8 SHA256
function computeAssetsContentHash(assetsDir) {
  const files = walkFilesRecursive(assetsDir, []);
  const entries = files.map((fp) => ({
    rel: path.relative(assetsDir, fp).split(path.sep).join('/').toLowerCase(),
    sha: sha256File(fp),
  }));
  entries.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  const h = crypto.createHash('sha256');
  for (const e of entries) {
    h.update(`${e.rel}:${e.sha}\n`, 'utf8');
  }
  return { contentHash: h.digest('hex'), fileCount: entries.length };
}

function createZipFromDir(srcDir, dstZip, includeBaseDir) {
  if (fs.existsSync(dstZip)) fs.rmSync(dstZip, { force: true });
  const psLines = [
    "$ProgressPreference = 'SilentlyContinue'",
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.IO.Compression',
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    `$src = '${srcDir.replace(/'/g, "''")}'`,
    `$dst = '${dstZip.replace(/'/g, "''")}'`,
    `$inc = $${includeBaseDir ? 'true' : 'false'}`,
    '[System.IO.Compression.ZipFile]::CreateFromDirectory($src, $dst, [System.IO.Compression.CompressionLevel]::Optimal, $inc)',
  ].join('\r\n');
  const encoded = Buffer.from(psLines, 'utf16le').toString('base64');
  execFileSync('powershell', ['-NoProfile', '-EncodedCommand', encoded], { stdio: 'inherit' });
}

const folderName = 'Deadlock-Builds-Editor';
const bundleName = `Deadlock-Builds-Editor-v${version}-win-x64`;
const coreZipName = `Deadlock-Builds-Editor-v${version}-core.zip`;
const assetsZipName = `Deadlock-Builds-Editor-v${version}-assets.zip`;
const stageDir = path.join(outDir, folderName);
const zipPath = path.join(outDir, `${bundleName}.zip`);
const shaPath = `${zipPath}.sha256`;
const coreZipPath = path.join(outDir, coreZipName);
const assetsZipPath = path.join(outDir, assetsZipName);
const manifestPath = path.join(outDir, 'update-manifest.json');

console.log(`2/4 在临时目录组装干净便携包: ${bundleName} (内部目录: ${folderName})`);
fs.mkdirSync(outDir, { recursive: true });
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dbe-release-'));
const tmpStage = path.join(tmpRoot, folderName);
const tmpCore = path.join(tmpRoot, 'core');
const tmpAssets = path.join(tmpRoot, 'assets');
try {
  fs.mkdirSync(path.join(tmpStage, 'runtime'), { recursive: true });
  fs.mkdirSync(path.join(tmpStage, 'app'), { recursive: true });

  // 桌面壳与 WebView2 运行库
  for (const f of requiredBins) {
    fs.copyFileSync(path.join(launcherOut, f), path.join(tmpStage, f));
  }

  // 便携 node.exe
  fs.copyFileSync(nodeExe, path.join(tmpStage, 'runtime', 'node.exe'));

  // 精简编辑器后端与前端（严格排除 config.json / backups / test / *.lnk / cmd / README）
  fs.copyFileSync(path.join(REPO_ROOT, 'editor', 'server.mjs'), path.join(tmpStage, 'app', 'server.mjs'));
  fs.copyFileSync(path.join(REPO_ROOT, 'editor', 'config.example.json'), path.join(tmpStage, 'app', 'config.example.json'));
  fs.cpSync(path.join(REPO_ROOT, 'editor', 'lib'), path.join(tmpStage, 'app', 'lib'), { recursive: true });
  fs.cpSync(path.join(REPO_ROOT, 'editor', 'public'), path.join(tmpStage, 'app', 'public'), { recursive: true });

  // 中文使用说明
  const readmeTxt = [
    `Deadlock 离线配装编辑器 v${version}（Windows x64 便携版）`,
    '================================================',
    '',
    '【使用方法】',
    '1. 完整解压本压缩包到任意文件夹（不要直接在压缩包内双击运行）。',
    '2. 编辑配装前务必先完全关闭 Deadlock 游戏客户端！',
    '   （游戏只在启动时读取一次 cached_hero_builds.kv3，运行期间不会重新加载外部改动；',
    '    且游戏内一旦修改配装或触发回写/云同步，就会用内存里的旧数据覆盖磁盘文件。）',
    '3. 双击 DeadlockBuildsEditor.exe 启动编辑器（无需安装 Node.js）。',
    '4. 改完后点击左侧栏「保存」，再启动游戏即可加载。',
    '',
    '【首次启动提示（Windows SmartScreen）】',
    '由于本项目为免费开源工具、未购买商业代码签名证书，首次双击时',
    'Windows 可能会弹出“Windows 已保护你的电脑”蓝色提示框。',
    '请点击「更多信息」->「仍要运行」即可。',
    '（源代码与构建流程全部公开在 GitHub 仓库，可自行核验或重编。）',
    '',
    '【版本升级提示】',
    '支持在编辑器左侧栏顶部点击版本号按钮检查并一键增量更新。',
    '解压后的 Deadlock-Builds-Editor 文件夹不带版本号，升级后无需改名或搬运配置。',
    '配置文件 config.json 与默认备份目录 backups\\ 均保存在 %LOCALAPPDATA%\\DeadlockBuildsEditor\\，',
    '手动覆盖解压新版同样无需复制配置（首次启动会自动迁移旧版 exe 同目录的 config.json 和 backups\\）。',
    '',
    '【项目主页与问题反馈】',
    'https://github.com/NamelessAstral/Deadlock-Builds-Editor',
    '',
    '注：本工具为非官方社区工具，游戏美术与音效版权归 Valve Corporation 所有。',
    '',
  ].join('\r\n');
  fs.writeFileSync(path.join(tmpStage, '使用说明.txt'), '\uFEFF' + readmeTxt, 'utf8');

  // 计算 runtime 与 assets 哈希并写入 app/version.json
  const publishedAt = new Date().toISOString();
  const runtimeHash = sha256File(path.join(tmpStage, 'runtime', 'node.exe'));
  const { contentHash: assetsHash, fileCount: assetsFileCount } = computeAssetsContentHash(
    path.join(tmpStage, 'app', 'public', 'assets')
  );
  const versionMeta = { version, publishedAt, assetsHash, runtimeHash };
  fs.writeFileSync(path.join(tmpStage, 'app', 'version.json'), JSON.stringify(versionMeta, null, 2) + '\n', 'utf8');

  // 组装 core（排除 runtime/ 与 app/public/assets/）与 assets（仅 app/public/assets/）
  fs.mkdirSync(tmpCore, { recursive: true });
  for (const name of fs.readdirSync(tmpStage)) {
    if (name === 'runtime') continue;
    fs.cpSync(path.join(tmpStage, name), path.join(tmpCore, name), { recursive: true });
  }
  fs.rmSync(path.join(tmpCore, 'app', 'public', 'assets'), { recursive: true, force: true });

  fs.mkdirSync(path.join(tmpAssets, 'app', 'public'), { recursive: true });
  fs.cpSync(path.join(tmpStage, 'app', 'public', 'assets'), path.join(tmpAssets, 'app', 'public', 'assets'), { recursive: true });

  console.log(`3/4 压缩生成 Zip（全量 / 核心增量 / 素材增量）...`);
  createZipFromDir(tmpStage, zipPath, true);
  createZipFromDir(tmpCore, coreZipPath, false);
  createZipFromDir(tmpAssets, assetsZipPath, false);

  console.log(`4/4 计算 SHA256 并生成 update-manifest.json...`);
  const fullStat = fs.statSync(zipPath);
  const coreStat = fs.statSync(coreZipPath);
  const assetsStat = fs.statSync(assetsZipPath);
  const fullSha = sha256File(zipPath);
  const coreSha = sha256File(coreZipPath);
  const assetsSha = sha256File(assetsZipPath);
  fs.writeFileSync(shaPath, `${fullSha}  ${path.basename(zipPath)}\n`, 'utf8');

  const manifest = {
    schemaVersion: 1,
    version,
    tag: `v${version}`,
    publishedAt,
    releaseUrl: `https://github.com/NamelessAstral/Deadlock-Builds-Editor/releases/tag/v${version}`,
    core: {
      file: coreZipName,
      size: coreStat.size,
      sha256: coreSha,
    },
    assets: {
      file: assetsZipName,
      size: assetsStat.size,
      sha256: assetsSha,
      contentHash: assetsHash,
      fileCount: assetsFileCount,
    },
    runtime: {
      sha256: runtimeHash,
    },
    full: {
      file: `${bundleName}.zip`,
      size: fullStat.size,
      sha256: fullSha,
      rootDir: folderName,
    },
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  // 同步更新本地展开目录（若已存在则保留用户的 config.json 与 backups/）
  if (!fs.existsSync(stageDir)) {
    fs.cpSync(tmpStage, stageDir, { recursive: true });
  } else {
    fs.cpSync(path.join(tmpStage, 'app'), path.join(stageDir, 'app'), { recursive: true, force: true });
    fs.copyFileSync(path.join(tmpStage, '使用说明.txt'), path.join(stageDir, '使用说明.txt'));
    let locked = false;
    const syncFile = (src, dst) => {
      try {
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(src, dst);
      } catch (e) {
        if (e && (e.code === 'EPERM' || e.code === 'EBUSY')) {
          locked = true;
        } else {
          throw e;
        }
      }
    };
    for (const f of requiredBins) {
      syncFile(path.join(tmpStage, f), path.join(stageDir, f));
    }
    syncFile(path.join(tmpStage, 'runtime', 'node.exe'), path.join(stageDir, 'runtime', 'node.exe'));
    if (locked) {
      console.log('  [提示] 检测到程序可能正在运行，已保留现有运行文件并更新 app/ 与 .zip，重启编辑器后生效。');
    } else {
      console.log('  [提示] 已同步更新本地目录（保留现有 config.json 与 backups/）。');
    }
  }

  console.log('');
  console.log(`打包完成！`);
  console.log(`  目录: ${stageDir}`);
  console.log(`  全量包: ${zipPath} (${(fullStat.size / 1024 / 1024).toFixed(2)} MB)`);
  console.log(`  核心包: ${coreZipPath} (${(coreStat.size / 1024 / 1024).toFixed(2)} MB)`);
  console.log(`  素材包: ${assetsZipPath} (${(assetsStat.size / 1024 / 1024).toFixed(2)} MB)`);
  console.log(`  清单: ${manifestPath}`);
  console.log(`  SHA256 (full): ${fullSha}`);
  console.log(`  assetsHash (${assetsFileCount} files): ${assetsHash}`);
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
