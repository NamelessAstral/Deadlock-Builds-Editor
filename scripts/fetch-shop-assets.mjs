#!/usr/bin/env node
// 抓取 Deadlock 商店背景、装备卡片、信息卡片与属性图标（2026 现行无后缀版，不留旧图）
//
//   node fetch-shop-assets.mjs [--force] [--refetch] [--cache <缓存目录>] [--concurrency 3]
//
// 分目录存放约定：
//   - editor/public/assets/shop/bg/       商店背景（三系 / 配装 / 分类 / 筛选底纹）
//   - editor/public/assets/shop/cards/    装备卡片矩形背景 & 纸纹 / 磨损 / 遮罩叠加层
//   - editor/public/assets/shop/ui/       商店页签 / 价签 / 贴纸 / 筛选辅助图标
//   - editor/public/assets/tooltips/      信息卡片背景与页眉 / 箭头（供装备与技能卡片使用）
//   - editor/public/assets/properties/    公用属性图标（装备与技能数值图标共同复用）
//
// 清单输出：
//   - scripts/data/shop-assets.json

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(SCRIPT_DIR, '..');
const DATA_DIR = path.join(SCRIPT_DIR, 'data');
const ASSETS_DIR = path.join(PROJECT, 'editor', 'public', 'assets');
const API_BASE = 'https://api.deadlock-api.com/v1/assets';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) deadlock-builds-editor-shop-asset-fetcher';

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

// ---------------- 树展平与过滤 ----------------
function walkAssets(obj, prefix, out) {
  for (const [k, v] of Object.entries(obj || {})) {
    const p = prefix ? prefix + '/' + k : k;
    if (typeof v === 'string') out.push([p, v]);
    else if (v && typeof v === 'object') walkAssets(v, p, out);
  }
  return out;
}

function isSkippedAsset(relPath) {
  if (/\.webp$/i.test(relPath)) return true;
  const base = relPath.split('/').pop();
  if (/_psd\.png$/i.test(base) || /_png\.png$/i.test(base) || /_psd_/i.test(relPath) || /_unfilled\.svg$/i.test(base)) return true;
  if (/test_card|backer_star_test|corrupted|halloween|dmg_report_texture|print_screen_overlay/i.test(relPath)) return true;
  return false;
}

// ---------------- 加载元数据 ----------------
console.log('读取 API 元数据（缓存目录: ' + CACHE_DIR + '）...');
const imagesTree = await readOrFetchJson('images', 'api-images.json');
const iconsTree = await readOrFetchJson('icons', 'api-icons.json');
const genericData = await readOrFetchJson('generic-data', 'api-generic-data.json');
const apiItems = await readOrFetchJson('items', 'api-items.json');

const allImages = walkAssets(imagesTree, '', []).filter(([p]) => !isSkippedAsset(p));
const allIcons = walkAssets(iconsTree, '', []).filter(([p]) => !isSkippedAsset(p));

// ---------------- 资产分组收集 ----------------
const GROUPS = {
  shopBg: { dir: path.join(ASSETS_DIR, 'shop', 'bg'), relPrefix: 'assets/shop/bg/', items: [] },
  shopCards: { dir: path.join(ASSETS_DIR, 'shop', 'cards'), relPrefix: 'assets/shop/cards/', items: [] },
  shopUi: { dir: path.join(ASSETS_DIR, 'shop', 'ui'), relPrefix: 'assets/shop/ui/', items: [] },
  tooltips: { dir: path.join(ASSETS_DIR, 'tooltips'), relPrefix: 'assets/tooltips/', items: [] },
  properties: { dir: path.join(ASSETS_DIR, 'properties'), relPrefix: 'assets/properties/', items: [] },
};

const groupMaps = {
  shopBg: new Map(),
  shopCards: new Map(),
  shopUi: new Map(),
  tooltips: new Map(),
  properties: new Map(),
};

