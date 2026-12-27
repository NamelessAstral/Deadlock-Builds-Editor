// backup-recovery.mjs - 从保存后快照与历史备份中递归恢复缺失物品的备注与配置
import fs from 'node:fs';
import path from 'node:path';
import { readKV3File } from './kv3.mjs';
import { decode as decodeProto, BUILD_ENTRY } from './proto.mjs';
import { headerOf } from './entries.mjs';

export const LAST_SAVED_BACKUP_NAME = '_last_saved.kv3';
const RECOVERY_SECTIONS = ['Unpublished', 'Favorites', 'SavedLastUsed'];

export function listBackupFilesForRecovery(backupDir) {
  if (!backupDir) return [];
  let entries;
  try {
    entries = fs.readdirSync(backupDir, { withFileTypes: true });
  } catch {
    return [];
  }
  let lastSavedPath = null;
  const others = [];
  for (const ent of entries) {
    if (!ent.isFile()) continue;
    const name = ent.name;
    const lower = name.toLowerCase();
    if (!lower.endsWith('.kv3') || lower.endsWith('.tmp')) continue;
    const full = path.join(backupDir, name);
    if (lower === LAST_SAVED_BACKUP_NAME) {
      lastSavedPath = full;
      continue;
    }
    let mtimeMs = 0;
    try { mtimeMs = fs.statSync(full).mtimeMs; } catch { continue; }
    others.push({ name, full, mtimeMs });
  }
  others.sort((a, b) => (b.mtimeMs - a.mtimeMs) || (a.name < b.name ? 1 : (a.name > b.name ? -1 : 0)));
  const out = [];
  if (lastSavedPath) out.push(lastSavedPath);
  for (const x of others) out.push(x.full);
  return out;
}

function isPositiveInt(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0;
}

function extractModMeta(mod, aid, validSkillIds, nonUltSkillIds, itemImbueRuleByAid) {
  if (!mod || typeof mod !== 'object') return null;
  const meta = {};
  let hasAny = false;

  if (typeof mod.annotation === 'string' && mod.annotation.trim().length > 0) {
    meta.annotation = mod.annotation;
    hasAny = true;
  }
  if (isPositiveInt(mod.sell_priority)) {
    meta.sell_priority = Number(mod.sell_priority);
    hasAny = true;
  }
  if (isPositiveInt(mod.required_flex_slots)) {
    meta.required_flex_slots = Number(mod.required_flex_slots);
    hasAny = true;
  }
  if (isPositiveInt(mod.imbue_target_ability_id)) {
    const imbueId = Number(mod.imbue_target_ability_id);
    let allow = true;
    if (itemImbueRuleByAid) {
      const rule = itemImbueRuleByAid.get(aid) || '';
      if (!rule) {
        allow = false;
      } else if (rule === 'signatureNonUlt') {
        allow = !nonUltSkillIds || nonUltSkillIds.has(imbueId);
      } else {
        allow = !validSkillIds || validSkillIds.has(imbueId);
      }
    } else if (validSkillIds) {
      allow = validSkillIds.has(imbueId);
    }
    if (allow) {
      meta.imbue_target_ability_id = imbueId;
      hasAny = true;
    }
  }
  return hasAny ? meta : null;
}

export function recoverMissingModMetaFromDir(backupDir, query) {
  const recovered = {};
  if (!backupDir || !query || typeof query !== 'object') {
    return { recovered, searchedFiles: 0 };
  }
  const targetHeroId = Number(query.heroId);
  const targetBuildId = Number(query.buildId);
  const targetName = String(query.buildName ?? '');
  if (!Number.isInteger(targetHeroId) || targetHeroId <= 0 || !Number.isInteger(targetBuildId) || targetBuildId <= 0) {
    return { recovered, searchedFiles: 0 };
  }
  const pending = new Set();
  for (const raw of Array.isArray(query.abilityIds) ? query.abilityIds : []) {
    const n = Number(raw);
    if (Number.isInteger(n) && n > 0) pending.add(n);
  }
  if (pending.size === 0) {
    return { recovered, searchedFiles: 0 };
  }

  const validSkillIds = query.validSkillIds instanceof Set ? query.validSkillIds : null;
  const nonUltSkillIds = query.nonUltSkillIds instanceof Set ? query.nonUltSkillIds : null;
  const itemImbueRuleByAid = query.itemImbueRuleByAid instanceof Map ? query.itemImbueRuleByAid : null;

  const files = listBackupFilesForRecovery(backupDir);
  let searchedFiles = 0;

  for (const fp of files) {
    if (pending.size === 0) break;
    searchedFiles++;
    let kv3;
    try {
      kv3 = readKV3File(fp);
    } catch {
      continue;
    }
    const root = kv3 && kv3.root;
    if (!root || typeof root !== 'object') continue;
    const baseName = path.basename(fp);

    for (const sec of RECOVERY_SECTIONS) {
      if (pending.size === 0) break;
      const arr = Array.isArray(root[sec]) ? root[sec] : [];
      for (const blob of arr) {
        if (pending.size === 0) break;
        if (!Buffer.isBuffer(blob)) continue;
        const h = headerOf(blob);
        if (h.buildId !== null && h.buildId !== targetBuildId) continue;
        if (h.heroId !== null && h.heroId !== targetHeroId) continue;

        let decoded;
        try {
          decoded = decodeProto(blob, BUILD_ENTRY);
        } catch {
          continue;
        }
        const b = decoded && decoded.hero_build;
        if (!b || typeof b !== 'object') continue;
        if (
          Number(b.hero_id) !== targetHeroId
          || Number(b.hero_build_id) !== targetBuildId
          || String(b.name ?? '') !== targetName
        ) {
          continue;
        }

        const cats = b.details && Array.isArray(b.details.mod_categories) ? b.details.mod_categories : [];
        for (const cat of cats) {
          if (pending.size === 0) break;
          const mods = cat && Array.isArray(cat.mods) ? cat.mods : [];
          for (const mod of mods) {
            if (!mod) continue;
            const aid = Number(mod.ability_id);
            if (!pending.has(aid)) continue;
            const meta = extractModMeta(mod, aid, validSkillIds, nonUltSkillIds, itemImbueRuleByAid);
            if (meta) {
              recovered[String(aid)] = { ...meta, sourceFile: baseName };
              pending.delete(aid);
            }
          }
        }
      }
    }
  }

  return { recovered, searchedFiles };
}
