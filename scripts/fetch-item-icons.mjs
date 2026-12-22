#!/usr/bin/env node
// 批量抓取 Deadlock 装备商店图（仅标准模式装备，英雄图暂不处理）
//
//   node fetch-item-icons.mjs [--force] [--refetch] [--cache <缓存目录>] [--out <输出目录>] [--concurrency 3]
//
// 流程（每件装备）：
//   1. 下载 data/items.json 里记录的 shopImage（PNG）；原始文件缓存在 .local/icon-cache/items/
//   2. 解码 -> alpha 处理：
//        alpha >= 200 的“边缘薄雾”一律拉成 255（去掉放大后的伪影）
//        alpha <  200 的真实透明区域（圆角/斜切角）原样保留
//   3. 若处理后已没有任何透明像素 -> 输出 RGB PNG（无 alpha，体积小）
//      否则 -> 输出 RGBA PNG（保留形状）
//   4. 回读校验：解码输出，RGB 逐像素与源图一致、alpha 与处理结果一致，必须完全相等
//   5. 写入 editor/public/assets/items/<开发名>.png，并记录到 data/icons.json
//
// 说明：
// - 不缩放、不量化、不转 JPEG，仅做 alpha 规整与 PNG 重编码，RGB 像素不变。
// - 源图在服务器上有多种编码变体（41KB/48KB 等），像素相同；这里只取 shopImage 地址。
// - 已存在且校验通过的图标默认跳过；游戏更新后加 --force 重新生成（--refetch 强制重新下载）。

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { decodePNG, encodeRGBPNG, encodeRGBAPNG, toOpaqueRGB } from './lib/png.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(SCRIPT_DIR, '..');
const DATA_DIR = path.join(SCRIPT_DIR, 'data');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) deadlock-builds-editor-icon-fetcher';
const ALPHA_SNAP = 200;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const argv = process.argv.slice(2);
let force = false, refetch = false, normalize = false, cacheDir = null, outDir = null, concurrency = 3;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--force') force = true;
  else if (a === '--refetch') { refetch = true; force = true; }
  else if (a === '--normalize') normalize = true;
  else if (a === '--cache') cacheDir = argv[++i];
  else if (a === '--out') outDir = argv[++i];
  else if (a === '--concurrency') concurrency = Math.max(1, Math.min(6, Number(argv[++i]) || 3));
}
const CACHE_DIR = cacheDir || path.join(PROJECT, '.local', 'icon-cache', 'items');
const OUT_DIR = outDir || path.join(PROJECT, 'editor', 'public', 'assets', 'items');
const MANIFEST = path.join(DATA_DIR, 'icons.json');
fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const loadManifest = () => { try { return JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); } catch (e) { return { icons: [] }; } };

async function download(url, cacheFile) {
  if (!refetch && fs.existsSync(cacheFile) && fs.statSync(cacheFile).size > 100) return fs.readFileSync(cacheFile);
  let lastErr;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(45000) });
      if (res.status === 429) {
        const wait = Math.max(8000, Number(res.headers.get('retry-after') || 0) * 1000);
        console.error('  [限流] 等待 ' + Math.round(wait / 1000) + 's: ' + url.split('/').pop());
        await sleep(wait);
        continue;
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 100) throw new Error('响应过小');
      if (buf[0] !== 0x89 || buf[1] !== 0x50) throw new Error('不是 PNG');
      fs.writeFileSync(cacheFile, buf);
      await sleep(120);
      return buf;
    } catch (e) {
      lastErr = e;
      if (attempt < 5) await sleep(1500 * attempt);
    }
  }
  throw new Error(url + ' 下载失败：' + (lastErr && lastErr.message));
}

function pixelEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const worker = async () => { while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx], idx); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// 把 RGBA 规整成 { pixels, hasAlpha }: alpha>=ALPHA_SNAP 拉成 255，其余保持
function normalizeAlpha(rgba, width, height) {
  const out = Buffer.from(rgba);
  let hasAlpha = false;
  let transparent = 0;
  for (let i = 3; i < out.length; i += 4) {
    const a = out[i];
    if (a >= ALPHA_SNAP) out[i] = 255;
    else { hasAlpha = true; if (a === 0) transparent++; }
  }
  return { pixels: out, hasAlpha, transparent };
}

const items = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'items.json'), 'utf8'));
if (!Array.isArray(items) || !items.length) throw new Error('data/items.json 为空');
const missingUrl = items.filter((x) => !x.shopImage);
if (missingUrl.length) console.error('[警告] 缺少 shopImage 地址: ' + missingUrl.map((x) => x.devName).join(', '));

const manifest = loadManifest();
const oldByDev = new Map((manifest.icons || []).map((x) => [x.devName, x]));
const nextIcons = [];
const failures = [];
const dims = {};
const modes = { original: 0, opaque: 0, 'alpha-preserved': 0 };
let fetched = 0, skipped = 0;

