#!/usr/bin/env node
// 抓取 Deadlock 英雄 / 技能 / 装备数据
//
//   node fetch-core.mjs                     # 全量更新（API 4 个请求 + 本机本地化）
//   node fetch-core.mjs --cache ../.local/api-cache   # 使用缓存（日常/离线）
//   node fetch-core.mjs --refresh           # 强制重新拉取 API
//   node fetch-core.mjs --game "D:\Steam\steamapps\common\Deadlock"   # 指定游戏目录
//   node fetch-core.mjs D:\out              # 输出到指定目录
//
// 数据来源：
//   1. deadlock-api.com 资产接口（结构 + 数值 ID，与游戏 VData 同步）
//      - /v1/assets/items & ?language=schinese
//      - /v1/assets/heroes & ?language=schinese
//   2. 本机游戏目录的本地化文件（优先级最高，路径自动探测）
//      - resource/localization/citadel_gc_mod_names/citadel_gc_mod_names_<lang>.txt
//      - resource/localization/citadel_heroes/citadel_heroes_<lang>.txt
//      - resource/localization/citadel_gc_hero_names/citadel_gc_hero_names_<lang>.txt
//   3. 中文名四级回退：本机本地化 > API schinese > 上一版 data/*.json 已有中文 > 留空（记录到 snapshot.json missingZh）
//
// 判定口径：
//   - 可用英雄 = development_state === "release"（当前 44 个）
//   - 标准模式装备 = type=upgrade 且 shopable=true 且 item_tier<=4（当前 156 件）
//     排除项：tier 5（街头乱斗限定）、shopable=false（不可购买/未实装，例 upgrade_silencer）
//
// 数值 ID 说明：
//   装备/技能的数值 ability_id 由 deadlock-api 的 assets 直接给出，不需要哈希计算。
//   已核对：旧 items.json 的 156 个 ID 全部与 API 一致；样例见校验部分。
//   （曾尝试用开发名跑 MurmurHash2 推算，多种 seed/大小写/前后缀变体均不匹配，说明 ID 不是这样算出来的。）

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const API_BASE = 'https://api.deadlock-api.com/v1/assets';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) deadlock-builds-editor-data-fetcher';
const MIN_PLAYABLE = 30;
const MIN_STANDARD_ITEMS = 100;
const hasCjk = (s) => /[\u4e00-\u9fff]/.test(String(s || ''));
const CAT_ORDER = ['Weapon', 'Vitality', 'Spirit'];
// 强化类装备（imbue）的三种模式：把某件装备的强化效果绑定到英雄技能上
const IMBUE_ZH = {
  imbue_modifier_value: '强化技能属性（时长/范围/冷却等）',
  imbue_active: '强化主动技能',
  imbue_active_non_ult: '强化非大招主动技能',
};
const CAT_ZH = { Weapon: '武器', Vitality: '活力', Spirit: '元灵' };
const SLOT_TO_CAT = { weapon: 'Weapon', vitality: 'Vitality', spirit: 'Spirit' };
const ROMAN = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------- 游戏目录自动探测 ----------------
function regQuery(key, value) {
  try {
    const out = execSync('reg query "' + key + '" /v ' + value, { encoding: 'utf8', timeout: 4000, windowsHide: true });
    const m = out.match(new RegExp(value + '\\s+REG_SZ\\s+(.+)'));
    return m ? m[1].trim() : null;
  } catch (e) { return null; }
}

