#!/usr/bin/env node
// server.mjs - Deadlock 离线配装编辑器（本地网页版）
import http from 'node:http';
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { readKV3File, encodeBinaryKV5, encodeTextKV3 } from './lib/kv3.mjs';
import { decode as decodeProto, encode as encodeProto, BUILD_ENTRY } from './lib/proto.mjs';
import { inspectEntry } from './lib/entries.mjs';
import { LAST_SAVED_BACKUP_NAME, recoverMissingModMetaFromDir } from './lib/backup-recovery.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
function readAppVersion() {
  for (const fp of [
    path.join(__dirname, 'version.json'),
    path.join(__dirname, '..', 'package.json'),
  ]) {
    try {
      const obj = JSON.parse(fs.readFileSync(fp, 'utf8'));
      if (obj && typeof obj.version === 'string' && obj.version.trim()) {
        return obj.version.trim().replace(/^v/i, '');
      }
    } catch { /* ignore */ }
  }
  return '1.2.1';
}
const APP_VERSION = readAppVersion();
const UPDATE_REPO_SLUG = 'NamelessAstral/Deadlock-Builds-Editor';
function compareSemverStr(a, b) {
  const parse = (v) => String(v || '').trim().replace(/^v/i, '').split(/[+-]/)[0].split('.').map((x) => {
    const n = Number.parseInt(x, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}
let configFile = path.join(__dirname, 'config.json');
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--config' && process.argv[i + 1]) {
    configFile = path.resolve(process.argv[i + 1]);
    break;
  }
}
const DEADLOCK_APP_ID = '1422450';
const BUILD_REL = path.join(DEADLOCK_APP_ID, 'remote', 'cfg', 'cached_hero_builds.kv3');

// ---------- Steam 目录 / 账号发现 ----------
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
    if (r && fs.existsSync(path.join(r, 'userdata'))) found.add(r);
  }
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
  const lp = process.env['LOCALAPPDATA'] || '';
  for (const c of [path.join(pf86, 'Steam'), path.join(pf, 'Steam'), 'C:\\Steam', path.join(lp, 'Steam')]) {
    if (c && fs.existsSync(path.join(c, 'userdata'))) found.add(c);
  }
  // 注册表不可用或 Steam 装在其它盘时：扫一遍各盘符的常见位置
  const tails = ['Steam', path.join('Program Files (x86)', 'Steam'), path.join('Program Files', 'Steam'), path.join('SteamLibrary', 'Steam'), path.join('Games', 'Steam')];
  for (const L of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    for (const t of tails) {
      const c = L + ':\\' + t;
      try { if (fs.existsSync(path.join(c, 'userdata'))) found.add(c); } catch (e) { /* 盘符不存在 */ }
    }
  }
  return [...found];
}

function findGameFontsDir() {
  const roots = new Set(steamRoots());
  for (const r of [...roots]) {
    try {
      const vdf = fs.readFileSync(path.join(r, 'steamapps', 'libraryfolders.vdf'), 'utf8');
      for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) {
        const p = m[1].replace(/\\\\/g, '\\');
        if (fs.existsSync(p)) roots.add(p);
      }
    } catch (e) { /* 忽略 */ }
  }
  const candidates = [];
  if (process.env.DEADLOCK_PATH) {
    candidates.push(path.join(process.env.DEADLOCK_PATH, 'game', 'citadel', 'panorama', 'fonts'));
    candidates.push(path.join(process.env.DEADLOCK_PATH, 'citadel', 'panorama', 'fonts'));
    candidates.push(path.join(process.env.DEADLOCK_PATH, 'panorama', 'fonts'));
  }
  for (const r of roots) {
    candidates.push(path.join(r, 'steamapps', 'common', 'Deadlock', 'game', 'citadel', 'panorama', 'fonts'));
  }
  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) return dir;
    } catch (e) { /* 忽略 */ }
  }
  return null;
}

const gameFontsDir = findGameFontsDir();

function personaName(userDir) {
  try {
    const t = fs.readFileSync(path.join(userDir, 'config', 'localconfig.vdf'), 'utf8');
    const m = t.match(/"PersonaName"\s+"([^"]+)"/);
    if (m) return m[1];
  } catch (e) { /* 忽略 */ }
  return null;
}

function listProfiles() {
  const out = [];
  for (const root of steamRoots()) {
    const ud = path.join(root, 'userdata');
    let dirs = [];
    try { dirs = fs.readdirSync(ud, { withFileTypes: true }); } catch (e) { continue; }
    for (const d of dirs) {
      if (!d.isDirectory() || !/^\d+$/.test(d.name)) continue;
      if (Number(d.name) <= 0) continue;   // 0 = 未登录/占位目录
      const userDir = path.join(ud, d.name);
      const buildFile = path.join(userDir, BUILD_REL);
      let exists = false, mtime = 0;
      try { const st = fs.statSync(buildFile); exists = st.isFile(); mtime = st.mtimeMs; } catch (e) {}
      out.push({
        steamId3: d.name,
        persona: personaName(userDir),
        file: buildFile,
        exists,
        mtime,
        steamRoot: root,
      });
    }
  }
  out.sort((a, b) => (b.exists - a.exists) || (b.mtime - a.mtime));
  // 同一个账号可能在多个 Steam 目录下都有 userdata（例如 C: 与 A: 各装过一份），
  // 按 steamId3 去重：保留"有配装文件"的、其次 mtime 最新的那条
  const seen = new Map();
  for (const acc of out) {
    const prev = seen.get(acc.steamId3);
    if (!prev) { seen.set(acc.steamId3, acc); continue; }
    const better = (acc.exists && !prev.exists) || (acc.exists === prev.exists && acc.mtime > prev.mtime);
    if (better) seen.set(acc.steamId3, acc);
  }
  return [...seen.values()];
}

