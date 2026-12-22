#!/usr/bin/env node
// 批量抓取英雄技能图标（只抓已发布/可用英雄；只有狼人保留开大变体）
//
//   node fetch-skill-icons.mjs [--force] [--refetch] [--cache <缓存目录>] [--out <输出目录>] [--concurrency 3]
//
// 规则（2026-12-05 定稿）：
//   - 只抓 data/abilities.json 里 playable=true 的英雄（当前 44 个）；
//   - 每个英雄 4 张主图（signature1..4 技能的 image 字段）；
//   - 唯一例外：狼人 hero_werewolf 开大后 1/2/3 技能会换一套图标，额外保留 3 张变体；
//   - 其他英雄的派生图/状态图一律不抓（节省空间）。
//   合计：44 × 4 + 3 = 179 张。
//
// 输出：原样 PNG 字节（不重编码）写到 editor/public/assets/skills/，
//       清单 data/skill-icons.json（按英雄分组）与 data/skill-icons-flat.json（扁平）。

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

// 技能图里有调色板 PNG（color type 3），这里只做签名 + IHDR 尺寸校验，不解码
function pngInfo(buf) {
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('不是有效 PNG');
  const type = buf.toString('ascii', 12, 16);
  if (type !== 'IHDR') throw new Error('缺少 IHDR');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), colorType: buf[25] };
}

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(SCRIPT_DIR, '..');
const DATA_DIR = path.join(SCRIPT_DIR, 'data');
const EDITOR = path.join(PROJECT, 'editor');
const API = 'https://api.deadlock-api.com/v1/assets';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) deadlock-builds-editor-skill-icon-fetcher';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

const argv = process.argv.slice(2);
let force = false, refetch = false, cacheDir = null, outDir = null, concurrency = 3;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--force') force = true;
  else if (a === '--refetch') { refetch = true; force = true; }
  else if (a === '--cache') cacheDir = argv[++i];
  else if (a === '--out') outDir = argv[++i];
  else if (a === '--concurrency') concurrency = Math.max(1, Math.min(6, Number(argv[++i]) || 3));
}
const CACHE_DIR = cacheDir || path.join(PROJECT, '.local', 'icon-cache', 'skills');
const OUT_DIR = outDir || path.join(EDITOR, 'public', 'assets', 'skills');
fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });
const MANIFEST = path.join(DATA_DIR, 'skill-icons.json');

// 唯一保留的变体：狼人开大后换的一套技能图标（slot 从 1 开始）
const WEREWOLF_VARIANTS = [
  { file: 'werewolf_bite.png', slot: 1, ability: 'ability_werewolf_frenzy', englishName: 'Go For The Throat', zhName: '直击要害', note: '开大后 1 技能图标' },
  { file: 'werewolf_wolfforward.png', slot: 2, ability: 'ability_werewolf_maulingleap', englishName: 'Mauling Leap', zhName: '撕咬跃击', note: '开大后 2 技能图标' },
  { file: 'werewolf_tailwhack.png', slot: 3, ability: 'ability_werewolf_cripplingslash', englishName: 'Tail Whack', zhName: '长尾猛击', note: '开大后 3 技能图标' },
];