function steamRoots() {
  const found = new Set();
  for (const [k, v] of [
    ['HKCU\\Software\\Valve\\Steam', 'SteamPath'],
    ['HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath'],
    ['HKLM\\SOFTWARE\\Valve\\Steam', 'InstallPath'],
  ]) {
    const r = regQuery(k, v);
    if (r) found.add(r);
  }
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
  const lp = process.env['LOCALAPPDATA'] || '';
  for (const c of [path.join(pf86, 'Steam'), path.join(pf, 'Steam'), 'C:\\Steam', lp && path.join(lp, 'Steam')].filter(Boolean)) {
    try { if (fs.existsSync(c)) found.add(c); } catch (e) {}
  }
  // 其它 Steam 库：解析 libraryfolders.vdf
  for (const root of [...found]) {
    try {
      const vdf = fs.readFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8');
      for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) {
        const p = m[1].replace(/\\\\/g, '\\');
        if (fs.existsSync(p)) found.add(p);
      }
    } catch (e) {}
  }
  // 兜底：扫各盘符常见 Steam 目录
  const tails = ['Steam', path.join('Program Files (x86)', 'Steam'), path.join('Program Files', 'Steam'), path.join('SteamLibrary', 'Steam'), path.join('Games', 'Steam')];
  for (const L of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    for (const t of tails) {
      const c = L + ':\\' + t;
      try { if (fs.existsSync(c)) found.add(c); } catch (e) {}
    }
  }
  return [...found];
}

// 返回 <Deadlock 根>/game/citadel 路径；也接受用户直接给 citadel 或 Deadlock 根
function resolveCitadelDir(candidate) {
  const tries = [
    path.join(candidate, 'game', 'citadel'),
    candidate,
    path.join(candidate, 'citadel'),
  ];
  for (const t of tries) {
    if (fs.existsSync(path.join(t, 'resource', 'localization'))) return t;
  }
  return null;
}

function findCitadelDir(explicit) {
  const candidates = [];
  if (explicit) candidates.push(explicit);
  if (process.env.DEADLOCK_PATH) candidates.push(process.env.DEADLOCK_PATH);
  for (const root of steamRoots()) candidates.push(path.join(root, 'steamapps', 'common', 'Deadlock'));
  for (const c of candidates) {
    const found = resolveCitadelDir(c);
    if (found) return found;
  }
  return null;
}

// ---------------- 本地化解析 ----------------
function parseLocFile(file) {
  const out = new Map();
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return out; }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*"((?:[^"\\]|\\.)*)"\s+"((?:[^"\\]|\\.)*)"\s*$/.exec(line);
    if (!m) continue;
    const unescape = (s) => s.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    out.set(unescape(m[1]), unescape(m[2]));
  }
  return out;
}

function locDirOf(citadelDir) {
  return path.join(citadelDir, 'resource', 'localization');
}
function locFile(locDir, sub, name, lang) {
  return path.join(locDir, sub, name + '_' + lang + '.txt');
}

// ---------------- 抓取（带缓存 + 重试 + 离线回退） ----------------
async function readJsonOrFetch(url, cacheFile, maxAgeMs, force, offline) {
  if (cacheFile && !force && fs.existsSync(cacheFile)) {
    const st = fs.statSync(cacheFile);
    if (offline || (maxAgeMs > 0 && (Date.now() - st.mtimeMs) < maxAgeMs)) {
      try { return JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch (e) {}
    }
  }
  if (offline) {
    throw new Error('离线模式且缺少本地缓存: ' + path.basename(cacheFile));
  }
  let lastErr;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(90000) });
      if (res.status === 429) {
        const wait = Math.max(5000, Number(res.headers.get('retry-after') || 0) * 1000);
        console.error('  [限流] 等待 ' + Math.round(wait / 1000) + 's');
        await sleep(wait);
        continue;
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      const data = JSON.parse(text);
      if (cacheFile) fs.writeFileSync(cacheFile, text);
      return data;
    } catch (e) {
      lastErr = e;
      console.error('  抓取失败（第 ' + attempt + ' 次）：' + e.message);
      if (attempt < 5) await sleep(3000 * attempt);
    }
  }
  if (cacheFile && !force && fs.existsSync(cacheFile)) {
    try {
      console.warn('  [警告] 网络拉取失败，回退使用过期本地缓存: ' + cacheFile);
      return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    } catch (e) {}
  }
  throw new Error(url + ' 抓取失败：' + (lastErr && lastErr.message));
}

// ---------------- Markdown 工具 ----------------
const mdEscape = (s) => String(s == null ? '' : s).replace(/\|/g, '\\|');
const md = (s) => { const v = String(s == null ? '' : s); return v; };

