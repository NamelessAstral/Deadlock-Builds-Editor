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

export const SKILL_TIER_COST = Object.freeze({ '解锁': 0, T1: 1, T2: 2, T3: 5 });
export const SKILL_TIER_ORDER = Object.freeze({ '解锁': 0, T1: 1, T2: 2, T3: 3 });

export function tierOfChange(c) {
  if (!c) return '?';
  if (c.currency_type === 2) return c.delta === -1 ? '解锁' : '?';
  if (c.delta === -1) return 'T1';
  if (c.delta === -2) return 'T2';
  if (c.delta === -5) return 'T3';
  return '?';
}

export function computeSkillPlacements(ch, isUltFn) {
  let spent = 0;
  let normalUnlockUsed = 0;
  let ultUnlocked = false;
  let lastUpgradeLevel = 0;
  const seen = new Set();
  const unlockLevelByAid = new Map();
  const out = [];

  for (const c of ch || []) {
    const aid = Number(c && c.ability_id);
    const t = tierOfChange(c);
    if (!Number.isFinite(aid) || aid <= 0 || t === '?') continue;

    // 同一 (ability_id, tier) 仅保留首次出现，忽略历史存档中的冗余重复尾巴
    const dedupKey = `${aid}:${t}`;
    if (seen.has(dedupKey)) continue;

    let L;
    if (t === '解锁') {
      const ult = !!(isUltFn && isUltFn(aid));
      if (ult) {
        if (ultUnlocked) continue;
        ultUnlocked = true;
        L = ULT_SLOT;
      } else {
        // 注意：UNLOCK_SLOTS[0] === 0 是合法值，不可用 || 兜底
        if (normalUnlockUsed >= UNLOCK_SLOTS.length) continue;
        L = UNLOCK_SLOTS[normalUnlockUsed++];
      }
      seen.add(dedupKey);
      unlockLevelByAid.set(aid, L);
    } else {
      const cost = SKILL_TIER_COST[t] || 0;
      const unlockLv = unlockLevelByAid.has(aid) ? unlockLevelByAid.get(aid) : 0;
      L = Math.max(unlockLv, lastUpgradeLevel);
      while (L < MAX_LEVEL && PROG_POINTS[L] - spent < cost) L++;
      seen.add(dedupKey);
      spent += cost;
      lastUpgradeLevel = L;
    }
    out.push({ aid, tier: t, level: L });
  }
  return out;
}

export function groupSkillPlacements(places) {
  const byKey = new Map();
  const groups = [];
  for (const p of places || []) {
    const aid = Number(p && p.aid);
    const level = Number(p && p.level);
    const tier = p && p.tier;
    if (!Number.isFinite(aid) || !Number.isFinite(level) || !tier) continue;
    const key = `${aid}:${level}`;
    let g = byKey.get(key);
    if (!g) {
      g = { aid, level, tiers: [] };
      byKey.set(key, g);
      groups.push(g);
    }
    g.tiers.push(tier);
  }
  return groups.map((g) => {
    const tiers = g.tiers.slice().sort((a, b) => (SKILL_TIER_ORDER[a] ?? 9) - (SKILL_TIER_ORDER[b] ?? 9));
    const hasUnlock = tiers.includes('解锁');
    const upgradeTiers = tiers.filter((t) => t !== '解锁');
    const totalCost = upgradeTiers.reduce((sum, t) => sum + (SKILL_TIER_COST[t] || 0), 0);
    const highestTierNum = upgradeTiers.reduce((m, t) => Math.max(m, SKILL_TIER_ORDER[t] || 0), 0);
    const kind = hasUnlock ? (upgradeTiers.length ? 'unlock-up' : 'unlock') : 'up';
    const detail = tiers.join(' + ');
    const tooltipText = totalCost > 0
      ? `${g.level} 级：${detail}（${totalCost} 点）`
      : `${g.level} 级：${detail}`;
    return {
      aid: g.aid,
      level: g.level,
      tiers,
      hasUnlock,
      upgradeTiers,
      totalCost,
      highestTierNum,
      kind,
      tooltipText,
    };
  });
}

export function placementsToSkillOrder(places) {
  const sorted = (places || [])
    .map((x, idx) => ({ x, idx }))
    .sort((a, b) => (
      (a.x.level - b.x.level)
      || ((SKILL_TIER_ORDER[a.x.tier] ?? 9) - (SKILL_TIER_ORDER[b.x.tier] ?? 9))
      || (a.idx - b.idx)
    ))
    .map((item) => item.x);
  return sorted.map((x) => {
    const delta = x.tier === '解锁' ? -1 : x.tier === 'T1' ? -1 : x.tier === 'T2' ? -2 : -5;
    const type = x.tier === '解锁' ? 2 : 1;
    return { ability_id: x.aid, currency_type: type, delta };
  });
}

