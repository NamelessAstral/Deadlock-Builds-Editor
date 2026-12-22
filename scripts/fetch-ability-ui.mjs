#!/usr/bin/env node
// 抓取 Deadlock 技能加点界面与技能信息卡片 UI 素材（2026 现行无后缀版，不留旧图）
//
//   node fetch-ability-ui.mjs [--force] [--refetch] [--cache <缓存目录>] [--concurrency 3]
//
// 分目录存放：
//   - editor/public/assets/ability-ui/upgrade/   AP/解锁图标、pip 指示点、锁图标
//   - editor/public/assets/ability-ui/frames/    技能槽位与 0–3 级主动/被动外框
//   - editor/public/assets/ability-ui/tooltip/   技能信息卡片底纹、斜纹与升级标记小图
//
// 说明：
//   - 技能悬浮卡片上的数值图标直接复用 editor/public/assets/properties/（已由 fetch-shop-assets.mjs 抓取，21/21 命中）。
//   - 悬浮卡片四向箭头复用 editor/public/assets/tooltips/tooltip_arrow_*.svg。
//   - 技能在 API 中没有独立整张底图，由样式 + ability_upgrade_bg_tile.png + ap_hud_upgrade_backer.svg 组合。
//
// 清单输出：
//   - scripts/data/ability-ui-assets.json

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(SCRIPT_DIR, '..');
const DATA_DIR = path.join(SCRIPT_DIR, 'data');
const ASSETS_DIR = path.join(PROJECT, 'editor', 'public', 'assets', 'ability-ui');
const API_BASE = 'https://api.deadlock-api.com/v1/assets';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) deadlock-builds-editor-ability-ui-fetcher';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

const argv = process.argv.slice(2);
let force = false, refetch = false, cacheDir = null, concurrency = 3;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--force') force = true;
  else if (a === '--refetch') { refetch = true; force = true; }
  else if (a === '--cache') cacheDir = argv[++i];
  else if (a === '--concurrency') concurrency = Math.max(1, Math.min(6, Number(argv[++i]) || 3));
}
const CACHE_DIR = cacheDir || path.join(PROJECT, '.local', 'api-cache');
fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------------- 校验工具 ----------------
function pngInfo(buf) {
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('不是有效 PNG');
  const type = buf.toString('ascii', 12, 16);
  if (type !== 'IHDR') throw new Error('缺少 IHDR');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), colorType: buf[25] };
}

function validateAsset(ext, buf) {
  if (ext === '.png') return { kind: 'png', ...pngInfo(buf) };
  if (ext === '.svg') {
    const head = buf.slice(0, 600).toString('utf8');
    if (head.indexOf('<svg') < 0) throw new Error('不是有效 SVG');
    return { kind: 'svg' };
  }
  throw new Error('未知格式: ' + ext);
}

// ---------------- 网络拉取（缓存 / 重试 / 429 退避） ----------------
async function readOrFetchJson(endpoint, cacheName, maxAgeDays = 7) {
  const cacheFile = path.join(CACHE_DIR, cacheName);
  if (!refetch && fs.existsSync(cacheFile)) {
    const st = fs.statSync(cacheFile);
    if ((Date.now() - st.mtimeMs) < maxAgeDays * 86400000 && st.size > 100) {
      try { return JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch (e) {}
    }
  }
  const url = API_BASE + '/' + endpoint;
  let lastErr;
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(60000) });
      if (res.status === 429) {
        const ra = Number(res.headers.get('retry-after') || 0);
        await sleep(Math.max(8000, ra * 1000));
        continue;
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      const parsed = JSON.parse(text);
      fs.writeFileSync(cacheFile, text, 'utf8');
      return parsed;
    } catch (e) {
      lastErr = e;
      if (attempt < 6) await sleep(2000 * attempt);
    }
  }
  throw new Error(url + ' 抓取失败: ' + (lastErr && lastErr.message));
}

async function downloadBuffer(url, ext) {
  let lastErr;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(45000) });
      if (res.status === 429) {
        const ra = Number(res.headers.get('retry-after') || 0);
        await sleep(Math.max(8000, ra * 1000));
        continue;
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      validateAsset(ext, buf);
      return buf;
    } catch (e) {
      lastErr = e;
      if (attempt < 5) await sleep(1500 * attempt);
    }
  }
  throw new Error(url + ' 下载失败: ' + (lastErr && lastErr.message));
}

