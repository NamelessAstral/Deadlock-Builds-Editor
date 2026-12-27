// 高级模式（高级编辑器）纯数据与经济推演引擎（零 DOM，浏览器 / Node.js 共用）

export const PROG_SOULS_NUM = [
  0, 800, 1100, 1500, 2000, 2600, 3200, 3800, 4500, 5200,
  5900, 6600, 7400, 8200, 9000, 9800, 10700, 11600, 12500, 13400,
  14400, 15500, 16700, 18000, 19500, 21200, 23000, 25200, 27500, 30000,
  32700, 35600, 38700, 42000, 45500, 49200,
];

export const MAX_SOULS_AXIS = 76800;
export const MAX_SLOTS = 12;
export const SWEET_SPOT_SOULS = 4800;

export const TICK_SCALES = [
  { id: 1, label: '1x', step: 800 },
  { id: 2, label: '2x', step: 1600 },
  { id: 3, label: '3x', step: 3200 },
  { id: 4, label: '4x', step: 6400 },
];

export const TIER_ROMAN_SHORT = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'];
export const SHOP_CATEGORIES = ['Weapon', 'Vitality', 'Spirit'];

export const CACHE_CAT_NAME = 'Advance Build Editor Cache';
export const CACHE_HEADER = '[高级编辑器数据]';
export const CACHE_DESC_MAX_BYTES = 980;
export const CACHE_SHARD_NAME_RE = /^Advance Build Editor Cache (\d+)$/;
export const ABE_RE = /<<ABE2:([A-Za-z0-9_-]+)>>/;
export const ABE_PART_RE = /<<ABE2#(\d+)\/(\d+):([A-Za-z0-9_-]+)>>/;
export const ABE_ANY_RE = /<<ABE2(?:#\d+\/\d+)?:([A-Za-z0-9_-]+)>>/;
const ABE_ANY_G_RE = /<<ABE2(?:#\d+\/\d+)?:[A-Za-z0-9_-]+>>/g;
const UTF8_ENCODER = new TextEncoder();

function utf8ByteLength(s) {
  return UTF8_ENCODER.encode(String(s || '')).length;
}

export function getCacheShardCategoryName(partIndex) {
  const n = Number(partIndex);
  return n >= 2 ? `${CACHE_CAT_NAME} ${Math.floor(n)}` : CACHE_CAT_NAME;
}

export function getItem(itemById, aid) {
  if (!itemById || aid == null) return null;
  return itemById.get(String(aid)) || itemById.get(Number(aid)) || null;
}

export function formatSouls(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num < 1000) return String(Math.round(num));
  const k = Math.round(num / 100) / 10;
  return `${k}k`;
}

export const SKILL_MARK_BITS = Object.freeze({ '解锁': 1, T1: 2, T2: 4, T3: 8 });

function cloneSkillMarks(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    const aid = Number(k) >>> 0;
    if (!Number.isFinite(Number(k)) || aid === 0) continue;
    const mask = Number(v) & 0x0f;
    if (mask > 0) out[String(aid)] = mask;
  }
  return out;
}

export function hasSkillMarks(plan) {
  if (!plan || !plan.skillMarks || typeof plan.skillMarks !== 'object') return false;
  for (const v of Object.values(plan.skillMarks)) {
    if ((Number(v) & 0x0f) > 0) return true;
  }
  return false;
}

export function createEmptyPlan() {
  return {
    v: 1,
    nextBranchId: 2,
    nextNodeId: 1,
    branches: [
      {
        id: 1,
        parentId: null,
        forkAfterNodeId: null,
        mergeAfterNodeId: null,
        continuationOfId: null,
        name: '',
        items: [],
      },
    ],
    skillMarks: {},
  };
}

function cloneSellOverrides(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (!v || v.sellNodeId == null || Number(v.sellNodeId) <= 0) continue;
    out[String(k)] = {
      sellNodeId: Number(v.sellNodeId),
      sellManual: !!v.sellManual,
    };
    count++;
  }
  return count > 0 ? out : null;
}

export function clonePlan(plan) {
  const src = plan || createEmptyPlan();
  return {
    v: 1,
    nextBranchId: Number(src.nextBranchId) || 2,
    nextNodeId: Number(src.nextNodeId) || 1,
    branches: (src.branches || []).map((br) => ({
      id: Number(br.id),
      parentId: br.parentId == null ? null : Number(br.parentId),
      forkAfterNodeId: br.forkAfterNodeId == null ? null : Number(br.forkAfterNodeId),
      mergeAfterNodeId: br.mergeAfterNodeId == null ? null : Number(br.mergeAfterNodeId),
      continuationOfId: br.continuationOfId == null ? null : Number(br.continuationOfId),
      name: typeof br.name === 'string' ? br.name : '',
      items: (br.items || []).map((it) => {
        const cloned = {
          id: Number(it.id),
          aid: Number(it.aid),
          sellNodeId: it.sellNodeId == null ? null : Number(it.sellNodeId),
          sellManual: !!(it.sellNodeId != null && it.sellManual),
        };
        if (it.core) cloned.core = true;
        const ov = cloneSellOverrides(it.sellOverrides);
        if (ov) cloned.sellOverrides = ov;
        return cloned;
      }),
    })),
    skillMarks: cloneSkillMarks(src.skillMarks),
  };
}

export function isPlanItemsEmpty(plan) {
  if (!plan || !Array.isArray(plan.branches) || !plan.branches.length) return true;
  if (plan.branches.length > 1) return false;
  const root = plan.branches[0];
  return !root || !Array.isArray(root.items) || root.items.length === 0;
}

export function isPlanEmpty(plan) {
  return isPlanItemsEmpty(plan) && !hasSkillMarks(plan);
}

export function collectPlanItemIds(plan) {
  const set = new Set();
  if (!plan || !Array.isArray(plan.branches)) return set;
  for (const br of plan.branches) {
    for (const it of br.items || []) {
      if (it && Number.isFinite(Number(it.aid)) && Number(it.aid) > 0) {
        set.add(Number(it.aid));
      }
    }
  }
  return set;
}

// ---- 字节数组 / UTF-8 Base64URL 与 LEB128 Varint（兼容浏览器与 Node.js） ----
function bytesToBase64Url(bytes) {
  let b64;
  if (typeof btoa === 'function') {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    b64 = btoa(bin);
  } else {
    b64 = Buffer.from(bytes).toString('base64');
  }
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64u) {
  const norm = String(b64u || '').replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (norm.length % 4)) % 4;
  const padded = norm + '='.repeat(padLen);
  if (typeof atob === 'function') {
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

function writeVarint(arr, value) {
  let v = value >>> 0;
  while (v >= 0x80) {
    arr.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  arr.push(v);
}

function readVarint(bytes, cursor) {
  let result = 0;
  let shift = 0;
  while (cursor.pos < bytes.length) {
    const b = bytes[cursor.pos++];
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return result >>> 0;
    shift += 7;
    if (shift >= 35) throw new Error('varint overflow');
  }
  throw new Error('varint eof');
}

export function stripAbeMarkersFromDesc(rawDesc) {
  let s = String(rawDesc == null ? '' : rawDesc).replace(/\r\n/g, '\n');
  s = s.replace(ABE_ANY_G_RE, ' ');
  s = s.split('\n')
    .filter((line) => line.trim() !== CACHE_HEADER)
    .join(' ')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return s;
}

function planUsesVariantFeatures(norm) {
  for (const br of norm.branches) {
    if (br.mergeAfterNodeId != null || br.continuationOfId != null) return true;
    for (const it of br.items) {
      if (it.sellOverrides && Object.keys(it.sellOverrides).length > 0) return true;
    }
  }
  return false;
}

function planUsesMarkFeatures(norm) {
  if (hasSkillMarks(norm)) return true;
  for (const br of norm.branches) {
    for (const it of br.items) {
      if (it.core) return true;
    }
  }
  return false;
}

function encodeAbe2Bytes(norm) {
  const te = new TextEncoder();
  const useV4 = planUsesMarkFeatures(norm);
  const useV3Plus = useV4 || planUsesVariantFeatures(norm);
  const dict = [];
  const dictIdxByAid = new Map();
  const newNodeIdByOld = new Map();
  let nextCompactId = 1;

  for (const br of norm.branches) {
    for (const it of br.items) {
      newNodeIdByOld.set(it.id, nextCompactId++);
      if (!dictIdxByAid.has(it.aid)) {
        dictIdxByAid.set(it.aid, dict.length);
        dict.push(it.aid >>> 0);
      }
    }
  }

  const branchIdxById = new Map();
  norm.branches.forEach((br, bi) => {
    branchIdxById.set(br.id, bi);
  });

  const out = [];
  out.push(useV4 ? 4 : (useV3Plus ? 3 : 2)); // version = 2 (兼容) / 3 (含变体字段) / 4 (含核心物品与技能标记)
  writeVarint(out, dict.length);
  for (const aid of dict) {
    out.push(aid & 0xff, (aid >>> 8) & 0xff, (aid >>> 16) & 0xff, (aid >>> 24) & 0xff);
  }
  writeVarint(out, norm.branches.length);
  for (let bi = 0; bi < norm.branches.length; bi++) {
    const br = norm.branches[bi];
    if (bi > 0) {
      const parentIdx = branchIdxById.has(br.parentId) ? branchIdxById.get(br.parentId) : 0;
      const forkId = (br.forkAfterNodeId != null && newNodeIdByOld.has(br.forkAfterNodeId))
        ? newNodeIdByOld.get(br.forkAfterNodeId)
        : 0;
      writeVarint(out, parentIdx);
      writeVarint(out, forkId);
      if (useV3Plus) {
        const mergeId = (br.mergeAfterNodeId != null && newNodeIdByOld.has(br.mergeAfterNodeId))
          ? newNodeIdByOld.get(br.mergeAfterNodeId)
          : 0;
        const contTrackIdx = (br.continuationOfId != null && branchIdxById.has(br.continuationOfId))
          ? (branchIdxById.get(br.continuationOfId) + 1)
          : 0;
        writeVarint(out, mergeId);
        writeVarint(out, contTrackIdx);
      }
    }
    const nameBytes = te.encode(br.name || '');
    writeVarint(out, nameBytes.length);
    for (let j = 0; j < nameBytes.length; j++) out.push(nameBytes[j]);
    writeVarint(out, br.items.length);
    for (const it of br.items) {
      const dIdx = dictIdxByAid.get(it.aid);
      const sellId = (it.sellNodeId != null && newNodeIdByOld.has(it.sellNodeId))
        ? newNodeIdByOld.get(it.sellNodeId)
        : 0;
      const hasSell = sellId > 0 ? 1 : 0;
      if (!useV3Plus) {
        writeVarint(out, (dIdx << 1) | hasSell);
        if (hasSell) {
          writeVarint(out, (sellId << 1) | (it.sellManual ? 1 : 0));
        }
      } else {
        const ovEntries = [];
        if (it.sellOverrides && typeof it.sellOverrides === 'object') {
          for (const [k, v] of Object.entries(it.sellOverrides)) {
            if (!v || v.sellNodeId == null || !newNodeIdByOld.has(Number(v.sellNodeId))) continue;
            const mappedIds = String(k).split(',')
              .map((s) => branchIdxById.get(Number(s)))
              .filter((idx) => idx != null)
              .map((idx) => idx + 1)
              .sort((a, b) => a - b);
            if (!mappedIds.length) continue;
            ovEntries.push({
              key: mappedIds.join(','),
              sellId: newNodeIdByOld.get(Number(v.sellNodeId)),
              sellManual: v.sellManual ? 1 : 0,
            });
          }
        }
        const hasOv = ovEntries.length > 0 ? 2 : 0;
        if (useV4) {
          const isCore = it.core ? 4 : 0;
          writeVarint(out, (dIdx << 3) | hasSell | hasOv | isCore);
        } else {
          writeVarint(out, (dIdx << 2) | hasSell | hasOv);
        }
        if (hasSell) {
          writeVarint(out, (sellId << 1) | (it.sellManual ? 1 : 0));
        }
        if (hasOv) {
          writeVarint(out, ovEntries.length);
          for (const ov of ovEntries) {
            const kBytes = te.encode(ov.key);
            writeVarint(out, kBytes.length);
            for (let j = 0; j < kBytes.length; j++) out.push(kBytes[j]);
            writeVarint(out, (ov.sellId << 1) | ov.sellManual);
          }
        }
      }
    }
  }
  if (useV4) {
    const smEntries = Object.entries(norm.skillMarks || {})
      .map(([k, v]) => [Number(k) >>> 0, Number(v) & 0x0f])
      .filter(([aid, mask]) => aid > 0 && mask > 0)
      .sort((a, b) => a[0] - b[0]);
    writeVarint(out, smEntries.length);
    for (const [aid, mask] of smEntries) {
      out.push(aid & 0xff, (aid >>> 8) & 0xff, (aid >>> 16) & 0xff, (aid >>> 24) & 0xff);
      writeVarint(out, mask);
    }
  }
  return new Uint8Array(out);
}

function decodeAbe2Bytes(bytes) {
  if (!bytes || bytes.length < 3 || (bytes[0] !== 2 && bytes[0] !== 3 && bytes[0] !== 4)) return null;
  const ver = bytes[0];
  const isV3Plus = ver >= 3;
  const isV4 = ver >= 4;
  const td = new TextDecoder();
  const cursor = { pos: 1 };
  const dictLen = readVarint(bytes, cursor);
  const dict = new Array(dictLen);
  for (let i = 0; i < dictLen; i++) {
    if (cursor.pos + 4 > bytes.length) throw new Error('dict eof');
    const aid = (
      bytes[cursor.pos]
      | (bytes[cursor.pos + 1] << 8)
      | (bytes[cursor.pos + 2] << 16)
      | (bytes[cursor.pos + 3] << 24)
    ) >>> 0;
    cursor.pos += 4;
    dict[i] = aid;
  }

  const branchCount = readVarint(bytes, cursor);
  const branches = [];
  let nextId = 1;
  for (let bi = 0; bi < branchCount; bi++) {
    const id = bi + 1;
    let parentId = null;
    let forkAfterNodeId = null;
    let mergeAfterNodeId = null;
    let continuationOfId = null;
    if (bi > 0) {
      parentId = readVarint(bytes, cursor) + 1;
      const rawFork = readVarint(bytes, cursor);
      forkAfterNodeId = rawFork > 0 ? rawFork : null;
      if (isV3Plus) {
        const rawMerge = readVarint(bytes, cursor);
        mergeAfterNodeId = rawMerge > 0 ? rawMerge : null;
        const rawCont = readVarint(bytes, cursor);
        continuationOfId = rawCont > 0 ? rawCont : null;
      }
    }
    const nameLen = readVarint(bytes, cursor);
    if (cursor.pos + nameLen > bytes.length) throw new Error('name eof');
    const name = td.decode(bytes.subarray(cursor.pos, cursor.pos + nameLen));
    cursor.pos += nameLen;

    const itemCount = readVarint(bytes, cursor);
    const items = [];
    for (let j = 0; j < itemCount; j++) {
      const packed = readVarint(bytes, cursor);
      const dIdx = isV4 ? (packed >>> 3) : (isV3Plus ? (packed >>> 2) : (packed >>> 1));
      const hasSell = (packed & 1) === 1;
      const hasOv = isV3Plus && (packed & 2) === 2;
      const isCore = isV4 && (packed & 4) === 4;
      const aid = dict[dIdx];
      let sellNodeId = null;
      let sellManual = false;
      if (hasSell) {
        const sellPacked = readVarint(bytes, cursor);
        sellNodeId = sellPacked >>> 1;
        sellManual = (sellPacked & 1) === 1 && sellNodeId > 0;
      }
      let sellOverrides = null;
      if (hasOv) {
        const ovCount = readVarint(bytes, cursor);
        sellOverrides = {};
        for (let k = 0; k < ovCount; k++) {
          const kLen = readVarint(bytes, cursor);
          if (cursor.pos + kLen > bytes.length) throw new Error('ov key eof');
          const key = td.decode(bytes.subarray(cursor.pos, cursor.pos + kLen));
          cursor.pos += kLen;
          const sp = readVarint(bytes, cursor);
          const ovSellId = sp >>> 1;
          const ovManual = (sp & 1) === 1 && ovSellId > 0;
          if (ovSellId > 0 && key) {
            sellOverrides[key] = { sellNodeId: ovSellId, sellManual: ovManual };
          }
        }
        if (!Object.keys(sellOverrides).length) sellOverrides = null;
      }
      const node = { id: nextId++, aid, sellNodeId, sellManual };
      if (isCore) node.core = true;
      if (sellOverrides) node.sellOverrides = sellOverrides;
      items.push(node);
    }
    branches.push({
      id,
      parentId,
      forkAfterNodeId,
      mergeAfterNodeId,
      continuationOfId,
      name,
      items,
    });
  }
  const skillMarks = {};
  if (isV4 && cursor.pos < bytes.length) {
    const smCount = readVarint(bytes, cursor);
    for (let i = 0; i < smCount; i++) {
      if (cursor.pos + 4 > bytes.length) throw new Error('skillMarks eof');
      const aid = (
        bytes[cursor.pos]
        | (bytes[cursor.pos + 1] << 8)
        | (bytes[cursor.pos + 2] << 16)
        | (bytes[cursor.pos + 3] << 24)
      ) >>> 0;
      cursor.pos += 4;
      const mask = readVarint(bytes, cursor) & 0x0f;
      if (aid > 0 && mask > 0) skillMarks[String(aid)] = mask;
    }
  }
  return normalizePlan({ branches, skillMarks });
}

export function encodePlanToDesc(plan, existingDesc = '') {
  const norm = normalizePlan(plan);
  const b64 = bytesToBase64Url(encodeAbe2Bytes(norm));
  const block = `<<ABE2:${b64}>>`;
  const userPrefix = stripAbeMarkersFromDesc(existingDesc);
  return userPrefix ? `${userPrefix} ${block}` : block;
}

export function normalizePlan(rawPlan) {
  const skillMarks = cloneSkillMarks(rawPlan && rawPlan.skillMarks);
  if (!rawPlan || !Array.isArray(rawPlan.branches) || !rawPlan.branches.length) {
    const empty = createEmptyPlan();
    empty.skillMarks = skillMarks;
    return empty;
  }
  const byId = new Map();
  let maxBrId = 1;
  let maxNodeId = 0;

  for (const br of rawPlan.branches) {
    const id = Number(br && br.id);
    if (!Number.isInteger(id) || id < 1 || byId.has(id)) continue;
    maxBrId = Math.max(maxBrId, id);
    const parentId = id === 1 ? null : (Number(br.parentId) >= 1 ? Number(br.parentId) : 1);
    const forkAfterNodeId = (id === 1 || br.forkAfterNodeId == null || Number(br.forkAfterNodeId) <= 0)
      ? null
      : Number(br.forkAfterNodeId);
    const mergeAfterNodeId = (id === 1 || br.mergeAfterNodeId == null || Number(br.mergeAfterNodeId) <= 0)
      ? null
      : Number(br.mergeAfterNodeId);
    const continuationOfId = (id === 1 || br.continuationOfId == null || Number(br.continuationOfId) <= 0)
      ? null
      : Number(br.continuationOfId);
    const items = [];
    for (const it of (br.items || [])) {
      const nid = Number(it && it.id);
      const aid = Number(it && it.aid);
      if (!Number.isInteger(nid) || nid < 1 || !Number.isFinite(aid) || aid <= 0) continue;
      maxNodeId = Math.max(maxNodeId, nid);
      const sellId = it.sellNodeId != null && Number(it.sellNodeId) > 0 ? Number(it.sellNodeId) : null;
      const node = { id: nid, aid, sellNodeId: sellId, sellManual: !!(sellId && it.sellManual) };
      if (it.core) node.core = true;
      const ov = cloneSellOverrides(it.sellOverrides);
      if (ov) node.sellOverrides = ov;
      items.push(node);
    }
    byId.set(id, {
      id,
      parentId,
      forkAfterNodeId,
      mergeAfterNodeId,
      continuationOfId,
      name: typeof br.name === 'string' ? br.name : '',
      items,
    });
  }

  if (!byId.has(1)) {
    byId.set(1, {
      id: 1,
      parentId: null,
      forkAfterNodeId: null,
      mergeAfterNodeId: null,
      continuationOfId: null,
      name: '',
      items: [],
    });
  }

  // 拓扑排序（保证父分支先于子分支，剔除环/无效父分支）
  const ordered = [];
  const visited = new Set();
  const root = byId.get(1);
  root.parentId = null;
  root.forkAfterNodeId = null;
  root.mergeAfterNodeId = null;
  root.continuationOfId = null;
  ordered.push(root);
  visited.add(1);

  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const br of byId.values()) {
      if (visited.has(br.id)) continue;
      if (br.parentId != null && visited.has(br.parentId)) {
        ordered.push(br);
        visited.add(br.id);
        progressed = true;
      }
    }
  }

  // 校验 mergeAfterNodeId 与 continuationOfId 合法性
  const validById = new Map(ordered.map((b) => [b.id, b]));
  for (const br of ordered) {
    if (br.parentId == null) continue;
    const parent = validById.get(br.parentId);
    if (!parent) {
      br.mergeAfterNodeId = null;
      br.continuationOfId = null;
      continue;
    }
    if (br.forkAfterNodeId != null && !parent.items.some((it) => it.id === br.forkAfterNodeId)) {
      br.forkAfterNodeId = null;
    }
    if (br.mergeAfterNodeId != null) {
      const startIdx = br.forkAfterNodeId == null
        ? 0
        : (parent.items.findIndex((it) => it.id === br.forkAfterNodeId) + 1);
      const endIdx = parent.items.findIndex((it) => it.id === br.mergeAfterNodeId);
      if (!br.items.length || endIdx < 0 || endIdx < startIdx) {
        br.mergeAfterNodeId = null;
      }
    }
  }
  for (const br of ordered) {
    if (br.continuationOfId == null) continue;
    const target = validById.get(br.continuationOfId);
    if (!target || target.id === br.id || target.parentId !== br.parentId || target.continuationOfId != null) {
      br.continuationOfId = null;
    }
  }
  // 清理指向不存在分支/节点的 sellOverrides
  const allNodeIds = new Set();
  for (const br of ordered) for (const it of br.items) allNodeIds.add(it.id);
  for (const br of ordered) {
    for (const it of br.items) {
      if (!it.sellOverrides) continue;
      const cleaned = {};
      for (const [k, v] of Object.entries(it.sellOverrides)) {
        if (!v || !allNodeIds.has(Number(v.sellNodeId))) continue;
        const ids = String(k).split(',').map(Number).filter((bid) => validById.has(bid));
        if (!ids.length) continue;
        cleaned[ids.sort((a, b) => a - b).join(',')] = {
          sellNodeId: Number(v.sellNodeId),
          sellManual: !!v.sellManual,
        };
      }
      if (Object.keys(cleaned).length) it.sellOverrides = cleaned;
      else delete it.sellOverrides;
    }
  }

  return {
    v: 1,
    nextBranchId: Math.max(Number(rawPlan.nextBranchId) || 2, maxBrId + 1),
    nextNodeId: Math.max(Number(rawPlan.nextNodeId) || 1, maxNodeId + 1),
    branches: ordered,
    skillMarks,
  };
}

