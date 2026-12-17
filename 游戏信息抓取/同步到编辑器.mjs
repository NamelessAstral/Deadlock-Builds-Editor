#!/usr/bin/env node
// 把 游戏信息抓取/data 的新数据同步进 editor/lib（写之前先备份旧文件）
//
//   node 同步到编辑器.mjs
//   node 同步到编辑器.mjs --data <数据目录> --lib <editor/lib 目录>
//
// 转换关系：
//   data/heroes.json    -> editor/lib/heroes.json   { heroField, heroKey, englishName, zhName, playable, devState, minimapIcon, smallIcon }
//   data/items.json     -> editor/lib/items.json    { id, devName, englishName, zhName, name, cat(中文), category, tier }
//   data/abilities.json -> editor/lib/skills.json   { "<heroId>": [{ abilityId, devName, englishName, name }] }

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
let dataDir = path.join(__dirname, 'data');
let libDir = path.join(__dirname, '..', 'editor', 'lib');
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--data') dataDir = argv[++i];
  else if (argv[i] === '--lib') libDir = argv[++i];
}

const readJson = (name) => JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
const heroesSrc = readJson('heroes.json');
const abilitiesSrc = readJson('abilities.json');
const itemsSrc = readJson('items.json');
const tagIconsSrc = readJson('build-icon-map.json');
const shopItemsSrc = readJson('shop-items.json');
const skillDetailsSrc = readJson('skill-details.json');
let heroMinimapIconsSrc = null;
try { heroMinimapIconsSrc = readJson('hero-minimap-icons.json'); } catch {}
const heroMinimapById = new Map(((heroMinimapIconsSrc && heroMinimapIconsSrc.icons) || []).map((x) => [Number(x.heroId), x.file]));
let heroSmallIconsSrc = null;
try { heroSmallIconsSrc = readJson('hero-small-icons.json'); } catch {}
const heroSmallById = new Map(((heroSmallIconsSrc && heroSmallIconsSrc.icons) || []).map((x) => [Number(x.heroId), x.file]));

const errors = [];
const warnings = [];
const CAT_OK = new Set(['武器', '活力', '元灵']);

// ---------- 英雄 ----------
const heroes = heroesSrc
  .map((h) => {
    const out = {
      heroField: h.heroId,
      heroKey: h.devName,
      englishName: h.englishName,
      zhName: h.zhName,
      playable: h.playable,
      devState: h.devState,
    };
    const mmFile = heroMinimapById.get(Number(h.heroId));
    if (mmFile) out.minimapIcon = mmFile;
    const smFile = heroSmallById.get(Number(h.heroId));
    if (smFile) out.smallIcon = smFile;
    return out;
  })
  .sort((a, b) => a.heroField - b.heroField);

const playable = heroes.filter((h) => h.playable);
if (playable.length !== 44) errors.push('可用英雄数 = ' + playable.length + '（预期 44）');
if (new Set(heroes.map((h) => h.heroField)).size !== heroes.length) errors.push('英雄编号有重复');
if (heroes.length !== 65) warnings.push('英雄总数 = ' + heroes.length + '（此前为 65）');

// ---------- 装备 ----------
const items = itemsSrc
  .map((x) => ({
    id: x.abilityId,
    devName: x.devName,
    englishName: x.englishName,
    zhName: x.zhName,
    name: x.zhName || x.englishName,
    cat: x.categoryZh,
    category: x.category,
    tier: x.tier,
    isActive: !!x.isActive,
    activation: x.activation || null,
    imbue: x.imbue || null,
    imbueZh: x.imbueZh || null,
    imbueTargetRule: x.imbueTargetRule || null,
  }))
  .sort((a, b) => (a.cat === b.cat ? 0 : ['武器', '活力', '元灵'].indexOf(a.cat) - ['武器', '活力', '元灵'].indexOf(b.cat)) || (a.tier - b.tier) || a.name.localeCompare(b.name));

