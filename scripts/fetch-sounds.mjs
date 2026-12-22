#!/usr/bin/env node
// 抓取 Deadlock 商店与技能加点实装音效（66 个 44.1kHz 128kbps 原版 MP3：64 双声道 + 2 单声道）
//
//   node fetch-sounds.mjs [--force] [--refetch] [--cache <目录>] [--out <目录>] [--concurrency 3] [--proxy <代理URL> | --no-proxy]
//
// 说明：
//   - 仅抓取经实机/VPK 核验并在编辑器实装的 66 个音效；
//   - 严格排除已确认弃用的 ui_shop_purchase_item_01..04；
//   - 本地已有有效 MP3 时优先复用并互相同步（不走网络），传 --force / --refetch 时重新下载；
//   - 默认优先读取环境变量 HTTPS_PROXY / HTTP_PROXY（无代理时内置 fetch 直连；可用 --proxy <url> 指定代理或 --no-proxy 强制直连）。
//
// 输出：
//   - editor/public/assets/sounds/<key>.mp3（66 个扁平化文件供离线编辑器直读）
//   - .local/sound-cache/<分组>/<key>.mp3（分类缓存目录，已被 .gitignore 忽略）
//   - scripts/data/shop-sounds.json（完整哈希、音频参数与来源清单）

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(SCRIPT_DIR, '..');
const DATA_DIR = path.join(SCRIPT_DIR, 'data');
const API_CACHE_DIR = path.join(PROJECT, '.local', 'api-cache');
const API_URL = 'https://api.deadlock-api.com/v1/assets/sounds';
const SOUND_URL_BASE = 'https://assets-bucket.deadlock-api.com/assets-api-res/sounds/ui/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) deadlock-builds-editor-shop-sound-fetcher';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

const EXCLUDED_KEYS = new Set([
  'ui_shop_purchase_item_01',
  'ui_shop_purchase_item_02',
  'ui_shop_purchase_item_03',
  'ui_shop_purchase_item_04',
]);

function seqKeys(prefix, count) {
  const out = [];
  for (let i = 1; i <= count; i++) {
    out.push(`${prefix}${String(i).padStart(2, '0')}`);
  }
  return out;
}

const SOUND_SPECS = [
  ...seqKeys('ui_shop_mod_hover_weapon_', 11).map((key) => ({ key, group: '01_悬停_武器', event: 'UI.Shop.Mod.Hover.Weapon' })),
  ...seqKeys('ui_shop_mod_hover_vitality_', 10).map((key) => ({ key, group: '02_悬停_活力', event: 'UI.Shop.Mod.Hover.Vitality' })),
  ...seqKeys('ui_shop_mod_hover_spirit_', 11).map((key) => ({ key, group: '03_悬停_元灵', event: 'UI.Shop.Mod.Hover.Spirit' })),
  { key: 'ui_shop_panel_starred', group: '04_页签切换', event: 'UI.Shop.Mod.Starred.Click' },
  { key: 'ui_shop_panel_weapon', group: '04_页签切换', event: 'UI.Shop.Mod.Weapon.Click' },
  { key: 'ui_shop_panel_magic', group: '04_页签切换', event: 'UI.Shop.Mod.Magic.Click' },
  { key: 'ui_shop_panel_vitality', group: '04_页签切换', event: 'UI.Shop.Mod.Vitality.Click' },
  ...seqKeys('ui_shop_panel_page_', 6).map((key) => ({ key, group: '04_页签切换', event: 'UI.Shop.Mod.*.Click (track_2) / Search.Click' })),
  { key: 'ui_shop_autobuy_01', group: '05_购买与大件', event: 'UI.Shop.Mod.Activate' },
  { key: 'ui_shop_mod_purchase_t4_weapon', group: '05_购买与大件', event: 'UI.Shop.Mod.Activate.Weapon (track_2)' },
  { key: 'ui_shop_mod_purchase_t4_vitality', group: '05_购买与大件', event: 'UI.Shop.Mod.Activate.Vitality (track_2)' },
  { key: 'ui_shop_mod_purchase_t4_spirit', group: '05_购买与大件', event: 'UI.Shop.Mod.Activate.Spirit (track_2)' },
  { key: 'shop_activate', group: '06_出售与队列加删', event: 'World.Shop.Open' },
  { key: 'shop_deactivate', group: '06_出售与队列加删', event: 'World.Shop.Close' },
  { key: 'shop_open', group: '06_出售与队列加删', event: 'UI.Quickbuy.Add / UI.Quickbuy.DragDrop' },
  { key: 'shop_close', group: '06_出售与队列加删', event: 'UI.Quickbuy.Remove / UI.Quickbuy.DragMove' },
  ...seqKeys('ui_hud_upgrade_ability_', 4).map((key) => ({ key, group: '07_技能加点', event: 'UI.Shop.Ability.Train / Upgrade' })),
  ...seqKeys('ui_shop_open_', 6).map((key) => ({ key, group: '08_开关商店', event: 'UI.Shop.Enter' })),
  ...seqKeys('ui_shop_close_', 6).map((key) => ({ key, group: '08_开关商店', event: 'UI.Shop.Exit' })),
];