export function extractSkillSequences(places, isUltFn) {
  const normalUnlockItems = [];
  let ultUnlockAid = null;
  const upgrades = [];

  for (const x of places || []) {
    const aid = Number(x && x.aid);
    const tier = x && x.tier;
    const level = Number(x && x.level);
    if (!Number.isFinite(aid) || aid <= 0 || !tier) continue;
    if (tier === '解锁') {
      if (isUltFn && isUltFn(aid)) {
        if (ultUnlockAid == null) ultUnlockAid = aid;
      } else {
        normalUnlockItems.push({ aid, level });
      }
    } else {
      upgrades.push({ aid, tier, level });
    }
  }

  normalUnlockItems.sort((a, b) => a.level - b.level);
  return {
    normalUnlocks: normalUnlockItems.map((u) => u.aid),
    ultUnlockAid,
    upgrades,
  };
}

export function simulateSkillSequences(normalUnlocks, ultUnlockAid, upgrades) {
  const places = [];
  const unlockLevelByAid = new Map();

  for (let i = 0; i < (normalUnlocks || []).length; i++) {
    const aid = Number(normalUnlocks[i]);
    const lv = UNLOCK_SLOTS[i] !== undefined ? UNLOCK_SLOTS[i] : UNLOCK_SLOTS[UNLOCK_SLOTS.length - 1];
    unlockLevelByAid.set(aid, lv);
    places.push({ aid, tier: '解锁', level: lv });
  }
  if (ultUnlockAid != null) {
    const aid = Number(ultUnlockAid);
    unlockLevelByAid.set(aid, ULT_SLOT);
    places.push({ aid, tier: '解锁', level: ULT_SLOT });
  }

  let spent = 0;
  let lastUpgradeLevel = 0;
  const maxTierByAid = new Map();

  for (const u of upgrades || []) {
    const aid = Number(u.aid);
    const tier = u.tier;
    const tNum = SKILL_TIER_ORDER[tier];
    if (!unlockLevelByAid.has(aid)) {
      return { ok: false, reason: 'not_unlocked', message: '技能尚未解锁' };
    }
    const prevTier = maxTierByAid.get(aid) || 0;
    if (tNum > prevTier + 1) {
      return { ok: false, reason: 'tier_order', message: `同一技能的 ${tier} 必须位于 T${tNum - 1} 之后` };
    }
    if (tNum <= prevTier) {
      return { ok: false, reason: 'tier_order', message: `同一技能的 ${tier} 必须位于 T${prevTier} 之前` };
    }
    const cost = SKILL_TIER_COST[tier] || 0;
    let L = Math.max(unlockLevelByAid.get(aid), lastUpgradeLevel);
    while (L < MAX_LEVEL && PROG_POINTS[L] - spent < cost) L++;
    if (PROG_POINTS[L] - spent < cost) {
      return { ok: false, reason: 'no_points', message: '技能点不足' };
    }
    spent += cost;
    lastUpgradeLevel = L;
    maxTierByAid.set(aid, tNum);
    places.push({ aid, tier, level: L });
  }

  const sortedPlaces = places
    .map((x, idx) => ({ x, idx }))
    .sort((a, b) => (
      (a.x.level - b.x.level)
      || ((SKILL_TIER_ORDER[a.x.tier] ?? 9) - (SKILL_TIER_ORDER[b.x.tier] ?? 9))
      || (a.idx - b.idx)
    ))
    .map((item) => item.x);

  return {
    ok: true,
    places: sortedPlaces,
    currencyChanges: placementsToSkillOrder(sortedPlaces),
  };
}

export function reorderSkillUnlock(places, dragAid, targetSlotIdx, isUltFn) {
  const aid = Number(dragAid);
  const { normalUnlocks, ultUnlockAid, upgrades } = extractSkillSequences(places, isUltFn);
  const fromIdx = normalUnlocks.indexOf(aid);
  if (fromIdx < 0) {
    return { ok: false, reason: 'not_movable', message: '大招固定在 7 级解锁' };
  }
  const ins = Math.max(0, Math.min(normalUnlocks.length - 1, Number(targetSlotIdx)));
  if (ins === fromIdx) {
    return { ok: false, reason: 'noop' };
  }
  const nextUnlocks = normalUnlocks.slice();
  const [moved] = nextUnlocks.splice(fromIdx, 1);
  nextUnlocks.splice(ins, 0, moved);
  return simulateSkillSequences(nextUnlocks, ultUnlockAid, upgrades);
}

function collectDominatedUpgradeKeys(places) {
  const unlockLevelByAid = new Map();
  for (const x of places || []) {
    if (x && x.tier === '解锁') {
      unlockLevelByAid.set(Number(x.aid), Number(x.level));
    }
  }
  const dominated = new Set();
  let prevUpgradeLevel = -1;
  for (const u of places || []) {
    if (!u || u.tier === '解锁') continue;
    const aid = Number(u.aid);
    const lv = Number(u.level);
    const unlockLv = unlockLevelByAid.has(aid) ? unlockLevelByAid.get(aid) : 0;
    if (prevUpgradeLevel >= 0 && lv === prevUpgradeLevel && unlockLv < lv) {
      dominated.add(`${aid}:${u.tier}`);
    }
    prevUpgradeLevel = lv;
  }
  return dominated;
}