export function decodePlanFromDesc(desc) {
  const raw = String(desc || '');
  const m = raw.match(ABE_RE);
  if (!m) return createEmptyPlan();
  try {
    return decodeAbe2Bytes(base64UrlToBytes(m[1])) || createEmptyPlan();
  } catch {
    return createEmptyPlan();
  }
}

export function isCacheShardCategoryName(name) {
  const m = String(name || '').match(CACHE_SHARD_NAME_RE);
  return !!(m && Number(m[1]) >= 2);
}

export function isCacheCategory(cat) {
  if (!cat) return false;
  const d = String(cat.description || '');
  return ABE_ANY_RE.test(d)
    || cat.name === CACHE_CAT_NAME
    || cat.name === 'cache'
    || isCacheShardCategoryName(cat.name);
}

export function findCacheCategoryIndex(cats) {
  if (!Array.isArray(cats)) return -1;
  const byPrimaryMarker = cats.findIndex((c) => {
    const d = String((c && c.description) || '');
    if (ABE_RE.test(d)) return true;
    const pm = d.match(ABE_PART_RE);
    return !!(pm && Number(pm[1]) === 1);
  });
  if (byPrimaryMarker >= 0) return byPrimaryMarker;
  const byName = cats.findIndex((c) => c && (c.name === CACHE_CAT_NAME || c.name === 'cache'));
  if (byName >= 0) return byName;
  return cats.findIndex((c) => ABE_ANY_RE.test(String((c && c.description) || '')));
}

export function findAllCacheCategoryIndices(cats) {
  if (!Array.isArray(cats)) return [];
  const out = [];
  for (let i = 0; i < cats.length; i++) {
    if (isCacheCategory(cats[i])) out.push(i);
  }
  return out;
}

export function getCacheDescMaxBytes(build) {
  const cats = build && build.details && Array.isArray(build.details.mod_categories)
    ? build.details.mod_categories
    : [];
  const indices = findAllCacheCategoryIndices(cats);
  let abeCount = 0;
  let maxBytes = 0;
  for (const ci of indices) {
    const d = String((cats[ci] && cats[ci].description) || '');
    if (ABE_ANY_RE.test(d)) {
      abeCount++;
      const bl = utf8ByteLength(d);
      if (bl > maxBytes) maxBytes = bl;
    }
  }
  return { shardCount: indices.length, abeCount, maxBytes };
}

export function readPlanFromBuild(build) {
  if (!build || !build.details || !Array.isArray(build.details.mod_categories)) {
    return createEmptyPlan();
  }
  const cats = build.details.mod_categories;
  // 第一遍：单类别格式 <<ABE2:...>>
  for (const c of cats) {
    const d = String((c && c.description) || '');
    const m = d.match(ABE_RE);
    if (m) {
      try {
        return decodeAbe2Bytes(base64UrlToBytes(m[1])) || createEmptyPlan();
      } catch {
        return createEmptyPlan();
      }
    }
  }
  // 第二遍：多类别分片格式 <<ABE2#i/N:...>>（与类别排序无关）
  const parts = new Map();
  let expectedTotal = 0;
  for (const c of cats) {
    const d = String((c && c.description) || '');
    const m = d.match(ABE_PART_RE);
    if (!m) continue;
    const part = Number(m[1]);
    const total = Number(m[2]);
    const chunk = m[3];
    if (!Number.isInteger(total) || total < 2 || !Number.isInteger(part) || part < 1 || part > total) {
      return createEmptyPlan();
    }
    if (expectedTotal === 0) expectedTotal = total;
    else if (expectedTotal !== total) return createEmptyPlan();
    if (parts.has(part)) return createEmptyPlan();
    parts.set(part, chunk);
  }
  if (expectedTotal === 0 || parts.size !== expectedTotal) {
    return createEmptyPlan();
  }
  let joined = '';
  for (let i = 1; i <= expectedTotal; i++) {
    joined += parts.get(i);
  }
  try {
    return decodeAbe2Bytes(base64UrlToBytes(joined)) || createEmptyPlan();
  } catch {
    return createEmptyPlan();
  }
}

export function ensureCacheCategory(build) {
  if (!build) return -1;
  build.details = build.details || {};
  if (!Array.isArray(build.details.mod_categories)) build.details.mod_categories = [];
  const cats = build.details.mod_categories;
  let idx = findCacheCategoryIndex(cats);
  if (idx < 0) {
    cats.push({
      mods: [],
      name: CACHE_CAT_NAME,
      description: '',
      width: 196,
      height: 112,
      optional: true,
    });
    idx = cats.length - 1;
  }
  return idx;
}

function cacheOverflowSortKey(cat, origIdx) {
  const d = String((cat && cat.description) || '');
  const pm = d.match(ABE_PART_RE);
  if (pm) return [0, Number(pm[1]), origIdx];
  const nm = String((cat && cat.name) || '').match(CACHE_SHARD_NAME_RE);
  if (nm) return [1, Number(nm[1]), origIdx];
  return [2, origIdx, origIdx];
}

function prefixMetaOfCat(cat) {
  const prefix = stripAbeMarkersFromDesc(cat && cat.description);
  const prefixBytes = prefix ? utf8ByteLength(prefix) + 1 : 0;
  return { prefix, prefixBytes };
}

function normalizeCacheCatMeta(cat, defaultName) {
  cat.optional = true;
  if (!cat.name || (defaultName && CACHE_SHARD_NAME_RE.test(cat.name))) {
    cat.name = defaultName || CACHE_CAT_NAME;
  }
  if (!Number.isFinite(Number(cat.width)) || Number(cat.width) <= 0) cat.width = 196;
  if (!Number.isFinite(Number(cat.height)) || Number(cat.height) <= 0) cat.height = 112;
}

function writeShardChunks(slotEntries, b64, total) {
  let offset = 0;
  for (let i = 0; i < total; i++) {
    const slot = slotEntries[i];
    const partNum = i + 1;
    const wLen = 11 + String(partNum).length + String(total).length;
    const cap = Math.max(0, CACHE_DESC_MAX_BYTES - slot.prefixBytes - wLen);
    const chunk = b64.slice(offset, offset + cap);
    offset += chunk.length;
    const block = `<<ABE2#${partNum}/${total}:${chunk}>>`;
    slot.cat.description = slot.prefix ? `${slot.prefix} ${block}` : block;
  }
  return offset >= b64.length;
}

export function writePlanToBuild(build, plan) {
  if (!build) return false;
  const norm = normalizePlan(plan);
  build.details = build.details || {};
  if (!Array.isArray(build.details.mod_categories)) build.details.mod_categories = [];
  const cats = build.details.mod_categories;

  if (isPlanEmpty(norm)) {
    const allIndices = findAllCacheCategoryIndices(cats);
    if (!allIndices.length) return false;
    for (let k = allIndices.length - 1; k >= 0; k--) {
      const ci = allIndices[k];
      const cat = cats[ci];
      const cleaned = stripAbeMarkersFromDesc(cat.description);
      cat.description = cleaned;
      if ((!cat.mods || cat.mods.length === 0) && !cleaned) {
        cats.splice(ci, 1);
      }
    }
    return true;
  }

  let primaryIdx = findCacheCategoryIndex(cats);
  if (primaryIdx < 0) primaryIdx = ensureCacheCategory(build);
  const primaryCat = cats[primaryIdx];
  primaryCat.optional = true;
  if (!primaryCat.name) primaryCat.name = CACHE_CAT_NAME;
  if (!Number.isFinite(Number(primaryCat.width)) || Number(primaryCat.width) <= 0) primaryCat.width = 196;
  if (!Number.isFinite(Number(primaryCat.height)) || Number(primaryCat.height) <= 0) primaryCat.height = 112;

  const existingOverflows = [];
  for (let i = 0; i < cats.length; i++) {
    if (i === primaryIdx) continue;
    if (isCacheCategory(cats[i])) {
      existingOverflows.push({ cat: cats[i], key: cacheOverflowSortKey(cats[i], i) });
    }
  }
  existingOverflows.sort((a, b) => (a.key[0] - b.key[0]) || (a.key[1] - b.key[1]) || (a.key[2] - b.key[2]));
  const overflowCats = existingOverflows.map((x) => x.cat);

  const b64 = bytesToBase64Url(encodeAbe2Bytes(norm));
  const { prefix: p0, prefixBytes: pb0 } = prefixMetaOfCat(primaryCat);
  const usedOverflows = new Set();

  const makeOverflowCat = (nameNum) => {
    const c = {
      mods: [],
      name: getCacheShardCategoryName(nameNum),
      description: '',
      width: 196,
      height: 112,
      optional: true,
    };
    cats.push(c);
    return c;
  };

  if (pb0 + 9 + b64.length <= CACHE_DESC_MAX_BYTES) {
    // 单类别快路径
    primaryCat.description = p0 ? `${p0} <<ABE2:${b64}>>` : `<<ABE2:${b64}>>`;
  } else {
    const MIN_CHUNK = 32;
    const primaryCanHoldShard = (CACHE_DESC_MAX_BYTES - pb0 - 13) >= MIN_CHUNK;
    const eligibleOverflows = overflowCats.map((cat) => ({ cat, ...prefixMetaOfCat(cat) }));

    if (!primaryCanHoldShard) {
      // 主 Cache 类别被超长备注占满：保留备注并剥离标记，数据写入溢出类别
      primaryCat.description = p0;
      const singleFit = eligibleOverflows.find((ov) => ov.prefixBytes + 9 + b64.length <= CACHE_DESC_MAX_BYTES);
      if (singleFit) {
        normalizeCacheCatMeta(singleFit.cat, getCacheShardCategoryName(2));
        singleFit.cat.description = singleFit.prefix ? `${singleFit.prefix} <<ABE2:${b64}>>` : `<<ABE2:${b64}>>`;
        usedOverflows.add(singleFit.cat);
      } else if (9 + b64.length <= CACHE_DESC_MAX_BYTES) {
        const ov = makeOverflowCat(2);
        ov.description = `<<ABE2:${b64}>>`;
        usedOverflows.add(ov);
      } else {
        let total = 2;
        let chosenSlots = null;
        while (total <= 999) {
          const wLen = 11 + 2 * String(total).length;
          const slots = eligibleOverflows.filter((ov) => CACHE_DESC_MAX_BYTES - ov.prefixBytes - wLen >= MIN_CHUNK).slice(0, total);
          let totalCap = slots.reduce((s, ov) => s + (CACHE_DESC_MAX_BYTES - ov.prefixBytes - wLen), 0);
          const freshCap = CACHE_DESC_MAX_BYTES - wLen;
          if (slots.length < total) {
            totalCap += (total - slots.length) * freshCap;
          }
          if (totalCap >= b64.length) {
            chosenSlots = slots;
            break;
          }
          total++;
        }
        const finalSlots = chosenSlots ? chosenSlots.slice() : [];
        while (finalSlots.length < total) {
          const ov = makeOverflowCat(finalSlots.length + 2);
          finalSlots.push({ cat: ov, prefix: '', prefixBytes: 0 });
        }
        for (let i = 0; i < finalSlots.length; i++) {
          normalizeCacheCatMeta(finalSlots[i].cat, getCacheShardCategoryName(i + 2));
          usedOverflows.add(finalSlots[i].cat);
        }
        writeShardChunks(finalSlots, b64, total);
      }
    } else {
      // 常规多类别分片：主类别存 #1/N，溢出类别存 #2/N..#N/N
      let total = 2;
      let chosenOverflows = null;
      while (total <= 999) {
        const wLen = 11 + 2 * String(total).length;
        const cap0 = CACHE_DESC_MAX_BYTES - pb0 - wLen;
        const needOv = total - 1;
        const usable = eligibleOverflows.filter((ov) => CACHE_DESC_MAX_BYTES - ov.prefixBytes - wLen >= MIN_CHUNK).slice(0, needOv);
        let totalCap = cap0 + usable.reduce((s, ov) => s + (CACHE_DESC_MAX_BYTES - ov.prefixBytes - wLen), 0);
        const freshCap = CACHE_DESC_MAX_BYTES - wLen;
        if (usable.length < needOv) {
          totalCap += (needOv - usable.length) * freshCap;
        }
        if (cap0 >= MIN_CHUNK && totalCap >= b64.length) {
          chosenOverflows = usable;
          break;
        }
        total++;
      }
      const finalSlots = [{ cat: primaryCat, prefix: p0, prefixBytes: pb0 }];
      const ovList = chosenOverflows ? chosenOverflows.slice() : [];
      while (ovList.length < total - 1) {
        const ov = makeOverflowCat(ovList.length + 2);
        ovList.push({ cat: ov, prefix: '', prefixBytes: 0 });
      }
      for (let i = 0; i < ovList.length; i++) {
        normalizeCacheCatMeta(ovList[i].cat, getCacheShardCategoryName(i + 2));
        usedOverflows.add(ovList[i].cat);
        finalSlots.push(ovList[i]);
      }
      writeShardChunks(finalSlots, b64, total);
    }
  }

  // 自动回收不再使用的溢出类别（仅移除无装备且无用户备注的空类别）
  for (const ovCat of overflowCats) {
    if (usedOverflows.has(ovCat)) continue;
    const cleaned = stripAbeMarkersFromDesc(ovCat.description);
    ovCat.description = cleaned;
    if ((!ovCat.mods || ovCat.mods.length === 0) && !cleaned) {
      const ri = cats.indexOf(ovCat);
      if (ri >= 0) cats.splice(ri, 1);
    }
  }
  return true;
}

export function pruneUnusedCacheMods(build, plan, onlyAids = null) {
  if (!build || !build.details || !Array.isArray(build.details.mod_categories)) {
    return { removedCount: 0, removedCategory: false };
  }
  const cats = build.details.mod_categories;
  const allIndices = findAllCacheCategoryIndices(cats);
  if (!allIndices.length) return { removedCount: 0, removedCategory: false };

  let filterSet = null;
  if (onlyAids != null) {
    filterSet = new Set();
    for (const raw of onlyAids) {
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0) filterSet.add(n);
    }
    if (filterSet.size === 0) return { removedCount: 0, removedCategory: false };
  }

  const usedIds = collectPlanItemIds(plan);
  const norm = normalizePlan(plan);
  const planEmpty = isPlanEmpty(norm);
  let removedCount = 0;
  let removedCategory = false;

  for (let k = allIndices.length - 1; k >= 0; k--) {
    const ci = allIndices[k];
    const cat = cats[ci];
    const before = Array.isArray(cat.mods) ? cat.mods.length : 0;
    cat.mods = (cat.mods || []).filter((m) => {
      if (!m) return false;
      const aid = Number(m.ability_id);
      if (usedIds.has(aid)) return true;
      if (filterSet && !filterSet.has(aid)) return true;
      return false;
    });
    removedCount += Math.max(0, before - cat.mods.length);

    if (
      cat.mods.length === 0
      && !stripAbeMarkersFromDesc(cat.description)
      && (planEmpty || !ABE_ANY_RE.test(String(cat.description || '')))
    ) {
      cats.splice(ci, 1);
      removedCategory = true;
    }
  }
  return { removedCount, removedCategory };
}

export function pruneRemovedPlanCacheMods(build, prevPlan, nextPlan) {
  const prevAids = collectPlanItemIds(prevPlan);
  const nextAids = collectPlanItemIds(nextPlan);
  const removedAids = [];
  for (const aid of prevAids) {
    if (!nextAids.has(aid)) removedAids.push(aid);
  }
  if (!removedAids.length) {
    return { removedCount: 0, removedCategory: false, removedAids: [] };
  }
  const res = pruneUnusedCacheMods(build, nextPlan, removedAids);
  return { ...res, removedAids };
}

function collectBuildModIds(build) {
  const set = new Set();
  const cats = build && build.details && Array.isArray(build.details.mod_categories) ? build.details.mod_categories : [];
  for (const cat of cats) {
    for (const m of (cat && Array.isArray(cat.mods) ? cat.mods : [])) {
      const aid = Number(m && m.ability_id);
      if (Number.isInteger(aid) && aid > 0) set.add(aid);
    }
  }
  return set;
}

function cloneModRecord(mod) {
  const out = { ability_id: Number(mod.ability_id) };
  if (typeof mod.annotation === 'string' && mod.annotation.length > 0) out.annotation = mod.annotation;
  if (Number.isInteger(Number(mod.required_flex_slots)) && Number(mod.required_flex_slots) > 0) {
    out.required_flex_slots = Number(mod.required_flex_slots);
  }
  if (Number.isInteger(Number(mod.sell_priority)) && Number(mod.sell_priority) > 0) {
    out.sell_priority = Number(mod.sell_priority);
  }
  if (Number.isInteger(Number(mod.imbue_target_ability_id)) && Number(mod.imbue_target_ability_id) > 0) {
    out.imbue_target_ability_id = Number(mod.imbue_target_ability_id);
  }
  if (Array.isArray(mod.__unknown) && mod.__unknown.length > 0) {
    out.__unknown = JSON.parse(JSON.stringify(mod.__unknown));
  }
  return out;
}

export function migrateModsToCache(build, mods) {
  if (!build || !Array.isArray(mods) || !mods.length) {
    return { migratedCount: 0, cacheIndex: -1 };
  }
  const existing = collectBuildModIds(build);
  const toAdd = [];
  for (const m of mods) {
    const aid = Number(m && m.ability_id);
    if (!Number.isInteger(aid) || aid <= 0 || existing.has(aid)) continue;
    existing.add(aid);
    toAdd.push(cloneModRecord(m));
  }
  if (!toAdd.length) {
    return { migratedCount: 0, cacheIndex: -1 };
  }
  const cacheIndex = ensureCacheCategory(build);
  const cat = build.details.mod_categories[cacheIndex];
  if (!Array.isArray(cat.mods)) cat.mods = [];
  for (const rec of toAdd) cat.mods.push(rec);
  return { migratedCount: toAdd.length, cacheIndex };
}

export function collectMissingPlanItemIds(build, plan) {
  const existing = collectBuildModIds(build);
  const missing = [];
  for (const aid of collectPlanItemIds(plan)) {
    if (!existing.has(aid)) missing.push(aid);
  }
  return missing;
}

export function restoreMissingPlanModsToCache(build, plan, recoveredMetaByAid = null, options = null) {
  const missingIds = collectMissingPlanItemIds(build, plan);
  if (!missingIds.length) {
    return { addedCount: 0, restoredMetaCount: 0, addedAids: [] };
  }
  const cacheIndex = ensureCacheCategory(build);
  const cat = build.details.mod_categories[cacheIndex];
  if (!Array.isArray(cat.mods)) cat.mods = [];
  const validateImbue = options && typeof options.validateImbue === 'function' ? options.validateImbue : null;
  let restoredMetaCount = 0;

  for (const aid of missingIds) {
    const rec = { ability_id: aid };
    const meta = recoveredMetaByAid && recoveredMetaByAid[String(aid)];
    let restoredAny = false;
    if (meta && typeof meta === 'object') {
      if (typeof meta.annotation === 'string' && meta.annotation.trim().length > 0) {
        rec.annotation = meta.annotation;
        restoredAny = true;
      }
      if (Number.isInteger(Number(meta.sell_priority)) && Number(meta.sell_priority) > 0) {
        rec.sell_priority = Number(meta.sell_priority);
        restoredAny = true;
      }
      if (Number.isInteger(Number(meta.required_flex_slots)) && Number(meta.required_flex_slots) > 0) {
        rec.required_flex_slots = Number(meta.required_flex_slots);
        restoredAny = true;
      }
      if (Number.isInteger(Number(meta.imbue_target_ability_id)) && Number(meta.imbue_target_ability_id) > 0) {
        const imbueId = Number(meta.imbue_target_ability_id);
        if (!validateImbue || validateImbue(aid, imbueId)) {
          rec.imbue_target_ability_id = imbueId;
          restoredAny = true;
        }
      }
    }
    if (restoredAny) restoredMetaCount++;
    cat.mods.push(rec);
  }
  return { addedCount: missingIds.length, restoredMetaCount, addedAids: missingIds };
}