// 经本机客户端现行 Panorama UI（901 个布局与样式文件）交叉核查 0 引用的古早/未使用素材，不再抓取
const LEGACY_EXCLUDED = new Set([
  // shopBg (5)
  'shopBg/catalog_shop_builds_bg.png',
  'shopBg/catalog_shop_category_spirit_bg.png',
  'shopBg/catalog_shop_category_vitality_bg.png',
  'shopBg/catalog_shop_category_weapon_bg.png',
  'shopBg/catalog_shop_generic_bg.png',
  // shopCards (8: 4 古早旧底图 + 4 原版未设宽高实际 0x0 不显示的 paperwear)
  'shopCards/card_backer_spirit.png',
  'shopCards/card_backer_spirit_imbue.png',
  'shopCards/card_backer_vitality.png',
  'shopCards/card_backer_weapon.png',
  'shopCards/shopitem_paperwear01.png',
  'shopCards/shopitem_paperwear02.png',
  'shopCards/shopitem_paperwear03.png',
  'shopCards/shopitem_paperwear04.png',
  // shopUi (11)
  'shopUi/ability_bolt_purchased.png',
  'shopUi/build_selector_carat.svg',
  'shopUi/catalog_shop_tab_search_showing_sm.png',
  'shopUi/catalog_shop_tab_search_sm.png',
  'shopUi/catalog_shop_tab_spirit.png',
  'shopUi/catalog_shop_tab_vitality.png',
  'shopUi/catalog_shop_tab_weapon.png',
  'shopUi/icon_build_desc.svg',
  'shopUi/mask_imbue.svg',
  'shopUi/tooltip_modified_arrow.svg',
  'shopUi/top_level_filter_outline.svg',
  // tooltips (3)
  'tooltips/catalog_tooltip_bg_spirit.png',
  'tooltips/catalog_tooltip_bg_vitality.png',
  'tooltips/catalog_tooltip_bg_weapon.png',
  // properties (13)
  'properties/damage_magic.svg',
  'properties/damage_melee.svg',
  'properties/damage_over_time.svg',
  'properties/damage_weapon.svg',
  'properties/property_bullet_dmg.svg',
  'properties/property_charge_cooldown.svg',
  'properties/property_crit_reduction.svg',
  'properties/resist_bullet.svg',
  'properties/resist_bullet_color.svg',
  'properties/resist_melee.svg',
  'properties/resist_melee_color.svg',
  'properties/resist_spirit.svg',
  'properties/resist_spirit_color.svg',
]);

function addEntry(groupKey, fileName, sourceUrl, apiPath) {
  if (LEGACY_EXCLUDED.has(groupKey + '/' + fileName)) return;
  const m = groupMaps[groupKey];
  const prev = m.get(fileName);
  if (prev) {
    if (prev.sourceUrl === sourceUrl) return;
    throw new Error('目录 ' + groupKey + ' 存在同名冲突: ' + fileName + '\n  1) ' + prev.sourceUrl + '\n  2) ' + sourceUrl);
  }
  m.set(fileName, { fileName, sourceUrl, apiPath });
}

const SHOP_BG_FILTERS = new Set([
  'filter_backer_dot_pattern.png',
  'filter_nav_backer.png',
  'shop_catalog_backer_nav_page.png',
  'shop_filtered_tree_header_full.png',
]);

const SHOP_UI_TEXT_IMAGES = new Set([
  'sticker_sold_checkmark.png',
  'sticker_sold_schinese.png',
  'sticker_sold_english.png',
  'sticker_upgrade_schinese.png',
]);

// 1 & 2 & 3 & 4: 来自 images 树
for (const [p, url] of allImages) {
  const base = p.split('/').pop();
  if (/^shop\/catalog\/(catalog_shop_bg_[^/]+|catalog_shop_.*_bg\d*|catalog_shop_top_recommendations_header)\.png$/i.test(p)) {
    addEntry('shopBg', base, url, 'images/' + p);
  } else if (p.startsWith('shop/catalog/filters/') && SHOP_BG_FILTERS.has(base)) {
    addEntry('shopBg', base, url, 'images/' + p);
  } else if (p === 'shop/card_backer.png' || /^shop\/catalog\/cards\/[^/]+\.png$/i.test(p)) {
    addEntry('shopCards', base, url, 'images/' + p);
  } else if (/^shop\/catalog\/catalog_tooltip_.*\.png$/i.test(p)) {
    addEntry('tooltips', base, url, 'images/' + p);
  } else if (/^shop\/catalog\/(catalog_shop_tab_.*|price_currency|pricetag_.*|sticker_discount)\.png$/i.test(p)) {
    addEntry('shopUi', base, url, 'images/' + p);
  } else if (p.startsWith('shop/catalog/text_images/') && SHOP_UI_TEXT_IMAGES.has(base)) {
    addEntry('shopUi', base, url, 'images/' + p);
  } else if (p.startsWith('shop/catalog/filters/') && base.endsWith('.png') && !SHOP_BG_FILTERS.has(base)) {
    addEntry('shopUi', base, url, 'images/' + p);
  } else if (/^shop\/[^/]+\.png$/i.test(p) && base !== 'card_backer.png') {
    addEntry('shopUi', base, url, 'images/' + p);
  }
}

