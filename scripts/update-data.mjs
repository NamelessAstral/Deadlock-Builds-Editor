#!/usr/bin/env node
// 总控脚本：一键更新 Deadlock 游戏数据、按需增量抓取新图标、同步至 editor/lib、运行自检并输出 Diff/待本地化报告
//
// 用法：
//   node scripts/update-data.mjs [--mode patch|major|full-ui] [--refresh] [--offline] [--game <dir>] [--vpk <pak01_dir.vpk>] [--report <mdPath>] [--skip-tests]

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(__dirname, 'data');
const LIB_DIR = path.join(REPO_ROOT, 'editor', 'lib');
const PUBLIC_DIR = path.join(REPO_ROOT, 'editor', 'public');
const CACHE_DIR = path.join(REPO_ROOT, '.local', 'api-cache');

const args = process.argv.slice(2);
let mode = 'patch';
let refresh = false;
let offline = false;
let gameDir = '';
let vpkPath = '';
let reportPath = '';
let skipTests = false;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--mode') mode = String(args[++i] || 'patch').toLowerCase();
  else if (a === '--refresh') refresh = true;
  else if (a === '--offline') offline = true;
  else if (a === '--game') gameDir = args[++i] || '';
  else if (a === '--vpk') vpkPath = args[++i] || '';
  else if (a === '--report') reportPath = args[++i] || '';
  else if (a === '--skip-tests') skipTests = true;
}
if (!['patch', 'major', 'full-ui'].includes(mode)) {
  console.error(`[错误] 不支持的模式: ${mode}（可选 patch / major / full-ui）`);
  process.exit(1);
}

const readJson = (file) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
};
const hasCjk = (s) => /[\u4e00-\u9fff]/.test(String(s || ''));
const runNode = (scriptRel, scriptArgs = []) => {
  const full = path.join(REPO_ROOT, scriptRel);
  console.log(`\n==> node ${scriptRel}${scriptArgs.length ? ' ' + scriptArgs.join(' ') : ''}`);
  execFileSync(process.execPath, [full, ...scriptArgs], { cwd: REPO_ROOT, stdio: 'inherit' });
};

// 1. 记录更新前旧快照
const prevHeroes = readJson(path.join(LIB_DIR, 'heroes.json')) || [];
const prevItems = readJson(path.join(LIB_DIR, 'items.json')) || [];
const prevShop = readJson(path.join(LIB_DIR, 'shop-items.json')) || { items: [] };
const prevSkills = readJson(path.join(LIB_DIR, 'skill-details.json')) || { skills: {}, count: 0 };
const prevTagIcons = readJson(path.join(LIB_DIR, 'tag-icons.json')) || { count: 0 };

// 2. 拉取核心数据（自动含中英文 API + 四级中文名回退）
fs.mkdirSync(CACHE_DIR, { recursive: true });
const coreArgs = ['--cache', CACHE_DIR];
if (refresh) coreArgs.push('--refresh');
if (offline) coreArgs.push('--offline');
if (gameDir) coreArgs.push('--game', gameDir);
runNode('scripts/fetch-core.mjs', coreArgs);

// 3. 检测是否需要增量抓取新图标/头像/标签
const itemsSrc = readJson(path.join(DATA_DIR, 'items.json')) || [];
const heroesSrc = readJson(path.join(DATA_DIR, 'heroes.json')) || [];
const abilitiesSrc = readJson(path.join(DATA_DIR, 'abilities.json')) || [];
const iconMap = (readJson(path.join(DATA_DIR, 'build-icon-map.json')) || {}).icons || {};

const missingItemIcons = itemsSrc.filter((x) => !fs.existsSync(path.join(PUBLIC_DIR, 'assets', 'items', `${x.devName}.png`)));
const missingHeroAvatars = heroesSrc
  .filter((h) => h.playable)
  .filter((h) => !fs.existsSync(path.join(PUBLIC_DIR, 'assets', 'heroes', `${h.devName}_mm.png`))
    || !fs.existsSync(path.join(PUBLIC_DIR, 'assets', 'heroes', `${h.devName}_sm.png`)));
const missingSkillIcons = abilitiesSrc
  .filter((h) => h.playable)
  .flatMap((h) => h.abilities || [])
  .filter((ab) => {
    const entry = iconMap[String(ab.abilityId)];
    return !entry || !entry.file || !fs.existsSync(path.join(PUBLIC_DIR, entry.file));
  });