function autoDetectFile() {
  const list = listProfiles();
  const withFile = list.filter((x) => x.exists);
  if (withFile.length) return withFile[0].file;
  if (list.length) return list[0].file;  // 账号在、文件还没生成
  return null;
}

const DEFAULT_FILE = autoDetectFile() || 'cached_hero_builds.kv3';

let cliBackupDir = null;
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--backup-dir' && process.argv[i + 1]) {
    cliBackupDir = path.resolve(process.argv[i + 1]);
    break;
  }
}
const DEFAULT_BACKUP_DIR = cliBackupDir || path.join(__dirname, 'backups');
const LEGACY_VERSIONED_BACKUP_RE = /[\\/]Deadlock-Builds-Editor-v[\d.]+[^\\/]*[\\/]backups[\\/]?$/i;
function isSameDir(a, b) {
  if (!a || !b) return false;
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
}
function copyBackupsNonDestructive(srcDir, dstDir) {
  try {
    if (!srcDir || !fs.existsSync(srcDir) || isSameDir(srcDir, dstDir)) return 0;
    const files = fs.readdirSync(srcDir).filter((f) => f.endsWith('.kv3'));
    if (!files.length) return 0;
    fs.mkdirSync(dstDir, { recursive: true });
    let copied = 0;
    for (const f of files) {
      const dst = path.join(dstDir, f);
      if (fs.existsSync(dst)) continue;
      try { fs.copyFileSync(path.join(srcDir, f), dst); copied++; } catch (e) {}
    }
    return copied;
  } catch (e) { return 0; }
}
const AUDIO_UI_DEFAULTS = {
  volume: 1,
  muted: false,
};
function sanitizeAudioUi(raw, base = AUDIO_UI_DEFAULTS) {
  const out = Object.assign({}, AUDIO_UI_DEFAULTS, base || {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const vol = clampNum(raw.volume, 0, 1, 3);
  if (vol != null) out.volume = vol;
  if (typeof raw.muted === 'boolean') out.muted = raw.muted;
  return out;
}
const ADVANCED_UI_DEFAULTS = {
  enabled: false,
  dockHeightPx: 536,
  axisZoom: 1.0,
  uiScale: 1.0,
  soulsScale: 1.0,
  boonScale: 1.0,
  skillIconScale: 1.0,
  itemScale: 1.0,
  sellChipScale: 1.0,
  nodeToolScale: 1.0,
  catSpendScale: 1.0,
  starScale: 1.0,
  priceDeltaScale: 1.0,
  branchNameScale: 1.0,
  hoverSoulScale: 1.0,
  cursorSoulScale: 1.0,
  tickScaleIdx: 3,
  boonMode: 'remaining',
  showPriceTicks: false,
  showBoonTicks: true,
  showAxisSkills: false,
  showPriceDelta: true,
};
const ADVANCED_BOON_MODES = new Set(['remaining', 'points', 'level']);
function clampNum(v, min, max, digits = 3) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const clamped = Math.max(min, Math.min(max, n));
  const f = 10 ** digits;
  return Math.round(clamped * f) / f;
}
function sanitizeAdvancedUi(raw, base = ADVANCED_UI_DEFAULTS) {
  const out = Object.assign({}, ADVANCED_UI_DEFAULTS, base || {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled;
  if (typeof raw.showPriceTicks === 'boolean') out.showPriceTicks = raw.showPriceTicks;
  if (typeof raw.showBoonTicks === 'boolean') out.showBoonTicks = raw.showBoonTicks;
  if (typeof raw.showAxisSkills === 'boolean') out.showAxisSkills = raw.showAxisSkills;
  if (typeof raw.showPriceDelta === 'boolean') out.showPriceDelta = raw.showPriceDelta;
  const h = clampNum(raw.dockHeightPx, 320, 2400, 0);
  if (h != null) out.dockHeightPx = h;
  const az = clampNum(raw.axisZoom, 0.12, 3.2, 4);
  if (az != null) out.axisZoom = az;
  const us = clampNum(raw.uiScale, 0.5, 1.6, 3);
  if (us != null) out.uiScale = us;
  for (const k of ['soulsScale', 'boonScale', 'skillIconScale', 'itemScale', 'sellChipScale', 'nodeToolScale', 'catSpendScale', 'starScale', 'priceDeltaScale', 'branchNameScale', 'hoverSoulScale', 'cursorSoulScale']) {
    const pv = clampNum(raw[k], 0.5, 2.0, 3);
    if (pv != null) out[k] = pv;
  }
  if (Number.isInteger(raw.tickScaleIdx) && raw.tickScaleIdx >= 0 && raw.tickScaleIdx <= 3) {
    out.tickScaleIdx = raw.tickScaleIdx;
  }
  if (typeof raw.boonMode === 'string' && ADVANCED_BOON_MODES.has(raw.boonMode)) {
    out.boonMode = raw.boonMode;
  }
  return out;
}
const VALID_UI_THEMES = new Set(['warm', 'graphite', 'classic']);
const UI_DEFAULTS = {
  onlyOfficial: true,
  onlyWithBuilds: true,
  heroSort: 0,
  buildSort: 0,
  openGroups: {},
  sideCollapsed: false,
  theme: 'warm',
  autoCheckUpdate: true,
  ignoredUpdateVersion: '',
  audio: { ...AUDIO_UI_DEFAULTS },
  advanced: { ...ADVANCED_UI_DEFAULTS },
};
const cfg = { port: 4147, file: DEFAULT_FILE, backupDir: '', ui: { ...UI_DEFAULTS, audio: { ...AUDIO_UI_DEFAULTS }, advanced: { ...ADVANCED_UI_DEFAULTS } } };
let hadConfig = true;
let configDirty = false;
try { Object.assign(cfg, JSON.parse(fs.readFileSync(configFile, 'utf8'))); } catch (e) { hadConfig = false; }
const rawUi = cfg.ui || {};
cfg.ui = Object.assign({}, UI_DEFAULTS, rawUi);
delete cfg.ui.skillDockOpen;
cfg.ui.theme = (typeof rawUi.theme === 'string' && VALID_UI_THEMES.has(rawUi.theme)) ? rawUi.theme : UI_DEFAULTS.theme;
cfg.ui.autoCheckUpdate = typeof rawUi.autoCheckUpdate === 'boolean' ? rawUi.autoCheckUpdate : UI_DEFAULTS.autoCheckUpdate;
cfg.ui.ignoredUpdateVersion = (typeof rawUi.ignoredUpdateVersion === 'string' && rawUi.ignoredUpdateVersion.length <= 32)
  ? rawUi.ignoredUpdateVersion.trim()
  : '';
cfg.ui.audio = sanitizeAudioUi(rawUi.audio, AUDIO_UI_DEFAULTS);
cfg.ui.advanced = sanitizeAdvancedUi(rawUi.advanced, ADVANCED_UI_DEFAULTS);
if (typeof cfg.backupDir !== 'string') {
  cfg.backupDir = '';
} else {
  cfg.backupDir = cfg.backupDir.trim();
  if (cfg.backupDir) {
    if (isSameDir(cfg.backupDir, DEFAULT_BACKUP_DIR)) {
      cfg.backupDir = '';
      configDirty = true;
    } else if (LEGACY_VERSIONED_BACKUP_RE.test(cfg.backupDir)) {
      copyBackupsNonDestructive(cfg.backupDir, DEFAULT_BACKUP_DIR);
      cfg.backupDir = '';
      configDirty = true;
    }
  }
}
function backupDirPath() { return (cfg.backupDir && cfg.backupDir.trim()) ? cfg.backupDir.trim() : DEFAULT_BACKUP_DIR; }
let autoOpen = false;
let fileFromCli = false;
let savedPort = cfg.port;   // config.json 里记住的端口，命令行 --port 不覆盖它
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '--port') cfg.port = Number(process.argv[++i]);
  else if (a === '--file') { cfg.file = process.argv[++i]; fileFromCli = true; }
  else if (a === '--config') { ++i; }
  else if (a === '--backup-dir') { ++i; }
  else if (a === '--open') autoOpen = true;
}
function saveConfig() {
  try {
    fs.mkdirSync(path.dirname(configFile), { recursive: true });
    fs.writeFileSync(configFile, JSON.stringify({ port: savedPort, file: cfg.file, backupDir: cfg.backupDir, ui: cfg.ui }, null, 2), 'utf8');
  } catch (e) { /* 只读目录就跳过 */ }
}
if (!fileFromCli) {
  if (!cfg.file || !fs.existsSync(cfg.file)) {
    const auto = autoDetectFile();
    if (auto) cfg.file = auto;
  }
}
if (!hadConfig || configDirty) saveConfig();

// 英雄技能表：hero_id -> [{abilityId, name} x4]，来自参考配装 + 技能对照表
let skillMap = {};
try { skillMap = JSON.parse(fs.readFileSync(path.join(__dirname, 'lib', 'skills.json'), 'utf8')); } catch (e) { /* 缺失时降级 */ }

// 复刻商店完整装备与官方过滤表
let shopData = null;
try { shopData = JSON.parse(fs.readFileSync(path.join(__dirname, 'lib', 'shop-items.json'), 'utf8')); } catch (e) { /* 缺失时降级 */ }

// 配装标签与技能/装备图标映射（346 条）
let tagIconsMap = {};
try { tagIconsMap = JSON.parse(fs.readFileSync(path.join(__dirname, 'lib', 'tag-icons.json'), 'utf8')).icons || {}; } catch (e) { /* 缺失时降级 */ }

// 复刻技能详情悬浮卡数据（176 条可用英雄技能）
let skillDetailsData = null;
try { skillDetailsData = JSON.parse(fs.readFileSync(path.join(__dirname, 'lib', 'skill-details.json'), 'utf8')); } catch (e) { /* 缺失时降级 */ }

// 英雄表（从 Deadlock Hero Build Cleaner 的资源里提取）
// 装备目录（从参考配装文件里提取的 156 件装备）
let ITEMS_CATALOG = [];
try { ITEMS_CATALOG = JSON.parse(fs.readFileSync(path.join(__dirname, 'lib', 'items.json'), 'utf8')); } catch (e) { ITEMS_CATALOG = []; }

const heroMap = {};
try {
  for (const h of JSON.parse(fs.readFileSync(path.join(__dirname, 'lib', 'heroes.json'), 'utf8'))) heroMap[h.heroField] = h;
} catch (e) { console.warn('heroes.json 读取失败', e.message); }

const SECTIONS = [['Unpublished', '我的配装'], ['Favorites', '收藏'], ['SavedLastUsed', '上次使用']];

const state = { file: null, format: null, fileSize: 0, root: null, entries: [], blobs: {}, lastUsed: [] };

// 用 LastUsedBuilds（英雄名 → 配装 ID）反推 英雄号 → 英雄名，补齐表里缺的
function enrichHeroMap(entries, lastUsed) {
  let added = 0;
  for (const [heroKey, bid] of lastUsed) {
    const e = entries.find((x) => x.buildId === bid);
    if (!e || e.heroId == null || heroMap[e.heroId]) continue;
    heroMap[e.heroId] = { heroField: e.heroId, heroKey, englishName: null, zhName: null, inferred: true };
    added++;
  }
  if (added) {
    try {
      const list = Object.values(heroMap).sort((a, b) => a.heroField - b.heroField);
      fs.writeFileSync(path.join(__dirname, 'lib', 'heroes.json'), JSON.stringify(list, null, 2), 'utf8');
    } catch (e) { /* 只读就跳过 */ }
  }
  return added;
}

function loadFile(file) {
  const r = readKV3File(file);
  let entries = [];
  const blobs = {};
  const lu0 = r.root.LastUsedBuilds && typeof r.root.LastUsedBuilds === 'object' ? r.root.LastUsedBuilds : {};
  const lastUsedArr = Object.entries(lu0).map(([k, v]) => [k, Number(v)]);
  for (const [key] of SECTIONS) {
    const arr = Array.isArray(r.root[key]) ? r.root[key] : [];
    arr.forEach((blob, i) => {
      if (!Buffer.isBuffer(blob)) return;
      const info = inspectEntry(blob, key, i, heroMap);
      entries.push(info);
      blobs[key + ':' + i] = blob;
    });
  }
  if (enrichHeroMap(entries, lastUsedArr)) {
    // 补到新英雄名后重新解析一遍，让条目标题/英雄名更新
    entries = [];
    for (const [key] of SECTIONS) {
      const arr = Array.isArray(r.root[key]) ? r.root[key] : [];
      arr.forEach((blob, i) => { if (Buffer.isBuffer(blob)) entries.push(inspectEntry(blob, key, i, heroMap)); });
    }
  }
  state.file = file;
  state.format = r.format;
  state.fileSize = r.bytes;
  state.root = r.root;
  state.entries = entries;
  state.blobs = blobs;
  state.wrappers = {};
  for (const [key] of SECTIONS) {
    const arr = Array.isArray(r.root[key]) ? r.root[key] : [];
    arr.forEach((blob, i) => {
      if (!Buffer.isBuffer(blob)) return;
      try { state.wrappers[key + ':' + i] = decodeProto(blob, BUILD_ENTRY); } catch (e) { /* 保留原字节即可 */ }
    });
  }
  const lu = r.root.LastUsedBuilds && typeof r.root.LastUsedBuilds === 'object' ? r.root.LastUsedBuilds : {};
  state.lastUsed = Object.entries(lu).map(([k, v]) => [k, Number(v)]);
}

function toModel() {
  const counts = {};
  for (const [k] of SECTIONS) counts[k] = state.entries.filter((e) => e.section === k).length;
  return {
    appVersion: APP_VERSION,
    file: state.file,
    format: state.format,
    fileSize: state.fileSize,
    lastUsed: state.lastUsed,
    entries: state.entries.map((e) => {
      const { build, ...rest } = e;
      return { ...rest, build: build || null };
    }),
    sections: SECTIONS.map(([k, label]) => ({ key: k, label, count: counts[k] })),
    skills: skillMap,
    backupDir: backupDirPath(),
    defaultBackupDir: DEFAULT_BACKUP_DIR,
    backupDirIsDefault: !cfg.backupDir,
    ui: cfg.ui,
    heroes: Object.values(heroMap).sort((a, b) => a.heroField - b.heroField),
    items: ITEMS_CATALOG,
    tagIcons: tagIconsMap,
  };
}

function itemNameOf(id) {
  const it = ITEMS_CATALOG.find((x) => x.id === id);
  return it ? it.name : '未知装备 #' + id;
}

const CATEGORY_NAME_TOKEN_TO_ZH = {
  '#Citadel_HeroBuilds_EarlyGame': '游戏前期',
  '#Citadel_HeroBuilds_MidGame': '游戏中期',
  '#Citadel_HeroBuilds_LateGame': '游戏后期',
  '#Citadel_HeroBuilds_Early': '前期',
  '#Citadel_HeroBuilds_Mid': '中期',
  '#Citadel_HeroBuilds_Late': '后期',
  '#Citadel_HeroBuilds_Lane': '对线',
};

// 校验：同一套配装里装备不能重复（跨类别也算重复）
function findDuplicateItems(entries) {
  const lines = [];
  let count = 0;
  for (const e of entries) {
    if (!e.build) continue;
    const cats2 = (e.build.details && e.build.details.mod_categories) || [];
    const where = new Map();
    cats2.forEach((c, ci) => {
      (c.mods || []).forEach((m) => {
        if (!m || !m.ability_id) return;
        if (!where.has(m.ability_id)) where.set(m.ability_id, []);
        where.get(m.ability_id).push(ci);
      });
    });
    const dups = [...where.entries()].filter(([, cis]) => cis.length > 1);
    if (!dups.length) continue;
    count++;
    const meta = heroMap[e.heroId];
    const heroName = meta ? (meta.zhName || meta.englishName || meta.heroKey) : ('英雄 ' + e.heroId);
    const en = meta && meta.englishName ? ' ' + meta.englishName : '';
    lines.push(count + ') ' + heroName + en + ' · #' + e.buildId + ' · ' + (e.build.name || '(未命名)'));
    for (const [id, cis] of dups) {
      const catNames = cis.map((ci) => {
        const c = cats2[ci] || {};
        const disp = CATEGORY_NAME_TOKEN_TO_ZH[c.name] || c.name || ('第 ' + (ci + 1) + ' 类');
        return '「' + disp + '」';
      }).join(' ');
      lines.push('   · ' + itemNameOf(id) + ' 出现在 ' + catNames);
    }
  }
  if (!count) return null;
  return '有 ' + count + ' 条配装存在重复装备（同一套配装里每件装备只能出现一次），已取消保存：\n\n' + lines.join('\n');
}

function formatLocalStamp(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return d.getFullYear()
    + '-' + pad(d.getMonth() + 1)
    + '-' + pad(d.getDate())
    + '_' + pad(d.getHours())
    + '-' + pad(d.getMinutes())
    + '-' + pad(d.getSeconds());
}

function saveModel(model) {
  if (!state.root) throw new Error('尚未加载文件');
  const dupMsg = findDuplicateItems(model.entries || []);
  if (dupMsg) throw new Error(dupMsg);
  const bySection = {};
  for (const [k] of SECTIONS) bySection[k] = [];
  for (const e of model.entries || []) {
    if (!e.section || !SECTIONS.some(([k]) => k === e.section)) throw new Error('未知分区 ' + e.section);
    let blob;
    if (e.build && e.parsed) {
      // 外壳字段（field 2 = 收藏标记，field 3/8 = 其它）由前端带回，逐字节还原
      const unknown = (e.extras || []).filter((x) => x && x.hex).map((x) => x.hex);
      blob = encodeProto({ hero_build: e.build, __unknown: unknown }, BUILD_ENTRY);
    } else {
      blob = state.blobs[e.key];
    }
    if (!Buffer.isBuffer(blob)) throw new Error('找不到原始数据：' + e.key);
    bySection[e.section].push(blob);
  }
  for (const [k] of SECTIONS) state.root[k] = bySection[k];

  if (Array.isArray(model.lastUsed)) {
    const lu = {};
    for (const [k, v] of model.lastUsed) lu[k] = Number(v);
    state.root.LastUsedBuilds = lu;
  }

  const out = encodeBinaryKV5(state.root, { compress: true });
  const originalSize = fs.existsSync(state.file) ? fs.statSync(state.file).size : 0;
  const blobBytes = Object.values(bySection).reduce((a, arr) => a + arr.reduce((x, b) => x + b.length, 0), 0);
  if (originalSize > 500 && out.length < originalSize * 0.5) {
    throw new Error('输出文件异常缩小（' + out.length + ' 字节，原 ' + originalSize + '），已中止，原文件未改动。blob 总字节 ' + blobBytes);
  }
  if (blobBytes === 0) throw new Error('所有配装 blob 都是空的，已中止');

  // 1) 带时间戳的备份（放在编辑器的 backups/ 里，不动游戏目录；使用本机本地时间，同秒重名自动加序号）
  let backup = null;
  try {
    fs.mkdirSync(backupDirPath(), { recursive: true });
    const baseName = path.basename(state.file, '.kv3');
    const stamp = formatLocalStamp();
    backup = path.join(backupDirPath(), baseName + '.' + stamp + '.kv3');
    let seq = 1;
    while (fs.existsSync(backup)) {
      backup = path.join(backupDirPath(), baseName + '.' + stamp + '-' + seq + '.kv3');
      seq++;
    }
    fs.copyFileSync(state.file, backup);
    pruneBackups();
  } catch (e) { backup = null; }

  // 2) 原子写入：先写临时文件，回读校验通过后再替换
  try { fs.mkdirSync(path.dirname(state.file), { recursive: true }); } catch (e) {}
  const tmp = state.file + '.tmp';
  fs.writeFileSync(tmp, out);
  let check;
  try {
    check = readKV3File(tmp);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch {}
    throw new Error('写入校验失败，原文件未改动：' + e.message);
  }
  fs.renameSync(tmp, state.file);

  // 3) 额外原子写入最新保存后快照（不占 20 份轮转配额，用于游戏删装后恢复备注与配置）
  try {
    fs.mkdirSync(backupDirPath(), { recursive: true });
    const lastSavedPath = path.join(backupDirPath(), LAST_SAVED_BACKUP_NAME);
    const lastSavedTmp = lastSavedPath + '.tmp';
    fs.writeFileSync(lastSavedTmp, out);
    fs.renameSync(lastSavedTmp, lastSavedPath);
  } catch (e) { /* 快照写入失败不影响已完成的保存 */ }

  const counts = SECTIONS.map(([k]) => check.root[k].length).join('/');
  return { ok: true, bytes: out.length, backup, counts, file: state.file };
}

function pruneBackups(keepCount) {
  const keep = keepCount || 20;
  try {
    const files = fs.readdirSync(backupDirPath())
      .filter((f) => f.endsWith('.kv3') && f.toLowerCase() !== LAST_SAVED_BACKUP_NAME)
      .map((f) => ({ f, t: fs.statSync(path.join(backupDirPath(), f)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    for (const x of files.slice(keep)) { try { fs.rmSync(path.join(backupDirPath(), x.f)); } catch {} }
  } catch (e) { /* 忽略 */ }
}

function json(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > 64 * 1024 * 1024) { reject(new Error('请求体过大')); req.destroy(); return; } chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  try {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/shop.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store, must-revalidate' });
      res.end(fs.readFileSync(path.join(__dirname, 'public', 'shop.html')));
      return;
    }
    if (req.method === 'GET' && (url.pathname.startsWith('/css/') || url.pathname.startsWith('/js/'))) {
      const rel = decodeURIComponent(url.pathname.slice(1));
      const pubDir = path.join(__dirname, 'public');
      const fp = path.join(pubDir, rel);
      if (!fp.startsWith(pubDir + path.sep) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('not found');
      }
      const ext = path.extname(fp).toLowerCase();
      const mime = ext === '.html' ? 'text/html; charset=utf-8'
        : ext === '.css' ? 'text/css; charset=utf-8'
        : (ext === '.js' || ext === '.mjs') ? 'application/javascript; charset=utf-8'
        : ext === '.json' ? 'application/json; charset=utf-8'
        : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store, must-revalidate' });
      return res.end(fs.readFileSync(fp));
    }
    if (req.method === 'GET' && url.pathname === '/api/shop-data') {
      if (!shopData) return json(res, 404, { error: '缺少 lib/shop-items.json，请先运行 生成商店数据.mjs 与 同步到编辑器.mjs' });
      return json(res, 200, shopData);
    }
    if (req.method === 'GET' && url.pathname === '/api/skill-details') {
      if (!skillDetailsData) return json(res, 404, { error: '缺少 lib/skill-details.json，请先运行 生成技能数据.mjs 与 同步到编辑器.mjs' });
      return json(res, 200, skillDetailsData);
    }
    if (req.method === 'GET' && url.pathname.startsWith('/assets/')) {
      // 静态素材（图标等），只允许 public/assets 下、禁止路径穿越
      const rel = decodeURIComponent(url.pathname.slice('/assets/'.length));
      const dir = path.join(__dirname, 'public', 'assets');
      const fp = path.join(dir, rel);
      if (!fp.startsWith(dir + path.sep) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('not found');
      }
      const ext = path.extname(fp).toLowerCase();
      const mime = ext === '.svg' ? 'image/svg+xml'
        : ext === '.png' ? 'image/png'
        : (ext === '.jpg' || ext === '.jpeg') ? 'image/jpeg'
        : ext === '.webp' ? 'image/webp'
        : ext === '.mp3' ? 'audio/mpeg'
        : ext === '.ogg' ? 'audio/ogg'
        : ext === '.wav' ? 'audio/wav'
        : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' });
      return res.end(fs.readFileSync(fp));
    }
    if (req.method === 'GET' && url.pathname.startsWith('/game-fonts/')) {
      if (!gameFontsDir) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('game fonts directory not found');
      }
      const fname = decodeURIComponent(url.pathname.slice('/game-fonts/'.length));
      if (!/^[a-z0-9._-]+\.(ttf|otf)$/i.test(fname)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('not found');
      }
      const fp = path.join(gameFontsDir, fname);
      if (!fp.startsWith(gameFontsDir + path.sep) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('not found');
      }
      const ext = path.extname(fp).toLowerCase();
      const mime = ext === '.otf' ? 'font/otf' : 'font/ttf';
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=86400' });
      return res.end(fs.readFileSync(fp));
    }
    if (req.method === 'GET' && url.pathname === '/api/pick-folder') {
      let outFile = null;
      try {
        outFile = path.join(os.tmpdir(), 'dbe-dir-' + Date.now() + '.txt');
        const lines = [
          "$ErrorActionPreference = 'Stop'",
          'Add-Type -AssemblyName System.Windows.Forms | Out-Null',
          '$f = New-Object System.Windows.Forms.FolderBrowserDialog',
          '$f.Description = "选择备份文件夹"',
          '$f.ShowNewFolderButton = $true',
          'if ($f.ShowDialog() -eq "OK") {',
          '  $utf8 = New-Object System.Text.UTF8Encoding($false)',
          "  [System.IO.File]::WriteAllText('" + outFile.replace(/'/g, "''") + "', $f.SelectedPath, $utf8)",
          '}',
        ].join('\r\n');
        const encoded = Buffer.from(lines, 'utf16le').toString('base64');
        execSync('powershell -NoProfile -STA -ExecutionPolicy Bypass -EncodedCommand ' + encoded, { timeout: 180000, windowsHide: true, stdio: 'ignore' });
        let picked = '';
        if (fs.existsSync(outFile)) picked = fs.readFileSync(outFile, 'utf8').replace(/^\uFEFF/, '').trim();
        if (!picked) return json(res, 200, { cancelled: true });
        return json(res, 200, { dir: picked });
      } catch (e) {
        return json(res, 500, { error: "无法打开文件夹选择框：" + String(e.message || e) });
      } finally {
        if (outFile) { try { fs.rmSync(outFile, { force: true }); } catch (e) {} }
      }
    }
    if (req.method === 'POST' && url.pathname === '/api/backupdir') {
      const body = JSON.parse(await readBody(req));
      const dir = typeof body.dir === 'string' ? body.dir.trim() : '';
      if (!dir || !path.isAbsolute(dir)) return json(res, 400, { error: '需要绝对路径' });
      const oldDir = backupDirPath();
      if (isSameDir(dir, oldDir)) {
        if (isSameDir(dir, DEFAULT_BACKUP_DIR) && cfg.backupDir) {
          cfg.backupDir = '';
          saveConfig();
        }
        return json(res, 200, { ok: true, dir: backupDirPath(), migrated: 0, unchanged: true });
      }
      try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { return json(res, 500, { error: '无法创建目录：' + e.message }); }
      // 迁移旧备份（复制成功后删除源文件，重名自动加后缀）
      let migrated = 0, skipped = 0;
      try {
        if (fs.existsSync(oldDir)) {
          for (const f of fs.readdirSync(oldDir)) {
            if (!f.endsWith('.kv3')) continue;
            const src = path.join(oldDir, f);
            if (f.toLowerCase() === LAST_SAVED_BACKUP_NAME) {
              const dstLast = path.join(dir, LAST_SAVED_BACKUP_NAME);
              try {
                let shouldCopy = !fs.existsSync(dstLast);
                if (!shouldCopy) {
                  shouldCopy = fs.statSync(src).mtimeMs >= fs.statSync(dstLast).mtimeMs;
                }
                if (shouldCopy) fs.copyFileSync(src, dstLast);
                fs.unlinkSync(src);
                if (shouldCopy) migrated++;
              } catch (e) { skipped++; }
              continue;
            }
            let dst = path.join(dir, f);
            let n = 1;
            while (fs.existsSync(dst)) {
              dst = path.join(dir, f.replace(/\.kv3$/i, '') + '-' + n + '.kv3');
              n++;
            }
            try { fs.copyFileSync(src, dst); fs.unlinkSync(src); migrated++; } catch (e) { skipped++; }
          }
        }
      } catch (e) { /* 迁移失败不影响切换 */ }
      cfg.backupDir = isSameDir(dir, DEFAULT_BACKUP_DIR) ? '' : dir;
      saveConfig();
      return json(res, 200, { ok: true, dir: backupDirPath(), migrated, skipped, oldDir, isDefault: !cfg.backupDir });
    }
    if (req.method === 'GET' && url.pathname === '/api/state') {
      const file = url.searchParams.get('file') || cfg.file;
      if (!file) return json(res, 400, { error: '缺少文件路径' });
      if (!fs.existsSync(file)) return json(res, 404, { error: '文件不存在：' + file });
      loadFile(file); cfg.file = file; saveConfig();
      return json(res, 200, toModel());
    }
    if (req.method === 'POST' && url.pathname === '/api/save') {
      const body = JSON.parse(await readBody(req));
      if (!state.root) return json(res, 400, { error: '尚未加载文件' });
      return json(res, 200, saveModel(body));
    }
    if (req.method === 'POST' && url.pathname === '/api/recover-mod-meta') {
      const body = JSON.parse(await readBody(req));
      const heroId = Number(body && body.heroId);
      const buildId = Number(body && body.buildId);
      const buildName = typeof (body && body.buildName) === 'string' ? body.buildName : '';
      const rawIds = Array.isArray(body && body.abilityIds) ? body.abilityIds : [];
      const abilityIds = [];
      const seen = new Set();
      for (const raw of rawIds) {
        const n = Number(raw);
        if (!Number.isInteger(n) || n <= 0 || seen.has(n)) continue;
        seen.add(n);
        abilityIds.push(n);
        if (abilityIds.length >= 200) break;
      }
      const heroSkills = Array.isArray(skillMap[String(heroId)]) ? skillMap[String(heroId)] : null;
      const validSkillIds = heroSkills ? new Set(heroSkills.map((s) => Number(s.abilityId)).filter((n) => Number.isInteger(n) && n > 0)) : null;
      const nonUltSkillIds = heroSkills ? new Set(heroSkills.filter((s) => !s.isUltimate).map((s) => Number(s.abilityId)).filter((n) => Number.isInteger(n) && n > 0)) : null;
      const itemImbueRuleByAid = new Map();
      for (const it of ITEMS_CATALOG) {
        if (!it || !Number.isInteger(Number(it.id))) continue;
        itemImbueRuleByAid.set(Number(it.id), it.imbueTargetRule || (it.imbue ? 'signature' : ''));
      }
      const result = recoverMissingModMetaFromDir(backupDirPath(), {
        heroId,
        buildId,
        buildName,
        abilityIds,
        validSkillIds,
        nonUltSkillIds,
        itemImbueRuleByAid,
      });
      return json(res, 200, { ok: true, ...result });
    }
    if (req.method === 'GET' && url.pathname === '/api/update-check') {
      try {
        const apiUrl = `https://api.github.com/repos/${UPDATE_REPO_SLUG}/releases/latest`;
        const upRes = await fetch(apiUrl, {
          headers: {
            'User-Agent': `Deadlock-Builds-Editor/${APP_VERSION}`,
            Accept: 'application/vnd.github+json',
          },
          signal: AbortSignal.timeout(12000),
        });
        if (!upRes.ok) {
          return json(res, 200, {
            ok: false,
            status: 'error',
            currentVersion: APP_VERSION,
            releaseUrl: `https://github.com/${UPDATE_REPO_SLUG}/releases/latest`,
            canSelfUpdate: false,
            isPortable: false,
            error: `检查更新失败：HTTP ${upRes.status}`,
          });
        }
        const rel = await upRes.json();
        const latestVersion = String((rel && rel.tag_name) || '').trim().replace(/^v/i, '');
        const rawUrl = String((rel && rel.html_url) || '');
        const releaseUrl = rawUrl.startsWith(`https://github.com/${UPDATE_REPO_SLUG}`)
          ? rawUrl
          : `https://github.com/${UPDATE_REPO_SLUG}/releases/latest`;
        const hasUpdate = !!latestVersion && compareSemverStr(latestVersion, APP_VERSION) > 0;
        return json(res, 200, {
          ok: true,
          status: hasUpdate ? 'available' : 'up-to-date',
          currentVersion: APP_VERSION,
          latestVersion,
          hasUpdate,
          releaseUrl,
          releaseNotes: String((rel && rel.body) || ''),
          publishedAt: String((rel && rel.published_at) || ''),
          canSelfUpdate: false,
          isPortable: false,
        });
      } catch (e) {
        return json(res, 200, {
          ok: false,
          status: 'error',
          currentVersion: APP_VERSION,
          releaseUrl: `https://github.com/${UPDATE_REPO_SLUG}/releases/latest`,
          canSelfUpdate: false,
          isPortable: false,
          error: `无法连接 GitHub：${String((e && e.message) || e)}`,
        });
      }
    }
    if (req.method === 'POST' && url.pathname === '/api/ui') {
      const body = JSON.parse(await readBody(req));
      if (typeof body.onlyOfficial === 'boolean') cfg.ui.onlyOfficial = body.onlyOfficial;
      if (typeof body.onlyWithBuilds === 'boolean') cfg.ui.onlyWithBuilds = body.onlyWithBuilds;
      if (Number.isInteger(body.heroSort)) cfg.ui.heroSort = Math.max(0, Math.min(3, body.heroSort));
      if (Number.isInteger(body.buildSort)) cfg.ui.buildSort = Math.max(0, Math.min(3, body.buildSort));
      if (typeof body.sideCollapsed === 'boolean') cfg.ui.sideCollapsed = body.sideCollapsed;
      if (typeof body.theme === 'string' && VALID_UI_THEMES.has(body.theme)) cfg.ui.theme = body.theme;
      if (typeof body.autoCheckUpdate === 'boolean') cfg.ui.autoCheckUpdate = body.autoCheckUpdate;
      if (typeof body.ignoredUpdateVersion === 'string' && body.ignoredUpdateVersion.length <= 32) {
        cfg.ui.ignoredUpdateVersion = body.ignoredUpdateVersion.trim();
      }
      if (body.audio && typeof body.audio === 'object' && !Array.isArray(body.audio)) {
        cfg.ui.audio = sanitizeAudioUi(body.audio, cfg.ui.audio);
      }
      if (body.advanced && typeof body.advanced === 'object' && !Array.isArray(body.advanced)) {
        cfg.ui.advanced = sanitizeAdvancedUi(body.advanced, cfg.ui.advanced);
      }
      if (body.openGroups && typeof body.openGroups === 'object' && !Array.isArray(body.openGroups)) {
        const g = {};
        let n = 0;
        for (const k of Object.keys(body.openGroups)) {
          if (n++ > 300) break;
          if (typeof k !== 'string' || k.length > 80) continue;
          if (body.openGroups[k] === true) g[k] = true;
        }
        cfg.ui.openGroups = g;
      }
      saveConfig();
      return json(res, 200, { ok: true, ui: cfg.ui });
    }
    if (req.method === 'GET' && url.pathname === '/api/profiles') {
      const list = listProfiles();
      return json(res, 200, {
        steamRoots: steamRoots(),
        current: cfg.file,
        accounts: list.map((x) => ({
          steamId3: x.steamId3,
          persona: x.persona,
          file: x.file,
          exists: x.exists,
          mtime: x.mtime,
        })),
      });
    }
    if (req.method === 'GET' && url.pathname === '/api/browse') {
      let outFile = null;
      try {
        // 用 -EncodedCommand（UTF-16LE base64）传脚本，避免中文被系统 ANSI 代码页误解码；
        // 结果写到临时文件再读，避免控制台输出编码问题
        outFile = path.join(os.tmpdir(), 'dbe-pick-' + Date.now() + '.txt');
        const lines = [
          "$ErrorActionPreference = 'Stop'",
          'Add-Type -AssemblyName System.Windows.Forms | Out-Null',
          '$f = New-Object System.Windows.Forms.OpenFileDialog',
          '$f.Title = "选择 cached_hero_builds.kv3"',
          '$f.Filter = "KV3 文件 (*.kv3)|*.kv3|所有文件 (*.*)|*.*"',
          'if ($f.ShowDialog() -eq "OK") {',
          '  $utf8 = New-Object System.Text.UTF8Encoding($false)',
          "  [System.IO.File]::WriteAllText('" + outFile.replace(/'/g, "''") + "', $f.FileName, $utf8)",
          '}',
        ].join('\r\n');
        const encoded = Buffer.from(lines, 'utf16le').toString('base64');
        execSync('powershell -NoProfile -STA -ExecutionPolicy Bypass -EncodedCommand ' + encoded, {
          timeout: 180000,
          windowsHide: true,
          stdio: 'ignore',
        });
        let picked = '';
        if (fs.existsSync(outFile)) picked = fs.readFileSync(outFile, 'utf8').replace(/^\uFEFF/, '').trim();
        if (!picked) return json(res, 200, { cancelled: true });
        return json(res, 200, { file: picked });
      } catch (e) {
        return json(res, 500, { error: "无法打开系统文件选择框：" + String(e.message || e) });
      } finally {
        if (outFile) { try { fs.rmSync(outFile, { force: true }); } catch (e) {} }
      }
    }
    if (req.method === 'GET' && url.pathname === '/api/text') {
      const r = readKV3File(state.file);
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(encodeTextKV3(r.root));
      return;
    }
    json(res, 404, { error: 'not found' });
  } catch (e) {
    const msg = String((e && e.message) || e);
    const denied = /EPERM|EACCES/.test(msg);
    json(res, 500, { error: denied ? ('写入被系统拒绝（权限/沙箱）：' + msg) : msg });
  }
});

server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE') {
    console.error('[错误] 端口 ' + cfg.port + ' 已被占用。可能是上一个编辑器窗口还开着。');
    console.error('       关掉旧的命令行窗口，或改 config.json 里的 port。');
  } else {
    console.error('[错误]', e);
  }
  process.exit(1);
});

server.listen(cfg.port, '127.0.0.1', () => {
  const addr = server.address();
  const actualPort = addr && typeof addr === 'object' ? addr.port : cfg.port;
  const url = 'http://127.0.0.1:' + actualPort;
  console.log('');
  console.log('  Deadlock 配装编辑器已启动');
  console.log('  地址: ' + url);
  console.log('  文件: ' + cfg.file);
  console.log('DBE_READY_URL=' + url);
  console.log('');
  console.log('  如果浏览器没自动打开，复制上面的地址到浏览器里。关闭这个窗口即退出。');
  console.log('');
  if (autoOpen) {
    try {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } catch (e) { /* 打不开就让用户手动访问 */ }
  }
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    try { server.close(() => process.exit(0)); } catch (e) { process.exit(0); }
    setTimeout(() => process.exit(0), 2000).unref();
  });
}