// 1 & 3 & 4 & 5: 来自 icons 树
for (const [p, url] of allIcons) {
  const base = p.split('/').pop();
  if (p === 'shop/catalog/filters/filter_section_bg.svg') {
    addEntry('shopBg', base, url, 'icons/' + p);
  } else if (p.startsWith('tooltips/') && base.endsWith('.svg')) {
    addEntry('tooltips', base, url, 'icons/' + p);
  } else if (p.startsWith('shop/catalog/filters/') && base.endsWith('.svg')) {
    addEntry('shopUi', base, url, 'icons/' + p);
  } else if (/^shop\/[^/]+\.svg$/i.test(p) || /^shop\/builds\/icon_fave_(active|inactive)\.svg$/i.test(p)) {
    addEntry('shopUi', base, url, 'icons/' + p);
  } else if (/^upgrades\/tier_numbers_small_0[1-4]\.svg$/i.test(p)) {
    addEntry('shopUi', base, url, 'icons/' + p);
  } else if (/^icons\/properties\/[^/]+\.svg$/i.test(p) || /^upgrades\/property_[^/]+\.svg$/i.test(p)) {
    addEntry('properties', base, url, 'icons/' + p);
  }
}

// 3: 来自 generic-data.item_tooltip_backers
const backers = genericData && genericData.item_tooltip_backers;
if (!backers || !backers.weapon || !backers.vitality || !backers.spirit) {
  throw new Error('generic-data.item_tooltip_backers 结构缺失');
}
for (const cat of ['weapon', 'vitality', 'spirit']) {
  for (const kind of ['backer', 'mask', 'color']) {
    const url = backers[cat] && backers[cat][kind] && backers[cat][kind].png;
    if (!url) throw new Error('缺少 item_tooltip_backers.' + cat + '.' + kind + '.png');
    const base = url.split('/').pop();
    addEntry('tooltips', base, url, 'generic-data.item_tooltip_backers.' + cat + '.' + kind);
  }
}

// 5: 补充 api-items.json 中全部条目（upgrade + ability + weapon）引用的属性图标
const propUrlSet = new Set([...groupMaps.properties.values()].map((x) => x.sourceUrl));
for (const it of apiItems) {
  for (const prop of Object.values(it.properties || {})) {
    if (!prop || typeof prop.icon !== 'string' || !prop.icon) continue;
    const url = prop.icon;
    if (!propUrlSet.has(url)) {
      const base = url.split('?')[0].split('/').pop();
      addEntry('properties', base, url, 'api-items.properties.icon');
      propUrlSet.add(url);
    }
  }
}

// ---------------- 并发下载并原样保存 ----------------
const tasks = [];
for (const [groupKey, map] of Object.entries(groupMaps)) {
  const g = GROUPS[groupKey];
  fs.mkdirSync(g.dir, { recursive: true });
  const sorted = [...map.values()].sort((a, b) => a.fileName.localeCompare(b.fileName));
  for (const entry of sorted) {
    tasks.push({ groupKey, g, entry });
  }
}

console.log('待处理素材总数: ' + tasks.length + '（并发=' + concurrency + '）');
let cursor = 0;
let downloaded = 0, skipped = 0;
const errors = [];

async function worker() {
  while (true) {
    const idx = cursor++;
    if (idx >= tasks.length) return;
    const { groupKey, g, entry } = tasks[idx];
    const ext = path.extname(entry.fileName).toLowerCase();
    const outPath = path.join(g.dir, entry.fileName);
    try {
      let buf = null;
      let info = null;
      if (!force && fs.existsSync(outPath) && fs.statSync(outPath).size > 20) {
        try {
          const existing = fs.readFileSync(outPath);
          info = validateAsset(ext, existing);
          buf = existing;
          skipped++;
        } catch (e) { buf = null; }
      }
      if (!buf) {
        buf = await downloadBuffer(entry.sourceUrl, ext);
        info = validateAsset(ext, buf);
        fs.writeFileSync(outPath, buf);
        downloaded++;
        await sleep(80);
      }
      g.items.push({
        fileName: entry.fileName,
        file: g.relPrefix + entry.fileName,
        apiPath: entry.apiPath,
        sourceUrl: entry.sourceUrl,
        format: info.kind,
        bytes: buf.length,
        sha256: sha256(buf),
        ...(info.kind === 'png' ? { width: info.width, height: info.height, colorType: info.colorType } : {}),
      });
    } catch (e) {
      errors.push('[' + groupKey + '] ' + entry.fileName + ': ' + e.message);
    }
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));

for (const g of Object.values(GROUPS)) {
  g.items.sort((a, b) => a.fileName.localeCompare(b.fileName));
}

// 检查输出目录是否有清单外文件
const extraWarnings = [];
for (const [groupKey, g] of Object.entries(GROUPS)) {
  const expected = new Set(g.items.map((x) => x.fileName));
  for (const f of fs.readdirSync(g.dir)) {
    if (!expected.has(f)) extraWarnings.push(g.relPrefix + f);
  }
}