const needAssetSync = mode !== 'patch' || missingItemIcons.length > 0 || missingHeroAvatars.length > 0 || missingSkillIcons.length > 0;
if (needAssetSync) {
  console.log(`\n[素材同步] mode=${mode}，缺失检查：装备图 ${missingItemIcons.length} / 英雄头像 ${missingHeroAvatars.length} / 技能图 ${missingSkillIcons.length}`);
  runNode('scripts/fetch-item-icons.mjs');
  runNode('scripts/fetch-skill-icons.mjs', ['--cache', path.join(REPO_ROOT, '.local', 'icon-cache', 'skills')]);
  const avatarArgs = [];
  if (refresh) avatarArgs.push('--refetch');
  runNode('scripts/fetch-hero-avatars.mjs', avatarArgs);
  runNode('scripts/fetch-hero-avatars.mjs', ['--small', ...avatarArgs]);
  const tagArgs = ['--cache', CACHE_DIR];
  if (gameDir) tagArgs.push('--game', gameDir);
  runNode('scripts/fetch-build-tags.mjs', tagArgs);
} else {
  console.log('\n[素材检查] 所有现有装备图、英雄双套头像与技能图均已齐全，跳过图标下载。');
}

// 4. 可选 full-ui 模式
if (mode === 'full-ui') {
  runNode('scripts/fetch-shop-assets.mjs', ['--cache', CACHE_DIR]);
  runNode('scripts/fetch-ability-ui.mjs', ['--cache', CACHE_DIR]);
  runNode('scripts/fetch-sounds.mjs');
  if (vpkPath) {
    runNode('scripts/extract-vpk-assets.mjs', ['--vpk', vpkPath]);
  }
}

// 5. 生成商店详情与技能详情，并同步至 editor/lib
runNode('scripts/build-shop-data.mjs');
runNode('scripts/build-skill-details.mjs');
runNode('scripts/sync-to-editor.mjs');

// 6. 运行自检
if (!skipTests) {
  runNode('editor/test/smoke.mjs');
  runNode('editor/test/advanced-model.test.mjs');
}

// 7. 生成 Diff 与待本地化报告
const nextHeroes = readJson(path.join(LIB_DIR, 'heroes.json')) || [];
const nextItems = readJson(path.join(LIB_DIR, 'items.json')) || [];
const nextShop = readJson(path.join(LIB_DIR, 'shop-items.json')) || { items: [] };
const nextSkills = readJson(path.join(LIB_DIR, 'skill-details.json')) || { skills: {}, count: 0 };
const nextTagIcons = readJson(path.join(LIB_DIR, 'tag-icons.json')) || { count: 0 };
const snapshot = readJson(path.join(DATA_DIR, 'snapshot.json')) || {};

const prevPlayable = prevHeroes.filter((h) => h.playable);
const nextPlayable = nextHeroes.filter((h) => h.playable);
const prevPlayableByDev = new Map(prevPlayable.map((h) => [h.heroKey, h]));
const nextPlayableByDev = new Map(nextPlayable.map((h) => [h.heroKey, h]));

const addedHeroes = nextPlayable.filter((h) => !prevPlayableByDev.has(h.heroKey));
const removedHeroes = prevPlayable.filter((h) => !nextPlayableByDev.has(h.heroKey));

const prevItemByDev = new Map(prevShop.items.map((x) => [x.devName, x]));
const nextItemByDev = new Map(nextShop.items.map((x) => [x.devName, x]));
const addedItems = nextShop.items.filter((x) => !prevItemByDev.has(x.devName));
const removedItems = prevShop.items.filter((x) => !nextItemByDev.has(x.devName));

const changedMetaItems = [];
const changedDetailItems = [];
for (const it of nextShop.items) {
  const prev = prevItemByDev.get(it.devName);
  if (!prev) continue;
  const metaDiffs = [];
  if (prev.cost !== it.cost) metaDiffs.push(`价格 ${prev.cost}→${it.cost}`);
  if (prev.tier !== it.tier) metaDiffs.push(`阶位 T${prev.tier}→T${it.tier}`);
  if (prev.category !== it.category) metaDiffs.push(`分类 ${prev.category}→${it.category}`);
  if (metaDiffs.length) changedMetaItems.push(`- \`${it.devName}\`（${it.name}）：${metaDiffs.join('，')}`);
  else if (JSON.stringify(prev.sections) !== JSON.stringify(it.sections) || prev.fallbackDesc !== it.fallbackDesc) {
    changedDetailItems.push(`${it.name} (\`${it.devName}\`)`);
  }
}

const changedSkills = [];
for (const [id, sk] of Object.entries(nextSkills.skills || {})) {
  const prev = (prevSkills.skills || {})[id];
  if (!prev) {
    changedSkills.push(`新增：${sk.name} (\`${sk.devName}\`)`);
  } else if (
    JSON.stringify(prev.header) !== JSON.stringify(sk.header)
    || JSON.stringify(prev.sections) !== JSON.stringify(sk.sections)
    || JSON.stringify(prev.upgrades) !== JSON.stringify(sk.upgrades)
    || prev.fallbackDesc !== sk.fallbackDesc
  ) {
    changedSkills.push(`${sk.name} (\`${sk.devName}\`)`);
  }
}