// ---- 经济推演与分支状态快照 ----
function cloneSimState(st) {
  return {
    seenOnPath: new Set(st.seenOnPath),
    activeOwned: st.activeOwned.map((x) => ({ ...x })),
    netWorth: st.netWorth,
    xSouls: st.xSouls,
    catSpend: { ...st.catSpend },
  };
}

function emptySimState() {
  return {
    seenOnPath: new Set(),
    activeOwned: [],
    netWorth: 0,
    xSouls: 0,
    catSpend: { Weapon: 0, Vitality: 0, Spirit: 0 },
  };
}

function computeCatSpend(activeOwned) {
  const out = { Weapon: 0, Vitality: 0, Spirit: 0 };
  for (const own of activeOwned) {
    const c = own.item && own.item.category;
    if (out[c] !== undefined) out[c] += Number(own.item.cost) || 0;
  }
  return out;
}

function computeNetWorth(activeOwned) {
  let sum = 0;
  for (const own of activeOwned) sum += Number(own.item && own.item.cost) || 0;
  return sum;
}

export function getTrackRootId(plan, branchId) {
  if (!plan || !Array.isArray(plan.branches)) return Number(branchId) || 1;
  const br = plan.branches.find((b) => b.id === Number(branchId));
  if (!br) return Number(branchId) || 1;
  return br.continuationOfId != null ? Number(br.continuationOfId) : br.id;
}

export function getTrackBranchIds(plan, branchId) {
  if (!plan || !Array.isArray(plan.branches)) return [];
  const rootId = getTrackRootId(plan, branchId);
  const out = [];
  for (const br of plan.branches) {
    if (br.id === rootId || br.continuationOfId === rootId) out.push(br.id);
  }
  return out;
}

export function getBranchDisplayName(plan, branchId) {
  if (!plan || !Array.isArray(plan.branches)) return Number(branchId) === 1 ? '主轴' : '分支';
  const br = plan.branches.find((b) => b.id === Number(branchId));
  if (!br) return Number(branchId) === 1 ? '主轴' : '分支';
  if (br.name && br.name.trim()) return br.name.trim();
  if (br.continuationOfId != null) {
    const root = plan.branches.find((b) => b.id === br.continuationOfId);
    if (root && root.name && root.name.trim()) return root.name.trim();
  }
  return br.id === 1 ? '主轴' : '分支';
}

export function getMergedVariantSpan(plan, br) {
  if (!plan || !br || br.parentId == null || br.mergeAfterNodeId == null) return null;
  const parent = (plan.branches || []).find((b) => b.id === br.parentId);
  if (!parent) return null;
  const startIdx = br.forkAfterNodeId == null
    ? 0
    : (parent.items.findIndex((it) => it.id === br.forkAfterNodeId) + 1);
  if (br.forkAfterNodeId != null && startIdx <= 0) return null;
  const endIdx = parent.items.findIndex((it) => it.id === br.mergeAfterNodeId);
  if (endIdx < 0 || endIdx < startIdx) return null;
  return { parent, startIdx, endIdx };
}

export function getVariantGroupsOnBranch(plan, parentId) {
  if (!plan || !Array.isArray(plan.branches)) return [];
  const pid = Number(parentId);
  const items = [];
  for (const br of plan.branches) {
    if (br.parentId !== pid || br.mergeAfterNodeId == null) continue;
    const span = getMergedVariantSpan(plan, br);
    if (!span) continue;
    items.push({ branch: br, startIdx: span.startIdx, endIdx: span.endIdx });
  }
  items.sort((a, b) => (a.startIdx - b.startIdx) || (a.endIdx - b.endIdx) || (a.branch.id - b.branch.id));
  const groups = [];
  for (const it of items) {
    const last = groups[groups.length - 1];
    if (last && it.startIdx <= last.endIdx) {
      last.endIdx = Math.max(last.endIdx, it.endIdx);
      last.variants.push(it.branch);
    } else {
      groups.push({
        parentId: pid,
        startIdx: it.startIdx,
        endIdx: it.endIdx,
        variants: [it.branch],
      });
    }
  }
  return groups;
}

function toVariantSet(activeVariants) {
  const s = new Set();
  if (!activeVariants) return s;
  for (const v of activeVariants) {
    const n = Number(v);
    if (Number.isInteger(n) && n > 0) s.add(n);
  }
  return s;
}

export function normalizeActiveVariants(plan, activeVariants) {
  const norm = plan && Array.isArray(plan.branches) ? plan : createEmptyPlan();
  const raw = toVariantSet(activeVariants);
  const out = new Set();
  const byId = new Map(norm.branches.map((b) => [b.id, b]));
  for (const parent of norm.branches) {
    const groups = getVariantGroupsOnBranch(norm, parent.id);
    for (const g of groups) {
      let picked = null;
      for (const v of g.variants) {
        if (raw.has(v.id)) { picked = v; break; }
      }
      if (!picked) continue;
      if (picked.continuationOfId != null && !out.has(picked.continuationOfId)) {
        const rootBr = byId.get(picked.continuationOfId);
        if (rootBr && rootBr.mergeAfterNodeId != null) continue;
      }
      out.add(picked.id);
    }
  }
  return out;
}

export function activateVariantChoice(plan, currentActiveVariants, branchId, clickedParentNodeId = null) {
  const byId = new Map((plan.branches || []).map((b) => [b.id, b]));
  const bid = Number(branchId);
  const next = normalizeActiveVariants(plan, currentActiveVariants);
  const br = byId.get(bid);
  if (!br) return { activeVariants: next, suggestedBranchId: 1 };

  const dropTrackContinuations = (rootId) => {
    for (const b of plan.branches) {
      if (b.continuationOfId === rootId) next.delete(b.id);
    }
  };

  if (clickedParentNodeId != null) {
    const pIdx = br.items.findIndex((it) => it.id === Number(clickedParentNodeId));
    if (pIdx >= 0) {
      const groups = getVariantGroupsOnBranch(plan, br.id);
      for (const g of groups) {
        if (pIdx >= g.startIdx && pIdx <= g.endIdx) {
          for (const v of g.variants) {
            if (next.has(v.id)) {
              next.delete(v.id);
              dropTrackContinuations(getTrackRootId(plan, v.id));
            }
          }
          break;
        }
      }
    }
    return { activeVariants: normalizeActiveVariants(plan, next), suggestedBranchId: br.id };
  }

  if (br.mergeAfterNodeId != null || br.continuationOfId != null) {
    const rootId = getTrackRootId(plan, br.id);
    const trackIds = getTrackBranchIds(plan, br.id);
    for (const tid of trackIds) {
      const tBr = byId.get(tid);
      if (!tBr || tBr.mergeAfterNodeId == null) continue;
      const groups = getVariantGroupsOnBranch(plan, tBr.parentId);
      for (const g of groups) {
        if (g.variants.some((v) => v.id === tBr.id)) {
          for (const v of g.variants) {
            if (v.id !== tBr.id && next.has(v.id)) {
              next.delete(v.id);
              dropTrackContinuations(getTrackRootId(plan, v.id));
            }
          }
        }
      }
      next.add(tBr.id);
    }
    const suggested = br.mergeAfterNodeId != null ? br.parentId : br.id;
    return { activeVariants: normalizeActiveVariants(plan, next), suggestedBranchId: suggested };
  }

  return { activeVariants: next, suggestedBranchId: br.id };
}

function getSellBindingForNode(rawNode, choiceKey) {
  if (choiceKey && rawNode.sellOverrides && rawNode.sellOverrides[choiceKey]) {
    const ov = rawNode.sellOverrides[choiceKey];
    return {
      sellNodeId: ov.sellNodeId != null ? Number(ov.sellNodeId) : null,
      sellManual: !!ov.sellManual,
      fromOverride: true,
    };
  }
  return {
    sellNodeId: rawNode.sellNodeId != null ? Number(rawNode.sellNodeId) : null,
    sellManual: !!(rawNode.sellNodeId != null && rawNode.sellManual),
    fromOverride: false,
  };
}

function computePrefixStateForTrack(norm, itemById, parentId, forkAfterNodeId, trackRootId) {
  const parent = norm.branches.find((b) => b.id === Number(parentId));
  if (!parent) return emptySimState();
  const stopIdx = forkAfterNodeId == null
    ? -1
    : parent.items.findIndex((it) => it.id === Number(forkAfterNodeId));
  let cur = emptySimState();
  if (parent.parentId != null) {
    cur = computePrefixStateForTrack(norm, itemById, parent.parentId, parent.forkAfterNodeId, trackRootId);
  }
  const activeOnParent = norm.branches.filter((b) => (
    b.parentId === parent.id
    && b.mergeAfterNodeId != null
    && (b.id === trackRootId || b.continuationOfId === trackRootId)
  ));
  const spanMap = new Map();
  for (const v of activeOnParent) {
    const sp = getMergedVariantSpan(norm, v);
    if (sp && sp.endIdx <= stopIdx) spanMap.set(sp.startIdx, { v, sp });
  }
  let skipUntil = -1;
  let detourEndState = null;
  for (let i = 0; i <= stopIdx; i++) {
    const entry = spanMap.get(i);
    if (entry && i > skipUntil) {
      let ds = cloneSimState(cur);
      for (const vn of entry.v.items) {
        const vit = getItem(itemById, vn.aid);
        if (!vit) continue;
        const comps = new Set((vit.components || []).map((c) => Number(c.id)));
        const consumed = ds.activeOwned.filter((x) => comps.has(Number(x.aid)));
        const cidSet = new Set(consumed.map((x) => x.nodeId));
        if (vn.sellNodeId != null && !cidSet.has(vn.sellNodeId)) cidSet.add(vn.sellNodeId);
        ds.activeOwned = ds.activeOwned.filter((x) => !cidSet.has(x.nodeId));
        ds.activeOwned.push({ nodeId: vn.id, aid: Number(vn.aid), item: vit, branchId: entry.v.id });
        ds.seenOnPath.add(Number(vn.aid));
        ds.netWorth = computeNetWorth(ds.activeOwned);
        ds.xSouls = Math.max(ds.xSouls, ds.netWorth);
        ds.catSpend = computeCatSpend(ds.activeOwned);
      }
      skipUntil = entry.sp.endIdx;
      detourEndState = ds;
    }
    if (i <= skipUntil) {
      if (i === skipUntil && detourEndState) {
        cur = detourEndState;
        detourEndState = null;
      }
      continue;
    }
    const rn = parent.items[i];
    const it = getItem(itemById, rn.aid);
    if (!it) continue;
    const comps = new Set((it.components || []).map((c) => Number(c.id)));
    const consumed = cur.activeOwned.filter((x) => comps.has(Number(x.aid)));
    const cidSet = new Set(consumed.map((x) => x.nodeId));
    if (rn.sellNodeId != null && !cidSet.has(rn.sellNodeId)) cidSet.add(rn.sellNodeId);
    cur.activeOwned = cur.activeOwned.filter((x) => !cidSet.has(x.nodeId));
    cur.activeOwned.push({ nodeId: rn.id, aid: Number(rn.aid), item: it, branchId: parent.id });
    cur.seenOnPath.add(Number(rn.aid));
    cur.netWorth = computeNetWorth(cur.activeOwned);
    cur.xSouls = Math.max(cur.xSouls, cur.netWorth);
    cur.catSpend = computeCatSpend(cur.activeOwned);
  }
  return cur;
}

export function simulatePlan(plan, itemById, activeVariants = null, sellPriorityByAid = null) {
  const norm = normalizePlan(plan);
  const activeSet = normalizeActiveVariants(norm, activeVariants);
  const nodeMap = new Map();
  const branchMap = new Map();
  const branchEntryStates = new Map();
  const branchEndStates = new Map();
  const afterNodeStates = new Map();
  const parentOnlyAfterNodeStates = new Map();
  const branchSims = [];
  const upgradeLinks = [];
  const sellLinks = [];
  const soldByNodeMap = new Map();
  const branchChoiceKeys = new Map();
  const branchParentMeta = new Map();

  const stepNode = (rawNode, state, brId, orderIdx, opts = {}) => {
    const item = getItem(itemById, rawNode.aid);
    if (!item) return null;
    const choiceKey = opts.choiceKey || '';
    const prevNetWorth = state.netWorth;
    const prevXSouls = state.xSouls;
    const prevCatSpend = { ...state.catSpend };
    const prevSlotCount = state.activeOwned.length;

    const directCompIds = new Set((item.components || []).map((c) => Number(c.id)));
    const consumedNodes = state.activeOwned.filter((x) => directCompIds.has(Number(x.aid)));
    const consumedIdSet = new Set(consumedNodes.map((x) => x.nodeId));
    let discount = 0;
    for (const cn of consumedNodes) discount += Number(cn.item.cost) || 0;
    const netUpgradeCost = Math.max(0, (Number(item.cost) || 0) - discount);

    const eligibleSellTargets = state.activeOwned
      .filter((x) => !consumedIdSet.has(x.nodeId))
      .map((x) => ({
        nodeId: x.nodeId,
        aid: x.aid,
        name: x.item.name,
        tier: Number(x.item.tier) || 1,
        cost: Number(x.item.cost) || 0,
        category: x.item.category,
        branchId: x.branchId,
      }));

    const mandatorySell = (prevSlotCount - consumedNodes.length + 1) > MAX_SLOTS;
    const binding = getSellBindingForNode(rawNode, choiceKey);
    // 处于合并变体之后时，若没有本变体的独立覆写，且父轴上只有「非手动」的默认自动汰换，而在本变体下未满 12 格，则不误套父轴自动汰换
    const skipParentAutoSell = !!(choiceKey && !binding.fromOverride && !binding.sellManual && !mandatorySell);
    let soldTarget = (!skipParentAutoSell && binding.sellNodeId != null)
      ? eligibleSellTargets.find((x) => x.nodeId === binding.sellNodeId) || null
      : null;
    let effectiveSellManual = soldTarget ? binding.sellManual : false;
    if (!soldTarget && mandatorySell && opts.allowEphemeralAutoSell && eligibleSellTargets.length > 0) {
      soldTarget = pickAutoSellTarget(eligibleSellTargets, sellPriorityByAid);
      effectiveSellManual = false;
    }

    const sellRefund = soldTarget ? soldTarget.cost * 0.5 : 0;
    const cashNeeded = Math.max(0, netUpgradeCost - sellRefund);
    const shopPeakSouls = prevNetWorth + cashNeeded;

    const removeIds = new Set(consumedIdSet);
    if (soldTarget) removeIds.add(soldTarget.nodeId);
    state.activeOwned = state.activeOwned.filter((x) => !removeIds.has(x.nodeId));
    state.activeOwned.push({
      nodeId: rawNode.id,
      aid: Number(rawNode.aid),
      item,
      branchId: brId,
    });
    state.seenOnPath.add(Number(rawNode.aid));

    const nextNetWorth = computeNetWorth(state.activeOwned);
    const nextCatSpend = computeCatSpend(state.activeOwned);
    const xSouls = Math.max(prevXSouls, nextNetWorth);
    const netWorthDip = nextNetWorth < prevXSouls ? prevXSouls - nextNetWorth : 0;

    state.netWorth = nextNetWorth;
    state.xSouls = xSouls;
    state.catSpend = nextCatSpend;

    const starEvents = [];
    for (const c of SHOP_CATEGORIES) {
      const was = prevCatSpend[c] >= SWEET_SPOT_SOULS;
      const now = nextCatSpend[c] >= SWEET_SPOT_SOULS;
      if (!was && now) starEvents.push({ cat: c, kind: 'gain' });
      else if (was && !now) starEvents.push({ cat: c, kind: 'loss' });
    }

    const replaceLabel = soldTarget
      ? `汰换「${soldTarget.name} ${TIER_ROMAN_SHORT[soldTarget.tier] || ''}」后还需 ${formatSouls(cashNeeded)} · 在 ${formatSouls(shopPeakSouls)} 进店`
      : null;

    if (!opts.skipLinks) {
      for (const cn of consumedNodes) {
        upgradeLinks.push({
          fromNodeId: cn.nodeId,
          toNodeId: rawNode.id,
          cat: item.category,
          branchId: brId,
        });
      }
      if (soldTarget) {
        sellLinks.push({
          soldNodeId: soldTarget.nodeId,
          buyerNodeId: rawNode.id,
          branchId: brId,
        });
        if (!soldByNodeMap.has(soldTarget.nodeId)) soldByNodeMap.set(soldTarget.nodeId, new Set());
        soldByNodeMap.get(soldTarget.nodeId).add(rawNode.id);
      }
    }

    return {
      nodeId: rawNode.id,
      aid: Number(rawNode.aid),
      item,
      branchId: brId,
      orderIndex: orderIdx,
      consumedNodes: consumedNodes.map((cn) => ({
        nodeId: cn.nodeId,
        aid: cn.aid,
        name: cn.item.name,
        tier: Number(cn.item.tier) || 1,
        cost: Number(cn.item.cost) || 0,
        category: cn.item.category,
        branchId: cn.branchId,
      })),
      discount,
      netUpgradeCost,
      eligibleSellTargets,
      soldNode: soldTarget,
      effectiveSellNodeId: soldTarget ? soldTarget.nodeId : null,
      effectiveSellManual,
      choiceKey,
      sellRefund,
      cashNeeded,
      shopPeakSouls,
      prevNetWorth,
      netWorth: nextNetWorth,
      xSouls,
      parentOnlyXSouls: opts.parentOnlyXSouls != null ? opts.parentOnlyXSouls : xSouls,
      netWorthDip,
      prevSlotCount,
      slotCount: state.activeOwned.length,
      mandatorySell,
      catSpend: { ...nextCatSpend },
      starEvents,
      replaceLabel,
      core: !!rawNode.core,
      inactiveOnActiveVariant: !!opts.inactiveOnActiveVariant,
      dimmedByVariant: !!opts.dimmedByVariant,
    };
  };

  const simulateBranchDirect = (br, entryState, opts = {}) => {
    const curState = cloneSimState(entryState);
    const parentOnlyState = opts.parentOnlyEntry ? cloneSimState(opts.parentOnlyEntry) : cloneSimState(entryState);
    branchEntryStates.set(br.id, cloneSimState(curState));

    const mergedChildren = norm.branches.filter((c) => c.parentId === br.id && c.mergeAfterNodeId != null);
    const activeVariantSpans = [];
    const inactiveVariantsByStart = new Map();
    for (const mc of mergedChildren) {
      const sp = getMergedVariantSpan(norm, mc);
      if (!sp) continue;
      if (activeSet.has(mc.id)) {
        activeVariantSpans.push({ br: mc, sp });
      } else {
        if (!inactiveVariantsByStart.has(sp.startIdx)) inactiveVariantsByStart.set(sp.startIdx, []);
        inactiveVariantsByStart.get(sp.startIdx).push({ br: mc, sp });
      }
    }
    activeVariantSpans.sort((a, b) => a.sp.startIdx - b.sp.startIdx);
    const activeByStart = new Map(activeVariantSpans.map((x) => [x.sp.startIdx, x]));

    const simNodes = [];
    const choiceKeyParts = (opts.baseChoiceKeyParts || []).slice();
    let activeDetour = null;
    let parentCutoff = false;
    let lastValidNodeId = br.forkAfterNodeId;

    const simulateMergedChild = (mc, vEntryState, baseChoiceParts) => {
      const vSimNodes = [];
      const vState = cloneSimState(vEntryState);
      branchEntryStates.set(mc.id, cloneSimState(vState));
      const vChoiceKey = baseChoiceParts.slice().sort((a, b) => a - b).join(',');
      for (let vi = 0; vi < mc.items.length; vi++) {
        const vn = mc.items[vi];
        const sn = stepNode(vn, vState, mc.id, vi, {
          choiceKey: vChoiceKey,
          allowEphemeralAutoSell: vChoiceKey !== '',
          inactiveOnActiveVariant: !activeSet.has(mc.id),
        });
        if (!sn) continue;
        nodeMap.set(vn.id, sn);
        vSimNodes.push(sn);
        afterNodeStates.set(vn.id, cloneSimState(vState));
      }
      const vSim = {
        id: mc.id,
        parentId: mc.parentId,
        forkAfterNodeId: mc.forkAfterNodeId,
        mergeAfterNodeId: mc.mergeAfterNodeId,
        continuationOfId: mc.continuationOfId,
        name: mc.name,
        forkSouls: vEntryState.xSouls,
        mergeSouls: vState.xSouls,
        nodes: vSimNodes,
        endNetWorth: vState.netWorth,
        endXSouls: vState.xSouls,
        endSlots: vState.activeOwned.length,
        endCatSpend: { ...vState.catSpend },
      };
      branchSims.push(vSim);
      branchMap.set(mc.id, vSim);
      branchEndStates.set(mc.id, cloneSimState(vState));
      branchChoiceKeys.set(mc.id, vChoiceKey);
      return { vSim, vEndState: vState };
    };

    for (let idx = 0; idx < br.items.length; idx++) {
      // 若有非激活的合并变体从此分叉，先模拟之
      const inactiveList = inactiveVariantsByStart.get(idx);
      if (inactiveList) {
        for (const item of inactiveList) {
          const mc = item.br;
          let vEntry;
          if (mc.continuationOfId != null) {
            vEntry = computePrefixStateForTrack(norm, itemById, br.id, mc.forkAfterNodeId, mc.continuationOfId);
          } else {
            vEntry = cloneSimState(parentCutoff ? parentOnlyState : curState);
          }
          simulateMergedChild(mc, vEntry, choiceKeyParts);
        }
      }

      // 若有激活的合并变体从此分叉，先模拟变体得到其 endState
      if (!activeDetour && activeByStart.has(idx)) {
        const entry = activeByStart.get(idx);
        const { vEndState } = simulateMergedChild(entry.br, curState, choiceKeyParts);
        activeDetour = {
          br: entry.br,
          endIdx: entry.sp.endIdx,
          endState: vEndState,
        };
      }

      const rawNode = br.items[idx];
      const prevParentOnly = cloneSimState(parentOnlyState);
      const poTemp = stepNode(rawNode, parentOnlyState, br.id, idx, { skipLinks: true });
      const parentOnlyXSouls = poTemp ? poTemp.xSouls : parentOnlyState.xSouls;
      parentOnlyAfterNodeStates.set(rawNode.id, cloneSimState(parentOnlyState));

      if (activeDetour) {
        // 原轴被当前激活变体替代的段落：在影子状态上模拟，保持原轴数据可渲染但变暗
        const shadowState = cloneSimState(prevParentOnly);
        const sn = stepNode(rawNode, shadowState, br.id, idx, {
          choiceKey: '',
          parentOnlyXSouls,
          inactiveOnActiveVariant: true,
          dimmedByVariant: true,
        });
        if (sn) {
          nodeMap.set(rawNode.id, sn);
          simNodes.push(sn);
          afterNodeStates.set(rawNode.id, cloneSimState(shadowState));
        }
        if (idx === activeDetour.endIdx) {
          curState.seenOnPath = activeDetour.endState.seenOnPath;
          curState.activeOwned = activeDetour.endState.activeOwned;
          curState.netWorth = activeDetour.endState.netWorth;
          curState.xSouls = activeDetour.endState.xSouls;
          curState.catSpend = activeDetour.endState.catSpend;
          choiceKeyParts.push(activeDetour.br.id);
          lastValidNodeId = rawNode.id;
          activeDetour = null;
        }
        continue;
      }

      const item = getItem(itemById, rawNode.aid);
      const compatible = !!item && !curState.seenOnPath.has(Number(rawNode.aid))
        && (item.components || []).every((c) => curState.seenOnPath.has(Number(c.id)));
      const curChoiceKey = choiceKeyParts.slice().sort((a, b) => a - b).join(',');

      if (!parentCutoff && compatible) {
        const sn = stepNode(rawNode, curState, br.id, idx, {
          choiceKey: curChoiceKey,
          parentOnlyXSouls,
          allowEphemeralAutoSell: curChoiceKey !== '',
        });
        if (sn) {
          nodeMap.set(rawNode.id, sn);
          simNodes.push(sn);
          afterNodeStates.set(rawNode.id, cloneSimState(curState));
          lastValidNodeId = rawNode.id;
        }
      } else {
        parentCutoff = true;
        const shadowState = cloneSimState(prevParentOnly);
        const sn = stepNode(rawNode, shadowState, br.id, idx, {
          choiceKey: '',
          parentOnlyXSouls,
          inactiveOnActiveVariant: true,
          dimmedByVariant: true,
        });
        if (sn) {
          nodeMap.set(rawNode.id, sn);
          simNodes.push(sn);
          afterNodeStates.set(rawNode.id, cloneSimState(shadowState));
        }
      }
    }

    const bSim = {
      id: br.id,
      parentId: br.parentId,
      forkAfterNodeId: br.forkAfterNodeId,
      mergeAfterNodeId: br.mergeAfterNodeId,
      continuationOfId: br.continuationOfId,
      name: br.name,
      forkSouls: entryState.xSouls,
      mergeSouls: null,
      nodes: simNodes,
      endNetWorth: curState.netWorth,
      endXSouls: curState.xSouls,
      endSlots: curState.activeOwned.length,
      endCatSpend: { ...curState.catSpend },
      parentCutoff,
      lastValidNodeId,
    };
    branchSims.push(bSim);
    branchMap.set(br.id, bSim);
    branchEndStates.set(br.id, cloneSimState(curState));
    branchChoiceKeys.set(br.id, choiceKeyParts.slice().sort((a, b) => a - b).join(','));
    branchParentMeta.set(br.id, { parentCutoff, lastValidNodeId });
  };

  for (const br of norm.branches) {
    // 已合并变体在其 parent 遍历时已一并模拟，跳过以免重复
    if (br.mergeAfterNodeId != null && branchMap.has(br.id)) continue;
    if (br.mergeAfterNodeId != null) continue;

    let entryState;
    let parentOnlyEntry = null;
    if (br.parentId == null) {
      entryState = emptySimState();
      parentOnlyEntry = emptySimState();
    } else if (br.continuationOfId != null) {
      const rootActive = activeSet.has(br.continuationOfId);
      const forkNode = br.forkAfterNodeId != null ? nodeMap.get(br.forkAfterNodeId) : null;
      const mergedAtFork = rootActive && br.forkAfterNodeId != null
        ? norm.branches.find((m) => m.parentId === br.parentId && m.mergeAfterNodeId === br.forkAfterNodeId && activeSet.has(m.id))
        : null;
      if (mergedAtFork && branchEndStates.has(mergedAtFork.id)) {
        entryState = cloneSimState(branchEndStates.get(mergedAtFork.id));
      } else if (rootActive && br.forkAfterNodeId != null && afterNodeStates.has(br.forkAfterNodeId) && !(forkNode && forkNode.inactiveOnActiveVariant)) {
        entryState = cloneSimState(afterNodeStates.get(br.forkAfterNodeId));
      } else {
        entryState = computePrefixStateForTrack(norm, itemById, br.parentId, br.forkAfterNodeId, br.continuationOfId);
      }
      parentOnlyEntry = cloneSimState(entryState);
    } else if (br.forkAfterNodeId != null && afterNodeStates.has(br.forkAfterNodeId)) {
      const forkNode = nodeMap.get(br.forkAfterNodeId);
      const mergedAtFork = norm.branches.find((m) => (
        m.parentId === br.parentId
        && m.mergeAfterNodeId === br.forkAfterNodeId
        && activeSet.has(m.id)
      ));
      if (mergedAtFork && branchEndStates.has(mergedAtFork.id)) {
        entryState = cloneSimState(branchEndStates.get(mergedAtFork.id));
      } else if (forkNode && forkNode.inactiveOnActiveVariant && parentOnlyAfterNodeStates.has(br.forkAfterNodeId)) {
        entryState = cloneSimState(parentOnlyAfterNodeStates.get(br.forkAfterNodeId));
      } else {
        entryState = cloneSimState(afterNodeStates.get(br.forkAfterNodeId));
      }
      parentOnlyEntry = parentOnlyAfterNodeStates.has(br.forkAfterNodeId)
        ? cloneSimState(parentOnlyAfterNodeStates.get(br.forkAfterNodeId))
        : cloneSimState(entryState);
    } else {
      entryState = cloneSimState(branchEntryStates.get(br.parentId) || emptySimState());
      parentOnlyEntry = cloneSimState(entryState);
    }

    simulateBranchDirect(br, entryState, { parentOnlyEntry });
  }

  // 保证 branchSims 严格遵循 norm.branches 的拓扑顺序（便于绘图与查找）
  const orderedSims = [];
  for (const br of norm.branches) {
    const s = branchMap.get(br.id);
    if (s) orderedSims.push(s);
  }

  return {
    plan: norm,
    activeVariants: activeSet,
    branches: orderedSims,
    branchMap,
    nodeMap,
    branchEntryStates,
    afterNodeStates,
    parentOnlyAfterNodeStates,
    branchEndStates,
    branchChoiceKeys,
    branchParentMeta,
    upgradeLinks,
    sellLinks,
    soldByNodeMap,
  };
}