// ---------------- 抓取工具（带缓存/重试/限速） ----------------
async function readOrFetchJson(url, cacheFile, maxAgeDays) {
  if (fs.existsSync(cacheFile)) {
    const st = fs.statSync(cacheFile);
    if (!refetch && (Date.now() - st.mtimeMs) < (maxAgeDays || 7) * 86400000 && st.size > 1000) return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  }
  let lastErr;
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(60000) });
      if (res.status === 429) { await sleep(Math.max(8000, Number(res.headers.get('retry-after') || 0) * 1000)); continue; }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      fs.writeFileSync(cacheFile, text);
      return JSON.parse(text);
    } catch (e) { lastErr = e; if (attempt < 6) await sleep(2000 * attempt); }
  }
  throw new Error(url + ' 抓取失败: ' + (lastErr && lastErr.message));
}
async function download(url, cacheFile) {
  if (!refetch && fs.existsSync(cacheFile) && fs.statSync(cacheFile).size > 100) return fs.readFileSync(cacheFile);
  let lastErr;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(45000) });
      if (res.status === 429) { await sleep(Math.max(8000, Number(res.headers.get('retry-after') || 0) * 1000)); continue; }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 100 || buf[0] !== 0x89 || buf[1] !== 0x50) throw new Error('不是有效 PNG');
      fs.writeFileSync(cacheFile, buf);
      await sleep(120);
      return buf;
    } catch (e) { lastErr = e; if (attempt < 5) await sleep(1500 * attempt); }
  }
  throw new Error(url + ' 下载失败: ' + (lastErr && lastErr.message));
}
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length); let i = 0;
  const worker = async () => { while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx], idx); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// ---------------- 数据准备 ----------------
const abilitiesData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'abilities.json'), 'utf8'));
const apiItems = await readOrFetchJson(API + '/items', path.join(CACHE_DIR, 'api-items.json'), 7);
const abilityAssets = apiItems.filter((x) => x.type === 'ability');
const byClass = new Map(abilityAssets.map((a) => [a.class_name, a]));

// ---------------- 收集图标列表（只含可用英雄的主图 + 狼人变体） ----------------
const plan = [];
const playable = abilitiesData.filter((h) => h.playable);
const missingBase = [];
for (const h of playable) {
  for (const s of h.abilities) {
    const asset = s.devName ? byClass.get(s.devName) : null;
    if (!asset || !asset.image) { missingBase.push(h.heroDevName + ' #' + s.slot + ' ' + s.devName); continue; }
    const f = asset.image.split('/').pop();
    plan.push({ heroId: h.heroId, heroDevName: h.heroDevName, heroEnglishName: h.heroEnglishName, role: 'base', slot: s.slot, devName: s.devName, englishName: s.englishName, zhName: s.zhName, note: '', file: f, sourceUrl: asset.image });
  }
  if (h.heroDevName === 'hero_werewolf') {
    for (const v of WEREWOLF_VARIANTS) {
      const asset = byClass.get(v.ability);
      const srcUrl = asset && asset.image ? asset.image : 'https://assets-bucket.deadlock-api.com/assets-api-res/images/abilities/werewolf/' + v.file;
      plan.push({ heroId: h.heroId, heroDevName: h.heroDevName, heroEnglishName: h.heroEnglishName, role: 'variant', slot: v.slot, devName: v.ability, englishName: v.englishName, zhName: v.zhName, note: v.note, file: v.file, sourceUrl: srcUrl });
    }
  }
}
if (missingBase.length) throw new Error('以下主图找不到 ability 资产: ' + missingBase.join(', '));

// 输出文件名去重（同一文件名只出现在一个英雄下，正常不会重名）
const usedOut = new Map();
const work = plan.map((p) => {
  let outName = p.file;
  if (usedOut.has(outName)) outName = p.heroDevName + '_' + p.file;
  usedOut.set(outName, true);
  return { ...p, outName };
});

// ---------------- 下载 ----------------
const icons = [];
const failures = [];
const dims = {};
let fetched = 0, cachedCount = 0;
await mapLimit(work, concurrency, async (p) => {
  const cacheFile = path.join(CACHE_DIR, p.heroDevName + '__' + p.outName);
  const outFile = path.join(OUT_DIR, p.outName);
  try {
    const existed = !refetch && fs.existsSync(cacheFile) && fs.statSync(cacheFile).size > 100;
    const raw = await download(p.sourceUrl, cacheFile);
    if (existed) cachedCount++; else fetched++;
    const src = pngInfo(raw);
    fs.writeFileSync(outFile, raw);
    const key = src.width + 'x' + src.height;
    dims[key] = (dims[key] || 0) + 1;
    icons.push({ ...p, file: 'assets/skills/' + p.outName, sourceUrl: p.sourceUrl, bytes: raw.length, sha256: sha256(raw), width: src.width, height: src.height });
  } catch (e) {
    failures.push({ heroDevName: p.heroDevName, file: p.outName, error: String(e && e.message || e) });
  }
});
icons.sort((a, b) => a.heroId - b.heroId || (a.slot || 99) - (b.slot || 99) || a.file.localeCompare(b.file));

