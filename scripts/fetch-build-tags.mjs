#!/usr/bin/env node
// 抓取「配装图标位」需要的素材：标准标签（build tags）
//
//   node fetch-build-tags.mjs [--force] [--cache <缓存目录>] [--game <游戏目录>]
//
// 背景：
//   cached_hero_builds.kv3 里每条配装有个 tags 字段（3 个数字），是界面上的三个图标位。
//   这三个数字可能是：标准标签、技能图标 id、或装备图标 id。
//   本脚本负责标准标签：从 deadlock-api 取 id / 英文名 / SVG 图标，从本机本地化取中文名（无客户端时回退旧清单与英文）。
//   技能/装备那两类图标分别由 fetch-skill-icons.mjs / fetch-item-icons.mjs 生成，本脚本最后生成统一映射：
//   data/build-icon-map.json（数字 -> { kind, class_name, englishName, zhName, file }）
//
// 输出：
//   data/build-tags.json                 标准标签（含 SVG 地址与本地文件）
//   data/build-icon-map.json             统一映射（标签 + 技能 + 装备）
//   editor/public/assets/builds/*.svg    SVG 图标

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(SCRIPT_DIR, '..');
const DATA_DIR = path.join(SCRIPT_DIR, 'data');
const EDITOR_ASSETS = path.join(PROJECT, 'editor', 'public', 'assets');
const API = 'https://api.deadlock-api.com/v1/assets/build-tags';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) deadlock-builds-editor-tag-fetcher';
const MIN_TAGS = 10;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const argv = process.argv.slice(2);
let force = false, cacheDir = null, gameDirArg = null;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--force') force = true;
  else if (argv[i] === '--cache') cacheDir = argv[++i];
  else if (argv[i] === '--game') gameDirArg = argv[++i];
}

// ---------- 找游戏目录（本地化） ----------
function regQuery(key, value) {
  try {
    const out = execSync('reg query "' + key + '" /v ' + value, { encoding: 'utf8', timeout: 5000, windowsHide: true });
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
    if (r && fs.existsSync(path.join(r, 'steamapps'))) found.add(r);
  }
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
  for (const c of [path.join(pf86, 'Steam'), path.join(pf, 'Steam'), 'C:\\Steam']) {
    if (fs.existsSync(path.join(c, 'steamapps'))) found.add(c);
  }
  for (const L of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    for (const t of ['Steam', path.join('Program Files (x86)', 'Steam'), path.join('Program Files', 'Steam'), path.join('SteamLibrary', 'Steam'), path.join('Games', 'Steam')]) {
      const c = L + ':\\' + t;
      try { if (fs.existsSync(path.join(c, 'steamapps'))) found.add(c); } catch (e) { /* 盘符不存在 */ }
    }
  }
  return [...found];
}
function detectGameDir() {
  if (gameDirArg) return gameDirArg;
  if (process.env.DEADLOCK_PATH) return process.env.DEADLOCK_PATH;
  for (const root of steamRoots()) {
    const p = path.join(root, 'steamapps', 'common', 'Deadlock', 'game', 'citadel');
    if (fs.existsSync(path.join(p, 'resource', 'localization'))) return p;
  }
  return null;
}
const GAME_DIR = detectGameDir();
const warnings = [];
function parseLoc(file) {
  const out = new Map();
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*"([^"]+)"\s+"([^"]*)"\s*$/.exec(line);
      if (m) out.set(m[1], m[2].replace(/\\n/g, '\n').replace(/\\"/g, '"'));
    }
  } catch (e) { /* 缺失时返回空 Map */ }
  return out;
}
let zhMap = new Map();
let enMap = new Map();
if (GAME_DIR) {
  const LOC_MAIN = path.join(GAME_DIR, 'resource', 'localization', 'citadel_main');
  zhMap = parseLoc(path.join(LOC_MAIN, 'citadel_main_schinese.txt'));
  enMap = parseLoc(path.join(LOC_MAIN, 'citadel_main_english.txt'));
} else {
  warnings.push('未找到 Deadlock 游戏目录，标签中文名将优先回退到旧 data/build-tags.json，其次使用 API 英文名');
  console.log('[提示] ' + warnings[warnings.length - 1]);
}
const prevTagZhByClass = new Map();
try {
  const prevTags = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'build-tags.json'), 'utf8'));
  for (const t of (prevTags.tags || [])) if (t.class_name && t.zhName) prevTagZhByClass.set(t.class_name, t.zhName);
} catch (e) {}

// ---------- 抓 API ----------
const cacheFile = path.join(cacheDir || path.join(PROJECT, '.local', 'api-cache'), 'api-build-tags.json');
fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
async function loadTags() {
  if (!force && cacheFile && fs.existsSync(cacheFile) && fs.statSync(cacheFile).size > 100) return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  let lastErr;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(API, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(45000) });
      if (res.status === 429) { await sleep(15000); continue; }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      if (cacheFile) { fs.mkdirSync(cacheDir, { recursive: true }); fs.writeFileSync(cacheFile, JSON.stringify(json)); }
      return json;
    } catch (e) { lastErr = e; if (attempt < 5) await sleep(1500 * attempt); }
  }
  throw new Error('抓取 build-tags 失败：' + (lastErr && lastErr.message));
}
const rawTags = await loadTags();
if (!Array.isArray(rawTags) || !rawTags.length) throw new Error('build-tags 返回结构异常');