// ---------------- 主流程 ----------------
const argv = process.argv.slice(2);
let outDir = path.dirname(fileURLToPath(import.meta.url));
let cacheDir = null;
let gameArg = null;
let forceRefresh = false;
let offlineMode = false;
let maxAgeDays = 7;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--cache') cacheDir = argv[++i];
  else if (a === '--game') gameArg = argv[++i];
  else if (a === '--refresh') forceRefresh = true;
  else if (a === '--offline') offlineMode = true;
  else if (a === '--max-age-days') maxAgeDays = Number(argv[++i]);
  else if (!a.startsWith('--')) outDir = a;
}
if (cacheDir) fs.mkdirSync(cacheDir, { recursive: true });
const dataDir = path.join(outDir, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const fetchedAt = new Date().toISOString();
const errors = [];
const warnings = [];

console.log('1/4 定位游戏目录（本地化文件）…');
const citadelDir = findCitadelDir(gameArg);
let loc = null;
if (citadelDir) {
  const ld = locDirOf(citadelDir);
  loc = {
    citadelDir,
    itemsEn: new Map(), itemsZh: new Map(),
    abilitiesEn: new Map(), abilitiesZh: new Map(),
    heroesEn: new Map(), heroesZh: new Map(),
  };
  const pairs = [
    ['citadel_gc_mod_names', 'citadel_gc_mod_names', 'items'],
    ['citadel_heroes', 'citadel_heroes', 'abilities'],
    ['citadel_gc_hero_names', 'citadel_gc_hero_names', 'heroes'],
  ];
  for (const [sub, name, kind] of pairs) {
    const en = parseLocFile(locFile(ld, sub, name, 'english'));
    const zh = parseLocFile(locFile(ld, sub, name, 'schinese'));
    if (kind === 'items') { loc.itemsEn = en; loc.itemsZh = zh; }
    else if (kind === 'abilities') { loc.abilitiesEn = en; loc.abilitiesZh = zh; }
    else { loc.heroesEn = en; loc.heroesZh = zh; }
    console.log('  ' + kind + ' 本地化: en ' + en.size + ' / zh ' + zh.size);
  }
  console.log('  游戏目录: ' + citadelDir);
} else {
  warnings.push('未找到游戏目录（本地化文件），中英文名前将留空；可用 --game 指定，或设置环境变量 DEADLOCK_PATH');
  console.log('  未找到游戏目录');
}

const refDir = path.join(outDir, 'reference');
fs.mkdirSync(refDir, { recursive: true });
const readPrevJson = (name) => {
  try { return JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8')); } catch (e) { return null; }
};
const prevHeroesZh = new Map();
for (const h of (readPrevJson('heroes.json') || [])) if (h.devName && hasCjk(h.zhName)) prevHeroesZh.set(h.devName, h.zhName);
const prevAbilitiesZh = new Map();
for (const h of (readPrevJson('abilities.json') || [])) {
  for (const s of (h.abilities || [])) if (s.devName && hasCjk(s.zhName)) prevAbilitiesZh.set(s.devName, s.zhName);
}
const prevItemsZh = new Map();
for (const x of (readPrevJson('items.json') || [])) if (x.devName && hasCjk(x.zhName)) prevItemsZh.set(x.devName, x.zhName);
const prevSnapshot = readPrevJson('snapshot.json');

if (!cacheDir) cacheDir = path.join(outDir, '..', '.local', 'api-cache');
fs.mkdirSync(cacheDir, { recursive: true });

function heroZh(devName, apiZhName) {
  if (loc) {
    const t = loc.heroesZh.get(devName + ':n') || loc.heroesZh.get(devName);
    if (hasCjk(t)) return t;
  }
  if (hasCjk(apiZhName)) return apiZhName;
  if (prevHeroesZh.has(devName)) return prevHeroesZh.get(devName);
  return '';
}
function abilityZh(devName, apiZhName) {
  if (loc) {
    const t = loc.abilitiesZh.get(devName);
    if (hasCjk(t)) return t;
  }
  if (hasCjk(apiZhName)) return apiZhName;
  if (prevAbilitiesZh.has(devName)) return prevAbilitiesZh.get(devName);
  return '';
}
function itemZh(devName, apiZhName) {
  if (loc) {
    const t = loc.itemsZh.get(devName);
    if (hasCjk(t)) return t;
  }
  if (hasCjk(apiZhName)) return apiZhName;
  if (prevItemsZh.has(devName)) return prevItemsZh.get(devName);
  return '';
}

console.log('2/4 拉取 deadlock-api 资产数据（4 个请求：英/中，' + (offlineMode ? '离线模式' : ('默认缓存 ' + maxAgeDays + ' 天')) + '）…');
const apiItems = await readJsonOrFetch(API_BASE + '/items', path.join(cacheDir, 'api-items.json'), maxAgeDays * 86400000, forceRefresh, offlineMode);
const apiHeroes = await readJsonOrFetch(API_BASE + '/heroes', path.join(cacheDir, 'api-heroes.json'), maxAgeDays * 86400000, forceRefresh, offlineMode);
let apiItemsZh = [];
let apiHeroesZh = [];
try {
  apiItemsZh = await readJsonOrFetch(API_BASE + '/items?language=schinese', path.join(cacheDir, 'api-items-schinese.json'), maxAgeDays * 86400000, forceRefresh, offlineMode);
} catch (e) {
  warnings.push('拉取 api-items-schinese 失败，将回退本机本地化与旧中文名：' + e.message);
}
try {
  apiHeroesZh = await readJsonOrFetch(API_BASE + '/heroes?language=schinese', path.join(cacheDir, 'api-heroes-schinese.json'), maxAgeDays * 86400000, forceRefresh, offlineMode);
} catch (e) {
  warnings.push('拉取 api-heroes-schinese 失败，将回退本机本地化与旧中文名：' + e.message);
}
if (!Array.isArray(apiItems) || !Array.isArray(apiHeroes)) throw new Error('API 返回结构异常');
console.log('  items: ' + apiItems.length + ' 条（schinese ' + apiItemsZh.length + '），heroes: ' + apiHeroes.length + ' 条（schinese ' + apiHeroesZh.length + '）');

console.log('3/4 组装英雄 / 技能 / 装备 …');
const assetByClass = new Map();
for (const a of apiItems) assetByClass.set(a.class_name, a);
const assetZhByClass = new Map();
for (const a of (Array.isArray(apiItemsZh) ? apiItemsZh : [])) assetZhByClass.set(a.class_name, a);
const heroZhByClass = new Map();
for (const h of (Array.isArray(apiHeroesZh) ? apiHeroesZh : [])) heroZhByClass.set(h.class_name, h);

// --- 英雄 ---
const heroes = apiHeroes.map((h) => {
  const devState = h.development_state || null;
  const playable = devState === 'release';
  const status = [];
  if (h.disabled) status.push('disabled');
  if (h.in_development) status.push('in development');
  return {
    heroId: h.id,
    devName: h.class_name,
    englishName: h.name || '',
    zhName: heroZh(h.class_name, heroZhByClass.get(h.class_name)?.name),
    playable,
    devState,
    devStateLabel: playable ? '可用' : (devState === 'debug_only' ? '调试专用' : '未发布'),
    status,
    flags: {
      disabled: !!h.disabled,
      inDevelopment: !!h.in_development,
      needsTesting: !!h.needs_testing,
      playerSelectable: !!h.player_selectable,
      limitedTesting: !!h.limited_testing,
    },
    note: playable ? '' : (h.disabled ? 'disabled' : (h.in_development ? 'in development' : '未标记开发状态')),
  };
}).sort((a, b) => a.heroId - b.heroId);

const playableHeroes = heroes.filter((h) => h.playable);
if (playableHeroes.length < MIN_PLAYABLE) errors.push('可用英雄数异常过少 = ' + playableHeroes.length + '（熔断下限 ' + MIN_PLAYABLE + '）');
if (prevSnapshot?.counts?.playableHeroes && prevSnapshot.counts.playableHeroes !== playableHeroes.length) {
  warnings.push('可用英雄数变化: ' + prevSnapshot.counts.playableHeroes + ' -> ' + playableHeroes.length);
}
for (const h of heroes) {
  if (!h.devName) errors.push('英雄缺少开发名');
  if (h.playable && !h.englishName) errors.push('可用英雄缺少英文名: ' + h.devName);
  if (!h.playable && !h.status.includes('disabled') && !h.status.includes('in development') && h.devState !== 'debug_only') warnings.push('英雄状态无标记: ' + h.devName + ' (' + h.devState + ')');
}

// --- 技能（可用英雄的 4 个 signature） ---
const apiHeroByDev = new Map(apiHeroes.map((h) => [h.class_name, h]));
const abilities = heroes.map((h) => {
  const a = apiHeroByDev.get(h.devName);
  let list = [];
  if (h.playable && a && a.items) {
    list = [1, 2, 3, 4].map((slot) => {
      const devName = a.items['signature' + slot];
      const asset = devName ? assetByClass.get(devName) : null;
      if (!devName) return { slot, devName: null, englishName: '', abilityId: null, zhName: '' };
      return {
        slot,
        devName,
        englishName: asset ? asset.name : '',
        abilityId: asset ? asset.id : null,
        zhName: abilityZh(devName, assetZhByClass.get(devName)?.name),
        isUltimate: slot === 4,
      };
    });
    const got = list.filter((x) => x.devName).length;
    if (got !== 4) errors.push('可用英雄 ' + h.devName + ' 的 signature 技能数 = ' + got);
    for (const x of list) {
      if (x.devName && !x.englishName) errors.push('技能缺少英文名: ' + h.devName + ' #' + x.slot + ' ' + x.devName);
      if (x.devName && !x.abilityId) errors.push('技能缺少数值 ID: ' + h.devName + ' #' + x.slot + ' ' + x.devName);
      if (x.devName && !x.zhName) warnings.push('技能缺少中文名: ' + x.devName);
    }
  }
  return { heroId: h.heroId, heroDevName: h.devName, heroEnglishName: h.englishName, playable: h.playable, abilities: h.playable ? list : [] };
});
const abilityIdCount = abilities.flatMap((a) => a.abilities).filter((x) => x.abilityId).length;
if (abilityIdCount !== playableHeroes.length * 4) errors.push('技能 ID 覆盖不完整: ' + abilityIdCount + '/' + (playableHeroes.length * 4));

// --- 装备 ---
const upgrades = apiItems.filter((x) => x.type === 'upgrade');
const standardItems = [];
const excludedItems = [];
for (const u of upgrades) {
  const cat = SLOT_TO_CAT[u.item_slot_type];
  const row = {
    abilityId: u.id,
    devName: u.class_name,
    englishName: u.name || '',
    zhName: itemZh(u.class_name, assetZhByClass.get(u.class_name)?.name),
    category: cat || null,
    categoryZh: cat ? CAT_ZH[cat] : null,
    tier: u.item_tier,
    detail: (cat || '?') + ' tier ' + u.item_tier,
    shopable: !!u.shopable,
    cost: u.cost,
    isActive: !!u.is_active_item,
    activation: u.activation || null,
    imbue: u.imbue || null,
    imbueZh: IMBUE_ZH[u.imbue] || null,
    imbueTargetRule: u.imbue === 'imbue_active_non_ult' ? 'signatureNonUlt' : (u.imbue ? 'signature' : null),
    shopImage: u.shop_image || null,
    modImage: u.image || null,
  };
  if (u.item_tier > 4) {
    excludedItems.push({ abilityId: row.abilityId, devName: row.devName, englishName: row.englishName, category: row.category, categoryZh: row.categoryZh, tier: row.tier, reason: 'tier 5：街头乱斗（Street Brawl）模式限定，标准模式无法获得' });
    continue;
  }
  if (!u.shopable) {
    excludedItems.push({ abilityId: row.abilityId, devName: row.devName, englishName: row.englishName, category: row.category, categoryZh: row.categoryZh, tier: row.tier, reason: 'shopable = false（不可购买/未实装）' });
    continue;
  }
  if (!cat) { errors.push('装备类别无法映射: ' + row.devName + ' slot=' + u.item_slot_type); continue; }
  standardItems.push(row);
}
standardItems.sort((a, b) => (CAT_ORDER.indexOf(a.category) - CAT_ORDER.indexOf(b.category)) || (a.tier - b.tier) || a.englishName.localeCompare(b.englishName));
excludedItems.sort((a, b) => (a.tier || 99) - (b.tier || 99) || a.devName.localeCompare(b.devName));
if (standardItems.length < MIN_STANDARD_ITEMS) errors.push('标准模式装备数异常过少 = ' + standardItems.length + '（熔断下限 ' + MIN_STANDARD_ITEMS + '）');
if (prevSnapshot?.counts?.standardItems && prevSnapshot.counts.standardItems !== standardItems.length) {
  warnings.push('标准模式装备数变化: ' + prevSnapshot.counts.standardItems + ' -> ' + standardItems.length);
}
for (const x of standardItems) {
  if (!x.abilityId) errors.push('装备缺少数值 ID: ' + x.devName);
  if (!x.englishName) errors.push('装备缺少英文名: ' + x.devName);
  if (!x.zhName) warnings.push('装备缺少中文名: ' + x.devName);
}

// --- 样例硬校验 ---
const itemByDev = new Map(standardItems.map((x) => [x.devName, x]));
const samples = [
  ['upgrade_headshot_booster', 2010028405, 'Headshot Booster', 'Weapon', 1],
  ['upgrade_ability_power_shard', 630839635, 'Echo Shard', 'Spirit', 4],
  ['upgrade_proc_silence', 1113837674, 'Silencer', 'Weapon', 4],
];
for (const [dev, id, en, cat, tier] of samples) {
  const it = itemByDev.get(dev);
  if (!it) warnings.push('样例装备缺失: ' + dev);
  else {
    if (it.abilityId !== id) errors.push('样例装备 ID 不符: ' + dev + ' => ' + it.abilityId + '（预期 ' + id + '）');
    if (it.englishName !== en || it.category !== cat || it.tier !== tier) {
      warnings.push('样例装备属性变更: ' + dev + ' => ' + it.englishName + '/' + it.category + '/T' + it.tier);
    }
  }
}
const allAbilities = abilities.flatMap((a) => a.abilities);
for (const [dev, id, en] of [['ability_incendiary_projectile', 491391007, 'Napalm'], ['ability_fire_bomb', 1142270357, 'Concussive Combustion']]) {
  const hit = allAbilities.find((x) => x.devName === dev);
  if (!hit) warnings.push('样例技能缺失: ' + dev);
  else if (hit.abilityId !== id) errors.push('样例技能 ID 不符: ' + dev + ' => ' + hit.abilityId + '（预期 ' + id + '）');
  else if (hit.englishName !== en) warnings.push('样例技能英文名变更: ' + dev + ' => ' + hit.englishName);
}
if (standardItems.some((x) => x.devName === 'upgrade_silencer')) errors.push('shopable=false 的 upgrade_silencer 未被剔除');
const echoShard = standardItems.find((x) => x.devName === 'upgrade_ability_power_shard');
if (!echoShard) warnings.push('样例装备缺失：Echo Shard');
else if (echoShard.imbue !== 'imbue_active_non_ult' || echoShard.imbueTargetRule !== 'signatureNonUlt') {
  errors.push('Echo Shard 的强化规则不符：imbue=' + echoShard.imbue + ' rule=' + echoShard.imbueTargetRule);
}
const imbueItems = standardItems.filter((x) => x.imbue);
for (const x of imbueItems) if (!x.imbueZh) errors.push('强化类装备缺少中文说明: ' + x.devName);

// ---------------- 输出 ----------------
const missingZh = {
  heroes: heroes.filter((h) => h.playable && !h.zhName).map((h) => ({ devName: h.devName, englishName: h.englishName })),
  abilities: allAbilities.filter((x) => !x.zhName).map((x) => ({ devName: x.devName, englishName: x.englishName })),
  items: standardItems.filter((x) => !x.zhName).map((x) => ({ devName: x.devName, englishName: x.englishName })),
};
const snapshot = {
  sources: {
    assets: [API_BASE + '/items', API_BASE + '/items?language=schinese', API_BASE + '/heroes', API_BASE + '/heroes?language=schinese'],
    localization: (loc && (loc.itemsZh.size > 0 || loc.abilitiesZh.size > 0 || loc.heroesZh.size > 0)) ? '<Steam>/steamapps/common/Deadlock/game/citadel (auto-detected)' : null,
  },
  fetchedAt,
  counts: {
    heroes: heroes.length,
    playableHeroes: playableHeroes.length,
    standardItems: standardItems.length,
    standardItemsByCategory: Object.fromEntries(CAT_ORDER.map((c) => [c, standardItems.filter((x) => x.category === c).length])),
    excludedItems: excludedItems.length,
    excludedByReason: {
      tier5StreetBrawl: excludedItems.filter((x) => /tier 5/.test(x.reason)).length,
      notShopable: excludedItems.filter((x) => /shopable/.test(x.reason)).length,
    },
    abilitiesWithId: abilityIdCount,
    imbueItems: imbueItems.length,
    activeItems: standardItems.filter((x) => x.isActive).length,
  },
  rules: {
    playable: 'development_state === "release"',
    standardItems: 'type=upgrade 且 shopable=true 且 item_tier<=4',
    abilityId: 'deadlock-api assets 的 id 字段（与游戏 VData 一致，非哈希推算）',
    names: '英文名取自 deadlock-api，中文名按 本机本地化 > API schinese > 上一版已有中文 > 留空 四级回退',
  },
  nameCoverage: {
    heroesZh: heroes.filter((h) => h.zhName).length + '/' + heroes.length,
    abilitiesZh: allAbilities.filter((x) => x.zhName).length + '/' + allAbilities.length,
    itemsZh: standardItems.filter((x) => x.zhName).length + '/' + standardItems.length,
  },
  missingZh,
  warnings,
};
fs.writeFileSync(path.join(dataDir, 'heroes.json'), JSON.stringify(heroes, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(dataDir, 'abilities.json'), JSON.stringify(abilities, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(dataDir, 'items.json'), JSON.stringify(standardItems, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(dataDir, 'items-excluded.json'), JSON.stringify(excludedItems, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(dataDir, 'snapshot.json'), JSON.stringify(snapshot, null, 2) + '\n', 'utf8');

const when = fetchedAt.replace('T', ' ').slice(0, 19) + ' UTC';

fs.writeFileSync(path.join(refDir, 'heroes.md'), [
  '# Deadlock 英雄对照表',
  '',
  '- 数据源: deadlock-api.com /v1/assets/heroes + 本机游戏本地化',
  '- 抓取时间: ' + when,
  '- 英雄总数: ' + heroes.length + '；可用 ' + playableHeroes.length + ' 个；其余标注 disabled / in development',
  '- 可用判定: development_state === "release"',
  '',
  '| 编号 | 内部开发名 | 英文名 | 中文名 | 状态 | 备注 |',
  '|---|---|---|---|---|---|',
  ...heroes.map((h) => '| ' + h.heroId + ' | ' + mdEscape(h.devName) + ' | ' + mdEscape(h.englishName) + ' | ' + mdEscape(h.zhName) + ' | ' +
    (h.playable ? '可用' : (h.devStateLabel || '未发布')) + ' | ' + mdEscape(h.note) + ' |'),
].join('\n') + '\n', 'utf8');

const abilityLines = [
  '# Deadlock 英雄技能对照表',
  '',
  '- 数据源: deadlock-api.com /v1/assets/heroes（signature1..4）+ /v1/assets/items（技能名 / 数值 ID）+ 本机本地化（中文）',
  '- 抓取时间: ' + when,
  '- 范围: 仅可用英雄（' + playableHeroes.length + ' 个）的 4 个技能；不可用英雄留空',
  '',
  '| 英雄编号 | 英雄 | 槽位 | 技能内部开发名 | 英文技能名 | 中文技能名 | 技能ID |',
  '|---|---|---|---|---|---|---|',
];
for (const a of abilities.filter((x) => x.playable)) {
  for (const s of a.abilities) {
    abilityLines.push('| ' + a.heroId + ' | ' + mdEscape(a.heroEnglishName) + ' | ' + s.slot + ' | ' + mdEscape(s.devName) + ' | ' + mdEscape(s.englishName) + ' | ' + mdEscape(s.zhName) + ' | ' + s.abilityId + ' |');
  }
}
abilityLines.push('', '## 不可用英雄（技能留空）', '', abilities.filter((x) => !x.playable).map((x) => x.heroId + ' ' + x.heroDevName).join('、'));
fs.writeFileSync(path.join(refDir, 'abilities.md'), abilityLines.join('\n') + '\n', 'utf8');

fs.writeFileSync(path.join(refDir, 'items.md'), [
  '# Deadlock 装备对照表（标准模式）',
  '',
  '- 数据源: deadlock-api.com /v1/assets/items + 本机本地化（中文名）',
  '- 抓取时间: ' + when,
  '- 条目数: ' + standardItems.length + '（' + CAT_ORDER.map((c) => CAT_ZH[c] + ' ' + standardItems.filter((x) => x.category === c).length).join(' / ') + '）',
  '- 范围: type=upgrade 且 shopable=true 且 item_tier<=4',
  '',
  '| 内部开发名 | 英文名 | 中文名 | 类别 | 等级 | 数值ID | 价格 | 主动装备 | 强化技能 |',
  '|---|---|---|---|---|---|---|---|---|',
  ...standardItems.map((x) => '| ' + mdEscape(x.devName) + ' | ' + mdEscape(x.englishName) + ' | ' + mdEscape(x.zhName) + ' | ' + (x.categoryZh || '?') + ' (' + x.category + ') | ' + ROMAN[x.tier - 1] + ' (' + x.tier + ') | ' + x.abilityId + ' | ' + (x.cost == null ? '' : x.cost) + ' | ' + (x.isActive ? '是' + (x.activation ? '(' + x.activation + ')' : '') : '') + ' | ' + (x.imbueZh ? x.imbueZh : '') + ' |'),
  '',
  '## 已剔除条目（' + excludedItems.length + '）',
  '',
  '| 内部开发名 | 英文名 | 类别 | 等级 | 数值ID | 剔除原因 |',
  '|---|---|---|---|---|---|',
  ...excludedItems.map((x) => '| ' + mdEscape(x.devName) + ' | ' + mdEscape(x.englishName) + ' | ' + (x.categoryZh || '?') + ' (' + x.category + ') | ' + (x.tier ? ROMAN[x.tier - 1] + ' (' + x.tier + ')' : '') + ' | ' + (x.abilityId || '') + ' | ' + mdEscape(x.reason) + ' |'),
].join('\n') + '\n', 'utf8');

console.log('4/4 完成');
console.log('');
console.log('英雄: ' + heroes.length + ' 个，可用 ' + playableHeroes.length + ' 个');
console.log('技能: ' + allAbilities.length + ' 条，带数值 ID ' + abilityIdCount + ' 条');
console.log('装备: 标准模式 ' + standardItems.length + ' 件（' + CAT_ORDER.map((c) => c + ' ' + standardItems.filter((x) => x.category === c).length).join(' / ') + '）；剔除 ' + excludedItems.length + ' 件');
console.log('中文名覆盖: 英雄 ' + snapshot.nameCoverage.heroesZh + '，技能 ' + snapshot.nameCoverage.abilitiesZh + '，装备 ' + snapshot.nameCoverage.itemsZh);
console.log('输出目录: ' + outDir);
if (warnings.length) for (const w of warnings) console.log('[警告] ' + w);
if (errors.length) {
  console.error('');
  for (const e of errors) console.error('[错误] ' + e);
  process.exit(1);
}
console.log('');
console.log('全部校验通过。');
