#!/usr/bin/env node
// 抓取 44 个可用英雄的头像素材（默认抓 hero.images.minimap_image = *_mm.png，加 --small 抓 icon_image_small = *_sm.png，绝不抓取改版前 *_psd.png）
//
//   node fetch-hero-avatars.mjs [--small] [--force] [--refetch] [--cache <目录>] [--out <目录>] [--concurrency 3] [--proxy http://127.0.0.1:7897]
//
// 核验口径：
//   - *_mm_psd.png（150x151，仅 26 个老英雄）= 小地图改版前旧素材，严格拒绝。
//   - hero.images.minimap_image（*_mm.png，50x50，可用英雄全覆盖）= 游戏现行最新小地图头像。
//   - hero.images.icon_image_small（*_sm.png，128x128，可用英雄全覆盖）= UI 列表/聊天用高清小头像。
//
// 输出：
//   - 默认：editor/public/assets/heroes/<devName>_mm.png + scripts/data/hero-minimap-icons.json
//   - --small：editor/public/assets/heroes/<devName>_sm.png + scripts/data/hero-small-icons.json

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);

function pngInfo(buf) {
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('不是有效 PNG');
  const type = buf.toString('ascii', 12, 16);
  if (type !== 'IHDR') throw new Error('缺少 IHDR');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), colorType: buf[25] };
}

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(SCRIPT_DIR, '..');
const DATA_DIR = path.join(SCRIPT_DIR, 'data');
const API_CACHE_DIR = path.join(PROJECT, '.local', 'api-cache');
const API_URL = 'https://api.deadlock-api.com/v1/assets/heroes';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) deadlock-builds-editor-hero-minimap-fetcher';
const MIN_PLAYABLE = 30;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

const argv = process.argv.slice(2);
let force = false;
let refetch = false;
let smallMode = false;
let cacheDir = null;
let outDir = null;
let proxyUrl = null;
let concurrency = 3;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--force') force = true;
  else if (a === '--refetch') { refetch = true; force = true; }
  else if (a === '--small') smallMode = true;
  else if (a === '--cache') cacheDir = argv[++i];
  else if (a === '--out') outDir = argv[++i];
  else if (a === '--proxy') proxyUrl = argv[++i];
  else if (a === '--concurrency') concurrency = Math.max(1, Math.min(6, Number(argv[++i]) || 3));
}

const MODE = smallMode
  ? {
      label: '高清小头像',
      field: 'icon_image_small',
      suffix: '_sm.png',
      cacheSubdir: 'heroes-sm',
      manifestName: 'hero-small-icons.json',
      note: '44 个可用英雄的高清小头像（仅抓取 hero.images.icon_image_small = *_sm.png，严格排除改版前 *_psd.png）；原样 PNG 字节保存。',
    }
  : {
      label: '小地图头像',
      field: 'minimap_image',
      suffix: '_mm.png',
      cacheSubdir: 'heroes',
      manifestName: 'hero-minimap-icons.json',
      note: '44 个可用英雄的最新小地图头像（仅抓取 hero.images.minimap_image = *_mm.png，已严格排除改版前的 *_mm_psd.png 旧素材）；原样 PNG 字节保存。',
    };

const CACHE_DIR = cacheDir || path.join(PROJECT, '.local', 'icon-cache', MODE.cacheSubdir);
const OUT_DIR = outDir || path.join(PROJECT, 'editor', 'public', 'assets', 'heroes');
const MANIFEST = path.join(DATA_DIR, MODE.manifestName);
fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(API_CACHE_DIR, { recursive: true });

async function httpGetBuffer(url) {
  if (proxyUrl) {
    const { stdout } = await execFileAsync('curl.exe', [
      '-sS', '-f', '-L', '-m', '30',
      '-x', proxyUrl,
      '-A', UA,
      url,
    ], { encoding: 'buffer', maxBuffer: 20 * 1024 * 1024, windowsHide: true });
    return stdout;
  }
  const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(45000) });
  if (res.status === 429) {
    const ra = Math.max(8, Number(res.headers.get('retry-after') || 0));
    const err = new Error('HTTP 429');
    err.retryAfterMs = ra * 1000;
    throw err;
  }
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return Buffer.from(await res.arrayBuffer());
}

async function readOrFetchHeroesJson() {
  const cacheFile = path.join(API_CACHE_DIR, 'api-heroes.json');
  if (!refetch && fs.existsSync(cacheFile)) {
    const st = fs.statSync(cacheFile);
    if (st.size > 1000) return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  }
  let lastErr;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const buf = await httpGetBuffer(API_URL);
      const text = buf.toString('utf8');
      const json = JSON.parse(text);
      fs.writeFileSync(cacheFile, text, 'utf8');
      return json;
    } catch (e) {
      lastErr = e;
      if (attempt < 5) await sleep(e.retryAfterMs || 2000 * attempt);
    }
  }
  throw new Error(API_URL + ' 拉取失败: ' + (lastErr && lastErr.message));
}