export function resolveEffectiveActivePath(sim, activeBranchId, activeVariants = null) {
  const activeBranchIds = new Set();
  const activeNodeIds = new Set();
  const effectiveChain = [];
  if (!sim || !sim.plan) {
    return { activeBranchIds, activeNodeIds, effectiveChain, tailBranchId: 1, lastValidParentNodeId: null };
  }
  const norm = sim.plan;
  const activeSet = activeVariants != null
    ? normalizeActiveVariants(norm, activeVariants)
    : (sim.activeVariants || new Set());
  const byId = new Map(norm.branches.map((b) => [b.id, b]));
  let cur = byId.get(Number(activeBranchId)) || byId.get(1);
  if (!cur) return { activeBranchIds, activeNodeIds, effectiveChain, tailBranchId: 1, lastValidParentNodeId: null };

  // 如果 activeBranchId 本身是已合并变体，切换到其 parent 以展现完整的汇入后路径
  if (cur.mergeAfterNodeId != null && byId.has(cur.parentId)) {
    cur = byId.get(cur.parentId);
  }

  const tailBranchId = cur.id;
  const chainBranches = [];
  const seen = new Set();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chainBranches.push(cur);
    cur = cur.parentId != null ? byId.get(cur.parentId) : null;
  }
  chainBranches.reverse();

  let lastValidParentNodeId = null;
  for (let bi = 0; bi < chainBranches.length; bi++) {
    const br = chainBranches[bi];
    const nextBr = chainBranches[bi + 1] || null;
    const stopAfterId = nextBr ? nextBr.forkAfterNodeId : null;
    activeBranchIds.add(br.id);

    if (nextBr && stopAfterId == null) continue;

    const mergedChildren = norm.branches.filter((c) => c.parentId === br.id && c.mergeAfterNodeId != null && activeSet.has(c.id));
    const spanByStart = new Map();
    for (const mc of mergedChildren) {
      const sp = getMergedVariantSpan(norm, mc);
      if (sp) spanByStart.set(sp.startIdx, { mc, sp });
    }

    let skipUntil = -1;
    let stopHit = false;
    for (let i = 0; i < br.items.length; i++) {
      const it = br.items[i];
      if (i > skipUntil && spanByStart.has(i)) {
        const { mc, sp } = spanByStart.get(i);
        activeBranchIds.add(mc.id);
        const vSim = sim.branchMap.get(mc.id);
        if (vSim) {
          for (const sn of vSim.nodes) {
            activeNodeIds.add(sn.nodeId);
            effectiveChain.push(sn);
          }
        }
        skipUntil = sp.endIdx;
        if (stopAfterId != null && sp.endIdx >= br.items.findIndex((x) => x.id === stopAfterId)) {
          stopHit = true;
        }
      }
      if (i <= skipUntil) {
        if (stopAfterId != null && it.id === stopAfterId) break;
        continue;
      }
      const sn = sim.nodeMap.get(it.id);
      if (sn && !sn.inactiveOnActiveVariant) {
        activeNodeIds.add(sn.nodeId);
        effectiveChain.push(sn);
        if (bi === 0 || br.id === tailBranchId) lastValidParentNodeId = sn.nodeId;
      } else if (sn && sn.inactiveOnActiveVariant && !nextBr) {
        break;
      }
      if (stopAfterId != null && it.id === stopAfterId) {
        stopHit = true;
        break;
      }
    }
    void stopHit;
  }

  // 若 tailBranchId 是未合并续接分支，也把它所属轨道的根节点加入高亮集合
  const tailBr = byId.get(tailBranchId);
  if (tailBr && tailBr.continuationOfId != null) {
    activeBranchIds.add(tailBr.continuationOfId);
  }
  // 任意已在 activeBranchIds 中的合并变体，若它有同轨道后续段且也在 activeSet 中则同步高亮
  for (const id of [...activeBranchIds]) {
    const b = byId.get(id);
    if (b && b.continuationOfId != null && activeSet.has(b.id)) {
      activeBranchIds.add(b.continuationOfId);
    }
  }

  return { activeBranchIds, activeNodeIds, effectiveChain, tailBranchId, lastValidParentNodeId };
}

export function pickAutoSellTarget(eligibleSellTargets, sellPriorityByAid = null) {
  if (!eligibleSellTargets || !eligibleSellTargets.length) return null;
  const prioMap = sellPriorityByAid instanceof Map ? sellPriorityByAid : null;
  const scored = eligibleSellTargets.map((t, idx) => {
    const rawPrio = prioMap ? Number(prioMap.get(Number(t.aid))) : 0;
    const hasPrio = Number.isFinite(rawPrio) && rawPrio > 0;
    return {
      t,
      prioRank: hasPrio ? 0 : 1,
      prioVal: hasPrio ? rawPrio : 9999,
      tier: Number(t.tier) || 1,
      idx,
    };
  });
  scored.sort((a, b) => (
    a.prioRank - b.prioRank
    || a.prioVal - b.prioVal
    || a.tier - b.tier
    || a.idx - b.idx
  ));
  return scored[0].t;
}

export function reconcileAutoSells(plan, itemById, sellPriorityByAid = null, activeVariants = null) {
  let sim = simulatePlan(plan, itemById, activeVariants, sellPriorityByAid);
  for (const br of plan.branches) {
    for (const rawNode of br.items) {
      const sn = sim.nodeMap.get(rawNode.id);
      if (!sn) continue;
      // 当节点位于激活的合并变体之后时，simulatePlan 会按变体动态兜底自动汰换，不动默认 sellNodeId 或手动 sellOverrides
      if (sn.choiceKey) continue;
      if (rawNode.sellNodeId != null && !sn.soldNode) {
        rawNode.sellNodeId = null;
        rawNode.sellManual = false;
        sim = simulatePlan(plan, itemById, activeVariants, sellPriorityByAid);
      } else if (rawNode.sellNodeId != null && !rawNode.sellManual && !sn.mandatorySell) {
        rawNode.sellNodeId = null;
        sim = simulatePlan(plan, itemById, activeVariants, sellPriorityByAid);
      }
      const sn2 = sim.nodeMap.get(rawNode.id);
      if (sn2 && !sn2.choiceKey && sn2.mandatorySell && !rawNode.sellNodeId && sn2.eligibleSellTargets.length > 0) {
        const picked = pickAutoSellTarget(sn2.eligibleSellTargets, sellPriorityByAid);
        if (picked) {
          rawNode.sellNodeId = picked.nodeId;
          rawNode.sellManual = false;
          sim = simulatePlan(plan, itemById, activeVariants, sellPriorityByAid);
        }
      }
    }
  }
  return sim;
}

export function detachContinuationsOf(plan, trackRootId, itemById, sellPriorityByAid = null, activeVariants = null) {
  const rootId = Number(trackRootId);
  const detachedIds = [];
  const insertedPrereqAids = [];
  const conts = (plan.branches || []).filter((b) => b.continuationOfId === rootId);
  if (!conts.length) return { detachedIds, insertedPrereqAids };

  const simBase = simulatePlan(plan, itemById, null, sellPriorityByAid);
  for (const c of conts) {
    c.continuationOfId = null;
    detachedIds.push(c.id);

    // 计算脱离原变体轨道后，parent 在分叉点处的已有物品集合
    let baseSeen = new Set();
    if (c.forkAfterNodeId != null && simBase.parentOnlyAfterNodeStates.has(c.forkAfterNodeId)) {
      baseSeen = new Set(simBase.parentOnlyAfterNodeStates.get(c.forkAfterNodeId).seenOnPath);
    } else if (c.parentId != null && simBase.branchEntryStates.has(c.parentId)) {
      baseSeen = new Set(simBase.branchEntryStates.get(c.parentId).seenOnPath);
    }

    const rebuilt = [];
    for (const it of c.items) {
      const missing = [];
      collectMissingPrereqs(it.aid, baseSeen, itemById, missing);
      for (const mAid of missing) {
        rebuilt.push({ id: plan.nextNodeId++, aid: mAid, sellNodeId: null, sellManual: false });
        insertedPrereqAids.push(mAid);
      }
      baseSeen.add(Number(it.aid));
      rebuilt.push(it);
    }
    c.items = rebuilt;
  }

  // 清理已失效的 sellNodeId 指向（仅针对已不在该续接路径上的目标）
  const simAfter = simulatePlan(plan, itemById, activeVariants, sellPriorityByAid);
  for (const c of conts) {
    for (const it of c.items) {
      if (it.sellNodeId == null) continue;
      const sn = simAfter.nodeMap.get(it.id);
      if (sn && !sn.eligibleSellTargets.some((t) => t.nodeId === it.sellNodeId)) {
        it.sellNodeId = null;
        it.sellManual = false;
      }
    }
  }

  // 若被解绑的续接分支自身也是合并变体，则按方案 A 尝试重吸附，否则退回独立分支
  const parentIds = new Set(conts.map((c) => c.parentId).filter((pid) => pid != null));
  for (const pid of parentIds) {
    reconcileMergedVariantsAfterEdit(plan, pid, itemById, activeVariants, sellPriorityByAid);
  }
  return { detachedIds, insertedPrereqAids };
}

export function checkMergeEligibility(plan, branchId, itemById, activeVariants = null, asContinuationOfId = null) {
  const norm = normalizePlan(plan);
  const br = norm.branches.find((b) => b.id === Number(branchId));
  if (!br) return { ok: false, reason: 'unknown_branch', message: '目标分支不存在' };
  if (br.parentId == null) return { ok: false, reason: 'is_root', message: '主轴无法汇入自身' };
  if (br.mergeAfterNodeId != null) return { ok: false, reason: 'already_merged', message: '该分支已汇入原轴' };
  if (!br.items.length) return { ok: false, reason: 'empty', message: '空分支无法汇入原轴' };
  if (norm.branches.some((c) => c.parentId === br.id)) {
    return { ok: false, reason: 'has_children', message: '分支下存在子分支，无法汇入' };
  }

  const parent = norm.branches.find((b) => b.id === br.parentId);
  if (!parent || !parent.items.length) {
    return { ok: false, reason: 'no_parent_items', message: '原轴上没有可汇入的物品' };
  }

  const startIdx = br.forkAfterNodeId == null
    ? 0
    : (parent.items.findIndex((it) => it.id === br.forkAfterNodeId) + 1);
  if (startIdx >= parent.items.length) {
    return { ok: false, reason: 'longer_than_parent', message: '原轴在此分叉点后没有物品可汇入' };
  }

  const candPlan = clonePlan(norm);
  const candBr = candPlan.branches.find((b) => b.id === br.id);
  const trackId = asContinuationOfId != null ? Number(asContinuationOfId) : br.continuationOfId;
  if (trackId != null) {
    const pre = computePrefixStateForTrack(candPlan, itemById, br.parentId, br.forkAfterNodeId, trackId);
    const filtered = candBr.items.filter((it) => !pre.seenOnPath.has(Number(it.aid)));
    if (!filtered.length) {
      return { ok: false, reason: 'all_duplicates', message: '去重重复前置后该分支为空，无法汇入' };
    }
    candBr.items = filtered;
    candBr.continuationOfId = trackId;
  }

  const sim = simulatePlan(candPlan, itemById, activeVariants);
  const brSim = sim.branchMap.get(br.id);
  const parentSim = sim.branchMap.get(parent.id);
  if (!brSim || !parentSim || !brSim.nodes.length) {
    return { ok: false, reason: 'sim_failed', message: '无法计算分支总价' };
  }

  const brEndSouls = brSim.endXSouls;
  const parentNodes = parentSim.nodes;
  const parentEndSouls = parentNodes.length ? parentNodes[parentNodes.length - 1].parentOnlyXSouls : 0;
  if (brEndSouls > parentEndSouls) {
    return {
      ok: false,
      reason: 'longer_than_parent',
      message: `分支总价（${formatSouls(brEndSouls)}）超出原轴末尾（${formatSouls(parentEndSouls)}），无法汇入`,
    };
  }

  let matchNode = null;
  for (let i = startIdx; i < parentNodes.length; i++) {
    const pn = parentNodes[i];
    if (pn.parentOnlyXSouls === brEndSouls) {
      matchNode = pn;
      break;
    }
  }
  if (!matchNode) {
    return {
      ok: false,
      reason: 'no_matching_souls',
      message: `原轴上没有总价恰好为 ${formatSouls(brEndSouls)} 的物品节点`,
    };
  }

  if (trackId != null && hasTrackProgressOverlap(candPlan, trackId, br.id, matchNode.nodeId)) {
    return {
      ok: false,
      reason: 'track_overlap',
      message: '该经济进度下已存在此变体的同轨分支，无法重叠汇入',
    };
  }

  return {
    ok: true,
    mergeAfterNodeId: matchNode.nodeId,
    mergeSouls: brEndSouls,
    parentId: parent.id,
  };
}

export function planMergeBranch(plan, branchId, itemById, activeVariants = null, sellPriorityByAid = null) {
  const check = checkMergeEligibility(plan, branchId, itemById, activeVariants);
  if (!check.ok) return check;
  const br = (plan.branches || []).find((b) => b.id === Number(branchId));
  br.mergeAfterNodeId = check.mergeAfterNodeId;
  reconcileAutoSells(plan, itemById, sellPriorityByAid, activeVariants);
  return { ok: true, mergeAfterNodeId: check.mergeAfterNodeId, mergeSouls: check.mergeSouls };
}