export function reorderSkillUpgrade(places, dragAid, dragTiers, targetInsertIdx, isUltFn) {
  const aid = Number(dragAid);
  const dragSet = new Set(Array.isArray(dragTiers) ? dragTiers : [dragTiers]);
  const { normalUnlocks, ultUnlockAid, upgrades } = extractSkillSequences(places, isUltFn);
  const moving = upgrades
    .filter((u) => u.aid === aid && dragSet.has(u.tier))
    .sort((a, b) => (SKILL_TIER_ORDER[a.tier] ?? 9) - (SKILL_TIER_ORDER[b.tier] ?? 9));
  if (!moving.length) {
    return { ok: false, reason: 'not_found' };
  }
  const others = upgrades.filter((u) => !(u.aid === aid && dragSet.has(u.tier)));
  const ins = Math.max(0, Math.min(others.length, Number(targetInsertIdx)));
  const nextUpgrades = [...others.slice(0, ins), ...moving, ...others.slice(ins)];

  let sameSeq = nextUpgrades.length === upgrades.length;
  if (sameSeq) {
    for (let i = 0; i < upgrades.length; i++) {
      if (nextUpgrades[i].aid !== upgrades[i].aid || nextUpgrades[i].tier !== upgrades[i].tier) {
        sameSeq = false;
        break;
      }
    }
  }
  if (sameSeq) {
    return { ok: false, reason: 'noop' };
  }

  const sim = simulateSkillSequences(normalUnlocks, ultUnlockAid, nextUpgrades);
  if (!sim.ok) return sim;
  if (JSON.stringify(sim.currencyChanges) === JSON.stringify(placementsToSkillOrder(places))) {
    return { ok: false, reason: 'noop' };
  }
  const origDom = collectDominatedUpgradeKeys(places);
  const nextDom = collectDominatedUpgradeKeys(sim.places);
  for (const k of nextDom) {
    if (!origDom.has(k)) {
      return {
        ok: false,
        reason: 'useless_delay',
      };
    }
  }
  return sim;
}

function ensureSkillUnlocked(normalUnlocks, ultUnlockAid, targetAid, isUltFn) {
  const aid = Number(targetAid);
  let nextNormal = normalUnlocks.slice();
  let nextUlt = ultUnlockAid;
  if (isUltFn && isUltFn(aid)) {
    if (nextUlt == null) nextUlt = aid;
  } else if (!nextNormal.includes(aid)) {
    nextNormal.push(aid);
  }
  return { normalUnlocks: nextNormal, ultUnlockAid: nextUlt };
}

function sortSkillUpgradesInSlots(upgrades, aid) {
  const target = Number(aid);
  const idxs = [];
  const items = [];
  for (let i = 0; i < upgrades.length; i++) {
    if (Number(upgrades[i].aid) === target) {
      idxs.push(i);
      items.push(upgrades[i]);
    }
  }
  if (items.length <= 1) return upgrades;
  items.sort((a, b) => (SKILL_TIER_ORDER[a.tier] ?? 9) - (SKILL_TIER_ORDER[b.tier] ?? 9));
  const next = upgrades.slice();
  for (let i = 0; i < idxs.length; i++) {
    next[idxs[i]] = items[i];
  }
  return next;
}

export function swapSkillRows(places, aidA, aidB, isUltFn) {
  const a = Number(aidA);
  const b = Number(aidB);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) {
    return { ok: false, reason: 'noop' };
  }
  const { normalUnlocks, ultUnlockAid, upgrades } = extractSkillSequences(places, isUltFn);
  const aHasUnlock = normalUnlocks.includes(a) || ultUnlockAid === a;
  const bHasUnlock = normalUnlocks.includes(b) || ultUnlockAid === b;
  const aHasUp = upgrades.some((u) => Number(u.aid) === a);
  const bHasUp = upgrades.some((u) => Number(u.aid) === b);
  if (!aHasUnlock && !bHasUnlock && !aHasUp && !bHasUp) {
    return { ok: false, reason: 'noop' };
  }

  const origOrderJson = JSON.stringify(placementsToSkillOrder(places));
  const involvesUlt = !!(isUltFn && (isUltFn(a) || isUltFn(b)));

  if (!involvesUlt) {
    const nextUnlocks = normalUnlocks.map((id) => (id === a ? b : (id === b ? a : id)));
    const nextUpgrades = upgrades.map((u) => (
      Number(u.aid) === a
        ? { aid: b, tier: u.tier }
        : (Number(u.aid) === b ? { aid: a, tier: u.tier } : u)
    ));
    const sim = simulateSkillSequences(nextUnlocks, ultUnlockAid, nextUpgrades);
    if (!sim.ok) return sim;
    if (JSON.stringify(sim.currencyChanges) === origOrderJson) {
      return { ok: false, reason: 'noop' };
    }
    return { ...sim, swapKind: 'full_row' };
  }

  if (!aHasUp && !bHasUp) {
    return { ok: false, reason: 'noop' };
  }
  let nextNormal = normalUnlocks.slice();
  let nextUlt = ultUnlockAid;
  if (aHasUp) {
    const res = ensureSkillUnlocked(nextNormal, nextUlt, b, isUltFn);
    nextNormal = res.normalUnlocks;
    nextUlt = res.ultUnlockAid;
  }
  if (bHasUp) {
    const res = ensureSkillUnlocked(nextNormal, nextUlt, a, isUltFn);
    nextNormal = res.normalUnlocks;
    nextUlt = res.ultUnlockAid;
  }
  const nextUpgrades = upgrades.map((u) => (
    Number(u.aid) === a
      ? { aid: b, tier: u.tier }
      : (Number(u.aid) === b ? { aid: a, tier: u.tier } : u)
  ));
  // 涉及大招时允许 7 级自然留点，不做 useless_delay 拦截
  const sim = simulateSkillSequences(nextNormal, nextUlt, nextUpgrades);
  if (!sim.ok) return sim;
  if (JSON.stringify(sim.currencyChanges) === origOrderJson) {
    return { ok: false, reason: 'noop' };
  }
  return { ...sim, swapKind: 'upgrade_row' };
}

