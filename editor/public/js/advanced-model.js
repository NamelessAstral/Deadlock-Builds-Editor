// 高级模式（高级编辑器）纯数据与经济推演引擎（零 DOM，浏览器 / Node.js 共用）

export const PROG_SOULS_NUM = [
  600, 800, 1100, 1500, 2000, 2600, 3200, 3800, 4500, 5200,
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
export const ABE_RE = /<<ABE1:([A-Za-z0-9_-]+)>>/;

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

// ---- UTF-8 Base64URL（兼容浏览器与 Node.js） ----
function utf8ToBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  const b64 = typeof btoa === 'function'
    ? btoa(bin)
    : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToUtf8(b64u) {
  const norm = String(b64u || '').replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (norm.length % 4)) % 4;
  const padded = norm + '='.repeat(padLen);
  if (typeof atob === 'function') {
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(padded, 'base64').toString('utf8');
}

function stripAbeMarkerLines(rawDesc) {
  const s = String(rawDesc == null ? '' : rawDesc).replace(/\r\n/g, '\n');
  const lines = s.split('\n').filter((line) => {
    const t = line.trim();
    if (!t) return false;
    if (t === CACHE_HEADER) return false;
    if (ABE_RE.test(t)) return false;
    return true;
  });
  return lines.join('\n').trim();
}

export function encodePlanToDesc(plan, existingDesc = '') {
  const norm = normalizePlan(plan);
  const wire = {
    v: 1,
    b: norm.branches.map((br) => [
      br.id,
      br.parentId || 0,
      br.forkAfterNodeId || 0,
      br.name || '',
      br.items.map((it) => (
        it.sellNodeId
          ? (it.sellManual ? [it.id, it.aid, it.sellNodeId, 1] : [it.id, it.aid, it.sellNodeId])
          : [it.id, it.aid]
      )),
    ]),
  };
  const b64 = utf8ToBase64Url(JSON.stringify(wire));
  const block = `${CACHE_HEADER}\n<<ABE1:${b64}>>`;
  const userPrefix = stripAbeMarkerLines(existingDesc);
  return userPrefix ? `${userPrefix}\n\n${block}` : block;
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
  const m = String(desc || '').match(ABE_RE);
  if (!m) return createEmptyPlan();
  try {
    const json = JSON.parse(base64UrlToUtf8(m[1]));
    if (!json || !Array.isArray(json.b)) return createEmptyPlan();
    const branches = json.b.map((row) => ({
      id: Number(row[0]),
      parentId: Number(row[1]) > 0 ? Number(row[1]) : null,
      forkAfterNodeId: Number(row[2]) > 0 ? Number(row[2]) : null,
      name: typeof row[3] === 'string' ? row[3] : '',
      items: Array.isArray(row[4])
        ? row[4].map((it) => ({
          id: Number(it[0]),
          aid: Number(it[1]),
          sellNodeId: it.length >= 3 && Number(it[2]) > 0 ? Number(it[2]) : null,
          sellManual: it.length >= 4 && Number(it[3]) === 1 && Number(it[2]) > 0,
        }))
        : [],
    }));
    return normalizePlan({ branches });
  } catch {
    return createEmptyPlan();
  }
}

export function findCacheCategoryIndex(cats) {
  if (!Array.isArray(cats)) return -1;
  const byMarker = cats.findIndex((c) => c && ABE_RE.test(String(c.description || '')));
  if (byMarker >= 0) return byMarker;
  return cats.findIndex((c) => c && (c.name === CACHE_CAT_NAME || c.name === 'cache'));
}

export function readPlanFromBuild(build) {
  if (!build || !build.details || !Array.isArray(build.details.mod_categories)) {
    return createEmptyPlan();
  }
  const idx = findCacheCategoryIndex(build.details.mod_categories);
  if (idx < 0) return createEmptyPlan();
  return decodePlanFromDesc(build.details.mod_categories[idx].description);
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

export function writePlanToBuild(build, plan) {
  if (!build) return false;
  const norm = normalizePlan(plan);
  build.details = build.details || {};
  if (!Array.isArray(build.details.mod_categories)) build.details.mod_categories = [];
  const cats = build.details.mod_categories;
  const idx = findCacheCategoryIndex(cats);

  if (isPlanEmpty(norm)) {
    if (idx < 0) return false;
    const cat = cats[idx];
    const cleaned = stripAbeMarkerLines(cat.description);
    cat.description = cleaned;
    if ((!cat.mods || cat.mods.length === 0) && !cleaned) {
      cats.splice(idx, 1);
    }
    return true;
  }

  const targetIdx = idx >= 0 ? idx : ensureCacheCategory(build);
  const cat = cats[targetIdx];
  cat.optional = true;
  if (!cat.name) cat.name = CACHE_CAT_NAME;
  if (!Number.isFinite(Number(cat.width)) || Number(cat.width) <= 0) cat.width = 196;
  if (!Number.isFinite(Number(cat.height)) || Number(cat.height) <= 0) cat.height = 112;
  cat.description = encodePlanToDesc(norm, cat.description);
  return true;
}

export function pruneUnusedCacheMods(build, plan) {
  if (!build || !build.details || !Array.isArray(build.details.mod_categories)) {
    return { removedCount: 0, removedCategory: false };
  }
  const cats = build.details.mod_categories;
  const idx = findCacheCategoryIndex(cats);
  if (idx < 0) return { removedCount: 0, removedCategory: false };

  const cat = cats[idx];
  const usedIds = collectPlanItemIds(plan);
  const before = Array.isArray(cat.mods) ? cat.mods.length : 0;
  cat.mods = (cat.mods || []).filter((m) => m && usedIds.has(Number(m.ability_id)));
  const removedCount = Math.max(0, before - cat.mods.length);

  let removedCategory = false;
  const norm = normalizePlan(plan);
  if (cat.mods.length === 0 && isPlanEmpty(norm) && !stripAbeMarkerLines(cat.description)) {
    cats.splice(idx, 1);
    removedCategory = true;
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