// ---------------- 装备与技能属性图标覆盖/共用校验 ----------------
const urlToLocal = {};
for (const x of GROUPS.properties.items) urlToLocal[x.sourceUrl] = x.file;

function collectPropIcons(filterFn) {
  const set = new Set();
  for (const it of apiItems) {
    if (!filterFn(it)) continue;
    for (const prop of Object.values(it.properties || {})) {
      if (prop && typeof prop.icon === 'string' && prop.icon) set.add(prop.icon);
    }
  }
  return set;
}

const stdUpgradeIcons = collectPropIcons((x) => x.type === 'upgrade' && x.shopable && x.item_tier <= 4);
const abilityIcons = collectPropIcons((x) => x.type === 'ability');
const allPropIcons = collectPropIcons(() => true);

const missingStd = [...stdUpgradeIcons].filter((u) => !urlToLocal[u]);
const missingAb = [...abilityIcons].filter((u) => !urlToLocal[u]);
const sharedIcons = [...stdUpgradeIcons].filter((u) => abilityIcons.has(u));
const abilityOnlyIcons = [...abilityIcons].filter((u) => !stdUpgradeIcons.has(u));
const abilityFromStdPropsDir = [...abilityIcons].filter((u) => u.includes('/icons/properties/'));
const abilityOutsidePropsDir = [...abilityIcons].filter((u) => !u.includes('/icons/properties/'));

if (missingStd.length) errors.push('标准装备属性图标未命中: ' + missingStd.join(', '));
if (missingAb.length) errors.push('技能属性图标未命中: ' + missingAb.join(', '));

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
  note: '2026 现行无后缀版商店背景、卡片、信息卡片与公用属性图标清单（原样字节，未含 _psd/_png/.webp/_unfilled）',
  counts: { ...counts, totalFiles, totalBytes },
  propertyCoverage: {
    totalUniqueInPropertiesDir: GROUPS.properties.items.length,
    standardItemsReferenced: stdUpgradeIcons.size,
    standardItemsHit: stdUpgradeIcons.size - missingStd.length,
    abilitiesReferenced: abilityIcons.size,
    abilitiesHit: abilityIcons.size - missingAb.length,
    allApiItemsReferenced: allPropIcons.size,
    sharedBetweenStandardItemsAndAbilities: sharedIcons.length,
    abilitiesFromIconsPropertiesDir: abilityFromStdPropsDir.length,
    abilitiesOutsideIconsPropertiesDir: abilityOutsidePropsDir.map((u) => ({ sourceUrl: u, localFile: urlToLocal[u] })),
    abilityOnlyUrls: abilityOnlyIcons.map((u) => ({ sourceUrl: u, localFile: urlToLocal[u] })),
  },
  propertyUrlMap: urlToLocal,
  groups: Object.fromEntries(Object.entries(GROUPS).map(([k, g]) => [k, g.items])),
};

const manifestPath = path.join(DATA_DIR, 'shop-assets.json');
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

// ---------------- 打印摘要 ----------------
console.log('');
console.log('已写入清单: ' + manifestPath);
console.log('本次下载: ' + downloaded + ' | 复用已有: ' + skipped + ' | 总文件: ' + totalFiles + ' (' + (totalBytes / 1024 / 1024).toFixed(2) + ' MB)');
for (const [k, c] of Object.entries(counts)) {
  console.log('  ' + k.padEnd(12) + String(c.files).padStart(4) + ' 个文件  ' + (c.bytes / 1024).toFixed(1).padStart(8) + ' KB  -> ' + GROUPS[k].relPrefix);
}
console.log('');
console.log('属性图标共用校验:');
console.log('  标准 156 件装备引用: ' + stdUpgradeIcons.size + ' 种（命中 ' + (stdUpgradeIcons.size - missingStd.length) + '/' + stdUpgradeIcons.size + '）');
console.log('  全部技能引用: ' + abilityIcons.size + ' 种（命中 ' + (abilityIcons.size - missingAb.length) + '/' + abilityIcons.size + '）');
console.log('  装备与技能直接重合: ' + sharedIcons.length + ' 种');
console.log('  技能图标中来自 icons/properties/ 目录: ' + abilityFromStdPropsDir.length + '/' + abilityIcons.size + ' 种');
if (abilityOutsidePropsDir.length) {
  console.log('  技能图标中非 icons/properties/ 的补充项 (' + abilityOutsidePropsDir.length + '):');
  for (const u of abilityOutsidePropsDir) console.log('    - ' + urlToLocal[u] + ' <- ' + u);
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