function walkMap(obj, prefix, map) {
  for (const [k, v] of Object.entries(obj || {})) {
    const p = prefix ? prefix + '/' + k : k;
    if (typeof v === 'string') map.set(p, v);
    else if (v && typeof v === 'object') walkMap(v, p, map);
  }
  return map;
}

// ---------------- 目标清单（精确路径，只抓现行无后缀版；已剔除现行 Panorama UI 0 引用的 17 个古早/冗余素材） ----------------
const TARGETS = {
  upgrade: {
    icons: [
      'hud/ap_icon.svg',
      'hud/unlock_icon.svg',
      'hud/icons/icon_ultimate.svg',
      'upgrades/lock_icon.svg',
    ],
    images: [
      'hud/ability_point_indicator.png',
      'hud/ability_point_indicator_active.png',
      'hud/ability_upgrade_check.png',
      'hud/ap_icon.png',
      'hud/hero_ability_pip_empty.png',
      'hud/hero_ability_pip_upgraded.png',
      'hud/shop_ability_upgrades_lock_icon.png',
      'hud/core/locked_icon.png',
    ],
  },
  frames: {
    icons: [
      'hud/core/ability_active_backer.svg',
      'hud/core/ability_frame_0.svg',
      'hud/core/ability_frame_1.svg',
      'hud/core/ability_frame_2.svg',
      'hud/core/ability_frame_3.svg',
      'hud/core/ability_frame_standard.svg',
      'hud/core/ability_frame_passive_0.svg',
      'hud/core/ability_frame_passive_1.svg',
      'hud/core/ability_frame_passive_2.svg',
      'hud/core/ability_frame_passive_3.svg',
      'hud/core/ability_static_frame_border.svg',
      'hud/core/ability_static_frame_icon.svg',
      'hud/core/ability_static_frame_icon_tex.svg',
    ],
    images: [
      'hud/core/ability_sub_frame.png',
    ],
  },
  tooltip: {
    icons: [
      'textures/diagonal_stripes.svg',
    ],
    images: [
      'upgrades/ability_upgrade_bg_tile.png',
      'upgrades/arrow_delta.png',
      'upgrades/upgrade_active.png',
      'upgrades/upgrade_active_gold.png',
      'upgrades/upgrade_passive.png',
      'upgrades/upgrade_infinite.png',
      'upgrades/upgrade_shield.png',
      'upgrades/infinity.png',
      'upgrades/checkmark_purchased.png',
      'upgrades/recommended_star.png',
    ],
  },
};

// ---------------- 加载元数据并解析精确路径 ----------------
console.log('读取 API 元数据（缓存目录: ' + CACHE_DIR + '）...');
const iconsMap = walkMap(await readOrFetchJson('icons', 'api-icons.json'), '', new Map());
const imagesMap = walkMap(await readOrFetchJson('images', 'api-images.json'), '', new Map());

const GROUPS = {
  upgrade: { dir: path.join(ASSETS_DIR, 'upgrade'), relPrefix: 'assets/ability-ui/upgrade/', items: [] },
  frames: { dir: path.join(ASSETS_DIR, 'frames'), relPrefix: 'assets/ability-ui/frames/', items: [] },
  tooltip: { dir: path.join(ASSETS_DIR, 'tooltip'), relPrefix: 'assets/ability-ui/tooltip/', items: [] },
};

const tasks = [];
const missingPaths = [];

for (const [groupKey, spec] of Object.entries(TARGETS)) {
  const g = GROUPS[groupKey];
  fs.mkdirSync(g.dir, { recursive: true });
  const seenFiles = new Map();

  for (const [treeName, treeMap, list] of [
    ['icons', iconsMap, spec.icons || []],
    ['images', imagesMap, spec.images || []],
  ]) {
    for (const rel of list) {
      const url = treeMap.get(rel);
      if (!url) {
        missingPaths.push(treeName + '/' + rel);
        continue;
      }
      const fileName = rel.split('/').pop();
      const prev = seenFiles.get(fileName);
      if (prev && prev !== url) {
        throw new Error('目录 ' + groupKey + ' 存在同名冲突: ' + fileName + '\n  1) ' + prev + '\n  2) ' + url);
      }
      if (prev) continue;
      seenFiles.set(fileName, url);
      tasks.push({ groupKey, g, fileName, sourceUrl: url, apiPath: treeName + '/' + rel });
    }
  }
}