// ---------------- 校验 ----------------
const baseCount = icons.filter((x) => x.role === 'base').length;
const variantCount = icons.filter((x) => x.role === 'variant').length;
const expectedBase = playable.length * 4;
const expectedVariants = WEREWOLF_VARIANTS.length;
const expectedTotal = expectedBase + expectedVariants;
const errors = [];
const warnings = [];
if (baseCount !== expectedBase) errors.push('主图数量 ' + baseCount + '，预期 ' + expectedBase);
if (variantCount !== expectedVariants) errors.push('狼人变体数量 ' + variantCount + '，预期 ' + expectedVariants);
if (icons.length !== expectedTotal) errors.push('图标总数 ' + icons.length + '，预期 ' + expectedTotal);
for (const h of playable) {
  const n = icons.filter((x) => x.heroDevName === h.heroDevName && x.role === 'base').length;
  if (n !== 4) errors.push(h.heroDevName + ' 主图 ' + n + ' 张，预期 4');
}
const variantSlots = icons.filter((x) => x.role === 'variant').map((x) => x.slot).sort().join(',');
if (variantSlots !== '1,2,3') errors.push('狼人变体槽位 ' + variantSlots + '，预期 1,2,3');
// 输出目录里不应有清单之外的文件（历史额外图遗留）
const expectedOut = new Set(icons.map((x) => path.basename(x.file)));
const leftovers = fs.readdirSync(OUT_DIR).filter((f) => f.endsWith('.png') && !expectedOut.has(f));
if (leftovers.length) warnings.push('输出目录有 ' + leftovers.length + ' 个未被清单引用的 PNG（可删除）: ' + leftovers.join(', '));

// ---------------- 输出清单 ----------------
const perHero = playable.map((h) => {
  const list = icons.filter((x) => x.heroDevName === h.heroDevName);
  return { heroId: h.heroId, heroDevName: h.heroDevName, heroEnglishName: h.heroEnglishName, base: list.filter((x) => x.role === 'base').length, variants: list.filter((x) => x.role === 'variant').length, icons: list };
});
const manifest = {
  generatedAt: new Date().toISOString(),
  source: [API + '/items', 'data/abilities.json（signature1..4）'],
  note: '技能图标：每个可用英雄 4 张主图；仅狼人（hero_werewolf）额外保留开大后 1/2/3 技能的 3 张变体。其他英雄的派生/状态图不抓。原样保存 PNG 字节。',
  counts: { heroes: playable.length, base: baseCount, variants: variantCount, total: icons.length, failed: failures.length },
  dims,
  heroes: perHero,
  failures,
  warnings,
};
fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(DATA_DIR, 'skill-icons-flat.json'), JSON.stringify(icons, null, 2) + '\n', 'utf8');

console.log('');
console.log('技能图标: 英雄 ' + playable.length + '，主图 ' + baseCount + '/' + expectedBase + '，狼人变体 ' + variantCount + '/' + expectedVariants + '，合计 ' + icons.length);
console.log('下载 ' + fetched + ' / 缓存 ' + cachedCount + '，失败 ' + failures.length);
console.log('输出尺寸: ' + JSON.stringify(dims));
console.log('输出目录: ' + OUT_DIR);
console.log('清单: ' + MANIFEST);
if (warnings.length) for (const w of warnings) console.log('[警告] ' + w);
if (failures.length) { for (const f of failures) console.error('[失败] ' + f.heroDevName + ' ' + f.file + ' :: ' + f.error); }
if (errors.length) { for (const e of errors) console.error('[错误] ' + e); process.exit(1); }
console.log('');
console.log('全部校验通过。');