export function reconcileMergedVariantsAfterEdit(plan, parentId, itemById, activeVariants = null, sellPriorityByAid = null) {
  const pid = Number(parentId);
  const resnappedIds = [];
  const unmergedIds = [];
  const detachedIds = [];
  const insertedPrereqAids = [];

  const parent = (plan.branches || []).find((b) => b.id === pid);
  if (!parent) return { resnappedIds, unmergedIds, detachedIds, insertedPrereqAids };

  const variants = (plan.branches || []).filter((b) => b.parentId === pid && b.mergeAfterNodeId != null);
  for (const v of variants) {
    const startIdx = v.forkAfterNodeId == null
      ? 0
      : (parent.items.findIndex((it) => it.id === v.forkAfterNodeId) + 1);
    if (!v.items.length || startIdx >= parent.items.length) {
      v.mergeAfterNodeId = null;
      unmergedIds.push(v.id);
      if (v.continuationOfId == null) {
        const d = detachContinuationsOf(plan, v.id, itemById, sellPriorityByAid, activeVariants);
        detachedIds.push(...d.detachedIds);
        insertedPrereqAids.push(...d.insertedPrereqAids);
      }
      continue;
    }

    const sim = simulatePlan(plan, itemById, activeVariants, sellPriorityByAid);
    const vSim = sim.branchMap.get(v.id);
    const pSim = sim.branchMap.get(pid);
    if (!vSim || !pSim) continue;

    const vEndSouls = vSim.endXSouls;
    const pNodes = pSim.nodes;
    const curEndIdx = parent.items.findIndex((it) => it.id === v.mergeAfterNodeId);
    if (curEndIdx >= startIdx && pNodes[curEndIdx] && pNodes[curEndIdx].parentOnlyXSouls === vEndSouls) {
      continue;
    }

    // 方案 A：若原轴上存在其他同总价节点则自动重吸附
    let newMatch = null;
    for (let i = startIdx; i < pNodes.length; i++) {
      if (pNodes[i].parentOnlyXSouls === vEndSouls) {
        newMatch = pNodes[i];
        break;
      }
    }
    if (newMatch) {
      v.mergeAfterNodeId = newMatch.nodeId;
      resnappedIds.push(v.id);
    } else {
      v.mergeAfterNodeId = null;
      unmergedIds.push(v.id);
      if (v.continuationOfId == null) {
        const d = detachContinuationsOf(plan, v.id, itemById, sellPriorityByAid, activeVariants);
        detachedIds.push(...d.detachedIds);
        insertedPrereqAids.push(...d.insertedPrereqAids);
      }
    }
  }
  return { resnappedIds, unmergedIds, detachedIds, insertedPrereqAids };
}

export function planUnmergeBranch(plan, branchId, itemById, activeVariants = null, sellPriorityByAid = null) {
  const br = (plan.branches || []).find((b) => b.id === Number(branchId));
  if (!br || br.parentId == null) return { ok: false, reason: 'unknown_branch' };
  if (br.mergeAfterNodeId == null) return { ok: false, reason: 'not_merged' };
  br.mergeAfterNodeId = null;
  let detached = { detachedIds: [], insertedPrereqAids: [] };
  if (br.continuationOfId == null) {
    detached = detachContinuationsOf(plan, br.id, itemById, sellPriorityByAid, activeVariants);
  }
  reconcileAutoSells(plan, itemById, sellPriorityByAid, activeVariants);
  return { ok: true, ...detached };
}

function hasTrackProgressOverlap(plan, trackRootId, branchId, candidateMergeAfterNodeId = null) {
  const br = (plan.branches || []).find((b) => b.id === Number(branchId));
  if (!br || br.parentId == null) return false;
  const parent = (plan.branches || []).find((b) => b.id === br.parentId);
  if (!parent) return false;
  const rootId = Number(trackRootId);
  const brStartIdx = br.forkAfterNodeId == null
    ? 0
    : (parent.items.findIndex((it) => it.id === br.forkAfterNodeId) + 1);
  const brEndIdx = candidateMergeAfterNodeId != null
    ? parent.items.findIndex((it) => it.id === Number(candidateMergeAfterNodeId))
    : Infinity;
  if (candidateMergeAfterNodeId != null && brEndIdx < 0) return false;

  for (const seg of plan.branches || []) {
    if (seg.id === br.id || seg.parentId !== br.parentId) continue;
    if (seg.id !== rootId && seg.continuationOfId !== rootId) continue;
    const segStartIdx = seg.forkAfterNodeId == null
      ? 0
      : (parent.items.findIndex((it) => it.id === seg.forkAfterNodeId) + 1);
    const segEndIdx = seg.mergeAfterNodeId != null
      ? parent.items.findIndex((it) => it.id === seg.mergeAfterNodeId)
      : Infinity;
    if (!(brEndIdx < segStartIdx || segEndIdx < brStartIdx)) {
      return true;
    }
  }
  return false;
}

export function findAttachableVariantTracks(plan, branchId) {
  const br = (plan.branches || []).find((b) => b.id === Number(branchId));
  if (!br || br.parentId == null || br.mergeAfterNodeId != null) return [];
  const parent = plan.branches.find((b) => b.id === br.parentId);
  if (!parent) return [];
  const brStartIdx = br.forkAfterNodeId == null
    ? 0
    : (parent.items.findIndex((it) => it.id === br.forkAfterNodeId) + 1);

  const trackMap = new Map();
  for (const cand of plan.branches) {
    if (cand.id === br.id || cand.parentId !== br.parentId || cand.mergeAfterNodeId == null) continue;
    const sp = getMergedVariantSpan(plan, cand);
    if (!sp || sp.endIdx >= brStartIdx) continue;
    const rootId = getTrackRootId(plan, cand.id);
    if (rootId === br.id || br.continuationOfId === rootId) continue;
    // 若该变体轨道已有其他段覆盖了当前分叉点（例如同分叉点已有 A'），禁止再挂载同轨分支
    let startCovered = false;
    for (const seg of plan.branches) {
      if (seg.id === br.id || seg.parentId !== br.parentId) continue;
      if (seg.id !== rootId && seg.continuationOfId !== rootId) continue;
      const segStartIdx = seg.forkAfterNodeId == null
        ? 0
        : (parent.items.findIndex((it) => it.id === seg.forkAfterNodeId) + 1);
      const segEndIdx = seg.mergeAfterNodeId != null
        ? parent.items.findIndex((it) => it.id === seg.mergeAfterNodeId)
        : Infinity;
      if (segStartIdx <= brStartIdx && brStartIdx <= segEndIdx) {
        startCovered = true;
        break;
      }
    }
    if (startCovered) continue;
    if (!trackMap.has(rootId)) {
      trackMap.set(rootId, {
        trackRootId: rootId,
        name: getBranchDisplayName(plan, rootId),
        branchIds: getTrackBranchIds(plan, rootId),
        canAttachUnmerged: !hasTrackProgressOverlap(plan, rootId, br.id, null),
      });
    }
  }
  return [...trackMap.values()];
}

export function planAttachAsContinuation(
  plan,
  branchId,
  trackRootId,
  itemById,
  { alsoMerge = false, activeVariants = null, sellPriorityByAid = null } = {},
) {
  const cand = clonePlan(plan);
  const br = cand.branches.find((b) => b.id === Number(branchId));
  const rootBr = cand.branches.find((b) => b.id === Number(trackRootId));
  if (!br || !rootBr || br.parentId == null || br.parentId !== rootBr.parentId) {
    return { ok: false, reason: 'invalid_target', message: '无法续接到该变体' };
  }
  if (rootBr.continuationOfId != null) {
    return { ok: false, reason: 'not_root_track', message: '只能续接到主变体轨道' };
  }
  if (br.mergeAfterNodeId != null) {
    return { ok: false, reason: 'already_merged', message: '已汇入的变体请先取消汇入' };
  }
  if (!br.items.length) {
    return { ok: false, reason: 'empty', message: '空分支无法作为续接' };
  }
  if (!alsoMerge && br.continuationOfId === rootBr.id) {
    return { ok: false, reason: 'already_continuation', message: '该分支已是此变体的续接' };
  }
  if (!alsoMerge && hasTrackProgressOverlap(cand, rootBr.id, br.id, null)) {
    return { ok: false, reason: 'track_overlap', message: '该经济进度下已存在此变体的续接分支，无法重复设为续接' };
  }

  const pre = computePrefixStateForTrack(cand, itemById, br.parentId, br.forkAfterNodeId, rootBr.id);
  const removedDupAids = [];
  const kept = [];
  for (const it of br.items) {
    if (pre.seenOnPath.has(Number(it.aid))) {
      removedDupAids.push(Number(it.aid));
    } else {
      kept.push(it);
    }
  }
  if (!kept.length) {
    return { ok: false, reason: 'all_duplicates', message: '移除重复前置后分支为空，无法续接' };
  }

  br.items = kept;
  br.continuationOfId = rootBr.id;
  br.name = rootBr.name || br.name || '';

  if (alsoMerge) {
    const chk = checkMergeEligibility(cand, br.id, itemById, activeVariants);
    if (!chk.ok) return chk;
    br.mergeAfterNodeId = chk.mergeAfterNodeId;
  }

  reconcileAutoSells(cand, itemById, sellPriorityByAid, activeVariants);
  plan.branches = cand.branches;
  plan.nextBranchId = cand.nextBranchId;
  plan.nextNodeId = cand.nextNodeId;
  return { ok: true, removedDupAids, merged: alsoMerge };
}

export function planSwapWithParent(plan, branchId, itemById, activeVariants = null, sellPriorityByAid = null) {
  const cand = clonePlan(plan);
  const br = cand.branches.find((b) => b.id === Number(branchId));
  if (!br || br.parentId == null) return { ok: false, reason: 'invalid_branch', message: '无法与原轴互换' };
  const parent = cand.branches.find((b) => b.id === br.parentId);
  if (!parent) return { ok: false, reason: 'missing_parent', message: '原轴不存在' };

  const origParentName = parent.name || '';
  const origBranchName = getBranchDisplayName(cand, br.id) === (br.id === 1 ? '主轴' : '分支')
    ? ''
    : (br.name || '');

  // 情况 1：普通未汇入分支（非续接）替换原轴后半段
  if (br.mergeAfterNodeId == null && br.continuationOfId == null) {
    const startIdx = br.forkAfterNodeId == null
      ? 0
      : (parent.items.findIndex((it) => it.id === br.forkAfterNodeId) + 1);
    const parentTail = parent.items.slice(startIdx);
    const oldParentTailIds = new Set(parentTail.map((it) => it.id));
    const oldBranchIds = new Set(br.items.map((it) => it.id));
    const branchItems = br.items;

    parent.items = parent.items.slice(0, startIdx).concat(branchItems);
    br.items = parentTail;
    parent.name = origBranchName;
    br.name = origParentName;

    // 随各自物品迁移挂载在其上的子分支
    for (const child of cand.branches) {
      if (child.id === br.id) continue;
      if (child.parentId === parent.id && child.forkAfterNodeId != null && oldParentTailIds.has(child.forkAfterNodeId)) {
        child.parentId = br.id;
      } else if (child.parentId === br.id && child.forkAfterNodeId != null && oldBranchIds.has(child.forkAfterNodeId)) {
        child.parentId = parent.id;
      }
    }

    reconcileMergedVariantsAfterEdit(cand, parent.id, itemById, activeVariants, sellPriorityByAid);
    reconcileAutoSells(cand, itemById, sellPriorityByAid, activeVariants);
    plan.branches = cand.branches;
    plan.nextBranchId = cand.nextBranchId;
    plan.nextNodeId = cand.nextNodeId;
    return { ok: true, mode: 'branch_swap' };
  }

  // 情况 2：已汇入变体（或同轨道多段变体）与原轴对应段落整体互换
  const rootId = getTrackRootId(cand, br.id);
  const trackBranches = cand.branches.filter((b) => (
    (b.id === rootId || b.continuationOfId === rootId) && b.parentId === parent.id
  ));
  const mergedSegs = trackBranches
    .filter((b) => b.mergeAfterNodeId != null)
    .map((b) => ({ b, sp: getMergedVariantSpan(cand, b) }))
    .filter((x) => !!x.sp)
    .sort((a, b) => a.sp.startIdx - b.sp.startIdx);
  const tailSeg = trackBranches.find((b) => b.mergeAfterNodeId == null) || null;

  const trackDisplayName = (cand.branches.find((b) => b.id === rootId)?.name) || '';

  // 从右向左执行互换，避免左侧下标偏移
  if (tailSeg) {
    const startIdx = tailSeg.forkAfterNodeId == null
      ? 0
      : (parent.items.findIndex((it) => it.id === tailSeg.forkAfterNodeId) + 1);
    const parentTail = parent.items.slice(startIdx);
    const oldParentTailIds = new Set(parentTail.map((it) => it.id));
    const oldSegIds = new Set(tailSeg.items.map((it) => it.id));
    const segItems = tailSeg.items;
    parent.items = parent.items.slice(0, startIdx).concat(segItems);
    tailSeg.items = parentTail;
    for (const child of cand.branches) {
      if (child.id === tailSeg.id) continue;
      if (child.parentId === parent.id && child.forkAfterNodeId != null && oldParentTailIds.has(child.forkAfterNodeId)) {
        child.parentId = tailSeg.id;
      } else if (child.parentId === tailSeg.id && child.forkAfterNodeId != null && oldSegIds.has(child.forkAfterNodeId)) {
        child.parentId = parent.id;
      }
    }
  }

  for (let i = mergedSegs.length - 1; i >= 0; i--) {
    const { b: seg, sp } = mergedSegs[i];
    const startIdx = sp.startIdx;
    const endIdx = sp.endIdx;
    const oldParentEndId = parent.items[endIdx] ? parent.items[endIdx].id : null;
    const parentSlice = parent.items.slice(startIdx, endIdx + 1);
    const segItems = seg.items;
    if (!segItems.length || !parentSlice.length) continue;

    const newSegEndId = segItems[segItems.length - 1].id;
    parent.items.splice(startIdx, endIdx - startIdx + 1, ...segItems);
    seg.items = parentSlice;
    seg.mergeAfterNodeId = newSegEndId;

    // 同步同组其他变体的 mergeAfterNodeId 与挂在此段之后的续接/子分支 forkAfterNodeId
    for (const other of cand.branches) {
      if (other.id === seg.id || other.parentId !== parent.id) continue;
      if (other.mergeAfterNodeId === oldParentEndId) {
        other.mergeAfterNodeId = newSegEndId;
      }
      if (other.forkAfterNodeId === oldParentEndId) {
        other.forkAfterNodeId = newSegEndId;
      }
    }
  }

  parent.name = trackDisplayName;
  for (const tb of trackBranches) {
    tb.name = origParentName;
  }

  reconcileMergedVariantsAfterEdit(cand, parent.id, itemById, activeVariants, sellPriorityByAid);
  reconcileAutoSells(cand, itemById, sellPriorityByAid, activeVariants);
  plan.branches = cand.branches;
  plan.nextBranchId = cand.nextBranchId;
  plan.nextNodeId = cand.nextNodeId;
  return { ok: true, mode: 'variant_swap' };
}

export function willRemoveNodeDetachContinuations(plan, branchId, nodeId, itemById, activeVariants = null) {
  const cand = clonePlan(plan);
  const br = cand.branches.find((b) => b.id === Number(branchId));
  if (!br || br.mergeAfterNodeId == null || br.continuationOfId != null) return false;
  const hasConts = cand.branches.some((c) => c.continuationOfId === br.id);
  if (!hasConts) return false;
  const res = planRemoveNode(cand, branchId, nodeId, itemById, null, activeVariants);
  if (!res.ok) return false;
  return Array.isArray(res.detachedIds) && res.detachedIds.length > 0;
}

function collectMissingPrereqs(aid, simSeen, itemById, out) {
  const item = getItem(itemById, aid);
  if (!item || !Array.isArray(item.components) || !item.components.length) return;
  const comps = item.components
    .map((c) => {
      const full = getItem(itemById, c.id);
      return {
        id: Number(c.id),
        cost: Number((full && full.cost) ?? c.cost ?? 0),
      };
    })
    .sort((a, b) => a.cost - b.cost || a.id - b.id);

  for (const c of comps) {
    // 禁止同路径重复买前置：只要当前路径买过（即便已被大件消耗），就不再插入
    if (simSeen.has(c.id)) continue;
    collectMissingPrereqs(c.id, simSeen, itemById, out);
    simSeen.add(c.id);
    out.push(c.id);
  }
}

export function planAddItem(plan, branchId, targetAid, itemById, sellPriorityByAid = null, activeVariants = null) {
  const aid = Number(targetAid);
  const item = getItem(itemById, aid);
  if (!item) return { ok: false, reason: 'unknown_item', message: '未找到装备信息' };

  const targetBr = (plan.branches || []).find((b) => b.id === Number(branchId));
  if (!targetBr) return { ok: false, reason: 'unknown_branch', message: '目标分支不存在' };

  const activeSet = normalizeActiveVariants(plan, activeVariants);
  const sim = simulatePlan(plan, itemById, activeSet, sellPriorityByAid);
  const endState = sim.branchEndStates.get(targetBr.id);
  if (endState && endState.seenOnPath.has(aid)) {
    return {
      ok: false,
      reason: 'duplicate_on_path',
      itemName: item.name,
      message: `「${item.name}」已在当前分支路线上`,
    };
  }

  const simSeen = new Set(endState ? endState.seenOnPath : []);
  const toInsert = [];
  collectMissingPrereqs(aid, simSeen, itemById, toInsert);
  if (!simSeen.has(aid)) {
    simSeen.add(aid);
    toInsert.push(aid);
  }

  // 检查是否需要为当前激活的合并变体自动新建同高度续接分支
  let actualBranch = targetBr;
  let createdContinuationBranch = null;
  const activeMergedChildren = (plan.branches || []).filter((c) => (
    c.parentId === targetBr.id && c.mergeAfterNodeId != null && activeSet.has(c.id)
  ));
  if (activeMergedChildren.length > 0 && targetBr.mergeAfterNodeId == null) {
    const allMergedChildren = (plan.branches || []).filter((c) => c.parentId === targetBr.id && c.mergeAfterNodeId != null);
    const parentOnlyEnd = targetBr.items.length
      ? sim.parentOnlyAfterNodeStates.get(targetBr.items[targetBr.items.length - 1].id)
      : sim.branchEntryStates.get(targetBr.id);

    const activeVariantItems = new Set();
    for (const amc of activeMergedChildren) {
      for (const it of amc.items) activeVariantItems.add(Number(it.aid));
    }

    let conflictWithParentOrSibling = false;
    const neededPrereqs = [];
    for (const insAid of toInsert) {
      const insItem = getItem(itemById, insAid);
      for (const c of (insItem && insItem.components) || []) {
        neededPrereqs.push(Number(c.id));
      }
    }
    const parentOnlySeen = parentOnlyEnd ? parentOnlyEnd.seenOnPath : new Set();
    for (const reqCid of neededPrereqs) {
      if (activeVariantItems.has(reqCid) && !parentOnlySeen.has(reqCid)) {
        conflictWithParentOrSibling = true;
        break;
      }
    }
    if (!conflictWithParentOrSibling) {
      for (const insAid of toInsert) {
        if (parentOnlySeen.has(insAid)) {
          conflictWithParentOrSibling = true;
          break;
        }
        for (const sib of allMergedChildren) {
          if (activeSet.has(sib.id)) continue;
          if (sib.items.some((x) => Number(x.aid) === insAid)) {
            conflictWithParentOrSibling = true;
            break;
          }
        }
        if (conflictWithParentOrSibling) break;
      }
    }

    if (conflictWithParentOrSibling) {
      const lastActiveVar = activeMergedChildren.slice().sort((a, b) => {
        const sa = getMergedVariantSpan(plan, a);
        const sb = getMergedVariantSpan(plan, b);
        return (sb ? sb.endIdx : -1) - (sa ? sa.endIdx : -1);
      })[0];
      const rootId = getTrackRootId(plan, lastActiveVar.id);
      const pMeta = sim.branchParentMeta && sim.branchParentMeta.get(targetBr.id);
      const forkAfterId = pMeta && pMeta.lastValidNodeId != null
        ? pMeta.lastValidNodeId
        : (targetBr.items.length ? targetBr.items[targetBr.items.length - 1].id : null);

      const existingCont = (plan.branches || []).find((b) => (
        b.parentId === targetBr.id
        && b.continuationOfId === rootId
        && b.mergeAfterNodeId == null
        && b.forkAfterNodeId === forkAfterId
      ));
      if (existingCont) {
        actualBranch = existingCont;
      } else {
        createdContinuationBranch = {
          id: plan.nextBranchId++,
          parentId: targetBr.id,
          forkAfterNodeId: forkAfterId,
          mergeAfterNodeId: null,
          continuationOfId: rootId,
          name: getBranchDisplayName(plan, rootId),
          items: [],
        };
        plan.branches.push(createdContinuationBranch);
        actualBranch = createdContinuationBranch;
      }
    }
  }

  const addedNodes = [];
  for (const insAid of toInsert) {
    const newNode = {
      id: plan.nextNodeId++,
      aid: insAid,
      sellNodeId: null,
      sellManual: false,
    };
    actualBranch.items.push(newNode);
    addedNodes.push(newNode);
    reconcileAutoSells(plan, itemById, sellPriorityByAid, activeSet);
  }

  if (actualBranch.mergeAfterNodeId != null && actualBranch.parentId != null) {
    reconcileMergedVariantsAfterEdit(plan, actualBranch.parentId, itemById, activeSet, sellPriorityByAid);
  } else if (actualBranch.parentId == null) {
    reconcileMergedVariantsAfterEdit(plan, actualBranch.id, itemById, activeSet, sellPriorityByAid);
  }

  return {
    ok: true,
    addedNodes,
    addedAids: addedNodes.map((n) => n.aid),
    targetBranchId: actualBranch.id,
    createdContinuationBranch,
  };
}

