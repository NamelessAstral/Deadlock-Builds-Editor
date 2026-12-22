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

export function createEmptyPlan() {
  return {
    v: 1,
    nextBranchId: 2,
    nextNodeId: 1,
    branches: [
      { id: 1, parentId: null, forkAfterNodeId: null, name: '', items: [] },
    ],
  };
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
      name: typeof br.name === 'string' ? br.name : '',
      items: (br.items || []).map((it) => ({
        id: Number(it.id),
        aid: Number(it.aid),
        sellNodeId: it.sellNodeId == null ? null : Number(it.sellNodeId),
        sellManual: !!(it.sellNodeId != null && it.sellManual),
      })),
    })),
  };
}

export function isPlanEmpty(plan) {
  if (!plan || !Array.isArray(plan.branches) || !plan.branches.length) return true;
  if (plan.branches.length > 1) return false;
  const root = plan.branches[0];
  return !root || !Array.isArray(root.items) || root.items.length === 0;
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

function encodeAbe2Bytes(norm) {
  const te = new TextEncoder();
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
  out.push(2); // version = 2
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
      writeVarint(out, (dIdx << 1) | hasSell);
      if (hasSell) {
        writeVarint(out, (sellId << 1) | (it.sellManual ? 1 : 0));
      }
    }
  }
  return new Uint8Array(out);
}

function decodeAbe2Bytes(bytes) {
  if (!bytes || bytes.length < 3 || bytes[0] !== 2) return null;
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
    if (bi > 0) {
      parentId = readVarint(bytes, cursor) + 1;
      const rawFork = readVarint(bytes, cursor);
      forkAfterNodeId = rawFork > 0 ? rawFork : null;
    }
    const nameLen = readVarint(bytes, cursor);
    if (cursor.pos + nameLen > bytes.length) throw new Error('name eof');
    const name = td.decode(bytes.subarray(cursor.pos, cursor.pos + nameLen));
    cursor.pos += nameLen;

    const itemCount = readVarint(bytes, cursor);
    const items = [];
    for (let j = 0; j < itemCount; j++) {
      const packed = readVarint(bytes, cursor);
      const dIdx = packed >>> 1;
      const hasSell = (packed & 1) === 1;
      const aid = dict[dIdx];
      let sellNodeId = null;
      let sellManual = false;
      if (hasSell) {
        const sellPacked = readVarint(bytes, cursor);
        sellNodeId = sellPacked >>> 1;
        sellManual = (sellPacked & 1) === 1 && sellNodeId > 0;
      }
      items.push({ id: nextId++, aid, sellNodeId, sellManual });
    }
    branches.push({ id, parentId, forkAfterNodeId, name, items });
  }
  return normalizePlan({ branches });
}

export function encodePlanToDesc(plan, existingDesc = '') {
  const norm = normalizePlan(plan);
  const b64 = bytesToBase64Url(encodeAbe2Bytes(norm));
  const block = `<<ABE2:${b64}>>`;
  const userPrefix = stripAbeMarkersFromDesc(existingDesc);
  return userPrefix ? `${userPrefix} ${block}` : block;
}