// ---------- 输出标签与 SVG ----------
const outDir = path.join(EDITOR_ASSETS, 'builds');
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });
const tags = [];
const errors = [];
for (const t of rawTags) {
  if (!t.id || !t.class_name || !t.icon) { errors.push('标签字段不全: ' + JSON.stringify(t)); continue; }
  const labelZh = zhMap.get(t.class_name) || prevTagZhByClass.get(t.class_name) || '';
  if (!labelZh) warnings.push('标签缺少中文名（将回退英文）: ' + t.class_name);
  const fname = t.class_name + '.svg';
  const outFile = path.join(outDir, fname);
  const relFile = 'assets/builds/' + fname;
  try {
    let body;
    if (!force && fs.existsSync(outFile) && fs.statSync(outFile).size > 100) body = fs.readFileSync(outFile);
    else {
      const res = await fetch(t.icon, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      body = Buffer.from(await res.arrayBuffer());
      if (body.slice(0, 400).toString('utf8').indexOf('<svg') < 0) throw new Error('不是 SVG');
      fs.writeFileSync(outFile, body);
      await sleep(100);
    }
    tags.push({ id: t.id, class_name: t.class_name, englishName: enMap.get(t.class_name) || t.label, zhName: labelZh || t.label, file: relFile, sourceUrl: t.icon, bytes: body.length });
  } catch (e) { errors.push('图标处理失败 ' + t.class_name + '：' + e.message); }
}
if (tags.length < MIN_TAGS) errors.push('标准标签数异常过少 = ' + tags.length + '（熔断下限 ' + MIN_TAGS + '）');

// ---------- 统一映射（标签 + 技能 + 装备） ----------
const readData = (name) => { const p = path.join(DATA_DIR, name); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };
const items = readData('items.json');
const abilities = readData('abilities.json');
const skillIcons = readData('skill-icons-flat.json');
const itemIcons = readData('icons.json');
const map = {};
let mappedItems = 0;
let mappedAbilities = 0;
for (const t of tags) map[t.id] = { id: t.id, kind: 'tag', class_name: t.class_name, englishName: t.englishName, zhName: t.zhName, file: t.file };
if (items && itemIcons) {
  const fileByDev = new Map((itemIcons.icons || []).map((x) => [x.devName, x.file]));
  for (const it of items) {
    if (it.abilityId && fileByDev.has(it.devName)) {
      map[it.abilityId] = { id: it.abilityId, kind: 'item', class_name: it.devName, englishName: it.englishName, zhName: it.zhName, file: fileByDev.get(it.devName) };
      mappedItems++;
    }
  }
} else errors.push('缺少 items.json 或 icons.json，映射里没有装备图标');
if (abilities && skillIcons) {
  const fileByDev = new Map(skillIcons.map((x) => [x.devName, x.file]));
  for (const a of abilities) {
    for (const s of (a.abilities || [])) {
      if (s.abilityId && fileByDev.has(s.devName)) {
        map[s.abilityId] = { id: s.abilityId, kind: 'ability', class_name: s.devName, englishName: s.englishName, zhName: s.zhName, file: fileByDev.get(s.devName) };
        mappedAbilities++;
      }
    }
  }
} else errors.push('缺少 abilities.json 或 skill-icons-flat.json，映射里没有技能图标');
const mapCount = Object.keys(map).length;
if (mapCount !== tags.length + mappedAbilities + mappedItems) {
  warnings.push(`统一映射存在 ID 冲突/去重：合计 ${mapCount} vs 分项之和 ${tags.length + mappedAbilities + mappedItems}`);
}

const today = new Date().toISOString();
fs.writeFileSync(path.join(DATA_DIR, 'build-tags.json'), JSON.stringify({
  generatedAt: today,
  source: 'https://api.deadlock-api.com/v1/assets/build-tags + 本机 citadel_main 本地化',
  note: '配装 tags 字段的三个数字可能是标准标签（本表 14 个）、技能图标 id、或装备图标 id',
  count: tags.length,
  tags: tags.sort((a, b) => a.id - b.id),
}, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(DATA_DIR, 'build-icon-map.json'), JSON.stringify({
  generatedAt: today,
  note: '配装 tags（3 个数字）→ 图标素材。数字可能是标准标签、技能图标 id 或装备图标 id；file 相对 editor/public/',
  count: mapCount,
  icons: map,
}, null, 2) + '\n', 'utf8');

console.log('标准标签: ' + tags.length + ' 个，SVG -> ' + outDir);
for (const t of tags) console.log('  ' + t.id + ' | ' + t.englishName + ' / ' + t.zhName + ' | ' + t.file + ' (' + t.bytes + 'B)');
console.log('统一映射: ' + mapCount + ' 条 -> data/build-icon-map.json');
for (const w of warnings) console.warn('[警告] ' + w);
if (errors.length) {
  console.error('');
  for (const e of errors) console.error('[错误] ' + e);
  process.exit(1);
}
console.log('');
console.log('全部校验通过。');