if (items.length !== 156) warnings.push('标准装备数 = ' + items.length + '（此前为 156）');
if (new Set(items.map((x) => x.id)).size !== items.length) errors.push('装备数值 ID 有重复');
for (const x of items) {
  if (!x.id) errors.push('装备缺少数值 ID: ' + x.devName);
  if (!CAT_OK.has(x.cat)) errors.push('装备类别不合法: ' + x.devName + ' cat=' + x.cat);
  if (!(x.tier >= 1 && x.tier <= 4)) errors.push('装备等级不合法: ' + x.devName + ' tier=' + x.tier);
  if (!x.name) errors.push('装备缺少显示名: ' + x.devName);
}
const itemByDev = new Map(items.map((x) => [x.devName, x]));
const itemSamples = [
  ['upgrade_headshot_booster', 2010028405, '武器', 1],
  ['upgrade_ability_power_shard', 630839635, '元灵', 4],
  ['upgrade_proc_silence', null, '武器', 4],
];
for (const [dev, id, cat, tier] of itemSamples) {
  const hit = itemByDev.get(dev);
  if (!hit) { errors.push('样例装备缺失: ' + dev); continue; }
  if (id != null && hit.id !== id) errors.push('样例装备 ID 不符: ' + dev + ' = ' + hit.id + '（预期 ' + id + '）');
  if (hit.cat !== cat) errors.push('样例装备类别不符: ' + dev + ' = ' + hit.cat + '（预期 ' + cat + '）');
  if (hit.tier !== tier) errors.push('样例装备等级不符: ' + dev + ' = T' + hit.tier + '（预期 T' + tier + '）');
}

// ---------- 技能 ----------
const skills = {};
for (const a of abilitiesSrc) {
  if (!a.playable) continue;
  const list = a.abilities.slice().sort((x, y) => x.slot - y.slot).map((s) => ({
    abilityId: s.abilityId,
    devName: s.devName,
    englishName: s.englishName,
    name: s.zhName || s.englishName,
    isUltimate: !!s.isUltimate,
  }));
  if (list.length !== 4) errors.push('英雄 ' + a.heroDevName + ' 的技能数 = ' + list.length);
  for (const s of list) {
    if (!s.abilityId) errors.push('技能缺少数值 ID: ' + a.heroDevName + ' ' + s.devName);
    if (!s.name) errors.push('技能缺少显示名: ' + a.heroDevName + ' ' + s.devName);
  }
  skills[String(a.heroId)] = list;
}
const skillHeroCount = Object.keys(skills).length;
if (skillHeroCount !== 44) errors.push('技能表英雄数 = ' + skillHeroCount + '（预期 44）');
const napalm = (skills['1'] || []).find((s) => s.devName === 'ability_incendiary_projectile');
if (!napalm || napalm.abilityId !== 491391007) errors.push('样例技能不符: Infernus 1 = ' + JSON.stringify(napalm));
const fireBomb = (skills['1'] || []).find((s) => s.devName === 'ability_fire_bomb');
if (!fireBomb || fireBomb.abilityId !== 1142270357) errors.push('样例技能不符: Infernus 4 = ' + JSON.stringify(fireBomb));
if (!fireBomb.isUltimate) errors.push('Infernus 4 应标记为大招（isUltimate）');
if (napalm.isUltimate) errors.push('Infernus 1 不应标记为大招');

// ---------- 强化类 / 主动装备校验 ----------
const imbueItems = items.filter((x) => x.imbue);
if (imbueItems.length !== 9) warnings.push('强化类装备数 = ' + imbueItems.length + '（此前为 9）');
const echo = itemByDev.get('upgrade_ability_power_shard');
if (!echo || echo.imbue !== 'imbue_active_non_ult' || echo.imbueTargetRule !== 'signatureNonUlt') {
  errors.push('Echo Shard 强化规则不符（应为 imbue_active_non_ult / signatureNonUlt）');
}
for (const x of imbueItems) {
  if (!x.imbueZh) errors.push('强化类装备缺少中文说明: ' + x.devName);
  if (!['signature', 'signatureNonUlt'].includes(x.imbueTargetRule)) errors.push('强化类装备目标规则不合法: ' + x.devName + ' = ' + x.imbueTargetRule);
}
const activeItems = items.filter((x) => x.isActive);
if (activeItems.length !== 44) warnings.push('主动装备数 = ' + activeItems.length + '（此前为 44）');

