// 配装编辑器状态与纯数据操作模块（与 editor/server.mjs 契约及 index.html 语义完全兼容）

export const PROG_SOULS = [
  '600', '800', '1.1k', '1.5k', '2k', '2.6k', '3.2k', '3.8k', '4.5k', '5.2k',
  '5.9k', '6.6k', '7.4k', '8.2k', '9k', '9.8k', '10.7k', '11.6k', '12.5k', '13.4k',
  '14.4k', '15.5k', '16.7k', '18k', '19.5k', '21.2k', '23k', '25.2k', '27.5k', '30k',
  '32.7k', '35.6k', '38.7k', '42k', '45.5k', '49.2k',
];
export const PROG_POINTS = [
  0, 1, 1, 2, 2, 3, 4, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
  17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32,
];
export const UNLOCK_SLOTS = [0, 2, 4];
export const ULT_SLOT = 7;
export const MAX_LEVEL = 35;

export const HERO_SORT_LABELS = ['英雄：编号 ↑', '英雄：编号 ↓', '英雄：英文 ↑', '英雄：英文 ↓'];
export const BUILD_SORT_LABELS = ['配装：编号 ↑', '配装：编号 ↓', '配装：时间 ↑', '配装：时间 ↓'];

export const CATEGORY_NAME_TOKEN_TO_ZH = Object.freeze({
  '#Citadel_HeroBuilds_EarlyGame': '游戏前期',
  '#Citadel_HeroBuilds_MidGame': '游戏中期',
  '#Citadel_HeroBuilds_LateGame': '游戏后期',
  '#Citadel_HeroBuilds_Early': '前期',
  '#Citadel_HeroBuilds_Mid': '中期',
  '#Citadel_HeroBuilds_Late': '后期',
  '#Citadel_HeroBuilds_Lane': '对线',
});
export const CATEGORY_NAME_ZH_TO_TOKEN = Object.freeze(
  Object.fromEntries(Object.entries(CATEGORY_NAME_TOKEN_TO_ZH).map(([tok, zh]) => [zh, tok]))
);

export function displayCategoryName(raw) {
  if (typeof raw !== 'string' || !raw) return '';
  return CATEGORY_NAME_TOKEN_TO_ZH[raw] ?? raw;
}

export function encodeCategoryName(text) {
  if (typeof text !== 'string' || !text) return '';
  return CATEGORY_NAME_ZH_TO_TOKEN[text] ?? text;
}