const startedAt = Date.now();
await mapLimit(items, concurrency, async (item) => {
  const devName = item.devName;
  const url = item.shopImage;
  const cacheFile = path.join(CACHE_DIR, devName + '.png');
  const outFile = path.join(OUT_DIR, devName + '.png');
  const relFile = path.relative(path.join(PROJECT, 'editor', 'public'), outFile).split(path.sep).join('/');
  if (!url) { failures.push({ devName, error: '缺少 shopImage' }); return; }

  const prev = oldByDev.get(devName);
  if (!force && prev && prev.sourceUrl === url && fs.existsSync(outFile) && sha256(fs.readFileSync(outFile)) === prev.outSha256) {
    skipped++;
    nextIcons.push(prev);
    return;
  }

  try {
    const raw = await download(url, cacheFile);
    fetched++;
    const src = decodePNG(raw);   // 校验可解码 + 读尺寸
    let minAlpha = 255, semiPixels = 0, fullyTransparent = 0;
    for (let i = 3; i < src.data.length; i += 4) {
      const a = src.data[i];
      if (a < minAlpha) minAlpha = a;
      if (a < 255) semiPixels++;
      if (a === 0) fullyTransparent++;
    }
    let outBuf = raw;
    let alphaMode = 'original';
    let transparentPixels = null;
    if (normalize) {
      const norm = normalizeAlpha(src.data, src.width, src.height);
      outBuf = norm.hasAlpha
        ? encodeRGBAPNG(src.width, src.height, norm.pixels)
        : encodeRGBPNG(src.width, src.height, toOpaqueRGB(norm.pixels, src.width, src.height));
      const check = decodePNG(outBuf);
      if (check.width !== src.width || check.height !== src.height) throw new Error('输出尺寸不一致');
      if (!pixelEqual(check.data, norm.pixels)) throw new Error('重编码后 RGBA 与规整结果不一致');
      alphaMode = norm.hasAlpha ? 'alpha-preserved' : 'opaque';
      transparentPixels = norm.transparent;
      modes[alphaMode]++;
    } else {
      modes.original++;
    }
    fs.writeFileSync(outFile, outBuf);
    dims[src.width + 'x' + src.height] = (dims[src.width + 'x' + src.height] || 0) + 1;
    nextIcons.push({
      kind: 'item',
      devName,
      englishName: item.englishName,
      zhName: item.zhName,
      category: item.category,
      tier: item.tier,
      file: relFile,
      sourceUrl: url,
      srcBytes: raw.length,
      srcSha256: sha256(raw),
      outBytes: outBuf.length,
      outSha256: sha256(outBuf),
      width: src.width,
      height: src.height,
      alphaMode,
      alphaStats: { minAlpha, semiTransparentPixels: semiPixels, fullyTransparentPixels: fullyTransparent },
      normalized: normalize,
    });
  } catch (e) {
    failures.push({ devName, error: String(e && e.message || e) });
  }
});

nextIcons.sort((a, b) => a.devName.localeCompare(b.devName));
const manifestOut = {
  generatedAt: new Date().toISOString(),
  note: normalize
    ? '装备商店图（标准模式，--normalize）：RGB 未改动；alpha>=200 的薄边拉为不透明，真实透明区域保留。'
    : '装备商店图（标准模式，原样）：直接保存服务器 PNG 原始字节，未做任何修改。',
  count: nextIcons.length,
  icons: nextIcons,
};
fs.writeFileSync(MANIFEST, JSON.stringify(manifestOut, null, 2) + '\n', 'utf8');

const totalSrc = nextIcons.reduce((n, x) => n + (x.srcBytes || 0), 0);
const totalOut = nextIcons.reduce((n, x) => n + (x.outBytes || 0), 0);
console.log('');
console.log('装备图标: 共 ' + items.length + ' 件，成功 ' + nextIcons.length + '（下载/生成 ' + fetched + ' / 跳过 ' + skipped + '），失败 ' + failures.length);
console.log('模式: 原样 ' + modes.original + ' 张，不透明 RGB ' + modes.opaque + ' 张，保留透明 RGBA ' + modes['alpha-preserved'] + ' 张');
const withTransparent = nextIcons.filter((x) => x.alphaStats && x.alphaStats.fullyTransparentPixels > 0).length;
const withSemi = nextIcons.filter((x) => x.alphaStats && x.alphaStats.semiTransparentPixels > 0).length;
console.log('透明情况: 含真透明像素(alpha=0) ' + withTransparent + ' 张，含半透明像素 ' + withSemi + ' 张');
console.log('输出尺寸分布: ' + JSON.stringify(dims));
console.log('源图合计 ' + Math.round(totalSrc / 1024) + ' KB -> 输出合计 ' + Math.round(totalOut / 1024) + ' KB');
console.log('输出目录: ' + OUT_DIR);
console.log('清单: ' + MANIFEST + '（' + (Date.now() - startedAt) + ' ms）');
if (failures.length) {
  console.error('');
  for (const f of failures) console.error('[失败] ' + f.devName + ' :: ' + f.error);
}
if (failures.length || nextIcons.length !== items.length) {
  console.error('');
  console.error('未全部完成：成功 ' + nextIcons.length + '，预期 ' + items.length);
  process.exit(1);
}
console.log('');
console.log('全部完成：' + nextIcons.length + ' 张图标，RGB/alpha 校验通过。');
