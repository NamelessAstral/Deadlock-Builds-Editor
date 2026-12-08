// 汇总一个 cached_hero_builds.kv3 的配装与「强化技能」使用情况
// 用法: node summary.mjs <文件.kv3>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readKV3File } from '../editor/lib/kv3.mjs';
import { decode, BUILD_ENTRY } from '../editor/lib/proto.mjs';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const lib = path.resolve(__dirname, '..', 'editor', 'lib');
const items = JSON.parse(fs.readFileSync(path.join(lib, 'items.json'), 'utf8'));
const heroes = JSON.parse(fs.readFileSync(path.join(lib, 'heroes.json'), 'utf8'));
const skills = JSON.parse(fs.readFileSync(path.join(lib, 'skills.json'), 'utf8'));
const byItem = {}; for (const it of items) byItem[it.id] = it;
const heroById = {}; for (const h of heroes) heroById[h.heroField] = h;
const r = readKV3File(process.argv[2]);
const rows = [];
for (const key of ['Unpublished', 'Favorites', 'SavedLastUsed']) {
  (r.root[key] || []).forEach((blob, i) => {
    let e; try { e = decode(blob, BUILD_ENTRY); } catch (err) { rows.push({ key, i, parseError: err.message }); return; }
    const b = e.hero_build || {}, det = b.details || {}, cats = det.mod_categories || [];
    let nmods = 0; const imbues = [];
    for (const c of cats) for (const m of (c.mods || [])) {
      nmods++;
      if (m.imbue_target_ability_id) {
        const sk = (skills[String(b.hero_id)] || []).find((x) => x.abilityId === m.imbue_target_ability_id);
        imbues.push({ item: m.ability_id, itemName: (byItem[m.ability_id] || {}).name, skill: m.imbue_target_ability_id, skillName: sk ? sk.name : null });
      }
    }
    const h = heroById[b.hero_id] || {};
    rows.push({ section: key, index: i, buildId: b.hero_build_id, heroId: b.hero_id, hero: h.zhName || h.englishName || null, name: b.name, version: b.version, ts: b.last_updated_timestamp, cats: cats.length, items: nmods, imbues });
  });
}
console.log(JSON.stringify({ file: process.argv[2], entries: rows.length, withImbue: rows.filter((x) => x.imbues && x.imbues.length).length, rows }, null, 1));