export function createBuildStore() {
  const state = {
    model: null,
    selKey: null,
    dirty: false,
    filter: '',
    onlyOfficial: true,
    onlyWithBuilds: true,
    openGroups: {},
    sideCollapsed: false,
    inspectorCollapsed: false,
    heroSort: 0,
    buildSort: 0,
    editMode: false,
    editSnapshot: null,
    skillDockOpen: false,
    selection: { type: 'build', ci: -1, mi: -1 },
    pickMode: null, // null | { mode: 'add'|'replace', ci: number, mi: number }
    statusText: '',
    statusKind: '',
  };

  function currentEntry() {
    if (!state.model || !state.selKey) return null;
    return state.model.entries.find((e) => e.key === state.selKey) || null;
  }

  function entryByKey(key) {
    if (!state.model || !key) return null;
    return state.model.entries.find((e) => e.key === key) || null;
  }

  function visibleEntries() {
    if (!state.model) return [];
    // SavedLastUsed 不在列表展示，但保留在 model.entries 中以便保存时原样写回
    return (state.model.entries || []).filter((e) => e.section !== 'SavedLastUsed');
  }

  function catsOf(build) {
    return (build && build.details && build.details.mod_categories) || [];
  }

  function modsOf(cat) {
    return (cat && cat.mods) || [];
  }

  function changesOf(build) {
    const ao = build && build.details && build.details.ability_order;
    return (ao && ao.currency_changes) || [];
  }

  function modCountOf(build) {
    return catsOf(build).reduce((n, c) => n + modsOf(c).length, 0);
  }

  function isFav(entry) {
    return !!entry && entry.section === 'Favorites';
  }

  function isOfficialHero(h) {
    return !!(h && (h.playable === true || (h.playable === undefined && h.zhName)));
  }

  function heroCatalog(officialOnly) {
    const list = ((state.model && state.model.heroes) || []).slice();
    const filtered = officialOnly ? list.filter(isOfficialHero) : list;
    filtered.sort((a, b) => a.heroField - b.heroField);
    return filtered;
  }

  function heroMeta(heroId) {
    if (!state.model) return null;
    return (state.model.heroes || []).find((h) => Number(h.heroField) === Number(heroId)) || null;
  }

  function heroLabelOf(h) {
    return {
      id: h.heroField,
      label: h.zhName || h.englishName || ('英雄 ' + h.heroField),
      en: h.zhName ? (h.englishName || '') : '',
    };
  }

  function heroSkills(heroId) {
    if (!state.model || !state.model.skills) return [];
    return state.model.skills[String(heroId)] || state.model.skills[heroId] || [];
  }

  function skillName(entry, abilityId) {
    const list = entry ? heroSkills(entry.heroId) : [];
    const hit = list.find((s) => Number(s.abilityId) === Number(abilityId));
    return hit ? hit.name : null;
  }

  function getTagIcon(id) {
    if (id == null || !state.model || !state.model.tagIcons) return null;
    return state.model.tagIcons[String(id)] || null;
  }

  function getSkillIcon(abilityId) {
    const info = getTagIcon(abilityId);
    return info ? info.file : null;
  }

  function getTagCatalog() {
    const map = (state.model && state.model.tagIcons) || {};
    const all = Object.values(map);
    return {
      tags: all.filter((x) => x.kind === 'tag').sort((a, b) => a.id - b.id),
      items: all.filter((x) => x.kind === 'item').sort((a, b) => (a.zhName || a.englishName || '').localeCompare(b.zhName || b.englishName || '', 'zh-CN')),
    };
  }

  function toggleFav(entry) {
    if (!entry) return;
    const fav = isFav(entry);
    if (!Array.isArray(entry.extras)) entry.extras = [];
    let f2 = entry.extras.find((x) => x.field === 2);
    if (!f2) {
      f2 = { field: 2, wire: 2, hex: '', text: '(空)' };
      entry.extras.unshift(f2);
    }
    if (fav) {
      f2.hex = '1200';
      f2.bytes = [];
      f2.text = '(空)';
      entry.section = 'Unpublished';
    } else {
      f2.hex = '12020801';
      f2.bytes = [8, 1];
      f2.text = '8 1';
      entry.section = 'Favorites';
    }
    if (state.editSnapshot && entry.key !== state.editSnapshot.entryKey) {
      state.editSnapshot.otherMutated = true;
    }
    markDirty();
  }

  const PAGE_TITLE = 'Deadlock 高级出装编辑器 - Bili UID 675652';

  function markDirty(flag = true) {
    state.dirty = !!flag;
    document.title = state.dirty ? `* ${PAGE_TITLE}` : PAGE_TITLE;
  }

  function setStatus(text, kind = '') {
    state.statusText = text;
    state.statusKind = kind;
  }

  function pickDefaultSelection() {
    const vis = visibleEntries();
    if (!vis.length) {
      state.selKey = null;
      return;
    }
    if (state.selKey && vis.some((e) => e.key === state.selKey)) return;
    const pref = vis.find((e) => e.parsed && isFav(e)) || vis.find((e) => e.parsed) || vis[0];
    state.selKey = pref.key;
    if (pref.heroId != null) {
      state.openGroups['id' + pref.heroId] = true;
    }
  }

  function validateSelection() {
    const e = currentEntry();
    if (!e || !e.parsed || !e.build) {
      state.selection = { type: 'build', ci: -1, mi: -1 };
      return;
    }
    const list = catsOf(e.build);
    if (state.selection.type === 'category') {
      if (state.selection.ci < 0 || state.selection.ci >= list.length) {
        state.selection = { type: 'build', ci: -1, mi: -1 };
      }
    } else if (state.selection.type === 'mod') {
      const cat = list[state.selection.ci];
      if (!cat || state.selection.mi < 0 || state.selection.mi >= modsOf(cat).length) {
        state.selection = { type: 'build', ci: -1, mi: -1 };
      }
    }
  }

  function selectEntry(key) {
    state.selKey = key;
    const e = currentEntry();
    state.editMode = false;
    state.editSnapshot = null;
    state.selection = { type: 'build', ci: -1, mi: -1 };
    state.pickMode = null;
    if (e && e.heroId != null) state.openGroups['id' + e.heroId] = true;
  }

  function enterEditMode() {
    const e = currentEntry();
    if (!e || !e.parsed || !e.build) return false;
    state.editMode = true;
    state.editSnapshot = {
      entryKey: e.key,
      entryClone: JSON.parse(JSON.stringify(e)),
      wasDirty: state.dirty,
      otherMutated: false,
    };
    return true;
  }

  function exitEditMode() {
    state.editMode = false;
    state.editSnapshot = null;
    focusBuild();
    state.pickMode = null;
  }

  function cancelEditMode() {
    if (!state.editMode) return false;
    const snap = state.editSnapshot;
    if (snap && state.model && Array.isArray(state.model.entries)) {
      const idx = state.model.entries.findIndex((x) => x.key === snap.entryKey);
      if (idx >= 0) {
        state.model.entries[idx] = JSON.parse(JSON.stringify(snap.entryClone));
      }
      markDirty(Boolean(snap.wasDirty || snap.otherMutated));
    }
    state.editMode = false;
    state.editSnapshot = null;
    focusBuild();
    state.pickMode = null;
    return true;
  }

  function focusBuild() {
    state.selection = { type: 'build', ci: -1, mi: -1 };
  }

  function focusCategory(ci) {
    state.selection = { type: 'category', ci, mi: -1 };
  }

  function focusMod(ci, mi) {
    state.selection = { type: 'mod', ci, mi };
  }

  function nextBuildId() {
    const used = new Set();
    for (const e of (state.model && state.model.entries) || []) {
      const id = e.build && e.build.hero_build_id;
      if (typeof id === 'number') used.add(id);
    }
    for (let n = 2; n < 100000; n++) {
      if (!used.has(n)) return n;
    }
    return 100000;
  }

  function createNewBuild(heroField) {
    if (!state.model) return null;
    const h = heroMeta(heroField);
    const id = nextBuildId();
    const nowSec = Math.floor(Date.now() / 1000);
    const heroName = h ? (h.zhName || h.englishName || h.heroKey) : ('英雄 ' + heroField);
    const entry = {
      key: 'new:' + Date.now() + ':' + Math.floor(Math.random() * 1000000),
      extras: [{ field: 2, wire: 2, hex: '1200', bytes: [], text: '(空)' }],
      section: 'Unpublished',
      index: state.model.entries.length,
      buildId: id,
      heroId: Number(heroField),
      heroKey: h ? h.heroKey : null,
      heroZh: h ? (h.zhName || null) : null,
      heroEn: h ? (h.englishName || null) : null,
      heroName,
      title: '新配装',
      bytes: 0,
      parsed: true,
      error: null,
      build: {
        hero_build_id: id,
        hero_id: Number(heroField),
        author_account_id: 0,
        last_updated_timestamp: nowSec,
        name: '新配装',
        description: '',
        language: 6,
        version: 1,
        details: {
          mod_categories: [
            { name: '前期装备', description: '', width: 328.5, height: 176.25, mods: [] },
          ],
          ability_order: {},
        },
        tags: [],
      },
    };
    state.model.entries.push(entry);
    state.openGroups['id' + entry.heroId] = true;
    selectEntry(entry.key);
    markDirty();
    return entry;
  }

  function cloneBuild(entry) {
    if (!entry || !entry.build || !state.model) return null;
    const clone = JSON.parse(JSON.stringify(entry));
    clone.key = 'new:' + Date.now() + ':' + Math.floor(Math.random() * 1000000);
    const nid = nextBuildId();
    clone.build.hero_build_id = nid;
    clone.buildId = nid;
    clone.build.last_updated_timestamp = Math.floor(Date.now() / 1000);
    state.model.entries.push(clone);
    selectEntry(clone.key);
    markDirty();
    return clone;
  }

  function sendBuildToHero(entry, targetHeroField) {
    if (!entry || !entry.build) return;
    const h = heroMeta(targetHeroField);
    entry.build.hero_id = Number(targetHeroField);
    entry.heroId = Number(targetHeroField);
    entry.heroZh = h ? (h.zhName || null) : null;
    entry.heroEn = h ? (h.englishName || null) : null;
    entry.heroKey = h ? h.heroKey : null;
    entry.heroName = h ? (h.zhName || h.englishName || h.heroKey) : ('英雄 ' + targetHeroField);
    entry.build.details = entry.build.details || {};
    entry.build.details.ability_order = {};
    for (const c of catsOf(entry.build)) {
      for (const m of modsOf(c)) delete m.imbue_target_ability_id;
    }
    state.openGroups['id' + entry.heroId] = true;
    markDirty();
  }

  function cloneBuildToHero(entry, targetHeroField) {
    if (!entry || !entry.build || !state.model) return null;
    const clone = JSON.parse(JSON.stringify(entry));
    clone.key = 'new:' + Date.now() + ':' + Math.floor(Math.random() * 1000000);
    const nid = nextBuildId();
    clone.build.hero_build_id = nid;
    clone.buildId = nid;
    clone.build.last_updated_timestamp = Math.floor(Date.now() / 1000);
    const h = heroMeta(targetHeroField);
    clone.build.hero_id = Number(targetHeroField);
    clone.heroId = Number(targetHeroField);
    clone.heroZh = h ? (h.zhName || null) : null;
    clone.heroEn = h ? (h.englishName || null) : null;
    clone.heroKey = h ? h.heroKey : null;
    clone.heroName = h ? (h.zhName || h.englishName || h.heroKey) : ('英雄 ' + targetHeroField);
    clone.build.details = clone.build.details || {};
    clone.build.details.ability_order = {};
    for (const c of catsOf(clone.build)) {
      for (const m of modsOf(c)) delete m.imbue_target_ability_id;
    }
    state.model.entries.push(clone);
    selectEntry(clone.key);
    markDirty();
    return clone;
  }

  function deleteBuild(key) {
    if (!state.model) return;
    state.model.entries = state.model.entries.filter((x) => x.key !== key);
    if (state.selKey === key) {
      state.selKey = null;
      state.editMode = false;
      state.editSnapshot = null;
      state.pickMode = null;
      pickDefaultSelection();
      validateSelection();
    } else if (state.editSnapshot && key !== state.editSnapshot.entryKey) {
      state.editSnapshot.otherMutated = true;
    }
    markDirty();
  }

  function usedItemMap(entry) {
    const map = new Map();
    if (!entry || !entry.build) return map;
    catsOf(entry.build).forEach((c, ci) => {
      modsOf(c).forEach((m, mi) => {
        if (m && m.ability_id) {
          map.set(Number(m.ability_id), { ci, mi, catName: displayCategoryName(c.name) || ('第 ' + (ci + 1) + ' 类') });
        }
      });
    });
    return map;
  }

  function addCategory(entry) {
    if (!entry || !entry.build) return -1;
    entry.build.details = entry.build.details || {};
    entry.build.details.mod_categories = catsOf(entry.build);
    entry.build.details.mod_categories.push({
      mods: [],
      name: '新类别',
      description: '',
      width: 328.5,
      height: 176.25,
    });
    const ci = entry.build.details.mod_categories.length - 1;
    focusCategory(ci);
    markDirty();
    return ci;
  }

  function deleteCategory(entry, ci) {
    if (!entry || !entry.build) return;
    const list = catsOf(entry.build);
    if (ci < 0 || ci >= list.length) return;
    list.splice(ci, 1);
    if (state.pickMode && state.pickMode.ci === ci) state.pickMode = null;
    else if (state.pickMode && state.pickMode.ci > ci) state.pickMode.ci--;
    if (state.selection.ci === ci) focusBuild();
    else if (state.selection.ci > ci) state.selection.ci--;
    validateSelection();
    markDirty();
  }

  function moveCategory(entry, fromCi, toCi, { beforeTarget = false } = {}) {
    const list = catsOf(entry && entry.build);
    if (fromCi < 0 || fromCi >= list.length) return false;
    let ins = toCi == null ? list.length - 1 : toCi;
    if (beforeTarget && toCi != null) {
      ins = toCi > fromCi ? toCi - 1 : toCi;
    }
    ins = Math.max(0, Math.min(list.length - 1, ins));
    if (fromCi === ins) return false;
    const [moved] = list.splice(fromCi, 1);
    list.splice(ins, 0, moved);
    if (state.selection.ci === fromCi) state.selection.ci = ins;
    else if (fromCi < state.selection.ci && state.selection.ci <= ins) state.selection.ci--;
    else if (ins <= state.selection.ci && state.selection.ci < fromCi) state.selection.ci++;
    if (state.pickMode) {
      if (state.pickMode.ci === fromCi) state.pickMode.ci = ins;
      else if (fromCi < state.pickMode.ci && state.pickMode.ci <= ins) state.pickMode.ci--;
      else if (ins <= state.pickMode.ci && state.pickMode.ci < fromCi) state.pickMode.ci++;
    }
    markDirty();
    return true;
  }

  function compactCategory(cat) {
    if (!cat) return;
    const count = modsOf(cat).length;
    const cols = Math.max(1, Math.min(12, count || 1));
    const rows = Math.max(1, Math.ceil((count || 1) / cols));
    cat.width = Math.max(100, Math.round((cols * 82 + 12) * 100) / 100);
    cat.height = Math.round((rows * 120 + 44.25) * 100) / 100;
  }

  function compactAllCategories(entry) {
    if (!entry || !entry.build) return;
    for (const c of catsOf(entry.build)) compactCategory(c);
    markDirty();
  }

  function addModToCategory(entry, ci, abilityId) {
    const c = catsOf(entry && entry.build)[ci];
    if (!c) return { ok: false, reason: '类别不存在' };
    const used = usedItemMap(entry);
    const dup = used.get(Number(abilityId));
    if (dup) {
      return { ok: false, reason: '重复装备', existing: dup };
    }
    if (!Array.isArray(c.mods)) c.mods = [];
    c.mods.push({ ability_id: Number(abilityId) });
    markDirty();
    return { ok: true, mi: c.mods.length - 1 };
  }

  function replaceModInCategory(entry, ci, mi, abilityId, newItemMeta = null) {
    const c = catsOf(entry && entry.build)[ci];
    if (!c || !Array.isArray(c.mods) || !c.mods[mi]) return { ok: false, reason: '槽位不存在' };
    const oldId = Number(c.mods[mi].ability_id);
    const used = usedItemMap(entry);
    const dup = used.get(Number(abilityId));
    if (dup && !(dup.ci === ci && dup.mi === mi)) {
      return { ok: false, reason: '重复装备', existing: dup };
    }
    c.mods[mi].ability_id = Number(abilityId);
    if (oldId !== Number(abilityId) && (!newItemMeta || !newItemMeta.imbue)) {
      delete c.mods[mi].imbue_target_ability_id;
    }
    focusMod(ci, mi);
    markDirty();
    return { ok: true };
  }

  function removeModFromCategory(entry, ci, mi) {
    const c = catsOf(entry && entry.build)[ci];
    if (!c || !Array.isArray(c.mods) || mi < 0 || mi >= c.mods.length) return;
    c.mods.splice(mi, 1);
    if (state.selection.type === 'mod' && state.selection.ci === ci) {
      if (state.selection.mi === mi) {
        focusCategory(ci);
      } else if (state.selection.mi > mi) {
        state.selection.mi--;
      }
    }
    validateSelection();
    markDirty();
  }

  function moveMod(entry, fromCi, fromMi, toCi, toMi, { beforeTarget = false } = {}) {
    const list = catsOf(entry && entry.build);
    const src = list[fromCi];
    const dst = list[toCi];
    if (!src || !dst || !Array.isArray(src.mods) || fromMi < 0 || fromMi >= src.mods.length) return false;
    if (!Array.isArray(dst.mods)) dst.mods = [];
    let ins;
    if (toMi == null) {
      ins = fromCi === toCi ? src.mods.length - 1 : dst.mods.length;
    } else if (beforeTarget && fromCi === toCi) {
      ins = toMi > fromMi ? toMi - 1 : toMi;
    } else {
      ins = toMi;
    }
    ins = Math.max(0, Math.min(fromCi === toCi ? src.mods.length - 1 : dst.mods.length, ins));
    if (fromCi === toCi && ins === fromMi) return false;
    const [mod] = src.mods.splice(fromMi, 1);
    dst.mods.splice(ins, 0, mod);
    focusMod(toCi, ins);
    markDirty();
    return true;
  }

  function getImbueOptions(heroId, item) {
    if (!item || !item.imbue) return [];
    const list = heroSkills(heroId);
    if (item.imbueTargetRule === 'signatureNonUlt') {
      return list.filter((s) => !s.isUltimate);
    }
    return list;
  }

  function setImbueTarget(mod, abilityId) {
    if (!mod) return;
    const n = Number(abilityId);
    if (!abilityId || !Number.isFinite(n) || n <= 0) {
      delete mod.imbue_target_ability_id;
    } else {
      mod.imbue_target_ability_id = n;
    }
    markDirty();
  }

  function setSellPriority(mod, val) {
    if (!mod) return;
    const raw = String(val == null ? '' : val).trim();
    const n = Number(raw);
    if (!raw || !Number.isFinite(n) || n <= 0) {
      delete mod.sell_priority;
    } else {
      mod.sell_priority = Math.min(99, Math.max(1, Math.floor(n)));
    }
    markDirty();
  }

  function setAnnotation(mod, text) {
    if (!mod) return;
    const s = String(text == null ? '' : text);
    if (!s) delete mod.annotation;
    else mod.annotation = s;
    markDirty();
  }

  function setBuildTag(entry, slotIndex, tagId) {
    if (!entry || !entry.build || slotIndex < 0 || slotIndex > 2) return;
    const tags = Array.isArray(entry.build.tags) ? entry.build.tags.slice(0, 3) : [];
    const n = Number(tagId);
    if (!tagId || !Number.isFinite(n) || n <= 0) {
      if (slotIndex < tags.length) tags.splice(slotIndex, 1);
    } else {
      if (slotIndex < tags.length) tags[slotIndex] = n;
      else tags.push(n);
    }
    entry.build.tags = tags;
    markDirty();
  }

  // ---- 技能点分配顺序（与 index.html 100% 一致） ----
  function tierOfChange(c) {
    if (c.currency_type === 2) return c.delta === -1 ? '解锁' : '?';
    if (c.delta === -1) return 'T1';
    if (c.delta === -2) return 'T2';
    if (c.delta === -5) return 'T3';
    return '?';
  }

  function tierCost(t) {
    return t === '解锁' ? 0 : t === 'T1' ? 1 : t === 'T2' ? 2 : 5;
  }

  function isUltSkill(entry, abilityId) {
    const arr = heroSkills(entry.heroId);
    const hit = arr.find((s) => Number(s.abilityId) === Number(abilityId));
    if (hit && hit.isUltimate !== undefined) return !!hit.isUltimate;
    return arr.length >= 4 && arr[3] && Number(arr[3].abilityId) === Number(abilityId);
  }

  function computePlacements(entry, ch) {
    let spent = 0;
    let unlockUsed = 0;
    const out = [];
    for (const c of ch || []) {
      const t = tierOfChange(c);
      const cost = tierCost(t);
      let L;
      if (t === '解锁') {
        if (isUltSkill(entry, c.ability_id)) {
          L = ULT_SLOT;
        } else {
          // 注意：UNLOCK_SLOTS[0] === 0 是合法值，不可用 || 兜底
          const slot = UNLOCK_SLOTS[unlockUsed];
          L = slot === undefined ? UNLOCK_SLOTS[UNLOCK_SLOTS.length - 1] : slot;
          unlockUsed++;
        }
      } else {
        L = 0;
        while (L < MAX_LEVEL && PROG_POINTS[L] - spent < cost) L++;
      }
      out.push({ aid: c.ability_id, tier: t, level: L });
      spent += cost;
    }
    return out;
  }

  function placementsToOrder(places) {
    const sorted = places.slice().sort((a, b) => a.level - b.level);
    return sorted.map((x) => {
      const delta = x.tier === '解锁' ? -1 : x.tier === 'T1' ? -1 : x.tier === 'T2' ? -2 : -5;
      const type = x.tier === '解锁' ? 2 : 1;
      return { ability_id: x.aid, currency_type: type, delta };
    });
  }

  function addSkillTier(entry, abilityId) {
    if (!entry || !entry.build) return { ok: false, reason: '无有效配装' };
    const b = entry.build;
    b.details = b.details || {};
    if (!b.details.ability_order) b.details.ability_order = {};
    const ao = b.details.ability_order;
    if (!Array.isArray(ao.currency_changes)) ao.currency_changes = [];

    const places = computePlacements(entry, ao.currency_changes);
    const isUlt = isUltSkill(entry, abilityId);
    const mine = places.filter((x) => Number(x.aid) === Number(abilityId));
    let nextTier;
    if (!mine.some((x) => x.tier === '解锁')) nextTier = '解锁';
    else if (!mine.some((x) => x.tier === 'T1')) nextTier = 'T1';
    else if (!mine.some((x) => x.tier === 'T2')) nextTier = 'T2';
    else if (!mine.some((x) => x.tier === 'T3')) nextTier = 'T3';
    else return { ok: false, reason: '这个技能已经点满了' };

    let spent = 0;
    for (const x of places) spent += tierCost(x.tier);

    let level;
    if (nextTier === '解锁') {
      if (isUlt) {
        level = ULT_SLOT;
      } else {
        const usedUnlocks = places.filter((x) => x.tier === '解锁' && !isUltSkill(entry, x.aid)).length;
        const slot = UNLOCK_SLOTS[usedUnlocks];
        level = slot === undefined ? UNLOCK_SLOTS[UNLOCK_SLOTS.length - 1] : slot;
      }
    } else {
      const cost = tierCost(nextTier);
      level = 0;
      while (level < MAX_LEVEL && PROG_POINTS[level] - spent < cost) level++;
      if (PROG_POINTS[level] - spent < cost) {
        return { ok: false, reason: '技能点不够了：要先攒够 ' + cost + ' 点' };
      }
    }

    places.push({ aid: Number(abilityId), tier: nextTier, level });
    ao.currency_changes = placementsToOrder(places);
    markDirty();
    return { ok: true, tier: nextTier, level };
  }

  function undoLastSkillTier(entry) {
    const ch = changesOf(entry && entry.build);
    if (!ch.length) return false;
    ch.pop();
    markDirty();
    return true;
  }

  function clearSkillOrder(entry) {
    if (!entry || !entry.build) return;
    entry.build.details = entry.build.details || {};
    entry.build.details.ability_order = {};
    markDirty();
  }

  function removeSkillTier(entry, abilityId) {
    if (!entry || !entry.build) return { ok: false, reason: '无有效配装' };
    const ch = changesOf(entry.build);
    if (!ch.length) return { ok: false, reason: '该技能尚未加点' };
    const targetAid = Number(abilityId);
    const priority = ['T3', 'T2', 'T1', '解锁'];
    let targetIdx = -1;
    let targetTier = null;
    for (const tier of priority) {
      for (let i = ch.length - 1; i >= 0; i--) {
        if (Number(ch[i].ability_id) === targetAid && tierOfChange(ch[i]) === tier) {
          targetIdx = i;
          targetTier = tier;
          break;
        }
      }
      if (targetIdx >= 0) break;
    }
    if (targetIdx < 0) return { ok: false, reason: '该技能尚未加点' };
    ch.splice(targetIdx, 1);
    if (ch.length === 0) entry.build.details.ability_order = {};
    markDirty();
    return { ok: true, tier: targetTier };
  }

  function getSkillAllocatedState(entry, abilityId) {
    const out = { unlocked: false, upgradedTiers: new Set(), count: 0 };
    if (!entry || !entry.build) return out;
    const targetAid = Number(abilityId);
    for (const c of changesOf(entry.build)) {
      if (Number(c.ability_id) !== targetAid) continue;
      out.count++;
      const t = tierOfChange(c);
      if (t === '解锁') out.unlocked = true;
      else if (t === 'T1') out.upgradedTiers.add(1);
      else if (t === 'T2') out.upgradedTiers.add(2);
      else if (t === 'T3') out.upgradedTiers.add(3);
    }
    return out;
  }

  // ---- HTTP API ----
  async function loadFile(file = '') {
    setStatus('加载中…', '');
    const res = await fetch('/api/state?file=' + encodeURIComponent(file), { cache: 'no-store' });
    const json = await res.json();
    if (json.error) {
      setStatus(json.error, 'err');
      throw new Error(json.error);
    }
    state.model = json;
    const ui = json.ui || {};
    state.onlyOfficial = ui.onlyOfficial !== false;
    state.onlyWithBuilds = ui.onlyWithBuilds !== false;
    if (typeof ui.heroSort === 'number') state.heroSort = Math.max(0, Math.min(3, ui.heroSort));
    if (typeof ui.buildSort === 'number') state.buildSort = Math.max(0, Math.min(3, ui.buildSort));
    state.openGroups = Object.assign({}, ui.openGroups || {});
    state.sideCollapsed = ui.sideCollapsed === true;
    state.pickMode = null;

    pickDefaultSelection();
    state.editMode = false;
    state.editSnapshot = null;
    state.selection = { type: 'build', ci: -1, mi: -1 };
    markDirty(false);

    const ok = json.entries.filter((e) => e.parsed).length;
    const hidden = json.entries.length - visibleEntries().length;
    setStatus(`已加载 ${visibleEntries().length} 条配装（隐藏 ${hidden} 条上次使用 · 可编辑 ${ok} 条）`, 'ok');
    return json;
  }

  async function saveAll() {
    if (!state.model) throw new Error('尚未加载存档');
    setStatus('保存中…', '');
    const res = await fetch('/api/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state.model),
    });
    const json = await res.json();
    if (json.error) {
      setStatus(String(json.error).includes('\n') ? '保存被拒绝：存在重复装备' : json.error, 'err');
      throw new Error(json.error);
    }
    markDirty(false);
    exitEditMode();
    const bname = json.backup ? json.backup.split(/[\\/]/).pop() : '无';
    setStatus(`已保存 · ${json.counts} 条 · 备份 ${bname} · 启动游戏后生效`, 'ok');
    return json;
  }

  function persistUi() {
    try {
      fetch('/api/ui', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          onlyOfficial: state.onlyOfficial,
          onlyWithBuilds: state.onlyWithBuilds,
          heroSort: state.heroSort,
          buildSort: state.buildSort,
          openGroups: state.openGroups,
          sideCollapsed: state.sideCollapsed,
        }),
      });
    } catch { /* ignore */ }
  }

  async function fetchProfiles() {
    const res = await fetch('/api/profiles', { cache: 'no-store' });
    return await res.json();
  }

  async function browseFile() {
    const res = await fetch('/api/browse', { cache: 'no-store' });
    return await res.json();
  }

  async function pickBackupFolder() {
    const res = await fetch('/api/pick-folder', { cache: 'no-store' });
    return await res.json();
  }

  async function setBackupDir(dir) {
    const res = await fetch('/api/backupdir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dir }),
    });
    return await res.json();
  }

  return {
    state,
    currentEntry,
    entryByKey,
    visibleEntries,
    catsOf,
    modsOf,
    changesOf,
    modCountOf,
    isFav,
    toggleFav,
    isOfficialHero,
    heroCatalog,
    heroMeta,
    heroLabelOf,
    heroSkills,
    skillName,
    displayCategoryName,
    encodeCategoryName,
    getTagIcon,
    getSkillIcon,
    getTagCatalog,
    markDirty,
    setStatus,
    selectEntry,
    enterEditMode,
    exitEditMode,
    cancelEditMode,
    focusBuild,
    focusCategory,
    focusMod,
    createNewBuild,
    cloneBuild,
    cloneBuildToHero,
    sendBuildToHero,
    deleteBuild,
    usedItemMap,
    addCategory,
    deleteCategory,
    moveCategory,
    compactCategory,
    compactAllCategories,
    addModToCategory,
    replaceModInCategory,
    removeModFromCategory,
    moveMod,
    getImbueOptions,
    setImbueTarget,
    setSellPriority,
    setAnnotation,
    setBuildTag,
    computePlacements,
    addSkillTier,
    removeSkillTier,
    getSkillAllocatedState,
    undoLastSkillTier,
    clearSkillOrder,
    loadFile,
    saveAll,
    persistUi,
    fetchProfiles,
    browseFile,
    pickBackupFolder,
    setBackupDir,
  };
}