for (const item of SOUND_SPECS) {
  if (EXCLUDED_KEYS.has(item.key)) {
    throw new Error(`内部清单误包含已排除音效: ${item.key}`);
  }
}

const BITRATES_MPEG1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const SAMPLERATES_MPEG1 = [44100, 48000, 32000, 0];
const CHANNEL_MODES = ['Stereo', 'JointStereo', 'DualChannel', 'Mono'];

function mp3Info(buf) {
  if (!Buffer.isBuffer(buf) || buf.length <= 100) throw new Error('文件过小或为空');
  let off = 0;
  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    const tagSize = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
    off = 10 + tagSize;
  }
  while (off + 4 < buf.length && !(buf[off] === 0xff && (buf[off + 1] & 0xe0) === 0xe0)) {
    off++;
  }
  if (off + 4 >= buf.length) throw new Error('未找到有效 MPEG 音频同步帧');
  const b2 = buf[off + 2];
  const b3 = buf[off + 3];
  const bitrateKbps = BITRATES_MPEG1_L3[(b2 >> 4) & 0x0f] || 0;
  const sampleRate = SAMPLERATES_MPEG1[(b2 >> 2) & 0x03] || 0;
  const chModeIdx = (b3 >> 6) & 0x03;
  const channelMode = CHANNEL_MODES[chModeIdx] || 'Unknown';
  return {
    sampleRate,
    bitrateKbps,
    channelMode,
    channels: chModeIdx === 3 ? 1 : 2,
  };
}

const argv = process.argv.slice(2);
let force = false;
let refetch = false;
let cacheDir = null;
let outDir = null;
let proxyUrl = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || '';
let concurrency = 3;

for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--force') force = true;
  else if (a === '--refetch') { refetch = true; force = true; }
  else if (a === '--cache') cacheDir = argv[++i];
  else if (a === '--out') outDir = argv[++i];
  else if (a === '--proxy') proxyUrl = argv[++i];
  else if (a === '--no-proxy') proxyUrl = '';
  else if (a === '--concurrency') concurrency = Math.max(1, Math.min(6, Number(argv[++i]) || 3));
}

const CACHE_DIR = cacheDir || path.join(PROJECT, '.local', 'sound-cache');
const OUT_DIR = outDir || path.join(PROJECT, 'editor', 'public', 'assets', 'sounds');
const MANIFEST = path.join(DATA_DIR, 'shop-sounds.json');

fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(API_CACHE_DIR, { recursive: true });

async function httpGetBuffer(url) {
  if (proxyUrl) {
    const { stdout } = await execFileAsync('curl.exe', [
      '-sS', '-f', '-L', '-m', '45',
      '-x', proxyUrl,
      '-A', UA,
      url,
    ], { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024, windowsHide: true });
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

async function readLocalApiSoundsMap() {
  const cacheFile = path.join(API_CACHE_DIR, 'api-sounds.json');
  if (!refetch && fs.existsSync(cacheFile)) {
    const st = fs.statSync(cacheFile);
    if ((Date.now() - st.mtimeMs) < 7 * 86400000 && st.size > 1000) {
      try {
        const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
        return (parsed && parsed.ui) || null;
      } catch {}
    }
  }
  return null;
}

async function fetchApiSoundsMap() {
  const cached = await readLocalApiSoundsMap();
  if (cached) return cached;
  const cacheFile = path.join(API_CACHE_DIR, 'api-sounds.json');
  let lastErr;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const buf = await httpGetBuffer(API_URL);
      const text = buf.toString('utf8');
      const parsed = JSON.parse(text);
      fs.writeFileSync(cacheFile, text, 'utf8');
      return (parsed && parsed.ui) || {};
    } catch (e) {
      lastErr = e;
      if (attempt < 5) await sleep(e.retryAfterMs || (1500 * attempt));
    }
  }
  throw new Error(`${API_URL} 拉取失败: ${lastErr && lastErr.message}`);
}