export function collectDescendantBranchIds(plan, rootBranchId) {
  const res = new Set([Number(rootBranchId)]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const br of plan.branches || []) {
      if (!res.has(br.id) && br.parentId != null && res.has(br.parentId)) {
        res.add(br.id);
        changed = true;
      }
    }
  }
  return res;
}

export function findOccupyingUpgradeForNode(plan, branchId, nodeId, itemById, activeVariants = null) {
  const nid = Number(nodeId);
  const br = (plan.branches || []).find((b) => b.id === Number(branchId));
  const checkSets = [];
  if (activeVariants != null) checkSets.push(activeVariants);
  if (br && br.mergeAfterNodeId != null) {
    // 检查激活该变体（及其轨道）时的所有下游占用（含原轴汇入点之后、续接分支）
    const rootId = getTrackRootId(plan, br.id);
    const trackIds = getTrackBranchIds(plan, rootId);
    checkSets.push(new Set(trackIds));
  } else {
    checkSets.push(new Set());
  }

  const relevantBranches = collectDescendantBranchIds(plan, branchId);
  if (br && br.mergeAfterNodeId != null && br.parentId != null) {
    for (const id of collectDescendantBranchIds(plan, br.parentId)) relevantBranches.add(id);
  }

  for (const av of checkSets) {
    const sim = simulatePlan(plan, itemById, av);
    for (const bSim of sim.branches) {
      if (!relevantBranches.has(bSim.id)) continue;
      for (const sn of bSim.nodes) {
        if (sn.consumedNodes.some((c) => c.nodeId === nid)) {
          return {
            blocked: true,
            byName: sn.item.name,
            byNodeId: sn.nodeId,
            branchId: bSim.id,
          };
        }
      }
    }
  }
  return { blocked: false };
}

export function planRemoveNode(plan, branchId, nodeId, itemById, sellPriorityByAid = null, activeVariants = null) {
  const br = (plan.branches || []).find((b) => b.id === Number(branchId));
  if (!br) return { ok: false, reason: 'unknown_branch' };
  const idx = br.items.findIndex((it) => it.id === Number(nodeId));
  if (idx < 0) return { ok: false, reason: 'not_found' };

  const occ = findOccupyingUpgradeForNode(plan, branchId, nodeId, itemById, activeVariants);
  if (occ.blocked) {
    return {
      ok: false,
      blocked: true,
      byName: occ.byName,
      message: `此物品已被「${occ.byName}」占用`,
    };
  }

  const prevNodeId = idx > 0 ? br.items[idx - 1].id : null;
  for (const child of plan.branches) {
    if (child.parentId === br.id && child.forkAfterNodeId === Number(nodeId)) {
      child.forkAfterNodeId = prevNodeId;
    }
    if (child.parentId === br.id && child.mergeAfterNodeId === Number(nodeId)) {
      child.mergeAfterNodeId = prevNodeId;
    }
  }
  for (const b of plan.branches) {
    for (const it of b.items) {
      if (it.sellNodeId === Number(nodeId)) {
        it.sellNodeId = null;
        it.sellManual = false;
      }
      if (it.sellOverrides) {
        for (const [k, v] of Object.entries(it.sellOverrides)) {
          if (v && Number(v.sellNodeId) === Number(nodeId)) delete it.sellOverrides[k];
        }
        if (!Object.keys(it.sellOverrides).length) delete it.sellOverrides;
      }
    }
  }

  const [removed] = br.items.splice(idx, 1);
  let reconcileInfo = { resnappedIds: [], unmergedIds: [], detachedIds: [], insertedPrereqAids: [] };
  if (br.mergeAfterNodeId != null && br.parentId != null) {
    reconcileInfo = reconcileMergedVariantsAfterEdit(plan, br.parentId, itemById, activeVariants, sellPriorityByAid);
  } else {
    reconcileInfo = reconcileMergedVariantsAfterEdit(plan, br.id, itemById, activeVariants, sellPriorityByAid);
  }
  reconcileAutoSells(plan, itemById, sellPriorityByAid, activeVariants);
  return { ok: true, removed, ...reconcileInfo };
}