async function downloadPng(url, cacheFile) {
  if (!refetch && fs.existsSync(cacheFile) && fs.statSync(cacheFile).size > 100) {
    const cached = fs.readFileSync(cacheFile);
    pngInfo(cached);
    return cached;
  }
  let lastErr;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const buf = await httpGetBuffer(url);
      pngInfo(buf);
      fs.writeFileSync(cacheFile, buf);
      await sleep(100);
      return buf;
    } catch (e) {
      lastErr = e;
      if (attempt < 5) await sleep(e.retryAfterMs || 1500 * attempt);
    }
  }
  throw new Error(url + ' 下载失败: ' + (lastErr && lastErr.message));
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const worker = async () => { while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx], idx); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

function assertValidIconUrl(url, devName) {
  if (!url || typeof url !== 'string') throw new Error(devName + ' 缺少 images.' + MODE.field);
  const clean = url.split('?')[0];
  if (!clean.endsWith(MODE.suffix)) throw new Error(devName + ' ' + MODE.label + '不是现行 *' + MODE.suffix + ': ' + url);
  if (/_psd/i.test(clean) || /\.webp$/i.test(clean)) throw new Error(devName + ' 检测到旧版/非 PNG URL: ' + url);
}

const localHeroes = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'heroes.json'), 'utf8'));
const localById = new Map(localHeroes.map((h) => [Number(h.heroId), h]));

const apiHeroes = await readOrFetchHeroesJson();
const playable = apiHeroes
  .filter((h) => h && h.development_state === 'release')
  .sort((a, b) => Number(a.id) - Number(b.id));

if (playable.length < MIN_PLAYABLE) {
  throw new Error('可用英雄数量异常过少: ' + playable.length + '（熔断下限 ' + MIN_PLAYABLE + '）');
}

let prevManifest = { icons: [] };
try { prevManifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); } catch {}
const prevByDev = new Map((prevManifest.icons || []).map((x) => [x.devName, x]));

const nextIcons = [];
const failures = [];
let fetched = 0;
let skipped = 0;
const startedAt = Date.now();

await mapLimit(playable, concurrency, async (h) => {
  const devName = h.class_name;
  const url = h.images && h.images[MODE.field];
  try {
    assertValidIconUrl(url, devName);
    const localMeta = localById.get(Number(h.id)) || {};
    const fileName = devName + MODE.suffix;
    const cacheFile = path.join(CACHE_DIR, fileName);
    const outFile = path.join(OUT_DIR, fileName);
    const relFile = path.relative(path.join(PROJECT, 'editor', 'public'), outFile).split(path.sep).join('/');

    const prev = prevByDev.get(devName);
    if (!force && prev && prev.sourceUrl === url && fs.existsSync(outFile) && sha256(fs.readFileSync(outFile)) === prev.sha256) {
      skipped++;
      nextIcons.push(prev);
      return;
    }

    const buf = await downloadPng(url, cacheFile);
    const info = pngInfo(buf);
    fs.writeFileSync(outFile, buf);
    fetched++;
    nextIcons.push({
      heroId: Number(h.id),
      devName,
      englishName: h.name || localMeta.englishName || '',
      zhName: localMeta.zhName || '',
      file: relFile,
      sourceUrl: url,
      bytes: buf.length,
      sha256: sha256(buf),
      width: info.width,
      height: info.height,
      colorType: info.colorType,
    });
  } catch (e) {
    failures.push({ devName, error: String((e && e.message) || e) });
  }
});

nextIcons.sort((a, b) => a.heroId - b.heroId);
const manifestOut = {
  generatedAt: new Date().toISOString(),
  note: MODE.note,
  count: nextIcons.length,
  icons: nextIcons,
};
fs.writeFileSync(MANIFEST, JSON.stringify(manifestOut, null, 2) + '\n', 'utf8');

console.log('');
console.log(`英雄${MODE.label}: 共 ${playable.length} 个，成功 ${nextIcons.length}（下载 ${fetched} / 跳过 ${skipped}），失败 ${failures.length}`);
console.log(`清单: ${MANIFEST}（${Date.now() - startedAt} ms）`);
if (failures.length) {
  for (const f of failures) console.error(`[失败] ${f.devName} :: ${f.error}`);
  process.exit(1);
}
if (nextIcons.length !== playable.length) {
  console.error(`数量异常: ${nextIcons.length} vs ${playable.length}`);
  process.exit(1);
}
console.log(`全部完成：${nextIcons.length} 张最新英雄${MODE.label}校验通过。`);