export function transferSkillNodeToRow(places, sourceAid, targetAid, kind, tierOrTiers, isUltFn) {
  const a = Number(sourceAid);
  const b = Number(targetAid);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) {
    return { ok: false, reason: 'noop' };
  }
  const { normalUnlocks, ultUnlockAid, upgrades } = extractSkillSequences(places, isUltFn);
  const origOrderJson = JSON.stringify(placementsToSkillOrder(places));

  // A. 纯解锁格纵拖
  if (kind === 'unlock') {
    if (isUltFn && (isUltFn(a) || isUltFn(b))) {
      return { ok: false, reason: 'not_movable' };
    }
    const idxA = normalUnlocks.indexOf(a);
    if (idxA < 0) {
      return { ok: false, reason: 'not_found' };
    }
    const nextUnlocks = normalUnlocks.slice();
    const idxB = nextUnlocks.indexOf(b);
    if (idxB >= 0) {
      const tmp = nextUnlocks[idxA];
      nextUnlocks[idxA] = nextUnlocks[idxB];
      nextUnlocks[idxB] = tmp;
    } else {
      const aHasUp = upgrades.some((u) => Number(u.aid) === a);
      if (!aHasUp) {
        nextUnlocks[idxA] = b;
      } else {
        nextUnlocks.splice(idxA, 0, b);
      }
    }
    const sim = simulateSkillSequences(nextUnlocks, ultUnlockAid, upgrades);
    if (!sim.ok) return sim;
    if (JSON.stringify(sim.currencyChanges) === origOrderJson) {
      return { ok: false, reason: 'noop' };
    }
    return { ...sim, actionKind: 'unlock_swap' };
  }

  // B. 升级格 / 合并格纵拖
  if (kind !== 'up' && kind !== 'unlock-up') {
    return { ok: false, reason: 'noop' };
  }
  const tierList = Array.isArray(tierOrTiers) ? tierOrTiers : [tierOrTiers];
  let k = 0;
  for (const t of tierList) {
    const num = SKILL_TIER_ORDER[t] || 0;
    if (num > k) k = num;
  }
  if (k < 1 || k > 3) {
    return { ok: false, reason: 'not_found' };
  }

  let maxA = 0;
  let maxB = 0;
  for (const u of upgrades) {
    const tNum = SKILL_TIER_ORDER[u.tier] || 0;
    if (Number(u.aid) === a && tNum > maxA) maxA = tNum;
    if (Number(u.aid) === b && tNum > maxB) maxB = tNum;
  }
  if (maxA < k) {
    return { ok: false, reason: 'not_found' };
  }

  // B1. 目标已有 >= k 阶：同阶互换 + 自动拉前置（双向对称）
  if (maxB >= k) {
    const kTier = `T${k}`;
    const posA = upgrades.findIndex((u) => Number(u.aid) === a && u.tier === kTier);
    const posB = upgrades.findIndex((u) => Number(u.aid) === b && u.tier === kTier);
    if (posA < 0 || posB < 0) return { ok: false, reason: 'not_found' };

    const earlyAid = posA < posB ? a : b;
    const lateAid = posA < posB ? b : a;
    const earlyPos = Math.min(posA, posB);
    const latePos = Math.max(posA, posB);

    const movedSet = new Set();
    const pullLate = [];
    for (let i = earlyPos; i < upgrades.length; i++) {
      const u = upgrades[i];
      const tNum = SKILL_TIER_ORDER[u.tier] || 0;
      if (Number(u.aid) === lateAid && tNum >= 1 && tNum <= k) {
        pullLate.push(u);
        movedSet.add(i);
      }
    }
    pullLate.sort((x, y) => (SKILL_TIER_ORDER[x.tier] ?? 9) - (SKILL_TIER_ORDER[y.tier] ?? 9));

    const pushEarly = [];
    for (let i = earlyPos; i <= latePos; i++) {
      const u = upgrades[i];
      const tNum = SKILL_TIER_ORDER[u.tier] || 0;
      if (Number(u.aid) === earlyAid && tNum >= k) {
        pushEarly.push(u);
        movedSet.add(i);
      }
    }
    pushEarly.sort((x, y) => (SKILL_TIER_ORDER[x.tier] ?? 9) - (SKILL_TIER_ORDER[y.tier] ?? 9));

    const nextUpgrades = [];
    for (let i = 0; i < earlyPos; i++) {
      nextUpgrades.push(upgrades[i]);
    }
    nextUpgrades.push(...pullLate);
    for (let i = earlyPos; i <= latePos; i++) {
      if (!movedSet.has(i)) nextUpgrades.push(upgrades[i]);
    }
    nextUpgrades.push(...pushEarly);
    for (let i = latePos + 1; i < upgrades.length; i++) {
      if (!movedSet.has(i)) nextUpgrades.push(upgrades[i]);
    }

    const sim = simulateSkillSequences(normalUnlocks, ultUnlockAid, nextUpgrades);
    if (!sim.ok) return sim;
    if (JSON.stringify(sim.currencyChanges) === origOrderJson) {
      return { ok: false, reason: 'noop' };
    }
    if (!(isUltFn && (isUltFn(a) || isUltFn(b)))) {
      const origDom = collectDominatedUpgradeKeys(places);
      const nextDom = collectDominatedUpgradeKeys(sim.places);
      for (const dk of nextDom) {
        if (!origDom.has(dk)) {
          return { ok: false, reason: 'useless_delay' };
        }
      }
    }
    return { ...sim, actionKind: 'tier_swap', tierNum: k };
  }

  // B2. 半成品最高阶转移（精确点数守恒）：maxB < k && k === maxA
  const { normalUnlocks: nextNormal, ultUnlockAid: nextUlt } = ensureSkillUnlocked(normalUnlocks, ultUnlockAid, b, isUltFn);
  if (k === maxA) {
    let nextUpgrades = upgrades.map((u) => {
      const tNum = SKILL_TIER_ORDER[u.tier] || 0;
      if (Number(u.aid) === a && tNum > maxB && tNum <= k) {
        return { aid: b, tier: u.tier };
      }
      return u;
    });
    nextUpgrades = sortSkillUpgradesInSlots(nextUpgrades, b);
    const sim = simulateSkillSequences(nextNormal, nextUlt, nextUpgrades);
    if (!sim.ok) return sim;
    if (JSON.stringify(sim.currencyChanges) === origOrderJson) {
      return { ok: false, reason: 'noop' };
    }
    return { ...sim, actionKind: 'tier_transfer', tierNum: k };
  }

  // B3. 半成品中间阶「退最高阶找零」方案 α：maxB < k && k < maxA
  const refundTierStr = `T${maxA}`;
  const refundIdx = upgrades.findIndex((u) => Number(u.aid) === a && u.tier === refundTierStr);
  if (refundIdx < 0) return { ok: false, reason: 'not_found' };
  const grantList = [];
  for (let t = maxB + 1; t <= k; t++) {
    grantList.push({ aid: b, tier: `T${t}` });
  }
  let nextUpgrades = [
    ...upgrades.slice(0, refundIdx),
    ...grantList,
    ...upgrades.slice(refundIdx + 1),
  ];
  nextUpgrades = sortSkillUpgradesInSlots(nextUpgrades, b);
  const sim = simulateSkillSequences(nextNormal, nextUlt, nextUpgrades);
  if (!sim.ok) return sim;
  if (JSON.stringify(sim.currencyChanges) === origOrderJson) {
    return { ok: false, reason: 'noop' };
  }
  return { ...sim, actionKind: 'tier_refund_transfer', tierNum: k, refundedTier: maxA };
}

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
    theme: 'warm',
    autoCheckUpdate: true,
    ignoredUpdateVersion: '',
    inspectorCollapsed: false,
    heroSort: 0,
    buildSort: 0,
    editMode: false,
    editSnapshot: null,
    skillDockOpen: false,
    audioUi: null,
    advancedUi: null,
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
    markDirty(true, { recordHistory: false });
  }

  const PAGE_TITLE = 'Deadlock 高级出装编辑器 - Bili UID 675652';
  const MAX_HISTORY = 100;
  const historyByKey = new Map(); // entry.key -> { undo: string[], redo: string[], current: string }
  const savedPayloadByKey = new Map(); // entry.key -> string
  let historyMicrotaskQueued = false;
  let historyDebounceTimer = 0;
  let pendingHistoryKey = null;

  function serializeEntryPayload(e) {
    return JSON.stringify({ title: e.title, build: e.build });
  }

  function applyEntryPayload(e, payloadJson) {
    const data = JSON.parse(payloadJson);
    e.title = data.title;
    e.build = data.build;
  }

  function ensureHistory(e) {
    let hist = historyByKey.get(e.key);
    if (!hist) {
      hist = { undo: [], redo: [], current: serializeEntryPayload(e) };
      historyByKey.set(e.key, hist);
    }
    return hist;
  }

  function discardPendingHistoryCommit() {
    historyMicrotaskQueued = false;
    if (historyDebounceTimer) {
      clearTimeout(historyDebounceTimer);
      historyDebounceTimer = 0;
    }
    pendingHistoryKey = null;
  }

  function flushHistory() {
    discardPendingHistoryCommit();
    if (!state.editMode || !state.editSnapshot) return false;
    const e = entryByKey(state.editSnapshot.entryKey);
    if (!e || !e.parsed || !e.build) return false;
    const hist = ensureHistory(e);
    const next = serializeEntryPayload(e);
    if (next === hist.current) return false;
    hist.undo.push(hist.current);
    if (hist.undo.length > MAX_HISTORY) hist.undo.shift();
    hist.current = next;
    hist.redo = [];
    return true;
  }

  function scheduleHistoryCommit({ debounceMs = 0 } = {}) {
    if (!state.editMode || !state.editSnapshot) return;
    const key = state.editSnapshot.entryKey;
    if (debounceMs > 0) {
      if (historyDebounceTimer) clearTimeout(historyDebounceTimer);
      pendingHistoryKey = key;
      historyDebounceTimer = setTimeout(() => {
        historyDebounceTimer = 0;
        if (pendingHistoryKey === key) flushHistory();
      }, debounceMs);
      return;
    }
    if (historyDebounceTimer) {
      clearTimeout(historyDebounceTimer);
      historyDebounceTimer = 0;
    }
    if (!historyMicrotaskQueued) {
      historyMicrotaskQueued = true;
      pendingHistoryKey = key;
      queueMicrotask(() => {
        if (!historyMicrotaskQueued) return;
        historyMicrotaskQueued = false;
        if (pendingHistoryKey === key) flushHistory();
      });
    }
  }

  function markDirty(flag = true, { recordHistory = true, debounceMs = 0 } = {}) {
    state.dirty = !!flag;
    if (typeof document !== 'undefined') {
      document.title = state.dirty ? `* ${PAGE_TITLE}` : PAGE_TITLE;
    }
    if (flag && recordHistory && state.editMode && state.editSnapshot) {
      scheduleHistoryCommit({ debounceMs });
    }
  }

  function setStatus(text, kind = '') {
    state.statusText = text;
    state.statusKind = kind;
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
    flushHistory();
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
    const hist = ensureHistory(e);
    hist.current = serializeEntryPayload(e);
    state.editMode = true;
    state.editSnapshot = {
      entryKey: e.key,
      entryClone: JSON.parse(JSON.stringify(e)),
      historySnapshot: {
        undo: hist.undo.slice(),
        redo: hist.redo.slice(),
        current: hist.current,
      },
      wasDirty: state.dirty,
      otherMutated: false,
    };
    return true;
  }

  function exitEditMode() {
    flushHistory();
    state.editMode = false;
    state.editSnapshot = null;
    focusBuild();
    state.pickMode = null;
  }

  function cancelEditMode() {
    if (!state.editMode) return false;
    discardPendingHistoryCommit();
    const snap = state.editSnapshot;
    if (snap && state.model && Array.isArray(state.model.entries)) {
      const idx = state.model.entries.findIndex((x) => x.key === snap.entryKey);
      if (idx >= 0) {
        state.model.entries[idx] = JSON.parse(JSON.stringify(snap.entryClone));
      }
      if (snap.historySnapshot) {
        historyByKey.set(snap.entryKey, {
          undo: snap.historySnapshot.undo.slice(),
          redo: snap.historySnapshot.redo.slice(),
          current: snap.historySnapshot.current,
        });
      }
      markDirty(Boolean(snap.wasDirty || snap.otherMutated), { recordHistory: false });
    }
    state.editMode = false;
    state.editSnapshot = null;
    focusBuild();
    state.pickMode = null;
    return true;
  }

  function canUndo(entry = currentEntry()) {
    if (!entry || !entry.parsed || !entry.build) return false;
    const hist = historyByKey.get(entry.key);
    if (!hist) return false;
    if (hist.undo.length > 0) return true;
    return !!(state.editMode && state.editSnapshot && state.editSnapshot.entryKey === entry.key && serializeEntryPayload(entry) !== hist.current);
  }

  function canRedo(entry = currentEntry()) {
    if (!entry || !entry.parsed || !entry.build) return false;
    const hist = historyByKey.get(entry.key);
    return !!(hist && hist.redo.length > 0);
  }

  function undo() {
    if (!state.editMode || !state.editSnapshot) return false;
    flushHistory();
    const e = currentEntry();
    if (!e || !e.parsed || !e.build) return false;
    const hist = historyByKey.get(e.key);
    if (!hist || hist.undo.length === 0) return false;
    const prev = hist.undo.pop();
    hist.redo.push(hist.current);
    hist.current = prev;
    applyEntryPayload(e, prev);
    state.pickMode = null;
    validateSelection();
    const snap = state.editSnapshot;
    const isCleanSaved = !snap.wasDirty && !snap.otherMutated && savedPayloadByKey.has(e.key) && savedPayloadByKey.get(e.key) === prev;
    markDirty(!isCleanSaved, { recordHistory: false });
    return true;
  }

  function redo() {
    if (!state.editMode || !state.editSnapshot) return false;
    flushHistory();
    const e = currentEntry();
    if (!e || !e.parsed || !e.build) return false;
    const hist = historyByKey.get(e.key);
    if (!hist || hist.redo.length === 0) return false;
    const next = hist.redo.pop();
    hist.undo.push(hist.current);
    hist.current = next;
    applyEntryPayload(e, next);
    state.pickMode = null;
    validateSelection();
    const snap = state.editSnapshot;
    const isCleanSaved = !snap.wasDirty && !snap.otherMutated && savedPayloadByKey.has(e.key) && savedPayloadByKey.get(e.key) === next;
    markDirty(!isCleanSaved, { recordHistory: false });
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
    markDirty(true, { recordHistory: false });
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
    markDirty(true, { recordHistory: false });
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
    markDirty(true, { recordHistory: false });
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
    markDirty(true, { recordHistory: false });
    return clone;
  }

  function deleteBuild(key) {
    if (!state.model) return;
    state.model.entries = state.model.entries.filter((x) => x.key !== key);
    historyByKey.delete(key);
    savedPayloadByKey.delete(key);
    if (state.selKey === key) {
      discardPendingHistoryCommit();
      state.selKey = null;
      state.editMode = false;
      state.editSnapshot = null;
      state.pickMode = null;
      validateSelection();
    } else if (state.editSnapshot && key !== state.editSnapshot.entryKey) {
      state.editSnapshot.otherMutated = true;
    }
    markDirty(true, { recordHistory: false });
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

  function replaceModInCategory(entry, ci, mi, abilityId, newItemMeta = null, { resetMeta = false } = {}) {
    const c = catsOf(entry && entry.build)[ci];
    if (!c || !Array.isArray(c.mods) || !c.mods[mi]) return { ok: false, reason: '槽位不存在' };
    const oldId = Number(c.mods[mi].ability_id);
    const used = usedItemMap(entry);
    const dup = used.get(Number(abilityId));
    if (dup && !(dup.ci === ci && dup.mi === mi)) {
      return { ok: false, reason: '重复装备', existing: dup };
    }
    if (resetMeta && oldId !== Number(abilityId)) {
      c.mods[mi] = { ability_id: Number(abilityId) };
    } else {
      c.mods[mi].ability_id = Number(abilityId);
      if (oldId !== Number(abilityId) && (!newItemMeta || !newItemMeta.imbue)) {
        delete c.mods[mi].imbue_target_ability_id;
      }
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

  function moveMod(entry, fromCi, fromMi, toCi, toMi, { beforeTarget = false, exactIndex = false } = {}) {
    const list = catsOf(entry && entry.build);
    const src = list[fromCi];
    const dst = list[toCi];
    if (!src || !dst || !Array.isArray(src.mods) || fromMi < 0 || fromMi >= src.mods.length) return false;
    if (!Array.isArray(dst.mods)) dst.mods = [];
    let ins;
    if (toMi == null) {
      ins = fromCi === toCi ? src.mods.length - 1 : dst.mods.length;
    } else if (exactIndex) {
      ins = Math.max(0, Math.min(fromCi === toCi ? src.mods.length - 1 : dst.mods.length, Number(toMi)));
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

  function setSellPriority(mod, val, opts) {
    if (!mod) return;
    const raw = String(val == null ? '' : val).trim();
    const n = Number(raw);
    if (!raw || !Number.isFinite(n) || n <= 0) {
      delete mod.sell_priority;
    } else {
      mod.sell_priority = Math.min(99, Math.max(1, Math.floor(n)));
    }
    markDirty(true, opts);
  }

  function setAnnotation(mod, text, opts) {
    if (!mod) return;
    const s = String(text == null ? '' : text);
    if (!s) delete mod.annotation;
    else mod.annotation = s;
    markDirty(true, opts);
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

  // ---- 技能点分配顺序（首次出现去重 + 留点时序下界） ----
  function tierCost(t) {
    return SKILL_TIER_COST[t] ?? 5;
  }

  function isUltSkill(entry, abilityId) {
    const arr = heroSkills(entry.heroId);
    const hit = arr.find((s) => Number(s.abilityId) === Number(abilityId));
    if (hit && hit.isUltimate !== undefined) return !!hit.isUltimate;
    return arr.length >= 4 && arr[3] && Number(arr[3].abilityId) === Number(abilityId);
  }

  function computePlacements(entry, ch) {
    return computeSkillPlacements(ch, (aid) => isUltSkill(entry, aid));
  }

  function placementsToOrder(places) {
    return placementsToSkillOrder(places);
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
      const unlockItem = mine.find((x) => x.tier === '解锁');
      const unlockLv = unlockItem ? unlockItem.level : 0;
      const lastUpLv = places.reduce((m, x) => (x.tier === '解锁' ? m : Math.max(m, x.level)), 0);
      level = Math.max(unlockLv, lastUpLv);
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

  function applySkillOrder(entry, currencyChanges) {
    if (!entry || !entry.build) return false;
    entry.build.details = entry.build.details || {};
    if (!Array.isArray(currencyChanges) || currencyChanges.length === 0) {
      entry.build.details.ability_order = {};
    } else {
      entry.build.details.ability_order = entry.build.details.ability_order || {};
      entry.build.details.ability_order.currency_changes = currencyChanges;
    }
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
    const places = computePlacements(entry, ch);
    const targetAid = Number(abilityId);
    const priority = ['T3', 'T2', 'T1', '解锁'];
    let targetIdx = -1;
    let targetTier = null;
    for (const tier of priority) {
      for (let i = places.length - 1; i >= 0; i--) {
        if (Number(places[i].aid) === targetAid && places[i].tier === tier) {
          targetIdx = i;
          targetTier = tier;
          break;
        }
      }
      if (targetIdx >= 0) break;
    }
    if (targetIdx < 0) return { ok: false, reason: '该技能尚未加点' };
    places.splice(targetIdx, 1);
    entry.build.details = entry.build.details || {};
    if (places.length === 0) {
      entry.build.details.ability_order = {};
    } else {
      entry.build.details.ability_order = entry.build.details.ability_order || {};
      entry.build.details.ability_order.currency_changes = placementsToOrder(places);
    }
    markDirty();
    return { ok: true, tier: targetTier };
  }

  function getSkillAllocatedState(entry, abilityId) {
    const out = { unlocked: false, upgradedTiers: new Set(), count: 0 };
    if (!entry || !entry.build) return out;
    const targetAid = Number(abilityId);
    for (const x of computePlacements(entry, changesOf(entry.build))) {
      if (Number(x.aid) !== targetAid) continue;
      out.count++;
      if (x.tier === '解锁') out.unlocked = true;
      else if (x.tier === 'T1') out.upgradedTiers.add(1);
      else if (x.tier === 'T2') out.upgradedTiers.add(2);
      else if (x.tier === 'T3') out.upgradedTiers.add(3);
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
    state.theme = (ui.theme === 'warm' || ui.theme === 'graphite' || ui.theme === 'classic')
      ? ui.theme
      : 'warm';
    state.autoCheckUpdate = ui.autoCheckUpdate !== false;
    state.ignoredUpdateVersion = typeof ui.ignoredUpdateVersion === 'string'
      ? ui.ignoredUpdateVersion.trim()
      : '';
    state.skillDockOpen = false;
    state.audioUi = (ui.audio && typeof ui.audio === 'object' && !Array.isArray(ui.audio))
      ? { ...ui.audio }
      : null;
    state.advancedUi = (ui.advanced && typeof ui.advanced === 'object' && !Array.isArray(ui.advanced))
      ? { ...ui.advanced }
      : null;
    state.pickMode = null;

    discardPendingHistoryCommit();
    historyByKey.clear();
    savedPayloadByKey.clear();
    for (const ent of json.entries || []) {
      if (ent && ent.parsed && ent.build) {
        savedPayloadByKey.set(ent.key, serializeEntryPayload(ent));
      }
    }
    state.selKey = null;
    state.editMode = false;
    state.editSnapshot = null;
    state.selection = { type: 'build', ci: -1, mi: -1 };
    markDirty(false, { recordHistory: false });

    const ok = json.entries.filter((e) => e.parsed).length;
    const hidden = json.entries.length - visibleEntries().length;
    setStatus(`已加载 ${visibleEntries().length} 条配装（隐藏 ${hidden} 条上次使用 · 可编辑 ${ok} 条）`, 'ok');
    return json;
  }

  async function saveAll() {
    if (!state.model) throw new Error('尚未加载存档');
    flushHistory();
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
    for (const ent of state.model.entries || []) {
      if (ent && ent.parsed && ent.build) {
        savedPayloadByKey.set(ent.key, serializeEntryPayload(ent));
      }
    }
    markDirty(false, { recordHistory: false });
    exitEditMode();
    const bname = json.backup ? json.backup.split(/[\\/]/).pop() : '无';
    setStatus(`已保存 · ${json.counts} 条 · 备份 ${bname} · 启动游戏后生效`, 'ok');
    return json;
  }

  function persistUi({ beacon = false } = {}) {
    try {
      const payload = {
        onlyOfficial: state.onlyOfficial,
        onlyWithBuilds: state.onlyWithBuilds,
        heroSort: state.heroSort,
        buildSort: state.buildSort,
        openGroups: state.openGroups,
        sideCollapsed: state.sideCollapsed,
        theme: state.theme,
        autoCheckUpdate: state.autoCheckUpdate !== false,
        ignoredUpdateVersion: typeof state.ignoredUpdateVersion === 'string' ? state.ignoredUpdateVersion : '',
      };
      if (state.audioUi && typeof state.audioUi === 'object') {
        payload.audio = state.audioUi;
      }
      if (state.advancedUi && typeof state.advancedUi === 'object') {
        payload.advanced = state.advancedUi;
      }
      const bodyStr = JSON.stringify(payload);
      if (beacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        navigator.sendBeacon('/api/ui', new Blob([bodyStr], { type: 'application/json' }));
        return;
      }
      fetch('/api/ui', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyStr,
        keepalive: !!beacon,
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
    canUndo,
    canRedo,
    undo,
    redo,
    flushHistory,
    validateSelection,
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
    groupSkillPlacements,
    isUltSkill,
    applySkillOrder,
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