const missingZhItems = nextShop.items.filter((x) => !hasCjk(x.name));
const missingZhSkills = Object.values(nextSkills.skills || {}).filter((x) => !hasCjk(x.name));
const rawEnDescItems = nextShop.items.filter((x) => {
  const desc = (x.sections || []).flatMap((s) => s.blocks || []).map((b) => b.descHtml || '').join(' ');
  const plain = desc.replace(/<[^>]+>/g, '').trim();
  return plain.length >= 20 && !hasCjk(plain);
});
const rawEnDescSkills = Object.values(nextSkills.skills || {}).filter((x) => {
  const desc = (x.sections || []).flatMap((s) => s.blocks || []).map((b) => b.descHtml || '').join(' ');
  const plain = desc.replace(/<[^>]+>/g, '').trim();
  return plain.length >= 20 && !hasCjk(plain);
});

const lines = [
  '# Deadlock 游戏数据更新报告',
  '',
  `- 更新模式：\`${mode}\``,
  `- 生成时间：${new Date().toISOString()}`,
  `- 本地化来源：${snapshot.sources?.localization ? '本机游戏客户端 + API schinese' : 'deadlock-api schinese（无本机客户端）'}`,
  '',
  '## 数量总览',
  '',
  '| 指标 | 更新前 | 更新后 |',
  '|---|---:|---:|',
  `| 可用英雄 | ${prevPlayable.length} | ${nextPlayable.length} |`,
  `| 标准装备 | ${prevItems.length} | ${nextItems.length} |`,
  `| 技能详情 | ${prevSkills.count || 0} | ${nextSkills.count || 0} |`,
  `| 配装图标映射 | ${prevTagIcons.count || 0} | ${nextTagIcons.count || 0} |`,
  '',
  '## 变更摘要',
  '',
  `- 新增可用英雄：${addedHeroes.length ? addedHeroes.map((h) => `${h.zhName || h.englishName} (\`${h.heroKey}\`)`).join('、') : '无'}`,
  `- 移除可用英雄：${removedHeroes.length ? removedHeroes.map((h) => `${h.zhName || h.englishName} (\`${h.heroKey}\`)`).join('、') : '无'}`,
  `- 新增标准装备：${addedItems.length ? addedItems.map((x) => `${x.name} (\`${x.devName}\`)`).join('、') : '无'}`,
  `- 移除标准装备：${removedItems.length ? removedItems.map((x) => `${x.name} (\`${x.devName}\`)`).join('、') : '无'}`,
  `- 价格/阶位/分类变动装备：${changedMetaItems.length} 件`,
  ...changedMetaItems.slice(0, 30),
  `- 数值/描述变动装备：${changedDetailItems.length} 件${changedDetailItems.length ? '（' + changedDetailItems.slice(0, 20).join('、') + (changedDetailItems.length > 20 ? '…' : '') + '）' : ''}`,
  `- 数值/描述变动技能：${changedSkills.length} 项${changedSkills.length ? '（' + changedSkills.slice(0, 20).join('、') + (changedSkills.length > 20 ? '…' : '') + '）' : ''}`,
];

if (missingZhItems.length || missingZhSkills.length || rawEnDescItems.length || rawEnDescSkills.length) {
  lines.push(
    '',
    '## 待本地化 / 英文生肉提醒',
    '',
    '> Deadlock 大版本初期常见官方本地化滞后（部分新内容仅含英文或仍为旧中文）。以下条目在官方补齐本地化后，重新运行 `npm run update:patch` 即可自动刷新。',
    '',
    `- 缺少中文名的装备：${missingZhItems.length}${missingZhItems.length ? ' — ' + missingZhItems.map((x) => `\`${x.devName}\``).join(', ') : ''}`,
    `- 缺少中文名的技能：${missingZhSkills.length}${missingZhSkills.length ? ' — ' + missingZhSkills.map((x) => `\`${x.devName}\``).join(', ') : ''}`,
    `- 描述疑似纯英文的装备：${rawEnDescItems.length}${rawEnDescItems.length ? ' — ' + rawEnDescItems.slice(0, 15).map((x) => x.name).join('、') : ''}`,
    `- 描述疑似纯英文的技能：${rawEnDescSkills.length}${rawEnDescSkills.length ? ' — ' + rawEnDescSkills.slice(0, 15).map((x) => x.name).join('、') : ''}`,
  );
} else {
  lines.push('', '## 本地化完整度', '', '- 未发现缺少中文名或疑似纯英文长描述的装备/技能。');
}

const reportMd = lines.join('\n') + '\n';
console.log('\n' + reportMd);
if (reportPath) {
  const absReport = path.resolve(reportPath);
  fs.mkdirSync(path.dirname(absReport), { recursive: true });
  fs.writeFileSync(absReport, reportMd, 'utf8');
  console.log(`变更报告已写入：${absReport}`);
}