// ---------- 配装图标位（tags）映射 ----------
const tagIconCounts = { tag: 0, ability: 0, item: 0 };
for (const x of Object.values(tagIconsSrc.icons || {})) { if (tagIconCounts[x.kind] !== undefined) tagIconCounts[x.kind]++; }
const tagIconCount = Object.keys(tagIconsSrc.icons || {}).length;
if (tagIconCount !== 346) warnings.push('配装图标映射条目 = ' + tagIconCount + '（此前为 346）');
if (tagIconCounts.tag !== 14) errors.push('标准标签数 = ' + tagIconCounts.tag + '（预期 14）');
if (tagIconCounts.ability !== 176) warnings.push('技能图标映射 = ' + tagIconCounts.ability + '（此前为 176）');
if (tagIconCounts.item !== 156) warnings.push('装备图标映射 = ' + tagIconCounts.item + '（此前为 156）');

// ---------- 复刻商店完整装备与过滤数据 ----------
if (!shopItemsSrc || !Array.isArray(shopItemsSrc.items) || shopItemsSrc.items.length !== items.length) {
  errors.push('shop-items.json 装备数与 items.json 不一致');
}
if (!Array.isArray(shopItemsSrc.filterGroups) || shopItemsSrc.filterGroups.length !== 6) {
  errors.push('shop-items.json 过滤分组不为 6 组');
}

// ---------- 技能悬浮详情卡数据 ----------
if (!skillDetailsSrc || !skillDetailsSrc.skills || skillDetailsSrc.count !== 179) {
  warnings.push('skill-details.json 技能详情数 = ' + (skillDetailsSrc && skillDetailsSrc.count) + '（此前为 179）');
}

// ---------- 输出（先备份） ----------
if (errors.length) {
  console.error('同步中止，未写入任何文件：');
  for (const e of errors) console.error('  [错误] ' + e);
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
const backupDir = path.join(__dirname, '..', '会话工作区', 'legacy-editor-lib', stamp);
fs.mkdirSync(backupDir, { recursive: true });
let backedUp = 0;
for (const f of ['heroes.json', 'items.json', 'skills.json', 'tag-icons.json', 'shop-items.json', 'skill-details.json']) {
  const p = path.join(libDir, f);
  if (fs.existsSync(p)) { fs.copyFileSync(p, path.join(backupDir, f)); backedUp++; }
}

fs.mkdirSync(libDir, { recursive: true });
fs.writeFileSync(path.join(libDir, 'heroes.json'), JSON.stringify(heroes, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(libDir, 'items.json'), JSON.stringify(items, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(libDir, 'skills.json'), JSON.stringify(skills, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(libDir, 'tag-icons.json'), JSON.stringify(tagIconsSrc, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(libDir, 'shop-items.json'), JSON.stringify(shopItemsSrc, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(libDir, 'skill-details.json'), JSON.stringify(skillDetailsSrc, null, 2) + '\n', 'utf8');

console.log('已同步到 ' + libDir);
console.log('  英雄 ' + heroes.length + ' 个（可用 ' + playable.length + '）');
console.log('  装备 ' + items.length + ' 件（武器/活力/元灵）');
console.log('  技能 ' + skillHeroCount + ' 个英雄 × 4 条');
  console.log('  配装图标映射 ' + tagIconCount + ' 条（标签 ' + tagIconCounts.tag + ' / 技能 ' + tagIconCounts.ability + ' / 装备 ' + tagIconCounts.item + '）');
console.log('  旧文件备份: ' + backupDir + (backedUp ? '（' + backedUp + ' 个文件）' : '（无旧文件）'));
if (warnings.length) for (const w of warnings) console.log('[警告] ' + w);
console.log('完成。');