export function normalizePlan(rawPlan) {
  if (!rawPlan || !Array.isArray(rawPlan.branches) || !rawPlan.branches.length) {
    return createEmptyPlan();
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
    const items = [];
    for (const it of (br.items || [])) {
      const nid = Number(it && it.id);
      const aid = Number(it && it.aid);
      if (!Number.isInteger(nid) || nid < 1 || !Number.isFinite(aid) || aid <= 0) continue;
      maxNodeId = Math.max(maxNodeId, nid);
      const sellId = it.sellNodeId != null && Number(it.sellNodeId) > 0 ? Number(it.sellNodeId) : null;
      items.push({ id: nid, aid, sellNodeId: sellId, sellManual: !!(sellId && it.sellManual) });
    }
    byId.set(id, {
      id,
      parentId,
      forkAfterNodeId,
      name: typeof br.name === 'string' ? br.name : '',
      items,
    });
  }

  if (!byId.has(1)) {
    byId.set(1, { id: 1, parentId: null, forkAfterNodeId: null, name: '', items: [] });
  }

  // 拓扑排序（保证父分支先于子分支，剔除环/无效父分支）
  const ordered = [];
  const visited = new Set();
  const root = byId.get(1);
  root.parentId = null;
  root.forkAfterNodeId = null;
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

  return {
    v: 1,
    nextBranchId: Math.max(Number(rawPlan.nextBranchId) || 2, maxBrId + 1),
    nextNodeId: Math.max(Number(rawPlan.nextNodeId) || 1, maxNodeId + 1),
    branches: ordered,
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

export function pruneUnusedCacheMods(build, plan) {
  if (!build || !build.details || !Array.isArray(build.details.mod_categories)) {
    return { removedCount: 0, removedCategory: false };
  }
  const cats = build.details.mod_categories;
  const allIndices = findAllCacheCategoryIndices(cats);
  if (!allIndices.length) return { removedCount: 0, removedCategory: false };

  const usedIds = collectPlanItemIds(plan);
  const norm = normalizePlan(plan);
  const planEmpty = isPlanEmpty(norm);
  let removedCount = 0;
  let removedCategory = false;

  for (let k = allIndices.length - 1; k >= 0; k--) {
    const ci = allIndices[k];
    const cat = cats[ci];
    const before = Array.isArray(cat.mods) ? cat.mods.length : 0;
    cat.mods = (cat.mods || []).filter((m) => m && usedIds.has(Number(m.ability_id)));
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

export function simulatePlan(plan, itemById) {
  const norm = normalizePlan(plan);
  const nodeMap = new Map();
  const branchMap = new Map();
  const branchEntryStates = new Map();
  const branchEndStates = new Map();
  const afterNodeStates = new Map();
  const branchSims = [];
  const upgradeLinks = [];
  const sellLinks = [];
  const soldByNodeMap = new Map();

  for (const br of norm.branches) {
    let curState;
    let forkSouls = 0;
    if (br.parentId == null) {
      curState = emptySimState();
      forkSouls = 0;
    } else if (br.forkAfterNodeId != null && afterNodeStates.has(br.forkAfterNodeId)) {
      curState = cloneSimState(afterNodeStates.get(br.forkAfterNodeId));
      const anchor = nodeMap.get(br.forkAfterNodeId);
      forkSouls = anchor ? anchor.xSouls : curState.xSouls;
    } else {
      const parentEntry = branchEntryStates.get(br.parentId) || emptySimState();
      curState = cloneSimState(parentEntry);
      forkSouls = parentEntry.xSouls;
    }

    branchEntryStates.set(br.id, cloneSimState(curState));
    const simNodes = [];

    for (let idx = 0; idx < br.items.length; idx++) {
      const rawNode = br.items[idx];
      const item = getItem(itemById, rawNode.aid);
      if (!item) continue;

      const prevNetWorth = curState.netWorth;
      const prevXSouls = curState.xSouls;
      const prevCatSpend = { ...curState.catSpend };
      const prevSlotCount = curState.activeOwned.length;

      const directCompIds = new Set((item.components || []).map((c) => Number(c.id)));
      const consumedNodes = curState.activeOwned.filter((x) => directCompIds.has(Number(x.aid)));
      const consumedIdSet = new Set(consumedNodes.map((x) => x.nodeId));
      let discount = 0;
      for (const cn of consumedNodes) discount += Number(cn.item.cost) || 0;
      const netUpgradeCost = Math.max(0, (Number(item.cost) || 0) - discount);

      const eligibleSellTargets = curState.activeOwned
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

      const soldTarget = rawNode.sellNodeId != null
        ? eligibleSellTargets.find((x) => x.nodeId === rawNode.sellNodeId) || null
        : null;
      const sellRefund = soldTarget ? soldTarget.cost * 0.5 : 0;
      const cashNeeded = Math.max(0, netUpgradeCost - sellRefund);
      const shopPeakSouls = prevNetWorth + cashNeeded;

      // 更新在手装备列表
      const removeIds = new Set(consumedIdSet);
      if (soldTarget) removeIds.add(soldTarget.nodeId);
      curState.activeOwned = curState.activeOwned.filter((x) => !removeIds.has(x.nodeId));
      curState.activeOwned.push({
        nodeId: rawNode.id,
        aid: Number(rawNode.aid),
        item,
        branchId: br.id,
      });
      curState.seenOnPath.add(Number(rawNode.aid));

      const nextNetWorth = computeNetWorth(curState.activeOwned);
      const nextCatSpend = computeCatSpend(curState.activeOwned);
      const xSouls = Math.max(prevXSouls, nextNetWorth);
      const netWorthDip = nextNetWorth < prevXSouls ? prevXSouls - nextNetWorth : 0;

      curState.netWorth = nextNetWorth;
      curState.xSouls = xSouls;
      curState.catSpend = nextCatSpend;

      // 单系 4.8k 达标 / 失效状态机
      const starEvents = [];
      for (const c of SHOP_CATEGORIES) {
        const was = prevCatSpend[c] >= SWEET_SPOT_SOULS;
        const now = nextCatSpend[c] >= SWEET_SPOT_SOULS;
        if (!was && now) starEvents.push({ cat: c, kind: 'gain' });
        else if (was && !now) starEvents.push({ cat: c, kind: 'loss' });
      }

      const mandatorySell = (prevSlotCount - consumedNodes.length + 1) > MAX_SLOTS;
      const replaceLabel = soldTarget
        ? `汰换「${soldTarget.name} ${TIER_ROMAN_SHORT[soldTarget.tier] || ''}」后还需 ${formatSouls(cashNeeded)} · 在 ${formatSouls(shopPeakSouls)} 进店`
        : null;

      for (const cn of consumedNodes) {
        upgradeLinks.push({
          fromNodeId: cn.nodeId,
          toNodeId: rawNode.id,
          cat: item.category,
          branchId: br.id,
        });
      }
      if (soldTarget) {
        sellLinks.push({
          soldNodeId: soldTarget.nodeId,
          buyerNodeId: rawNode.id,
          branchId: br.id,
        });
        if (!soldByNodeMap.has(soldTarget.nodeId)) soldByNodeMap.set(soldTarget.nodeId, new Set());
        soldByNodeMap.get(soldTarget.nodeId).add(rawNode.id);
      }

      const simNode = {
        nodeId: rawNode.id,
        aid: Number(rawNode.aid),
        item,
        branchId: br.id,
        orderIndex: idx,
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
        sellRefund,
        cashNeeded,
        shopPeakSouls,
        prevNetWorth,
        netWorth: nextNetWorth,
        xSouls,
        netWorthDip,
        prevSlotCount,
        slotCount: curState.activeOwned.length,
        mandatorySell,
        catSpend: { ...nextCatSpend },
        starEvents,
        replaceLabel,
      };

      nodeMap.set(rawNode.id, simNode);
      simNodes.push(simNode);
      afterNodeStates.set(rawNode.id, cloneSimState(curState));
    }

    const bSim = {
      id: br.id,
      parentId: br.parentId,
      forkAfterNodeId: br.forkAfterNodeId,
      name: br.name,
      forkSouls,
      nodes: simNodes,
      endNetWorth: curState.netWorth,
      endXSouls: curState.xSouls,
      endSlots: curState.activeOwned.length,
      endCatSpend: { ...curState.catSpend },
    };
    branchSims.push(bSim);
    branchMap.set(br.id, bSim);
    branchEndStates.set(br.id, cloneSimState(curState));
  }

  return {
    plan: norm,
    branches: branchSims,
    branchMap,
    nodeMap,
    branchEndStates,
    upgradeLinks,
    sellLinks,
    soldByNodeMap,
  };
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

export function reconcileAutoSells(plan, itemById, sellPriorityByAid = null) {
  let sim = simulatePlan(plan, itemById);
  for (const br of plan.branches) {
    for (const rawNode of br.items) {
      const sn = sim.nodeMap.get(rawNode.id);
      if (!sn) continue;
      if (rawNode.sellNodeId != null && !sn.soldNode) {
        rawNode.sellNodeId = null;
        rawNode.sellManual = false;
        sim = simulatePlan(plan, itemById);
      } else if (rawNode.sellNodeId != null && !rawNode.sellManual && !sn.mandatorySell) {
        rawNode.sellNodeId = null;
        sim = simulatePlan(plan, itemById);
      }
      const sn2 = sim.nodeMap.get(rawNode.id);
      if (sn2 && sn2.mandatorySell && !rawNode.sellNodeId && sn2.eligibleSellTargets.length > 0) {
        const picked = pickAutoSellTarget(sn2.eligibleSellTargets, sellPriorityByAid);
        if (picked) {
          rawNode.sellNodeId = picked.nodeId;
          rawNode.sellManual = false;
          sim = simulatePlan(plan, itemById);
        }
      }
    }
  }
  return sim;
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

export function planAddItem(plan, branchId, targetAid, itemById, sellPriorityByAid = null) {
  const aid = Number(targetAid);
  const item = getItem(itemById, aid);
  if (!item) return { ok: false, reason: 'unknown_item', message: '未找到装备信息' };

  const br = (plan.branches || []).find((b) => b.id === Number(branchId));
  if (!br) return { ok: false, reason: 'unknown_branch', message: '目标分支不存在' };

  const sim = simulatePlan(plan, itemById);
  const endState = sim.branchEndStates.get(br.id);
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

  const addedNodes = [];
  for (const insAid of toInsert) {
    const newNode = {
      id: plan.nextNodeId++,
      aid: insAid,
      sellNodeId: null,
      sellManual: false,
    };
    br.items.push(newNode);
    addedNodes.push(newNode);
    reconcileAutoSells(plan, itemById, sellPriorityByAid);
  }

  return {
    ok: true,
    addedNodes,
    addedAids: addedNodes.map((n) => n.aid),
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

export function findOccupyingUpgradeForNode(plan, branchId, nodeId, itemById) {
  const sim = simulatePlan(plan, itemById);
  const relevantBranches = collectDescendantBranchIds(plan, branchId);
  for (const br of sim.branches) {
    if (!relevantBranches.has(br.id)) continue;
    for (const sn of br.nodes) {
      if (sn.consumedNodes.some((c) => c.nodeId === Number(nodeId))) {
        return {
          blocked: true,
          byName: sn.item.name,
          byNodeId: sn.nodeId,
          branchId: br.id,
        };
      }
    }
  }
  return { blocked: false };
}

export function planRemoveNode(plan, branchId, nodeId, itemById, sellPriorityByAid = null) {
  const br = (plan.branches || []).find((b) => b.id === Number(branchId));
  if (!br) return { ok: false, reason: 'unknown_branch' };
  const idx = br.items.findIndex((it) => it.id === Number(nodeId));
  if (idx < 0) return { ok: false, reason: 'not_found' };

  const occ = findOccupyingUpgradeForNode(plan, branchId, nodeId, itemById);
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
  }
  for (const b of plan.branches) {
    for (const it of b.items) {
      if (it.sellNodeId === Number(nodeId)) {
        it.sellNodeId = null;
        it.sellManual = false;
      }
    }
  }

  const [removed] = br.items.splice(idx, 1);
  reconcileAutoSells(plan, itemById, sellPriorityByAid);
  return { ok: true, removed };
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
    name: typeof name === 'string' ? name : '',
    items: [],
  };
  plan.branches.push(newBranch);
  return { ok: true, branch: newBranch };
}

export function planRenameBranch(plan, branchId, name) {
  const br = (plan.branches || []).find((b) => b.id === Number(branchId));
  if (!br) return false;
  br.name = String(name == null ? '' : name).trim().slice(0, 32);
  return true;
}

export function planDeleteBranch(plan, branchId) {
  const id = Number(branchId);
  if (id === 1) return false;
  if (!plan.branches.some((b) => b.id === id)) return false;
  const toDelete = collectDescendantBranchIds(plan, id);
  plan.branches = plan.branches.filter((b) => !toDelete.has(b.id));
  return true;
}

export function planSetNodeSell(plan, branchId, nodeId, sellNodeId, itemById) {
  const br = (plan.branches || []).find((b) => b.id === Number(branchId));
  if (!br) return { ok: false, reason: 'unknown_branch' };
  const node = br.items.find((it) => it.id === Number(nodeId));
  if (!node) return { ok: false, reason: 'unknown_node' };

  const sim = simulatePlan(plan, itemById);
  const sn = sim.nodeMap.get(node.id);
  if (!sn) return { ok: false, reason: 'sim_missing' };

  if (sellNodeId == null || Number(sellNodeId) <= 0) {
    if (sn.mandatorySell) {
      return { ok: false, reason: 'mandatory', message: '已满 12 格，必须选择一件淘汰装备' };
    }
    node.sellNodeId = null;
    node.sellManual = false;
    return { ok: true };
  }

  const targetId = Number(sellNodeId);
  if (!sn.eligibleSellTargets.some((t) => t.nodeId === targetId)) {
    return { ok: false, reason: 'ineligible', message: '只能汰换此时仍持有且未被消费的装备' };
  }
  node.sellNodeId = targetId;
  node.sellManual = true;
  return { ok: true };
}

export function planClearItems(plan) {
  const root = plan && plan.branches ? plan.branches[0] : null;
  if (root) {
    root.items = [];
    root.name = '';
  }
  plan.branches = root ? [root] : createEmptyPlan().branches;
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

  reconcileAutoSells(cand, itemById, sellPriorityByAid);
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