export function planReplaceNodes(
  plan,
  branchId,
  nodeIds,
  targetAidOrAids,
  itemById,
  activeVariants = null,
  sellPriorityByAid = null,
) {
  const rawTargets = Array.isArray(targetAidOrAids) ? targetAidOrAids : [targetAidOrAids];
  const uniqueTargetAids = [];
  const targetAidSet = new Set();
  for (const raw of rawTargets) {
    const tAid = Number(raw);
    if (!Number.isFinite(tAid) || tAid <= 0 || targetAidSet.has(tAid)) continue;
    if (!getItem(itemById, tAid)) {
      return { ok: false, reason: 'unknown_item', message: '未找到装备信息' };
    }
    targetAidSet.add(tAid);
    uniqueTargetAids.push(tAid);
  }
  if (!uniqueTargetAids.length) {
    return { ok: false, reason: 'empty_targets', message: '未选择用于替换的新装备' };
  }

  const uniqueIds = [...new Set((nodeIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!uniqueIds.length) return { ok: false, reason: 'empty_selection', message: '未选中要替换的物品' };
  const removeSet = new Set(uniqueIds);

  const baseCand = clonePlan(plan);
  const baseBr = baseCand.branches.find((b) => b.id === Number(branchId));
  if (!baseBr) return { ok: false, reason: 'unknown_branch', message: '目标分支不存在' };

  const selIndices = [];
  for (let i = 0; i < baseBr.items.length; i++) {
    if (removeSet.has(baseBr.items[i].id)) selIndices.push(i);
  }
  if (selIndices.length !== uniqueIds.length) {
    return { ok: false, reason: 'mixed_branches', message: '只能替换同一段分支内的物品' };
  }

  // 保留当前变体及其轨道，同时保留同轴其他不重叠激活变体，避免 sellOverrides 丢失
  const checkAv = (baseBr.mergeAfterNodeId != null || baseBr.continuationOfId != null)
    ? activateVariantChoice(baseCand, activeVariants, baseBr.id).activeVariants
    : normalizeActiveVariants(baseCand, activeVariants);

  // 检查被移除的物品是否被非选中下游节点作为前置占用
  const simBefore = simulatePlan(baseCand, itemById, checkAv, sellPriorityByAid);
  for (const bSim of simBefore.branches) {
    for (const sn of bSim.nodes) {
      if (removeSet.has(sn.nodeId)) continue;
      const usedRemoved = sn.consumedNodes.find((c) => removeSet.has(c.nodeId) && !targetAidSet.has(Number(c.aid)));
      if (usedRemoved) {
        return {
          ok: false,
          blocked: true,
          message: `「${usedRemoved.name}」已被「${sn.item.name}」占用，无法替换`,
        };
      }
    }
  }

  // 提取被替换节点的有效出向汰换包与入向汰换引用
  const removedNodes = selIndices.map((idx) => baseBr.items[idx]);
  const sellPackets = [];
  for (let pos = 0; pos < removedNodes.length; pos++) {
    const rn = removedNodes[pos];
    const directSell = (rn.sellNodeId != null && !removeSet.has(rn.sellNodeId))
      ? { sellNodeId: Number(rn.sellNodeId), sellManual: !!rn.sellManual }
      : null;
    let overrides = null;
    if (rn.sellOverrides && typeof rn.sellOverrides === 'object') {
      const ovEntries = {};
      for (const [k, v] of Object.entries(rn.sellOverrides)) {
        if (!v || v.sellNodeId == null || removeSet.has(Number(v.sellNodeId))) continue;
        ovEntries[k] = { sellNodeId: Number(v.sellNodeId), sellManual: !!v.sellManual };
      }
      if (Object.keys(ovEntries).length) overrides = ovEntries;
    }
    if (directSell || overrides) {
      sellPackets.push({ origPosInSel: pos, directSell, overrides });
    }
  }

  let hasIncomingSellRefs = false;
  for (const b of baseCand.branches) {
    for (const it of b.items) {
      if (removeSet.has(it.id)) continue;
      if (it.sellNodeId != null && removeSet.has(it.sellNodeId)) {
        hasIncomingSellRefs = true;
      }
      if (it.sellOverrides && typeof it.sellOverrides === 'object') {
        for (const v of Object.values(it.sellOverrides)) {
          if (v && v.sellNodeId != null && removeSet.has(Number(v.sellNodeId))) {
            hasIncomingSellRefs = true;
          }
        }
      }
    }
  }

  const leftmostIdx = selIndices[0];
  const prevNodeId = leftmostIdx > 0 ? baseBr.items[leftmostIdx - 1].id : null;
  const keptBase = baseBr.items.filter((it) => !removeSet.has(it.id));
  baseBr.items = keptBase;

  // 计算插入位置之前/之后的既有装备，逐项拦截重复并按序生成补前置序列
  const simMid = simulatePlan(baseCand, itemById, checkAv, sellPriorityByAid);
  let seenBefore = new Set();
  if (leftmostIdx > 0 && baseBr.items[leftmostIdx - 1] && simMid.afterNodeStates.has(baseBr.items[leftmostIdx - 1].id)) {
    seenBefore = new Set(simMid.afterNodeStates.get(baseBr.items[leftmostIdx - 1].id).seenOnPath);
  } else if (simMid.branchEntryStates.has(baseBr.id)) {
    seenBefore = new Set(simMid.branchEntryStates.get(baseBr.id).seenOnPath);
  }
  const seenAfter = new Set(seenBefore);
  for (let i = leftmostIdx; i < baseBr.items.length; i++) seenAfter.add(Number(baseBr.items[i].aid));
  for (const tAid of uniqueTargetAids) {
    if (seenBefore.has(tAid) || seenAfter.has(tAid)) {
      const dupItem = getItem(itemById, tAid);
      return { ok: false, reason: 'duplicate_on_path', message: `「${dupItem.name}」已在当前分支路线上` };
    }
  }

  const batchSeen = new Set(seenBefore);
  const toInsert = [];
  const targetInsertedIndices = [];
  for (const tAid of uniqueTargetAids) {
    if (batchSeen.has(tAid)) {
      const existingIdx = toInsert.indexOf(tAid);
      if (existingIdx >= 0) targetInsertedIndices.push(existingIdx);
      continue;
    }
    collectMissingPrereqs(tAid, batchSeen, itemById, toInsert);
    batchSeen.add(tAid);
    targetInsertedIndices.push(toInsert.length);
    toInsert.push(tAid);
  }

  // 计算从 hostIdx 起（含自身及后续新增节点）会消费的组件 aid，避免继承的汰换误卖本批前置
  const futureCompAidsByIdx = toInsert.map((_, startIdx) => {
    const compSet = new Set();
    for (let j = startIdx; j < toInsert.length; j++) {
      const it = getItem(itemById, toInsert[j]);
      for (const c of (it && it.components) || []) {
        compSet.add(Number(c.id));
      }
    }
    return compSet;
  });

  const buildCandidateOrder = (pkt, strategy, insertedLen, insertedNodes, cand) => {
    const order = [];
    const pushUnique = (idx) => {
      if (idx >= 0 && idx < insertedLen && !order.includes(idx)) order.push(idx);
    };
    if (strategy === 'earliest') {
      for (let i = 0; i < insertedLen; i++) pushUnique(i);
      return order;
    }
    // 'positional'
    if (removedNodes.length === insertedLen) {
      pushUnique(pkt.origPosInSel);
    } else if (removedNodes.length === 1 && targetInsertedIndices.length === 1 && insertedLen > 1) {
      // 单换单但自动补了前置：检查首节点是否强制汰换，或所卖物品价值超过净升级差价，若是优先挂到首节点避免 xSouls 虚高或双重汰换
      let preferFirst = false;
      const simCheck = simulatePlan(cand, itemById, checkAv, sellPriorityByAid);
      const firstSn = simCheck.nodeMap.get(insertedNodes[0].id);
      if (firstSn && firstSn.mandatorySell) {
        preferFirst = true;
      } else if (pkt.directSell) {
        const soldSn = simCheck.nodeMap.get(pkt.directSell.sellNodeId);
        const soldCost = Number(soldSn && soldSn.item && soldSn.item.cost) || 0;
        const targetItem = getItem(itemById, toInsert[insertedLen - 1]);
        const prereqItem = getItem(itemById, toInsert[0]);
        const targetNet = (Number(targetItem && targetItem.cost) || 0) - (Number(prereqItem && prereqItem.cost) || 0);
        if (soldCost > Math.max(0, targetNet)) preferFirst = true;
      }
      pushUnique(preferFirst ? 0 : insertedLen - 1);
    } else if (removedNodes.length === 1 && insertedLen > 1) {
      pushUnique(0);
    } else {
      const mapped = Math.min(insertedLen - 1, Math.floor((pkt.origPosInSel * insertedLen) / removedNodes.length));
      pushUnique(mapped);
    }
    for (let i = 0; i < insertedLen; i++) pushUnique(i);
    return order;
  };

  const tryApplyReplacement = (sellStrategy) => {
    const cand = clonePlan(plan);
    const br = cand.branches.find((b) => b.id === Number(branchId));
    for (const child of cand.branches) {
      if (child.parentId === br.id && child.forkAfterNodeId != null && removeSet.has(child.forkAfterNodeId)) {
        child.forkAfterNodeId = prevNodeId;
      }
    }

    br.items = br.items.filter((it) => !removeSet.has(it.id));
    const insertedNodes = toInsert.map((insAid) => ({
      id: cand.nextNodeId++,
      aid: insAid,
      sellNodeId: null,
      sellManual: false,
    }));
    br.items.splice(leftmostIdx, 0, ...insertedNodes);

    // 若替换影响了原轴合并区间的结束节点，先把 mergeAfterNodeId 保持在区间内末尾节点上
    if (br.mergeAfterNodeId == null) {
      for (const child of cand.branches) {
        if (child.parentId === br.id && child.mergeAfterNodeId != null && removeSet.has(child.mergeAfterNodeId)) {
          const lastIns = insertedNodes[insertedNodes.length - 1];
          child.mergeAfterNodeId = lastIns ? lastIns.id : prevNodeId;
        }
      }
    }

    // 处理入向汰换引用：1 对 1（目标数 === 被移除数）且非 'none' 时重定向到新节点，否则清理悬空指向
    const incomingMap = new Map();
    if (sellStrategy !== 'none' && removedNodes.length === targetInsertedIndices.length) {
      for (let i = 0; i < removedNodes.length; i++) {
        incomingMap.set(removedNodes[i].id, insertedNodes[targetInsertedIndices[i]].id);
      }
    }
    for (const b of cand.branches) {
      for (const it of b.items) {
        if (it.sellNodeId != null && removeSet.has(it.sellNodeId)) {
          if (incomingMap.has(it.sellNodeId)) {
            it.sellNodeId = incomingMap.get(it.sellNodeId);
          } else {
            it.sellNodeId = null;
            it.sellManual = false;
          }
        }
        if (it.sellOverrides && typeof it.sellOverrides === 'object') {
          for (const [k, v] of Object.entries(it.sellOverrides)) {
            if (!v || v.sellNodeId == null || !removeSet.has(Number(v.sellNodeId))) continue;
            if (incomingMap.has(Number(v.sellNodeId))) {
              it.sellOverrides[k] = {
                sellNodeId: incomingMap.get(Number(v.sellNodeId)),
                sellManual: !!v.sellManual,
              };
            } else {
              delete it.sellOverrides[k];
            }
          }
          if (!Object.keys(it.sellOverrides).length) delete it.sellOverrides;
        }
      }
    }

    // 继承出向汰换关系
    let inheritedSellCount = 0;
    if (sellStrategy !== 'none' && sellPackets.length > 0) {
      const usedHostIndices = new Set();
      const simInserted = simulatePlan(cand, itemById, checkAv, sellPriorityByAid);
      const sellTargetAidCache = new Map();
      const getAidOfNode = (nid) => {
        if (sellTargetAidCache.has(nid)) return sellTargetAidCache.get(nid);
        const sn = simInserted.nodeMap.get(nid);
        const foundAid = sn ? Number(sn.aid) : null;
        sellTargetAidCache.set(nid, foundAid);
        return foundAid;
      };

      for (const pkt of sellPackets) {
        const order = buildCandidateOrder(pkt, sellStrategy, insertedNodes.length, insertedNodes, cand);
        const checkDirect = (hostIdx) => {
          if (!pkt.directSell) return true;
          const host = insertedNodes[hostIdx];
          const hostSn = simInserted.nodeMap.get(host.id);
          if (!hostSn) return false;
          const targetId = pkt.directSell.sellNodeId;
          const targetAid = getAidOfNode(targetId);
          if (targetAid != null && futureCompAidsByIdx[hostIdx].has(targetAid)) return false;
          return hostSn.eligibleSellTargets.some((t) => t.nodeId === targetId);
        };
        const checkOverrides = (hostIdx) => {
          if (!pkt.overrides) return {};
          const host = insertedNodes[hostIdx];
          const valid = {};
          for (const [ovKey, ovVal] of Object.entries(pkt.overrides)) {
            const ovSellId = Number(ovVal.sellNodeId);
            const ovAid = getAidOfNode(ovSellId);
            if (ovAid != null && futureCompAidsByIdx[hostIdx].has(ovAid)) continue;
            const ovIds = ovKey.split(',').map(Number).filter((bid) => Number.isInteger(bid) && bid > 0);
            const simOv = simulatePlan(cand, itemById, new Set(ovIds), sellPriorityByAid);
            const hostSnOv = simOv.nodeMap.get(host.id);
            if (hostSnOv && hostSnOv.eligibleSellTargets.some((t) => t.nodeId === ovSellId)) {
              valid[ovKey] = { sellNodeId: ovSellId, sellManual: !!ovVal.sellManual };
            }
          }
          return valid;
        };

        for (const hostIdx of order) {
          if (usedHostIndices.has(hostIdx)) continue;
          const directOk = pkt.directSell ? checkDirect(hostIdx) : false;
          const validOverrides = pkt.overrides ? checkOverrides(hostIdx) : {};
          const hasOv = Object.keys(validOverrides).length > 0;
          if (!directOk && !hasOv) continue;
          const host = insertedNodes[hostIdx];
          if (directOk) {
            host.sellNodeId = pkt.directSell.sellNodeId;
            host.sellManual = !!pkt.directSell.sellManual;
            inheritedSellCount++;
          }
          if (hasOv) {
            host.sellOverrides = validOverrides;
            inheritedSellCount++;
          }
          usedHostIndices.add(hostIdx);
          break;
        }
      }
    }

    const invCheck = validatePlanInvariants(cand, itemById);
    if (!invCheck.ok) return invCheck;

    // 必须先结算继承汰换与 12 格强制自动汰换，再判断变体总价是否对齐原轴！
    reconcileAutoSells(cand, itemById, sellPriorityByAid, checkAv);

    let resnapped = false;
    const wasMerged = br.mergeAfterNodeId != null;
    const affectedParentId = wasMerged ? br.parentId : br.id;
    const hadVariantsBefore = (plan.branches || []).some((b) => b.parentId === affectedParentId && b.mergeAfterNodeId != null);
    if (wasMerged || hadVariantsBefore) {
      const rec = reconcileMergedVariantsAfterEdit(cand, affectedParentId, itemById, checkAv, sellPriorityByAid);
      if (wasMerged && rec.unmergedIds.includes(br.id)) {
        return {
          ok: false,
          reason: 'breaks_variant',
          message: '替换后变体总价无法与原轴上的任何节点对齐，已取消替换（可先取消汇入）',
        };
      }
      if (!wasMerged && rec.unmergedIds.length > 0) {
        const touchedVariant = (plan.branches || []).some((v) => {
          if (!rec.unmergedIds.includes(v.id)) return false;
          const sp = getMergedVariantSpan(plan, v);
          return sp && selIndices.some((si) => si >= sp.startIdx && si <= sp.endIdx);
        });
        if (touchedVariant) {
          return {
            ok: false,
            reason: 'breaks_variant',
            message: '替换后无法维持原轴变体的总价对齐条件，已取消替换',
          };
        }
      }
      resnapped = rec.resnappedIds.length > 0;
    }

    reconcileAutoSells(cand, itemById, sellPriorityByAid, activeVariants);
    return {
      ok: true,
      cand,
      insertedNodes,
      addedAids: insertedNodes.map((n) => n.aid),
      resnapped,
      inheritedSellCount,
    };
  };

  let result = tryApplyReplacement('positional');
  if (!result.ok && result.reason === 'breaks_variant' && sellPackets.length > 0 && toInsert.length > 1) {
    result = tryApplyReplacement('earliest');
  }
  if (!result.ok && result.reason === 'breaks_variant' && (sellPackets.length > 0 || hasIncomingSellRefs)) {
    result = tryApplyReplacement('none');
  }
  if (!result.ok) return result;

  plan.branches = result.cand.branches;
  plan.nextBranchId = result.cand.nextBranchId;
  plan.nextNodeId = result.cand.nextNodeId;
  return {
    ok: true,
    insertedNodes: result.insertedNodes,
    addedAids: result.addedAids,
    resnapped: result.resnapped,
    inheritedSellCount: result.inheritedSellCount,
  };
}

export function planRemoveNodes(
  plan,
  branchId,
  nodeIds,
  itemById,
  sellPriorityByAid = null,
  activeVariants = null,
) {
  const uniqueIds = [...new Set((nodeIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!uniqueIds.length) return { ok: false, reason: 'empty_selection', message: '未选中要删除的物品' };
  const removeSet = new Set(uniqueIds);

  const cand = clonePlan(plan);
  const br = cand.branches.find((b) => b.id === Number(branchId));
  if (!br) return { ok: false, reason: 'unknown_branch', message: '目标分支不存在' };

  const selIndices = [];
  for (let i = 0; i < br.items.length; i++) {
    if (removeSet.has(br.items[i].id)) selIndices.push(i);
  }
  if (selIndices.length !== uniqueIds.length) {
    return { ok: false, reason: 'mixed_branches', message: '只能批量删除同一段分支内的物品' };
  }

  // 原子占用校验：仅拦阻被「未选中」的下游节点作为前置占用的情况（前置与高阶同时选中允许一起删除）
  const checkSets = [];
  if (activeVariants != null) checkSets.push(activeVariants);
  if (br.mergeAfterNodeId != null) {
    checkSets.push(new Set(getTrackBranchIds(cand, getTrackRootId(cand, br.id))));
  } else {
    checkSets.push(new Set());
  }
  const relevantBranches = collectDescendantBranchIds(cand, branchId);
  if (br.mergeAfterNodeId != null && br.parentId != null) {
    for (const id of collectDescendantBranchIds(cand, br.parentId)) relevantBranches.add(id);
  }
  for (const av of checkSets) {
    const sim = simulatePlan(cand, itemById, av, sellPriorityByAid);
    for (const bSim of sim.branches) {
      if (!relevantBranches.has(bSim.id)) continue;
      for (const sn of bSim.nodes) {
        if (removeSet.has(sn.nodeId)) continue;
        const usedRemoved = sn.consumedNodes.find((c) => removeSet.has(c.nodeId));
        if (usedRemoved) {
          return {
            ok: false,
            blocked: true,
            byName: sn.item.name,
            message: `此物品已被「${sn.item.name}」占用`,
          };
        }
      }
    }
  }

  // 从右向左删除，重锚子分支 forkAfterNodeId / mergeAfterNodeId 并清理汰换指向
  for (let k = selIndices.length - 1; k >= 0; k--) {
    const idx = selIndices[k];
    const nid = br.items[idx].id;
    const prevNodeId = idx > 0 ? br.items[idx - 1].id : null;
    for (const child of cand.branches) {
      if (child.parentId === br.id && child.forkAfterNodeId === nid) {
        child.forkAfterNodeId = prevNodeId;
      }
      if (child.parentId === br.id && child.mergeAfterNodeId === nid) {
        child.mergeAfterNodeId = prevNodeId;
      }
    }
    for (const b of cand.branches) {
      for (const it of b.items) {
        if (it.sellNodeId === nid) {
          it.sellNodeId = null;
          it.sellManual = false;
        }
        if (it.sellOverrides) {
          for (const [ovKey, ovVal] of Object.entries(it.sellOverrides)) {
            if (ovVal && Number(ovVal.sellNodeId) === nid) delete it.sellOverrides[ovKey];
          }
          if (!Object.keys(it.sellOverrides).length) delete it.sellOverrides;
        }
      }
    }
    br.items.splice(idx, 1);
  }

  const affectedParentId = (br.mergeAfterNodeId != null && br.parentId != null) ? br.parentId : br.id;
  const reconcileInfo = reconcileMergedVariantsAfterEdit(cand, affectedParentId, itemById, activeVariants, sellPriorityByAid);
  reconcileAutoSells(cand, itemById, sellPriorityByAid, activeVariants);

  plan.branches = cand.branches;
  plan.nextBranchId = cand.nextBranchId;
  plan.nextNodeId = cand.nextNodeId;
  return {
    ok: true,
    removedCount: selIndices.length,
    ...reconcileInfo,
  };
}

export function planRemoveAidEverywhere(plan, targetAid, itemById, sellPriorityByAid = null) {
  const aid = Number(targetAid);
  const targets = [];
  for (const br of plan.branches || []) {
    for (let i = br.items.length - 1; i >= 0; i--) {
      if (br.items[i].aid === aid) {
        const occ = findOccupyingUpgradeForNode(plan, br.id, br.items[i].id, itemById);
        if (occ.blocked) {
          return {
            ok: false,
            blocked: true,
            byName: occ.byName,
            message: `此物品已被「${occ.byName}」占用`,
          };
        }
        targets.push({ branchId: br.id, nodeId: br.items[i].id });
      }
    }
  }

  if (!targets.length) return { ok: true, removedCount: 0 };

  // 先删深层子分支再删父分支，确保重锚过程稳健
  for (let i = targets.length - 1; i >= 0; i--) {
    const t = targets[i];
    planRemoveNode(plan, t.branchId, t.nodeId, itemById, sellPriorityByAid);
  }
  return { ok: true, removedCount: targets.length };
}

export function planForkBranch(plan, parentBranchId, forkAfterNodeId = null, name = '') {
  const pId = Number(parentBranchId);
  const parent = (plan.branches || []).find((b) => b.id === pId);
  if (!parent) return { ok: false, reason: 'unknown_parent' };
  const afterId = forkAfterNodeId == null ? null : Number(forkAfterNodeId);
  if (afterId != null && !parent.items.some((it) => it.id === afterId)) {
    return { ok: false, reason: 'unknown_anchor' };
  }
  const newBranch = {
    id: plan.nextBranchId++,
    parentId: pId,
    forkAfterNodeId: afterId,
    mergeAfterNodeId: null,
    continuationOfId: null,
    name: typeof name === 'string' ? name : '',
    items: [],
  };
  plan.branches.push(newBranch);
  return { ok: true, branch: newBranch };
}

export function planRenameBranch(plan, branchId, name) {
  const br = (plan.branches || []).find((b) => b.id === Number(branchId));
  if (!br) return false;
  const trimmed = String(name == null ? '' : name).trim().slice(0, 32);
  const trackIds = new Set(getTrackBranchIds(plan, br.id));
  for (const b of plan.branches) {
    if (trackIds.has(b.id)) b.name = trimmed;
  }
  return true;
}

export function planDeleteBranch(plan, branchId, itemById = null, sellPriorityByAid = null, activeVariants = null) {
  const id = Number(branchId);
  if (id === 1) return false;
  const br = plan.branches.find((b) => b.id === id);
  if (!br) return false;
  // 若该分支是某组变体的根轨道，则将其后方的续接分支解绑为独立分支并自动补齐前置，绝不连带误删
  if (br.continuationOfId == null && itemById) {
    detachContinuationsOf(plan, br.id, itemById, sellPriorityByAid, activeVariants);
  }
  const toDelete = collectDescendantBranchIds(plan, id);
  plan.branches = plan.branches.filter((b) => !toDelete.has(b.id));
  return true;
}

export function planSetNodeSell(plan, branchId, nodeId, sellNodeId, itemById, activeVariants = null) {
  const br = (plan.branches || []).find((b) => b.id === Number(branchId));
  if (!br) return { ok: false, reason: 'unknown_branch' };
  const node = br.items.find((it) => it.id === Number(nodeId));
  if (!node) return { ok: false, reason: 'unknown_node' };

  const sim = simulatePlan(plan, itemById, activeVariants);
  const sn = sim.nodeMap.get(node.id);
  if (!sn) return { ok: false, reason: 'sim_missing' };
  const choiceKey = sn.choiceKey || '';

  if (sellNodeId == null || Number(sellNodeId) <= 0) {
    if (sn.mandatorySell && !choiceKey) {
      return { ok: false, reason: 'mandatory', message: '已满 12 格，必须选择一件淘汰装备' };
    }
    if (choiceKey) {
      if (node.sellOverrides) {
        delete node.sellOverrides[choiceKey];
        if (!Object.keys(node.sellOverrides).length) delete node.sellOverrides;
      }
    } else {
      node.sellNodeId = null;
      node.sellManual = false;
    }
    return { ok: true };
  }

  const targetId = Number(sellNodeId);
  if (!sn.eligibleSellTargets.some((t) => t.nodeId === targetId)) {
    return { ok: false, reason: 'ineligible', message: '只能汰换此时仍持有且未被消费的装备' };
  }
  if (choiceKey) {
    if (!node.sellOverrides) node.sellOverrides = {};
    node.sellOverrides[choiceKey] = { sellNodeId: targetId, sellManual: true };
  } else {
    node.sellNodeId = targetId;
    node.sellManual = true;
  }
  return { ok: true };
}

export function planClearItems(plan) {
  const root = plan && plan.branches ? plan.branches[0] : null;
  if (root) {
    root.items = [];
    root.name = '';
  }
  plan.branches = root ? [root] : createEmptyPlan().branches;
  if (!plan.skillMarks || typeof plan.skillMarks !== 'object') {
    plan.skillMarks = {};
  }
}

export function planSetNodesCore(plan, branchId, nodeIds, isCore) {
  if (!plan || !Array.isArray(plan.branches)) {
    return { ok: false, changedCount: 0, isCore: !!isCore };
  }
  const targetIds = new Set((nodeIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0));
  if (!targetIds.size) {
    return { ok: false, changedCount: 0, isCore: !!isCore };
  }
  const next = !!isCore;
  const bid = branchId == null ? null : Number(branchId);
  let changedCount = 0;
  for (const br of plan.branches) {
    if (bid != null && br.id !== bid) continue;
    for (const it of br.items || []) {
      if (!targetIds.has(Number(it.id))) continue;
      const cur = !!it.core;
      if (cur !== next) {
        if (next) it.core = true;
        else delete it.core;
        changedCount++;
      }
    }
  }
  return { ok: true, changedCount, isCore: next };
}

export function planToggleNodeCore(plan, branchId, nodeId) {
  if (!plan || !Array.isArray(plan.branches)) {
    return { ok: false, nodeId: Number(nodeId), core: false };
  }
  const bid = branchId == null ? null : Number(branchId);
  const nid = Number(nodeId);
  for (const br of plan.branches) {
    if (bid != null && br.id !== bid) continue;
    const it = (br.items || []).find((x) => Number(x.id) === nid);
    if (!it) continue;
    const next = !it.core;
    if (next) it.core = true;
    else delete it.core;
    return { ok: true, nodeId: nid, core: next };
  }
  return { ok: false, nodeId: nid, core: false };
}

function ensureSkillMarksObj(plan) {
  if (!plan.skillMarks || typeof plan.skillMarks !== 'object' || Array.isArray(plan.skillMarks)) {
    plan.skillMarks = {};
  }
  return plan.skillMarks;
}

export function isSkillTierMarked(plan, abilityId, tier) {
  const bit = SKILL_MARK_BITS[tier] || 0;
  if (!bit || !plan || !plan.skillMarks) return false;
  const aid = Number(abilityId) >>> 0;
  if (!aid) return false;
  return ((Number(plan.skillMarks[String(aid)]) || 0) & bit) !== 0;
}

export function getMarkedSkillTiers(plan, abilityId, tiers) {
  if (!plan || !plan.skillMarks || !Array.isArray(tiers)) return [];
  const aid = Number(abilityId) >>> 0;
  if (!aid) return [];
  const mask = Number(plan.skillMarks[String(aid)]) || 0;
  if (!mask) return [];
  return tiers.filter((t) => {
    const bit = SKILL_MARK_BITS[t] || 0;
    return bit > 0 && (mask & bit) !== 0;
  });
}

export function planSetSkillTierMark(plan, abilityId, tier, marked) {
  const bit = SKILL_MARK_BITS[tier] || 0;
  const aid = Number(abilityId) >>> 0;
  if (!plan || !bit || !aid) return { ok: false, changed: false, marked: false };
  const sm = ensureSkillMarksObj(plan);
  const key = String(aid);
  const prev = (Number(sm[key]) || 0) & 0x0f;
  const next = marked ? (prev | bit) : (prev & ~bit);
  if (next > 0) sm[key] = next;
  else delete sm[key];
  return { ok: true, changed: next !== prev, marked: (next & bit) !== 0 };
}

export function planToggleSkillTierMark(plan, abilityId, tier) {
  const cur = isSkillTierMarked(plan, abilityId, tier);
  return planSetSkillTierMark(plan, abilityId, tier, !cur);
}

export function planSetSkillTiersMark(plan, abilityId, tiers, marked) {
  const aid = Number(abilityId) >>> 0;
  if (!plan || !aid || !Array.isArray(tiers)) return { ok: false, changed: false, marked: !!marked };
  let bits = 0;
  for (const t of tiers) bits |= (SKILL_MARK_BITS[t] || 0);
  if (!bits) return { ok: false, changed: false, marked: !!marked };
  const sm = ensureSkillMarksObj(plan);
  const key = String(aid);
  const prev = (Number(sm[key]) || 0) & 0x0f;
  const next = marked ? (prev | bits) : (prev & ~bits);
  if (next > 0) sm[key] = next;
  else delete sm[key];
  return { ok: true, changed: next !== prev, marked: !!marked };
}

export function planClearSkillMarks(plan) {
  if (!plan) return { changed: false };
  const had = hasSkillMarks(plan);
  plan.skillMarks = {};
  return { changed: had };
}

export function planSwapSkillMarks(plan, aidA, aidB, { upgradeOnly = false } = {}) {
  const a = Number(aidA) >>> 0;
  const b = Number(aidB) >>> 0;
  if (!plan || !a || !b || a === b) return { changed: false };
  const sm = ensureSkillMarksObj(plan);
  const keyA = String(a);
  const keyB = String(b);
  const prevA = (Number(sm[keyA]) || 0) & 0x0f;
  const prevB = (Number(sm[keyB]) || 0) & 0x0f;
  let nextA;
  let nextB;
  if (upgradeOnly) {
    const upMask = 2 | 4 | 8;
    const unMask = 1;
    nextA = (prevA & unMask) | (prevB & upMask);
    nextB = (prevB & unMask) | (prevA & upMask);
  } else {
    nextA = prevB;
    nextB = prevA;
  }
  if (nextA > 0) sm[keyA] = nextA;
  else delete sm[keyA];
  if (nextB > 0) sm[keyB] = nextB;
  else delete sm[keyB];
  return { changed: nextA !== prevA || nextB !== prevB };
}

export function planTransferSkillMarks(plan, sourceAid, targetAid, tierNums) {
  const src = Number(sourceAid) >>> 0;
  const dst = Number(targetAid) >>> 0;
  if (!plan || !src || !dst || src === dst || !Array.isArray(tierNums)) return { changed: false };
  let moveBits = 0;
  for (const n of tierNums) {
    const bit = SKILL_MARK_BITS[`T${Number(n)}`] || 0;
    moveBits |= bit;
  }
  if (!moveBits) return { changed: false };
  const sm = ensureSkillMarksObj(plan);
  const keyS = String(src);
  const keyD = String(dst);
  const prevS = (Number(sm[keyS]) || 0) & 0x0f;
  const prevD = (Number(sm[keyD]) || 0) & 0x0f;
  const moved = prevS & moveBits;
  const nextS = prevS & ~moveBits;
  const nextD = prevD | moved;
  if (nextS > 0) sm[keyS] = nextS;
  else delete sm[keyS];
  if (nextD > 0) sm[keyD] = nextD;
  else delete sm[keyD];
  return { changed: nextS !== prevS || nextD !== prevD };
}

export function pruneOrphanSkillMarks(plan, places) {
  if (!plan || !plan.skillMarks || typeof plan.skillMarks !== 'object') {
    return { changed: false };
  }
  const allowedByAid = new Map();
  for (const p of places || []) {
    const aid = Number(p && p.aid) >>> 0;
    const bit = SKILL_MARK_BITS[p && p.tier] || 0;
    if (!aid || !bit) continue;
    allowedByAid.set(aid, (allowedByAid.get(aid) || 0) | bit);
  }
  let changed = false;
  const next = {};
  for (const [k, v] of Object.entries(plan.skillMarks)) {
    const aid = Number(k) >>> 0;
    const prevMask = Number(v) & 0x0f;
    if (!aid || !prevMask) {
      changed = true;
      continue;
    }
    const allowed = allowedByAid.get(aid) || 0;
    const nextMask = prevMask & allowed;
    if (nextMask !== prevMask) changed = true;
    if (nextMask > 0) next[String(aid)] = nextMask;
  }
  if (changed) plan.skillMarks = next;
  return { changed };
}

export function getSkillStateAtLevel(places, abilityId, maxLevel) {
  const targetAid = Number(abilityId);
  const limit = Number(maxLevel);
  const out = { unlocked: false, upgradedTiers: new Set(), count: 0 };
  for (const x of places || []) {
    if (Number(x.aid) !== targetAid || Number(x.level) > limit) continue;
    out.count++;
    if (x.tier === '解锁') out.unlocked = true;
    else if (x.tier === 'T1') out.upgradedTiers.add(1);
    else if (x.tier === 'T2') out.upgradedTiers.add(2);
    else if (x.tier === 'T3') out.upgradedTiers.add(3);
  }
  return out;
}

const SKILL_TIER_COST = { T1: 1, T2: 2, T3: 5 };

export function computeRemainingSkillPoints(places, progPoints) {
  const pts = Array.isArray(progPoints) ? progPoints : [];
  const spentAtLevel = new Array(pts.length).fill(0);
  for (const x of places || []) {
    const cost = SKILL_TIER_COST[x && x.tier] || 0;
    const lv = Number(x && x.level);
    if (cost > 0 && Number.isInteger(lv) && lv >= 0 && lv < pts.length) {
      spentAtLevel[lv] += cost;
    }
  }
  const out = new Array(pts.length);
  let cumSpent = 0;
  for (let L = 0; L < pts.length; L++) {
    cumSpent += spentAtLevel[L];
    out[L] = Math.max(0, (Number(pts[L]) || 0) - cumSpent);
  }
  return out;
}

export function collectBranchAncestorIds(plan, branchId) {
  const set = new Set();
  const byId = new Map((plan.branches || []).map((b) => [b.id, b]));
  let cur = byId.get(Number(branchId));
  while (cur) {
    set.add(cur.id);
    cur = cur.parentId != null ? byId.get(cur.parentId) : null;
  }
  return set;
}

export function collectActiveBranchItemIds(plan, branchId) {
  const set = new Set();
  const byId = new Map((plan.branches || []).map((b) => [b.id, b]));
  let cur = byId.get(Number(branchId));
  let stopAfterId = Infinity;
  while (cur) {
    if (stopAfterId === Infinity) {
      for (const it of cur.items || []) set.add(Number(it.aid));
    } else if (stopAfterId != null) {
      for (const it of cur.items || []) {
        set.add(Number(it.aid));
        if (it.id === stopAfterId) break;
      }
    }
    stopAfterId = cur.forkAfterNodeId;
    cur = cur.parentId != null ? byId.get(cur.parentId) : null;
  }
  return set;
}

export function findItemOnBranchPath(plan, branchId, targetAid) {
  const aid = Number(targetAid);
  if (!plan || !Number.isFinite(aid) || aid <= 0) return null;
  const byId = new Map((plan.branches || []).map((b) => [b.id, b]));
  const startId = Number(branchId);
  let cur = byId.get(startId);
  let stopAfterId = Infinity;
  while (cur) {
    if (stopAfterId === Infinity) {
      for (const it of cur.items || []) {
        if (Number(it.aid) === aid) {
          return { branchId: cur.id, nodeId: it.id, isInherited: cur.id !== startId };
        }
      }
    } else if (stopAfterId != null) {
      for (const it of cur.items || []) {
        if (Number(it.aid) === aid) {
          return { branchId: cur.id, nodeId: it.id, isInherited: true };
        }
        if (it.id === stopAfterId) break;
      }
    }
    stopAfterId = cur.forkAfterNodeId;
    cur = cur.parentId != null ? byId.get(cur.parentId) : null;
  }
  return null;
}

export function validatePlanInvariants(plan, itemById) {
  const norm = normalizePlan(plan);
  const entrySeenMap = new Map();
  const afterSeenMap = new Map();

  for (const br of norm.branches) {
    let seen;
    if (br.parentId == null) {
      seen = new Set();
    } else if (br.continuationOfId != null) {
      const pre = computePrefixStateForTrack(norm, itemById, br.parentId, br.forkAfterNodeId, br.continuationOfId);
      seen = new Set(pre.seenOnPath);
    } else if (br.forkAfterNodeId != null && afterSeenMap.has(br.forkAfterNodeId)) {
      seen = new Set(afterSeenMap.get(br.forkAfterNodeId));
    } else {
      seen = new Set(entrySeenMap.get(br.parentId) || []);
    }
    entrySeenMap.set(br.id, new Set(seen));

    for (const rawNode of br.items) {
      const item = getItem(itemById, rawNode.aid);
      if (!item) continue;
      const aid = Number(rawNode.aid);
      if (seen.has(aid)) {
        return {
          ok: false,
          reason: 'duplicate_on_path',
          message: `该分支路径上已存在「${item.name}」，不可重复`,
        };
      }
      for (const c of item.components || []) {
        const cid = Number(c.id);
        if (!seen.has(cid)) {
          const comp = getItem(itemById, cid);
          return {
            ok: false,
            reason: 'missing_prereq',
            message: `「${item.name}」必须位于前置「${(comp && comp.name) || c.name || cid}」之后`,
          };
        }
      }
      seen.add(aid);
      afterSeenMap.set(rawNode.id, new Set(seen));
    }
  }
  return { ok: true };
}

export function planMoveNode(
  plan,
  fromBranchId,
  nodeId,
  toBranchId,
  targetNodeId = null,
  insertAfter = false,
  itemById,
  sellPriorityByAid = null,
  activeVariants = null,
) {
  const fromBid = Number(fromBranchId);
  const nid = Number(nodeId);
  const toBid = Number(toBranchId);
  const tid = targetNodeId == null ? null : Number(targetNodeId);
  if (tid != null && tid === nid) return { ok: false, reason: 'noop' };

  const cand = clonePlan(plan);
  const srcBr = cand.branches.find((b) => b.id === fromBid);
  const dstBr = cand.branches.find((b) => b.id === toBid);
  if (!srcBr || !dstBr) return { ok: false, reason: 'unknown_branch' };

  const fromIdx = srcBr.items.findIndex((it) => it.id === nid);
  if (fromIdx < 0) return { ok: false, reason: 'not_found' };

  if (fromBid !== toBid) {
    const prevNodeId = fromIdx > 0 ? srcBr.items[fromIdx - 1].id : null;
    for (const child of cand.branches) {
      if (child.parentId === srcBr.id && child.forkAfterNodeId === nid) {
        child.forkAfterNodeId = prevNodeId;
      }
      if (child.parentId === srcBr.id && child.mergeAfterNodeId === nid) {
        child.mergeAfterNodeId = prevNodeId;
      }
    }
  }

  const [movedNode] = srcBr.items.splice(fromIdx, 1);

  let ins;
  if (tid == null) {
    ins = dstBr.items.length;
  } else {
    const targetIdx = dstBr.items.findIndex((it) => it.id === tid);
    if (targetIdx < 0) return { ok: false, reason: 'target_not_found' };
    ins = insertAfter ? targetIdx + 1 : targetIdx;
  }
  ins = Math.max(0, Math.min(dstBr.items.length, ins));

  if (fromBid === toBid && ins === fromIdx) {
    return { ok: false, reason: 'noop' };
  }

  dstBr.items.splice(ins, 0, movedNode);

  const check = validatePlanInvariants(cand, itemById);
  if (!check.ok) return check;

  const activeSet = normalizeActiveVariants(cand, activeVariants);
  if (activeSet.size > 0) {
    if (fromBid !== toBid) {
      const occ = findOccupyingUpgradeForNode(plan, fromBid, nid, itemById, activeSet);
      if (occ.blocked) {
        return {
          ok: false,
          reason: 'missing_prereq',
          message: `此物品已被「${occ.byName}」占用`,
        };
      }
    }

    const isInactiveMergedDst = dstBr.mergeAfterNodeId != null && !activeSet.has(dstBr.id);
    const activeMergedOnDst = cand.branches.filter((m) => m.parentId === dstBr.id && m.mergeAfterNodeId != null && activeSet.has(m.id));
    const movedInActiveVariantSpan = activeMergedOnDst.some((m) => {
      const sp = getMergedVariantSpan(cand, m);
      return sp && ins >= sp.startIdx && ins <= sp.endIdx;
    });

    if (!isInactiveMergedDst && !movedInActiveVariantSpan) {
      const simAct = simulatePlan(cand, itemById, activeSet, sellPriorityByAid);
      const dstEntry = simAct.branchEntryStates.get(dstBr.id);
      const seen = new Set(dstEntry ? dstEntry.seenOnPath : []);
      for (const rn of dstBr.items) {
        const sn = simAct.nodeMap.get(rn.id);
        if (rn.id === nid) {
          const item = getItem(itemById, rn.aid);
          if (item) {
            const aid = Number(rn.aid);
            if (seen.has(aid)) {
              return {
                ok: false,
                reason: 'duplicate_on_path',
                message: `当前激活变体路径上已存在「${item.name}」，不可重复`,
              };
            }
            for (const c of item.components || []) {
              const cid = Number(c.id);
              if (!seen.has(cid)) {
                const comp = getItem(itemById, cid);
                return {
                  ok: false,
                  reason: 'missing_prereq',
                  message: `「${item.name}」必须位于前置「${(comp && comp.name) || c.name || cid}」之后`,
                };
              }
            }
          }
          break;
        }
        if (sn && sn.dimmedByVariant) {
          const mergedHere = activeMergedOnDst.find((m) => m.mergeAfterNodeId === rn.id);
          if (mergedHere && simAct.branchEndStates.has(mergedHere.id)) {
            const vEnd = simAct.branchEndStates.get(mergedHere.id);
            for (const a of vEnd.seenOnPath) seen.add(Number(a));
          }
          continue;
        }
        seen.add(Number(rn.aid));
      }

      if (fromBid === toBid) {
        const simBefore = simulatePlan(plan, itemById, activeSet, sellPriorityByAid);
        const beforeDst = simBefore.branchMap.get(dstBr.id);
        const afterDst = simAct.branchMap.get(dstBr.id);
        if (beforeDst && afterDst) {
          const newlyInactive = afterDst.nodes.find((sn) => {
            if (!sn.inactiveOnActiveVariant) return false;
            const prevSn = beforeDst.nodes.find((p) => p.nodeId === sn.nodeId);
            return prevSn && !prevSn.inactiveOnActiveVariant;
          });
          if (newlyInactive) {
            return {
              ok: false,
              reason: 'missing_prereq',
              message: `无法移动：会导致「${newlyInactive.item.name}」缺少前置或冲突`,
            };
          }
        }
      }
    }
  }

  if (fromBid !== toBid) {
    reconcileMergedVariantsAfterEdit(cand, srcBr.parentId || srcBr.id, itemById, activeVariants, sellPriorityByAid);
    reconcileMergedVariantsAfterEdit(cand, dstBr.parentId || dstBr.id, itemById, activeVariants, sellPriorityByAid);
  }
  reconcileAutoSells(cand, itemById, sellPriorityByAid, activeVariants);
  plan.branches = cand.branches;
  plan.nextBranchId = cand.nextBranchId;
  plan.nextNodeId = cand.nextNodeId;
  return {
    ok: true,
    fromBranchId: fromBid,
    toBranchId: toBid,
    nodeId: nid,
  };
}

export function getBranchSnapshotAtSouls(sim, branchId, targetSouls, activeVariants = null) {
  const empty = {
    activeOwned: [],
    catSpend: { Weapon: 0, Vitality: 0, Spirit: 0 },
    netWorth: 0,
    xSouls: 0,
    lastNodeId: null,
  };
  if (!sim || !sim.plan || !Array.isArray(sim.plan.branches)) return empty;
  const chain = getBranchNodeChain(sim, branchId, activeVariants);
  if (!chain.length) return empty;

  const limitSouls = Number.isFinite(Number(targetSouls)) ? Number(targetSouls) : 0;
  let lastSimNode = null;
  for (const sn of chain) {
    if (sn.xSouls <= limitSouls) lastSimNode = sn;
  }

  if (!lastSimNode || !sim.afterNodeStates || !sim.afterNodeStates.has(lastSimNode.nodeId)) {
    return empty;
  }
  const st = sim.afterNodeStates.get(lastSimNode.nodeId);
  return {
    activeOwned: (st.activeOwned || []).map((x) => ({ ...x })),
    catSpend: { ...(st.catSpend || { Weapon: 0, Vitality: 0, Spirit: 0 }) },
    netWorth: Number(st.netWorth) || 0,
    xSouls: Number(st.xSouls) || 0,
    lastNodeId: lastSimNode.nodeId,
  };
}

export function getInvestmentBonus(thresholds, spend) {
  if (!Array.isArray(thresholds) || !thresholds.length) return 0;
  const s = Number(spend) || 0;
  let best = 0;
  for (const t of thresholds) {
    const req = Number(t && (t.goldThreshold ?? t.gold_threshold)) || 0;
    const bonus = Number(t && t.bonus) || 0;
    if (s >= req && bonus > best) best = bonus;
  }
  return best;
}

export function computeAbilityModifiersAtSnapshot({
  heroId = null,
  boonLevel = 0,
  activeOwned = [],
  catSpend = null,
  abilityId = null,
  parentAbilityId = null,
  isUltimate = false,
  isCharged = false,
  imbueTargetMap = null,
  costBonuses = null,
  heroStatGrowth = null,
} = {}) {
  const lvl = Math.max(0, Number(boonLevel) || 0);
  const growth = (heroStatGrowth && heroId != null && heroStatGrowth[String(heroId)])
    ? heroStatGrowth[String(heroId)]
    : { spiritPerBoon: 0, lightMeleeBase: 50, heavyMeleeBase: 116, meleePerBoon: 0 };

  const spend = catSpend || { Weapon: 0, Vitality: 0, Spirit: 0 };
  const investSpirit = getInvestmentBonus(costBonuses && costBonuses.spirit, spend.Spirit);
  const investWeaponPct = getInvestmentBonus(costBonuses && costBonuses.weapon, spend.Weapon);

  let flatSpirit = 0;
  let chargedSpirit = 0;
  let spiritPowerPct = 0;
  let cdMult = 1;
  let chargeCdMult = 1;
  let rangePct = 0;
  let radiusPct = 0;
  let durationPct = 0;
  let healAmpCastPct = 0;
  let bonusCharges = 0;
  let meleeDamagePct = 0;
  let itemWeaponPowerPct = 0;

  const targetAids = new Set();
  if (abilityId != null && Number.isFinite(Number(abilityId))) targetAids.add(Number(abilityId));
  if (parentAbilityId != null && Number.isFinite(Number(parentAbilityId))) targetAids.add(Number(parentAbilityId));

  const applyBucket = (b) => {
    if (!b) return;
    if (b.spiritPower) flatSpirit += b.spiritPower;
    if (isCharged && b.chargedSpiritPower) chargedSpirit += b.chargedSpiritPower;
    if (b.spiritPowerPct) spiritPowerPct += b.spiritPowerPct;
    if (b.cdr) cdMult *= (1 - b.cdr / 100);
    if (isCharged && b.chargedCdr) cdMult *= (1 - b.chargedCdr / 100);
    if (isUltimate && b.ultCdr) cdMult *= (1 - b.ultCdr / 100);
    if (b.chargeCdReduction) chargeCdMult *= (1 - b.chargeCdReduction / 100);
    if (b.rangePct) rangePct += b.rangePct;
    if (b.radiusPct) radiusPct += b.radiusPct;
    if (b.durationPct) durationPct += b.durationPct;
    if (b.healAmpCastPct) healAmpCastPct += b.healAmpCastPct;
    if (isCharged && b.bonusCharges) bonusCharges += b.bonusCharges;
    if (b.meleeDamagePct) meleeDamagePct += b.meleeDamagePct;
    if (b.weaponPowerPct) itemWeaponPowerPct += b.weaponPowerPct;
  };

  for (const own of activeOwned || []) {
    const it = own && own.item;
    const mods = it && it.statMods;
    if (!mods) continue;
    if (mods.global) applyBucket(mods.global);
    if (mods.imbue && imbueTargetMap && targetAids.size) {
      const boundAid = imbueTargetMap instanceof Map
        ? imbueTargetMap.get(Number(it.id))
        : imbueTargetMap[String(it.id)];
      if (boundAid != null && targetAids.has(Number(boundAid))) {
        applyBucket(mods.imbue);
      }
    }
  }

  const baseSpirit = lvl * (Number(growth.spiritPerBoon) || 0) + investSpirit + flatSpirit + chargedSpirit;
  const spiritPower = baseSpirit * (1 + spiritPowerPct / 100);
  const meleeBaseBonus = lvl * (Number(growth.meleePerBoon) || 0);
  const lightMelee = ((Number(growth.lightMeleeBase) || 50) + meleeBaseBonus) * (1 + meleeDamagePct / 100);
  const heavyMelee = ((Number(growth.heavyMeleeBase) || 116) + meleeBaseBonus) * (1 + meleeDamagePct / 100);

  return {
    boonLevel: lvl,
    spiritPower,
    cdMult: Math.max(0, cdMult),
    chargeCdMult: Math.max(0, chargeCdMult),
    rangeMult: Math.max(0, 1 + rangePct / 100),
    radiusMult: Math.max(0, 1 + radiusPct / 100),
    durationMult: Math.max(0, 1 + durationPct / 100),
    healAmpMult: Math.max(0, 1 + healAmpCastPct / 100),
    bonusCharges,
    lightMelee,
    heavyMelee,
    weaponPowerPct: investWeaponPct + itemWeaponPowerPct,
  };
}

export function soulsToBoonLevel(souls) {
  const s = Number(souls);
  if (!Number.isFinite(s) || s < PROG_SOULS_NUM[1]) return 0;
  let lvl = 0;
  for (let i = 1; i < PROG_SOULS_NUM.length; i++) {
    if (s >= PROG_SOULS_NUM[i]) lvl = i;
    else break;
  }
  return lvl;
}

export function getBranchNodeChain(sim, branchId, activeVariants = null) {
  if (!sim || !sim.plan || !Array.isArray(sim.plan.branches)) return [];
  const eff = resolveEffectiveActivePath(sim, branchId, activeVariants);
  return eff.effectiveChain;
}

export function resolveItemHoverSnapshot(sim, hoveredNode, activeBranchId, progressCursor = null, activeVariants = null) {
  const empty = {
    activeOwned: [],
    catSpend: { Weapon: 0, Vitality: 0, Spirit: 0 },
    netWorth: 0,
    xSouls: 0,
    boonLevel: 0,
    targetBranchId: hoveredNode ? hoveredNode.branchId : (Number(activeBranchId) || 1),
  };
  if (!sim || !hoveredNode) return empty;

  const activeChain = getBranchNodeChain(sim, activeBranchId, activeVariants);
  const onActiveBranch = activeChain.some((sn) => sn.nodeId === hoveredNode.nodeId);
  const targetBranchId = onActiveBranch ? Number(activeBranchId) : hoveredNode.branchId;
  let chain = activeChain;
  let effAv = activeVariants != null ? activeVariants : sim.activeVariants;
  if (!onActiveBranch) {
    const hBr = sim.plan.branches.find((b) => b.id === hoveredNode.branchId);
    if (hBr && (hBr.mergeAfterNodeId != null || hBr.continuationOfId != null)) {
      effAv = activateVariantChoice(sim.plan, effAv, hBr.id).activeVariants;
      chain = getBranchNodeChain(sim, hBr.parentId || hBr.id, effAv);
    } else {
      chain = getBranchNodeChain(sim, targetBranchId, effAv);
    }
  }
  const hoveredIdx = chain.findIndex((sn) => sn.nodeId === hoveredNode.nodeId);

  let removedAtIdx = -1;
  if (hoveredIdx >= 0) {
    for (let i = hoveredIdx + 1; i < chain.length; i++) {
      const st = sim.afterNodeStates && sim.afterNodeStates.get(chain[i].nodeId);
      const stillOwned = !!(st && (st.activeOwned || []).some((x) => x.nodeId === hoveredNode.nodeId));
      if (!stillOwned) {
        removedAtIdx = i;
        break;
      }
    }
  }

  const hasCursor = !!(progressCursor && Number.isFinite(progressCursor.itemSouls));
  const itemLimit = hasCursor ? Number(progressCursor.itemSouls) : Infinity;
  const soulOverride = (hasCursor && progressCursor.separated && Number.isFinite(progressCursor.soulSouls))
    ? Math.max(itemLimit, Number(progressCursor.soulSouls))
    : null;

  const cloneStateOut = (st, boonSouls) => ({
    activeOwned: ((st && st.activeOwned) || []).map((x) => ({ ...x })),
    catSpend: { ...((st && st.catSpend) || { Weapon: 0, Vitality: 0, Spirit: 0 }) },
    netWorth: Number(st && st.netWorth) || 0,
    xSouls: Number(st && st.xSouls) || 0,
    boonLevel: soulsToBoonLevel(boonSouls),
    targetBranchId,
  });

  // 1) 尚未购入（游标右侧）-> 方案 B：按买下它那一刻算
  if (hasCursor && hoveredNode.xSouls > itemLimit) {
    const st = sim.afterNodeStates && sim.afterNodeStates.get(hoveredNode.nodeId);
    return cloneStateOut(st, soulOverride != null ? soulOverride : hoveredNode.xSouls);
  }

  // 2) 已被合成升级或卖掉（在当前界限内已退场）-> 方案 A：按退场前最后一刻算
  if (removedAtIdx > 0 && (!hasCursor || chain[removedAtIdx].xSouls <= itemLimit)) {
    const lastNode = chain[removedAtIdx - 1];
    const st = sim.afterNodeStates && sim.afterNodeStates.get(lastNode.nodeId);
    return cloneStateOut(st, soulOverride != null ? soulOverride : lastNode.xSouls);
  }

  // 3) 仍在手：有游标按游标位置，无游标按分支完成态（已去汰换/消耗）
  if (hasCursor) {
    const snap = getBranchSnapshotAtSouls(sim, onActiveBranch ? targetBranchId : (hoveredNode.branchId), itemLimit, effAv);
    return cloneStateOut(snap, soulOverride != null ? soulOverride : Number(progressCursor.soulSouls));
  }

  if (chain.length) {
    const endNode = chain[chain.length - 1];
    const endState = sim.afterNodeStates && sim.afterNodeStates.get(endNode.nodeId);
    return cloneStateOut(endState, endNode.xSouls);
  }

  const endState = sim.branchEndStates && sim.branchEndStates.get(targetBranchId);
  const bSim = sim.branchMap && sim.branchMap.get(targetBranchId);
  const endSouls = bSim ? bSim.endXSouls : (endState ? endState.xSouls : 0);
  return cloneStateOut(endState, endSouls);
}

export function computeItemModifiersAtSnapshot({
  heroId = null,
  boonLevel = 0,
  activeOwned = [],
  catSpend = null,
  costBonuses = null,
  heroStatGrowth = null,
} = {}) {
  const lvl = Math.max(0, Number(boonLevel) || 0);
  const growth = (heroStatGrowth && heroId != null && heroStatGrowth[String(heroId)])
    ? heroStatGrowth[String(heroId)]
    : { spiritPerBoon: 0, lightMeleeBase: 50, heavyMeleeBase: 116, meleePerBoon: 0 };

  const spend = catSpend || { Weapon: 0, Vitality: 0, Spirit: 0 };
  const investSpirit = getInvestmentBonus(costBonuses && costBonuses.spirit, spend.Spirit);
  const investWeaponPct = getInvestmentBonus(costBonuses && costBonuses.weapon, spend.Weapon);

  let flatSpirit = 0;
  let spiritPowerPct = 0;
  let itemCdMult = 1;
  let rangePct = 0;
  let radiusPct = 0;
  let durationPct = 0;
  let healAmpCastPct = 0;
  let meleeDamagePct = 0;
  let itemWeaponPowerPct = 0;

  for (const own of activeOwned || []) {
    const g = own && own.item && own.item.statMods && own.item.statMods.global;
    if (!g) continue;
    if (g.spiritPower) flatSpirit += g.spiritPower;
    if (g.spiritPowerPct) spiritPowerPct += g.spiritPowerPct;
    if (g.itemCdr) itemCdMult *= (1 - g.itemCdr / 100);
    if (g.rangePct) rangePct += g.rangePct;
    if (g.radiusPct) radiusPct += g.radiusPct;
    if (g.durationPct) durationPct += g.durationPct;
    if (g.healAmpCastPct) healAmpCastPct += g.healAmpCastPct;
    if (g.meleeDamagePct) meleeDamagePct += g.meleeDamagePct;
    if (g.weaponPowerPct) itemWeaponPowerPct += g.weaponPowerPct;
  }

  const baseSpirit = lvl * (Number(growth.spiritPerBoon) || 0) + investSpirit + flatSpirit;
  const spiritPower = baseSpirit * (1 + spiritPowerPct / 100);
  const meleeBaseBonus = lvl * (Number(growth.meleePerBoon) || 0);
  const lightMelee = ((Number(growth.lightMeleeBase) || 50) + meleeBaseBonus) * (1 + meleeDamagePct / 100);
  const heavyMelee = ((Number(growth.heavyMeleeBase) || 116) + meleeBaseBonus) * (1 + meleeDamagePct / 100);

  return {
    boonLevel: lvl,
    spiritPower,
    itemCdMult: Math.max(0, itemCdMult),
    rangeMult: Math.max(0, 1 + rangePct / 100),
    radiusMult: Math.max(0, 1 + radiusPct / 100),
    durationMult: Math.max(0, 1 + durationPct / 100),
    healAmpMult: Math.max(0, 1 + healAmpCastPct / 100),
    lightMelee,
    heavyMelee,
    weaponPowerPct: investWeaponPct + itemWeaponPowerPct,
  };
}