if (missingPaths.length) {
  console.error('以下精确路径在 API 缓存中缺失：');
  for (const m of missingPaths) console.error('  - ' + m);
  process.exit(1);
}

// ---------------- 并发下载并原样保存 ----------------
console.log('待处理技能界面素材总数: ' + tasks.length + '（并发=' + concurrency + '）');
let cursor = 0, downloaded = 0, skipped = 0;
const errors = [];

async function worker() {
  while (true) {
    const idx = cursor++;
    if (idx >= tasks.length) return;
    const t = tasks[idx];
    const ext = path.extname(t.fileName).toLowerCase();
    const outPath = path.join(t.g.dir, t.fileName);
    try {
      let buf = null, info = null;
      if (!force && fs.existsSync(outPath) && fs.statSync(outPath).size > 20) {
        try {
          const existing = fs.readFileSync(outPath);
          info = validateAsset(ext, existing);
          buf = existing;
          skipped++;
        } catch (e) { buf = null; }
      }
      if (!buf) {
        buf = await downloadBuffer(t.sourceUrl, ext);
        info = validateAsset(ext, buf);
        fs.writeFileSync(outPath, buf);
        downloaded++;
        await sleep(80);
      }
      t.g.items.push({
        fileName: t.fileName,
        file: t.g.relPrefix + t.fileName,
        apiPath: t.apiPath,
        sourceUrl: t.sourceUrl,
        format: info.kind,
        bytes: buf.length,
        sha256: sha256(buf),
        ...(info.kind === 'png' ? { width: info.width, height: info.height, colorType: info.colorType } : {}),
      });
    } catch (e) {
      errors.push('[' + t.groupKey + '] ' + t.fileName + ': ' + e.message);
    }
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));

for (const g of Object.values(GROUPS)) {
  g.items.sort((a, b) => a.fileName.localeCompare(b.fileName));
}

// 检查输出目录是否有清单外文件（同时认可解包独占素材清单 vpk-exclusive-assets.json 里的文件）
const vpkAllowed = new Set();
try {
  const vpkM = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'vpk-exclusive-assets.json'), 'utf8'));
  for (const a of (vpkM.assets || [])) {
    if (a.file) vpkAllowed.add(a.file.replace(/\\/g, '/'));
  }
} catch (e) {}
const extraWarnings = [];
for (const g of Object.values(GROUPS)) {
  const expected = new Set(g.items.map((x) => x.fileName));
  for (const f of fs.readdirSync(g.dir)) {
    if (!expected.has(f) && !vpkAllowed.has(g.relPrefix + f)) extraWarnings.push(g.relPrefix + f);
  }
}

// ---------------- 写入清单 ----------------
const counts = {};
let totalFiles = 0, totalBytes = 0;
for (const [k, g] of Object.entries(GROUPS)) {
  const b = g.items.reduce((s, x) => s + x.bytes, 0);
  counts[k] = { files: g.items.length, bytes: b };
  totalFiles += g.items.length;
  totalBytes += b;
}

const manifest = {
  generatedAt: new Date().toISOString(),
  note: '2026 现行无后缀版技能加点界面与技能信息卡片 UI 素材清单（原样字节）；数值图标复用 assets/properties/，箭头复用 assets/tooltips/',
  counts: { ...counts, totalFiles, totalBytes },
  groups: Object.fromEntries(Object.entries(GROUPS).map(([k, g]) => [k, g.items])),
};

const manifestPath = path.join(DATA_DIR, 'ability-ui-assets.json');
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

console.log('');
console.log('已写入清单: ' + manifestPath);
console.log('本次下载: ' + downloaded + ' | 复用已有: ' + skipped + ' | 总文件: ' + totalFiles + ' (' + (totalBytes / 1024).toFixed(1) + ' KB)');
for (const [k, c] of Object.entries(counts)) {
  console.log('  ' + k.padEnd(10) + String(c.files).padStart(4) + ' 个文件  ' + (c.bytes / 1024).toFixed(1).padStart(8) + ' KB  -> ' + GROUPS[k].relPrefix);
}
if (extraWarnings.length) {
  console.log('');
  console.log('[警告] 输出目录存在清单外文件（' + extraWarnings.length + '）：');
  for (const w of extraWarnings) console.log('  ' + w);
}
if (errors.length) {
  console.error('');
  console.error('存在 ' + errors.length + ' 个错误：');
  for (const e of errors) console.error('  [错误] ' + e);
  process.exit(1);
}
console.log('\n完成。');