async function downloadMp3(url) {
  let lastErr;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const buf = await httpGetBuffer(url);
      mp3Info(buf);
      return buf;
    } catch (e) {
      lastErr = e;
      if (attempt < 5) await sleep(e.retryAfterMs || (1500 * attempt));
    }
  }
  throw new Error(`${url} 下载失败: ${lastErr && lastErr.message}`);
}

function tryReadValidMp3(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    const buf = fs.readFileSync(filePath);
    const info = mp3Info(buf);
    return { buf, info };
  } catch {
    return null;
  }
}

async function main() {
  let apiUiMap = await readLocalApiSoundsMap();
  let reused = 0;
  let downloaded = 0;

  if (!force) {
    const needNetwork = SOUND_SPECS.some((spec) => {
      const outPath = path.join(OUT_DIR, `${spec.key}.mp3`);
      const cachePath = path.join(CACHE_DIR, spec.group, `${spec.key}.mp3`);
      return !tryReadValidMp3(outPath) && !tryReadValidMp3(cachePath);
    });
    if (needNetwork && !apiUiMap) {
      apiUiMap = await fetchApiSoundsMap();
    }
  } else {
    apiUiMap = await fetchApiSoundsMap();
  }

  const results = new Array(SOUND_SPECS.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= SOUND_SPECS.length) break;
      const spec = SOUND_SPECS[idx];
      const fileName = `${spec.key}.mp3`;
      const outPath = path.join(OUT_DIR, fileName);
      const cacheSubdir = path.join(CACHE_DIR, spec.group);
      const cachePath = path.join(cacheSubdir, fileName);
      fs.mkdirSync(cacheSubdir, { recursive: true });

      const url = (apiUiMap && apiUiMap[spec.key]) || `${SOUND_URL_BASE}${fileName}`;
      let buf = null;
      let info = null;

      if (!force) {
        const hitOut = tryReadValidMp3(outPath);
        const hitCache = !hitOut ? tryReadValidMp3(cachePath) : null;
        const hit = hitOut || hitCache;
        if (hit) {
          buf = hit.buf;
          info = hit.info;
          if (!fs.existsSync(outPath)) fs.writeFileSync(outPath, buf);
          if (!fs.existsSync(cachePath)) fs.writeFileSync(cachePath, buf);
          reused++;
        }
      }

      if (!buf) {
        buf = await downloadMp3(url);
        info = mp3Info(buf);
        fs.writeFileSync(cachePath, buf);
        fs.writeFileSync(outPath, buf);
        downloaded++;
      }

      results[idx] = {
        key: spec.key,
        group: spec.group,
        event: spec.event,
        file: path.posix.join('assets', 'sounds', fileName),
        cacheFile: path.posix.join(spec.group, fileName),
        url,
        bytes: buf.length,
        sha256: sha256(buf),
        sampleRate: info.sampleRate,
        bitrateKbps: info.bitrateKbps,
        channelMode: info.channelMode,
        channels: info.channels,
      };
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const totalBytes = results.reduce((sum, x) => sum + x.bytes, 0);
  const manifest = {
    generatedAt: new Date().toISOString(),
    source: `${API_URL} (ui.*) + soundevents/ui.vsndevts`,
    totalFiles: results.length,
    totalBytes,
    excludedKeys: [...EXCLUDED_KEYS],
    sounds: results,
  };
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2), 'utf8');

  console.log(`完成：共 ${results.length} 个音效（复用 ${reused}，新下 ${downloaded}），总体积 ${(totalBytes / 1024).toFixed(1)} KB`);
  console.log(`清单已写入：${MANIFEST}`);
}

main().catch((err) => {
  console.error('[抓商店音效 失败]', err && err.message ? err.message : err);
  process.exit(1);
});
