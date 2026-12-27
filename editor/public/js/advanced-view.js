// 高级模式（高级编辑器）自由缩放平移画布与思维导图分支视图

import {
  PROG_SOULS_NUM,
  MAX_SOULS_AXIS,
  MAX_SLOTS,
  TICK_SCALES,
  TIER_ROMAN_SHORT,
  formatSouls,
  createEmptyPlan,
  clonePlan,
  isPlanEmpty,
  isPlanItemsEmpty,
  readPlanFromBuild,
  writePlanToBuild,
  findAllCacheCategoryIndices,
  getCacheDescMaxBytes,
  ensureCacheCategory,
  collectPlanItemIds,
  collectMissingPlanItemIds,
  restoreMissingPlanModsToCache,
  pruneUnusedCacheMods,
  pruneRemovedPlanCacheMods,
  simulatePlan,
  planAddItem,
  planRemoveNode,
  planRemoveNodes,
  planRemoveAidEverywhere,
  planForkBranch,
  planRenameBranch,
  planDeleteBranch,
  planSetNodeSell,
  planClearItems,
  planSetNodesCore,
  planToggleNodeCore,
  getMarkedSkillTiers,
  planSetSkillTierMark,
  planToggleSkillTierMark,
  planSetSkillTiersMark,
  planClearSkillMarks,
  planSwapSkillMarks,
  planTransferSkillMarks,
  pruneOrphanSkillMarks,
  planMoveNode,
  planMergeBranch,
  planUnmergeBranch,
  checkMergeEligibility,
  findAttachableVariantTracks,
  planAttachAsContinuation,
  planSwapWithParent,
  planReplaceNodes,
  willRemoveNodeDetachContinuations,
  getTrackRootId,
  getTrackBranchIds,
  getBranchDisplayName,
  getMergedVariantSpan,
  getVariantGroupsOnBranch,
  normalizeActiveVariants,
  activateVariantChoice,
  resolveEffectiveActivePath,
  findOccupyingUpgradeForNode,
  findItemOnBranchPath,
  getSkillStateAtLevel,
  getBranchNodeChain,
  getBranchSnapshotAtSouls,
  resolveItemHoverSnapshot,
  computeAbilityModifiersAtSnapshot,
  computeItemModifiersAtSnapshot,
  soulsToBoonLevel,
  computeRemainingSkillPoints,
  collectBranchAncestorIds,
  collectActiveBranchItemIds,
  getItem,
} from './advanced-model.js';
import {
  groupSkillPlacements,
  PROG_POINTS,
  ULT_SLOT,
  UNLOCK_SLOTS,
  SKILL_TIER_ORDER,
  reorderSkillUnlock,
  reorderSkillUpgrade,
  swapSkillRows,
  transferSkillNodeToRow,
} from './build-store.js';

function getAllocFromPlaces(places, aid) {
  const target = Number(aid);
  let unlocked = false;
  const upgradedTiers = new Set();
  for (const p of places || []) {
    if (Number(p.aid) !== target) continue;
    if (p.tier === '解锁') unlocked = true;
    else {
      const tNum = SKILL_TIER_ORDER[p.tier];
      if (tNum >= 1 && tNum <= 3) upgradedTiers.add(tNum);
    }
  }
  return { unlocked, upgradedTiers };
}

const BASE_PX_PER_SOUL = 0.13; // 1.0x 时 0.8k = 104px, 76.8k = 9984px
const MIN_AXIS_ZOOM = 0.12;
const MAX_AXIS_ZOOM = 3.2;
const MIN_UI_SCALE = 0.5;
const MAX_UI_SCALE = 1.6;
const DEFAULT_UI_SCALE = 1.0;
const MIN_PART_SCALE = 0.5;
const MAX_PART_SCALE = 2.0;
const DEFAULT_PART_SCALE = 1.0;
const PART_SCALE_KEYS = [
  'soulsScale',
  'boonScale',
  'skillIconScale',
  'itemScale',
  'sellChipScale',
  'nodeToolScale',
  'catSpendScale',
  'starScale',
  'priceDeltaScale',
  'branchNameScale',
  'hoverSoulScale',
  'cursorSoulScale',
];
const SCALE_CHANNELS = [
  { key: 'uiScale', label: '整体', min: 50, max: 160, isMaster: true },
  { key: 'soulsScale', label: '魂魄', min: 50, max: 200 },
  { key: 'boonScale', label: '技能/等级', min: 50, max: 200 },
  { key: 'skillIconScale', label: '技能图标', min: 50, max: 200 },
  { key: 'itemScale', label: '物品', min: 50, max: 200 },
  { key: 'sellChipScale', label: '汰换角标', min: 50, max: 200 },
  { key: 'nodeToolScale', label: '汰换与分叉按钮', min: 50, max: 200 },
  { key: 'catSpendScale', label: '三系投资', min: 50, max: 200 },
  { key: 'starScale', label: '4.8k 标记', min: 50, max: 200 },
  { key: 'priceDeltaScale', label: '价格增量', min: 50, max: 200 },
  { key: 'branchNameScale', label: '分支名称', min: 50, max: 200 },
  { key: 'hoverSoulScale', label: '物品卡与技能点对应魂魄', min: 50, max: 200 },
  { key: 'cursorSoulScale', label: '游标魂魄数值', min: 50, max: 200 },
];
const BOON_MODES = ['remaining', 'points', 'level'];
const BOON_MODE_LABELS = {
  remaining: '技能点余量',
  points: '技能点总数',
  level: '恩赐等级',
};
const ORIGIN_X = 252;
const BASE_LANE_H = 158;
const BASE_TOP_PAD = 64;
const BASE_STAGGER_STEP_Y = 30;
const BASE_CARD_COLLISION_W = 86;
const BASE_AXIS_TO_LANE0_GAP = 66;
const BASE_SKILL_AREA_OFFSET = 48; // 紧贴魂魄轴，同时为轴上技能图标与恩赐数字留出余量（仍预留时间带扩展位）
const BASE_SKILL_ROW_H = 58;
const MIN_DOCK_H = 320;
const DEFAULT_DOCK_H = 536;

const STAR_COLORS = {
  Weapon: '#EC9719',
  Vitality: '#7BBA1D',
  Spirit: '#CE90FF',
};

const CAT_LABELS = {
  Weapon: '武器',
  Vitality: '活力',
  Spirit: '元灵',
};

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function soulsToX(souls, axisZoom = 1, originX = ORIGIN_X) {
  return originX + Math.max(0, Number(souls) || 0) * (BASE_PX_PER_SOUL * axisZoom);
}

function estimateTextWidthPx(text) {
  let w = 0;
  for (const ch of String(text || '')) {
    w += ch.charCodeAt(0) > 0x2ff ? 16.5 : 9.5;
  }
  return w;
}

function computeSkillOriginMetrics(rows, uiScale) {
  let maxBtnBaseW = 122;
  for (const s of rows || []) {
    const nameW = Math.max(58, estimateTextWidthPx(s.name || s.abilityId || ''));
    const btnW = 44 + 8 + Math.ceil(nameW) + 20;
    if (btnW > maxBtnBaseW) maxBtnBaseW = btnW;
  }
  const stickyW = Math.ceil(maxBtnBaseW * uiScale) + 24;
  const originX = stickyW + Math.round(30 * uiScale);
  return { stickyW, originX };
}

function makeStarSvg(cat, kind) {
  const fill = STAR_COLORS[cat] || '#FFEFD7';
  const label = `${CAT_LABELS[cat] || cat} 4.8k ${kind === 'loss' ? '跌破失效' : '达成'}`;
  const starPath = 'M10 1.4 L12.6 6.8 L18.6 7.6 L14.2 11.8 L15.3 17.8 L10 14.9 L4.7 17.8 L5.8 11.8 L1.4 7.6 L7.4 6.8 Z';
  if (kind === 'loss') {
    return `
      <svg class="adv-star-ico is-loss" viewBox="0 0 20 20" aria-label="${esc(label)}">
        <path d="${starPath}" fill="${fill}" fill-opacity="0.34" stroke="${fill}" stroke-width="1.2"/>
        <line x1="3" y1="3" x2="17" y2="17" stroke="#10130D" stroke-width="4.2" stroke-linecap="round"/>
        <line x1="3" y1="3" x2="17" y2="17" stroke="#FF6B5B" stroke-width="2.2" stroke-linecap="round"/>
      </svg>`;
  }
  return `
    <svg class="adv-star-ico is-gain" viewBox="0 0 20 20" aria-label="${esc(label)}">
      <path d="${starPath}" fill="${fill}" stroke="#10130D" stroke-width="1.3" stroke-linejoin="round"/>
    </svg>`;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function buildRibbonMetrics(br, lm, laneMeta, originX, uiScale) {
  const ribbonW = 40 * uiScale;
  const borderW = 2.6 * uiScale;
  const headLen = 36 * uiScale;
  const headHalfH = 37 * uiScale;

  let r = 0;
  let curveEndX = originX;
  let parentRailY = lm.railY;
  let riserX = null;
  let downRiserX = null;
  let downStartX = null;
  let dirY = 0;
  let continuesParentRiser = false;
  let neckX;
  let tipX;
  let shaftD;
  let borderShaftD;
  let hitShaftD;
  let headPoints = '';
  const isMerged = br.parentId != null && br.mergeAfterNodeId != null;

  if (br.parentId == null) {
    neckX = Math.max(originX + 48 * uiScale, lm.maxX - headLen);
    tipX = neckX + headLen;
    shaftD = `M ${originX} ${lm.railY} L ${neckX + 2} ${lm.railY}`;
    borderShaftD = `M ${originX - borderW} ${lm.railY} L ${neckX + 1} ${lm.railY}`;
    hitShaftD = `M ${originX} ${lm.railY} L ${neckX} ${lm.railY}`;
    headPoints = `${neckX},${lm.railY - headHalfH} ${tipX},${lm.railY} ${neckX},${lm.railY + headHalfH}`;
  } else {
    const pm = laneMeta.get(br.parentId) || laneMeta.get(1);
    parentRailY = pm ? pm.railY : (lm.railY + BASE_LANE_H * uiScale);
    const dy = Math.abs(parentRailY - lm.railY);
    dirY = lm.railY < parentRailY ? -1 : 1;
    r = Math.min(30 * uiScale, Math.max(10 * uiScale, dy * 0.42));
    riserX = lm.forkX + r;
    curveEndX = lm.forkX + 2 * r;
    continuesParentRiser = !!(
      pm
      && pm.branch
      && pm.branch.parentId != null
      && br.forkAfterNodeId == null
      && Math.abs(lm.forkX - pm.forkX) < 1
    );
    const curveSegs = continuesParentRiser
      ? `L ${riserX} ${lm.railY - dirY * r} Q ${riserX} ${lm.railY} ${curveEndX} ${lm.railY}`
      : `Q ${riserX} ${parentRailY} ${riserX} ${parentRailY + dirY * r} L ${riserX} ${lm.railY - dirY * r} Q ${riserX} ${lm.railY} ${curveEndX} ${lm.railY}`;
    const curvePrefix = continuesParentRiser
      ? `M ${riserX} ${parentRailY - dirY * r} ${curveSegs}`
      : `M ${lm.forkX} ${parentRailY} ${curveSegs}`;
    const atRootOrigin = !continuesParentRiser && br.forkAfterNodeId == null && Math.abs(lm.forkX - originX) < 0.5;
    const borderPrefix = atRootOrigin
      ? `M ${lm.forkX - borderW} ${parentRailY} L ${lm.forkX} ${parentRailY} ${curveSegs}`
      : curvePrefix;

    if (isMerged) {
      const mergeTargetX = lm.mergeX != null ? lm.mergeX : lm.maxX;
      const minJoinX = curveEndX + 2 * r + 12 * uiScale;
      const joinX = Math.max(minJoinX, mergeTargetX);
      downRiserX = joinX - r;
      downStartX = joinX - 2 * r;
      const downCurve = `Q ${downRiserX} ${lm.railY} ${downRiserX} ${lm.railY - dirY * r} L ${downRiserX} ${parentRailY + dirY * r} Q ${downRiserX} ${parentRailY} ${joinX} ${parentRailY}`;
      neckX = joinX;
      tipX = joinX;
      shaftD = `${curvePrefix} L ${downStartX} ${lm.railY} ${downCurve}`;
      borderShaftD = `${borderPrefix} L ${downStartX} ${lm.railY} ${downCurve}`;
      hitShaftD = shaftD;
      headPoints = '';
    } else {
      neckX = Math.max(curveEndX + 16 * uiScale, lm.maxX - headLen);
      tipX = neckX + headLen;
      shaftD = `${curvePrefix} L ${neckX + 2} ${lm.railY}`;
      borderShaftD = `${borderPrefix} L ${neckX + 1} ${lm.railY}`;
      hitShaftD = `${curvePrefix} L ${neckX} ${lm.railY}`;
      headPoints = `${neckX},${lm.railY - headHalfH} ${tipX},${lm.railY} ${neckX},${lm.railY + headHalfH}`;
    }
  }

  return {
    isMerged,
    continuesParentRiser,
    ribbonW,
    borderW,
    headLen,
    headHalfH,
    r,
    curveEndX,
    riserX,
    downRiserX,
    downStartX,
    dirY,
    neckX,
    tipX,
    railY: lm.railY,
    parentRailY,
    shaftD,
    borderShaftD,
    hitShaftD,
    headPoints,
  };
}

export function trimSharedVerticalHits(sim, laneMeta, uiScale) {
  if (!sim || !Array.isArray(sim.branches) || !laneMeta) return;
  const nonRoots = [];
  for (const br of sim.branches) {
    if (br.parentId == null) continue;
    const lm = laneMeta.get(br.id);
    if (!lm || !lm.ribbon) continue;
    nonRoots.push({ br, lm, rm: lm.ribbon });
  }
  const yOverlaps = (a, b) => {
    const aMin = Math.min(a.railY, a.parentRailY);
    const aMax = Math.max(a.railY, a.parentRailY);
    const bMin = Math.min(b.railY, b.parentRailY);
    const bMax = Math.max(b.railY, b.parentRailY);
    return Math.min(aMax, bMax) - Math.max(aMin, bMin) > 2;
  };

  for (const cur of nonRoots) {
    const { lm, rm } = cur;
    const r = rm.r;
    const dirY = rm.dirY || -1;
    let startPart;

    if (rm.riserX != null) {
      const sharingLeft = nonRoots.filter((o) => (
        o !== cur
        && o.rm.riserX != null
        && Math.abs(o.rm.riserX - rm.riserX) <= 2
        && yOverlaps(o.rm, rm)
      ));
      const hasHigherLeft = sharingLeft.some((o) => o.rm.railY < lm.railY);
      const lowerLeft = sharingLeft.filter((o) => lm.railY < o.rm.railY && o.rm.railY < rm.parentRailY);
      if (hasHigherLeft) {
        startPart = `M ${rm.curveEndX} ${lm.railY}`;
      } else if (lowerLeft.length) {
        const highestLowerRailY = Math.min(...lowerLeft.map((o) => o.rm.railY));
        const yStart = highestLowerRailY - rm.ribbonW * 0.5 - 4 * uiScale;
        if (yStart > lm.railY + r) {
          startPart = `M ${rm.riserX} ${yStart} L ${rm.riserX} ${lm.railY + r} Q ${rm.riserX} ${lm.railY} ${rm.curveEndX} ${lm.railY}`;
        } else {
          startPart = `M ${rm.curveEndX} ${lm.railY}`;
        }
      } else if (rm.continuesParentRiser) {
        const yStart = rm.parentRailY + dirY * (rm.ribbonW * 0.5 + 4 * uiScale);
        if (yStart > lm.railY + r) {
          startPart = `M ${rm.riserX} ${yStart} L ${rm.riserX} ${lm.railY + r} Q ${rm.riserX} ${lm.railY} ${rm.curveEndX} ${lm.railY}`;
        } else {
          startPart = `M ${rm.curveEndX} ${lm.railY}`;
        }
      } else {
        startPart = `M ${lm.forkX} ${rm.parentRailY} Q ${rm.riserX} ${rm.parentRailY} ${rm.riserX} ${rm.parentRailY + dirY * r} L ${rm.riserX} ${lm.railY - dirY * r} Q ${rm.riserX} ${lm.railY} ${rm.curveEndX} ${lm.railY}`;
      }
    } else {
      startPart = `M ${rm.curveEndX} ${lm.railY}`;
    }

    if (rm.isMerged && rm.downRiserX != null && rm.downStartX != null) {
      const sharingRight = nonRoots.filter((o) => (
        o !== cur
        && o.rm.isMerged
        && o.rm.downRiserX != null
        && Math.abs(o.rm.downRiserX - rm.downRiserX) <= 2
        && yOverlaps(o.rm, rm)
      ));
      const hasHigherRight = sharingRight.some((o) => o.rm.railY < lm.railY);
      const lowerRight = sharingRight.filter((o) => lm.railY < o.rm.railY && o.rm.railY < rm.parentRailY);
      let endPart;
      if (hasHigherRight) {
        endPart = `L ${rm.downStartX} ${lm.railY}`;
      } else if (lowerRight.length) {
        const highestLowerRailY = Math.min(...lowerRight.map((o) => o.rm.railY));
        const yEnd = highestLowerRailY - rm.ribbonW * 0.5 - 4 * uiScale;
        if (yEnd > lm.railY + r) {
          endPart = `L ${rm.downStartX} ${lm.railY} Q ${rm.downRiserX} ${lm.railY} ${rm.downRiserX} ${lm.railY + r} L ${rm.downRiserX} ${yEnd}`;
        } else {
          endPart = `L ${rm.downStartX} ${lm.railY}`;
        }
      } else {
        endPart = `L ${rm.downStartX} ${lm.railY} Q ${rm.downRiserX} ${lm.railY} ${rm.downRiserX} ${lm.railY - dirY * r} L ${rm.downRiserX} ${rm.parentRailY + dirY * r} Q ${rm.downRiserX} ${rm.parentRailY} ${rm.tipX} ${rm.parentRailY}`;
      }
      rm.hitShaftD = `${startPart} ${endPart}`;
    } else {
      rm.hitShaftD = `${startPart} L ${rm.neckX} ${lm.railY}`;
    }
  }
}

function getBranchChain(plan, targetBranchId) {
  const chain = [];
  let cur = plan.branches.find((b) => b.id === Number(targetBranchId));
  const seen = new Set();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.push(cur);
    cur = cur.parentId != null ? plan.branches.find((b) => b.id === cur.parentId) : null;
  }
  chain.reverse();
  return chain;
}

export function buildCompositePathGeometry(sim, laneMeta, targetBranchId, activeVariants, originX, uiScale, axisZoom = 1, nodePosMap = null) {
  if (!sim || !sim.plan) return null;
  const plan = sim.plan;
  const activeSet = normalizeActiveVariants(plan, activeVariants);
  const byId = new Map(plan.branches.map((b) => [b.id, b]));
  let tailBr = byId.get(Number(targetBranchId)) || byId.get(1);
  if (!tailBr) return null;
  if (tailBr.mergeAfterNodeId != null && byId.has(tailBr.parentId)) {
    tailBr = byId.get(tailBr.parentId);
  }
  const chain = getBranchChain(plan, tailBr.id);
  if (!chain.length) return null;
  const firstLm = laneMeta.get(chain[0].id);
  const tailLm = laneMeta.get(chain[chain.length - 1].id);
  if (!firstLm || !firstLm.ribbon || !tailLm || !tailLm.ribbon) return null;

  const effSteps = [{ br: chain[0], exitAfterNodeId: null }];
  for (let i = 1; i < chain.length; i++) {
    const cur = chain[i];
    const top = effSteps[effSteps.length - 1];
    const curLm = laneMeta.get(cur.id);
    const topLm = laneMeta.get(top.br.id);
    if (
      effSteps.length >= 2
      && cur.forkAfterNodeId == null
      && curLm
      && topLm
      && Math.abs(curLm.forkX - topLm.forkX) < 1
    ) {
      // 沿同一竖线直上，保留最底层脱离前驱轨道时的 exitAfterNodeId（确保前驱上的已激活合并变体仍被完整包含）
      top.br = cur;
    } else {
      effSteps.push({ br: cur, exitAfterNodeId: cur.forkAfterNodeId });
    }
  }

  const { ribbonW, borderW } = tailLm.ribbon;
  const borderParts = [`M ${originX - borderW} ${firstLm.railY}`];
  const fillParts = [`M ${originX} ${firstLm.railY}`];
  let curX = originX;
  let lastY = firstLm.railY;

  for (let i = 0; i < effSteps.length; i++) {
    const br = effSteps[i].br;
    const lm = laneMeta.get(br.id);
    if (!lm || !lm.ribbon) continue;
    const nextStep = effSteps[i + 1] || null;
    const nextBr = nextStep ? nextStep.br : null;
    const nextLm = nextBr ? laneMeta.get(nextBr.id) : null;
    const stopX = nextLm ? nextLm.forkX : lm.ribbon.neckX;

    if (i > 0) {
      const prevLm = laneMeta.get(effSteps[i - 1].br.id);
      if (prevLm && prevLm.ribbon) {
        const fx = lm.forkX;
        const r = lm.ribbon.r;
        const riserX = fx + r;
        const dirY = lm.railY < prevLm.railY ? -1 : 1;
        const cEnd = fx + 2 * r;
        const pre = `L ${fx} ${prevLm.railY}`;
        const curve = `Q ${riserX} ${prevLm.railY} ${riserX} ${prevLm.railY + dirY * r} L ${riserX} ${lm.railY - dirY * r} Q ${riserX} ${lm.railY} ${cEnd} ${lm.railY}`;
        borderParts.push(pre, curve);
        fillParts.push(pre, curve);
        curX = cEnd;
        lastY = lm.railY;
      }
    }

    // 沿本分支按结构索引精确筛选已激活的合并变体 S 弯绕行路段（避免同分叉点误拼）
    let activeMerged;
    if (nextStep != null && nextStep.exitAfterNodeId == null) {
      activeMerged = [];
    } else {
      const stopIdx = nextStep != null
        ? br.items.findIndex((it) => it.id === nextStep.exitAfterNodeId)
        : Infinity;
      activeMerged = plan.branches
        .filter((c) => c.parentId === br.id && c.mergeAfterNodeId != null && activeSet.has(c.id))
        .map((c) => ({ c, sp: getMergedVariantSpan(plan, c), cm: laneMeta.get(c.id) }))
        .filter((x) => x.sp && x.cm && x.cm.ribbon && x.sp.endIdx <= stopIdx)
        .sort((a, b) => a.sp.startIdx - b.sp.startIdx);
    }

    for (const { cm } of activeMerged) {
      const rm = cm.ribbon;
      const segPre = cm.forkX >= curX ? `L ${cm.forkX} ${lm.railY}` : `M ${cm.forkX} ${lm.railY}`;
      // 使用变体自己的 shaftD（去掉开头的 M fx py，接在当前路径后）
      const subD = rm.shaftD.replace(/^M\s+[^\s]+\s+[^\s]+\s+/, '');
      borderParts.push(segPre, subD);
      fillParts.push(segPre, subD);
      curX = rm.tipX;
      lastY = lm.railY;
    }

    if (nextBr) {
      if (stopX >= curX) {
        borderParts.push(`L ${stopX} ${lm.railY}`);
        fillParts.push(`L ${stopX} ${lm.railY}`);
        curX = stopX;
      }
    } else {
      const pMeta = sim.branchParentMeta && sim.branchParentMeta.get(br.id);
      if (pMeta && pMeta.parentCutoff) {
        const lastValidPos = pMeta.lastValidNodeId != null && nodePosMap
          ? nodePosMap.get(pMeta.lastValidNodeId)
          : null;
        const lastValidSn = pMeta.lastValidNodeId != null ? sim.nodeMap.get(pMeta.lastValidNodeId) : null;
        const lastValidX = lastValidPos
          ? lastValidPos.cx + 52 * uiScale
          : (lastValidSn ? soulsToX(lastValidSn.xSouls, axisZoom, originX) + 52 * uiScale : curX);
        const stopValidX = Math.max(curX, lastValidX);
        if (stopValidX > curX) {
          borderParts.push(`L ${stopValidX} ${lm.railY}`);
          fillParts.push(`L ${stopValidX} ${lm.railY}`);
        }
        return {
          borderShaftD: borderParts.join(' '),
          shaftD: fillParts.join(' '),
          headPoints: '',
          ribbonW,
          borderW,
        };
      }
      borderParts.push(`L ${lm.ribbon.neckX + 1} ${lm.railY}`);
      fillParts.push(`L ${lm.ribbon.neckX + 2} ${lm.railY}`);
      lastY = lm.railY;
    }
  }
  void lastY;
  return {
    borderShaftD: borderParts.join(' '),
    shaftD: fillParts.join(' '),
    headPoints: tailLm.ribbon.headPoints,
    ribbonW,
    borderW,
  };
}

function buildHoverPathGeometry(plan, laneMeta, targetBranchId, originX, uiScale, activeVariants = null, sim = null, axisZoom = 1, nodePosMap = null) {
  const byId = new Map(plan.branches.map((b) => [b.id, b]));
  const targetBr = byId.get(Number(targetBranchId));
  if (sim && targetBr && (targetBr.mergeAfterNodeId != null || targetBr.continuationOfId != null)) {
    const hoverAv = activateVariantChoice(plan, activeVariants, targetBr.id).activeVariants;
    const parentId = targetBr.mergeAfterNodeId != null ? targetBr.parentId : targetBr.id;
    return buildCompositePathGeometry(sim, laneMeta, parentId, hoverAv, originX, uiScale, axisZoom, nodePosMap);
  }
  if (sim && targetBr && targetBr.mergeAfterNodeId == null) {
    return buildCompositePathGeometry(sim, laneMeta, targetBr.id, activeVariants, originX, uiScale, axisZoom, nodePosMap);
  }
  const chain = getBranchChain(plan, targetBranchId);
  if (!chain.length) return null;
  const targetLm = laneMeta.get(chain[chain.length - 1].id);
  if (!targetLm || !targetLm.ribbon) return null;

  if (chain.length === 1) {
    const rm = targetLm.ribbon;
    return {
      borderShaftD: rm.borderShaftD,
      shaftD: rm.shaftD,
      headPoints: rm.headPoints,
      ribbonW: rm.ribbonW,
      borderW: rm.borderW,
    };
  }

  const firstLm = laneMeta.get(chain[0].id);
  if (!firstLm || !firstLm.ribbon) return null;
  const { ribbonW, borderW } = targetLm.ribbon;
  const borderParts = [];
  const fillParts = [];

  borderParts.push(`M ${originX - borderW} ${firstLm.railY}`);
  fillParts.push(`M ${originX} ${firstLm.railY}`);

  const effChain = [chain[0]];
  for (let i = 1; i < chain.length; i++) {
    const cur = chain[i];
    const top = effChain[effChain.length - 1];
    const curLm = laneMeta.get(cur.id);
    const topLm = laneMeta.get(top.id);
    if (
      effChain.length >= 2
      && cur.forkAfterNodeId == null
      && curLm
      && topLm
      && Math.abs(curLm.forkX - topLm.forkX) < 1
    ) {
      effChain[effChain.length - 1] = cur;
    } else {
      effChain.push(cur);
    }
  }

  let curX = originX;
  for (let i = 1; i < effChain.length; i++) {
    const prevLm = laneMeta.get(effChain[i - 1].id);
    const curLm = laneMeta.get(effChain[i].id);
    if (!prevLm || !curLm || !curLm.ribbon) continue;
    const rm = curLm.ribbon;
    const fx = curLm.forkX;
    const r = rm.r;
    const riserX = fx + r;
    const dirY = curLm.railY < prevLm.railY ? -1 : 1;
    const curveEndX = fx + 2 * r;

    const segPre = fx >= curX
      ? `L ${fx} ${prevLm.railY}`
      : `M ${fx} ${prevLm.railY}`;
    const curve = `Q ${riserX} ${prevLm.railY} ${riserX} ${prevLm.railY + dirY * r} L ${riserX} ${curLm.railY - dirY * r} Q ${riserX} ${curLm.railY} ${curveEndX} ${curLm.railY}`;
    borderParts.push(segPre, curve);
    fillParts.push(segPre, curve);
    curX = curveEndX;
  }

  borderParts.push(`L ${targetLm.ribbon.neckX + 1} ${targetLm.railY}`);
  fillParts.push(`L ${targetLm.ribbon.neckX + 2} ${targetLm.railY}`);

  return {
    borderShaftD: borderParts.join(' '),
    shaftD: fillParts.join(' '),
    headPoints: targetLm.ribbon.headPoints,
    ribbonW,
    borderW,
  };
}

function renderSvgHoverRibbon(layerEl, geom, uiScale) {
  if (!layerEl) return;
  while (layerEl.firstChild) layerEl.removeChild(layerEl.firstChild);
  if (!geom) return;

  const mk = (tag, attrs) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  };

  const shadowG = mk('g', {
    class: 'adv-ribbon-shadow',
    transform: `translate(${-4 * uiScale}, ${4 * uiScale})`,
  });
  shadowG.appendChild(mk('path', {
    d: geom.borderShaftD,
    'stroke-width': geom.ribbonW + geom.borderW * 2,
  }));
  if (geom.headPoints) {
    shadowG.appendChild(mk('polygon', {
      points: geom.headPoints,
      'stroke-width': geom.borderW * 2,
    }));
  }
  layerEl.appendChild(shadowG);

  layerEl.appendChild(mk('path', {
    class: 'adv-ribbon-border',
    d: geom.borderShaftD,
    'stroke-width': geom.ribbonW + geom.borderW * 2,
  }));
  if (geom.headPoints) {
    layerEl.appendChild(mk('polygon', {
      class: 'adv-ribbon-head-border',
      points: geom.headPoints,
      'stroke-width': geom.borderW * 2,
    }));
  }
  layerEl.appendChild(mk('path', {
    class: 'adv-ribbon-fill',
    d: geom.shaftD,
    'stroke-width': geom.ribbonW,
  }));
  if (geom.headPoints) {
    layerEl.appendChild(mk('polygon', {
      class: 'adv-ribbon-head-fill',
      points: geom.headPoints,
    }));
  }
}

export function createAdvancedController({
  store,
  itemById,
  shopMeta = null,
  skillDetailsMap,
  tooltip,
  abilityTooltip,
  audio,
  showToast,
  askConfirm,
  openCustomContextMenu,
  closeContextMenu,
  syncDockSpacer,
  onToggleEditMode,
  onCancelEditMode,
  onExitAdvanced,
  onClearSkillOrder,
  onPlanCommitted,
  onSourceHighlightPulse,
  onReplaceSourceChange,
  onConfigChange,
  isItemDisabledForHero,
  createItemCard,
  getEls,
}) {
  const viewState = {
    dockHeightPx: DEFAULT_DOCK_H,
    axisZoom: 1.0,
    uiScale: DEFAULT_UI_SCALE,
    soulsScale: DEFAULT_PART_SCALE,
    boonScale: DEFAULT_PART_SCALE,
    skillIconScale: DEFAULT_PART_SCALE,
    itemScale: DEFAULT_PART_SCALE,
    sellChipScale: DEFAULT_PART_SCALE,
    nodeToolScale: DEFAULT_PART_SCALE,
    catSpendScale: DEFAULT_PART_SCALE,
    starScale: DEFAULT_PART_SCALE,
    priceDeltaScale: DEFAULT_PART_SCALE,
    branchNameScale: DEFAULT_PART_SCALE,
    hoverSoulScale: DEFAULT_PART_SCALE,
    cursorSoulScale: DEFAULT_PART_SCALE,
    panX: 0,
    panY: 0,
    curSkillTop: 0,
    cameraEntryKey: null,
    prevAxisY: null,
    prevOriginX: null,
    curOriginX: ORIGIN_X,
    tickScaleIdx: 3,        // 0=1x(0.8k), 1=2x(1.6k), 2=3x(3.2k), 3=4x(6.4k)
    boonMode: 'remaining',  // 'remaining' | 'points' | 'level'
    showPriceTicks: false,
    showBoonTicks: true,
    showAxisSkills: false,
    showPriceDelta: true,
    activeBranchId: 1,
    activeVariants: new Set(),
    selectedNodes: { branchId: null, nodeIds: [], anchorNodeId: null },
    replaceSourceAids: [],
    replaceSourceAnchor: null,
    editingBranchId: null,
    pickingSellForNodeId: null,
    hoveredNodeId: null,
    hoveredStarNodeId: null,
    hoveredBranchId: null,
    hoveredParentNodeId: null,
    draggingSkill: null,
    progressCursor: null, // null | { itemSouls, soulSouls, separated }
  };

  function getPersistedConfig() {
    return {
      dockHeightPx: viewState.dockHeightPx,
      axisZoom: Math.round(viewState.axisZoom * 10000) / 10000,
      uiScale: Math.round(viewState.uiScale * 1000) / 1000,
      soulsScale: Math.round(viewState.soulsScale * 1000) / 1000,
      boonScale: Math.round(viewState.boonScale * 1000) / 1000,
      skillIconScale: Math.round(viewState.skillIconScale * 1000) / 1000,
      itemScale: Math.round(viewState.itemScale * 1000) / 1000,
      sellChipScale: Math.round(viewState.sellChipScale * 1000) / 1000,
      nodeToolScale: Math.round(viewState.nodeToolScale * 1000) / 1000,
      catSpendScale: Math.round(viewState.catSpendScale * 1000) / 1000,
      starScale: Math.round(viewState.starScale * 1000) / 1000,
      priceDeltaScale: Math.round(viewState.priceDeltaScale * 1000) / 1000,
      branchNameScale: Math.round(viewState.branchNameScale * 1000) / 1000,
      hoverSoulScale: Math.round(viewState.hoverSoulScale * 1000) / 1000,
      cursorSoulScale: Math.round(viewState.cursorSoulScale * 1000) / 1000,
      tickScaleIdx: viewState.tickScaleIdx,
      boonMode: viewState.boonMode,
      showPriceTicks: !!viewState.showPriceTicks,
      showBoonTicks: !!viewState.showBoonTicks,
      showAxisSkills: !!viewState.showAxisSkills,
      showPriceDelta: !!viewState.showPriceDelta,
    };
  }

  function applyScaleCssVars(worldEl) {
    if (!worldEl) return;
    const ui = viewState.uiScale;
    const round3 = (v) => Math.round(v * 1000) / 1000;
    const itemRatioBase = viewState.itemScale || 1;
    worldEl.style.setProperty('--adv-ui-scale', String(ui));
    worldEl.style.setProperty('--adv-souls-scale', String(round3(ui * viewState.soulsScale)));
    worldEl.style.setProperty('--adv-boon-scale', String(round3(ui * viewState.boonScale)));
    worldEl.style.setProperty('--adv-skill-icon-scale', String(round3(ui * viewState.skillIconScale)));
    worldEl.style.setProperty('--adv-item-scale', String(round3(ui * viewState.itemScale)));
    // 卡片子元素会继承 .adv-node 的 scale(--adv-item-scale)，此处除以 itemScale 使各滑条真正独立控制自身屏幕尺寸
    worldEl.style.setProperty('--adv-sell-chip-scale', String(round3(viewState.sellChipScale / itemRatioBase)));
    worldEl.style.setProperty('--adv-node-tool-scale', String(round3(viewState.nodeToolScale / itemRatioBase)));
    worldEl.style.setProperty('--adv-star-scale', String(round3(viewState.starScale / itemRatioBase)));
    worldEl.style.setProperty('--adv-price-delta-scale', String(round3(viewState.priceDeltaScale / itemRatioBase)));
    worldEl.style.setProperty('--adv-branch-name-scale', String(round3(ui * viewState.branchNameScale)));
    worldEl.style.setProperty('--adv-cat-spend-scale', String(round3(ui * viewState.catSpendScale)));
    if (fixedSoulPill) {
      fixedSoulPill.style.setProperty('--adv-hover-soul-scale', String(round3(ui * viewState.hoverSoulScale)));
    }
    if (shellEls && shellEls.cursorOverlay) {
      shellEls.cursorOverlay.style.setProperty('--adv-cursor-soul-scale', String(round3(ui * viewState.cursorSoulScale)));
    }
    if (shellEls && shellEls.skillsSticky) {
      shellEls.skillsSticky.style.setProperty('--adv-ui-scale', String(ui));
    }
  }

  function updateScalePopDirection() {
    if (!shellEls || !shellEls.toolbar) return;
    const ctrl = shellEls.toolbar.querySelector('.adv-scale-ctrl');
    if (!ctrl) return;
    const r = ctrl.getBoundingClientRect();
    const midX = r.left + r.width * 0.5;
    ctrl.classList.remove('pop-left', 'pop-right');
    if (midX + 176 > window.innerWidth - 8) {
      ctrl.classList.add('pop-right');
    } else if (midX - 176 < 8) {
      ctrl.classList.add('pop-left');
    }
    const pop = ctrl.querySelector('.adv-scale-pop');
    if (pop && shellEls.panel) {
      const panelRect = shellEls.panel.getBoundingClientRect();
      const maxH = Math.max(120, Math.floor(panelRect.bottom - r.bottom - 20));
      pop.style.setProperty('--scale-pop-max-h', `${maxH}px`);
    }
  }

  function applyPersistedConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    const clampPart = (v, min, max) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : null;
    };
    if (Number.isFinite(Number(cfg.dockHeightPx))) {
      viewState.dockHeightPx = clampDockHeight(Number(cfg.dockHeightPx));
    }
    const az = clampPart(cfg.axisZoom, MIN_AXIS_ZOOM, MAX_AXIS_ZOOM);
    if (az != null) viewState.axisZoom = az;
    const us = clampPart(cfg.uiScale, MIN_UI_SCALE, MAX_UI_SCALE);
    if (us != null) viewState.uiScale = us;
    for (const k of PART_SCALE_KEYS) {
      const pv = clampPart(cfg[k], MIN_PART_SCALE, MAX_PART_SCALE);
      if (pv != null) viewState[k] = pv;
    }
    if (Number.isInteger(cfg.tickScaleIdx) && cfg.tickScaleIdx >= 0 && cfg.tickScaleIdx < TICK_SCALES.length) {
      viewState.tickScaleIdx = cfg.tickScaleIdx;
    }
    if (typeof cfg.boonMode === 'string' && BOON_MODES.includes(cfg.boonMode)) {
      viewState.boonMode = cfg.boonMode;
    }
    if (typeof cfg.showPriceTicks === 'boolean') viewState.showPriceTicks = cfg.showPriceTicks;
    if (typeof cfg.showBoonTicks === 'boolean') viewState.showBoonTicks = cfg.showBoonTicks;
    if (typeof cfg.showAxisSkills === 'boolean') viewState.showAxisSkills = cfg.showAxisSkills;
    if (typeof cfg.showPriceDelta === 'boolean') viewState.showPriceDelta = cfg.showPriceDelta;
    if (shellEls && shellEls.world) applyScaleCssVars(shellEls.world);
  }

  function notifyConfigChange(immediate = false) {
    if (onConfigChange) onConfigChange(getPersistedConfig(), { immediate });
  }

  let curEntryKey = null;
  let curPlan = createEmptyPlan();
  let lastRenderCtx = null;
  let restoringMissingCache = false;

  let shellEls = null;
  let worldTransformRaf = 0;
  let worldRelayoutRaf = 0;
  let justFinishedNodeDrag = false;
  let scaleDragPreview = null;

  const onSellPickKeyDown = (ev) => {
    if (ev.key === 'Escape' && viewState.pickingSellForNodeId != null) {
      ev.preventDefault();
      setPickingSellNode(null);
      render(store.currentEntry());
    }
  };

  function setPickingSellNode(nid) {
    const next = (nid != null && Number.isFinite(Number(nid))) ? Number(nid) : null;
    if (viewState.pickingSellForNodeId === next) return;
    viewState.pickingSellForNodeId = next;
    window.removeEventListener('keydown', onSellPickKeyDown);
    if (next != null) {
      window.addEventListener('keydown', onSellPickKeyDown);
    }
  }

  function sx(souls, originX = viewState.curOriginX) {
    return soulsToX(souls, viewState.axisZoom, originX);
  }

  function xToSouls(wx, originX = viewState.curOriginX) {
    const pxPerSoul = BASE_PX_PER_SOUL * viewState.axisZoom;
    if (!Number.isFinite(pxPerSoul) || pxPerSoul <= 0) return 0;
    const raw = (wx - originX) / pxPerSoul;
    return Math.max(0, Math.min(MAX_SOULS_AXIS, Math.round(raw)));
  }

  function snapItemCursorSouls(wx) {
    if (!lastRenderCtx || !lastRenderCtx.sim || !lastRenderCtx.layout) return xToSouls(wx);
    const { sim, layout } = lastRenderCtx;
    const rawSouls = xToSouls(wx, layout.originX);
    const bid = viewState.activeBranchId || 1;
    const chain = getBranchNodeChain(sim, bid, viewState.activeVariants);
    if (!chain.length) return rawSouls;
    // 若落在某张卡的前后之间，把 itemSouls 精确夹取至对应前驱与后继间，保证归属直觉准确
    for (let i = 0; i < chain.length; i++) {
      const sn = chain[i];
      const pos = layout.nodePosMap.get(sn.nodeId);
      if (!pos) continue;
      if (wx < pos.cx) {
        const prevSouls = i > 0 ? chain[i - 1].xSouls : 0;
        if (sn.xSouls <= prevSouls) return Math.max(0, prevSouls - 1);
        return Math.max(prevSouls, Math.min(sn.xSouls - 1, rawSouls));
      }
    }
    const last = chain[chain.length - 1];
    return Math.max(last.xSouls, rawSouls);
  }

  function isPointOutsideAllBranches(clientX, clientY) {
    if (!shellEls || !shellEls.viewport || !lastRenderCtx || !lastRenderCtx.layout) return true;
    const vpRect = shellEls.viewport.getBoundingClientRect();
    if (
      clientX < vpRect.left
      || clientX > vpRect.right
      || clientY < vpRect.top
      || clientY > vpRect.bottom
    ) {
      return true;
    }
    const wx = clientX - vpRect.left - viewState.panX;
    const { layout } = lastRenderCtx;
    if (wx < layout.originX - 48) return true;
    const effItemScale = viewState.uiScale * viewState.itemScale;
    let minTop = Infinity;
    for (const lm of layout.laneMeta.values()) {
      const top = lm.laneY - (lm.maxStagger || 0) * (BASE_STAGGER_STEP_Y * effItemScale) - 122 * effItemScale;
      if (top < minTop) minTop = top;
    }
    const wy = clientY - vpRect.top - viewState.panY;
    if (Number.isFinite(minTop) && wy < minTop - 28) return true;
    return false;
  }

  function clearReplaceSourceSelection() {
    const had = viewState.replaceSourceAids.length > 0 || viewState.replaceSourceAnchor != null;
    viewState.replaceSourceAids = [];
    viewState.replaceSourceAnchor = null;
    if (had && onReplaceSourceChange) onReplaceSourceChange([]);
  }

  function clearSelectedNodes() {
    viewState.selectedNodes = { branchId: null, nodeIds: [], anchorNodeId: null };
    clearReplaceSourceSelection();
    window.removeEventListener('keydown', onSelectKeyDown);
  }

  const onSelectKeyDown = (ev) => {
    if (!viewState.selectedNodes.nodeIds.length) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      clearSelectedNodes();
      render(store.currentEntry());
      return;
    }
    if (ev.key === 'Enter' && store.state.editMode && viewState.replaceSourceAids.length > 0) {
      const tgt = ev.target;
      if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.tagName === 'SELECT' || tgt.isContentEditable)) {
        return;
      }
      const modalBd = document.getElementById('modalBackdrop');
      if (modalBd && !modalBd.hidden) return;
      const entry = store.currentEntry();
      if (!entry || !entry.parsed || !entry.build) return;
      ev.preventDefault();
      ev.stopPropagation();
      executeBatchReplace(entry);
      return;
    }
    if (ev.key === 'Delete' && store.state.editMode) {
      const tgt = ev.target;
      if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.tagName === 'SELECT' || tgt.isContentEditable)) {
        return;
      }
      const entry = store.currentEntry();
      if (!entry || !entry.parsed || !entry.build) return;
      ev.preventDefault();
      ev.stopPropagation();
      const plan = ensureActivePlanForEntry(entry);
      const sel = viewState.selectedNodes;
      const sellPrioMap = buildSellPriorityMap(entry.build);
      const res = planRemoveNodes(plan, sel.branchId, sel.nodeIds, itemById, sellPrioMap, viewState.activeVariants);
      if (!res.ok) {
        showToast(res.message || '无法删除选中物品', 'err', 3600);
        return;
      }
      clearNodeHover();
      clearSelectedNodes();
      setPickingSellNode(null);
      if (!plan.branches.some((b) => b.id === viewState.activeBranchId)) {
        viewState.activeBranchId = 1;
      }
      viewState.activeVariants = normalizeActiveVariants(plan, viewState.activeVariants);
      audio?.playQuickbuyRemove();
      commitPlanChange(entry, { rerenderCanvas: true });
      if (res.detachedIds && res.detachedIds.length) {
        showToast(`已删除 ${res.removedCount} 件物品，并将 ${res.detachedIds.length} 条续接分支解绑为独立分支（已自动补齐前置）`, 'info', 4200);
      } else if (res.unmergedIds && res.unmergedIds.length) {
        showToast(`已删除 ${res.removedCount} 件物品，相关变体因总价不再对齐已自动解除汇入`, 'info', 3600);
      } else if (res.resnappedIds && res.resnappedIds.length) {
        showToast(`已删除 ${res.removedCount} 件物品，并自动重新吸附变体汇入点`, 'info', 3000);
      } else {
        showToast(`已移出 ${res.removedCount} 件物品`, 'info', 2200);
      }
    }
  };

  function setSelectedNodes(branchId, nodeIds, anchorNodeId = null) {
    const cleanIds = [...new Set((nodeIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!cleanIds.length) {
      clearSelectedNodes();
      return;
    }
    viewState.selectedNodes = {
      branchId: Number(branchId),
      nodeIds: cleanIds,
      anchorNodeId: anchorNodeId != null ? Number(anchorNodeId) : cleanIds[cleanIds.length - 1],
    };
    window.removeEventListener('keydown', onSelectKeyDown);
    window.addEventListener('keydown', onSelectKeyDown);
  }

  function updateReplaceBanner(sim = lastRenderCtx && lastRenderCtx.sim) {
    if (!shellEls || !shellEls.replaceBanner) return;
    const sel = viewState.selectedNodes;
    if (!store.state.editMode || !sel.nodeIds.length || !sim) {
      shellEls.replaceBanner.hidden = true;
      shellEls.replaceBanner.innerHTML = '';
      return;
    }
    let totalCost = 0;
    let coreCount = 0;
    for (const nid of sel.nodeIds) {
      const sn = sim.nodeMap.get(nid);
      if (!sn) continue;
      if (sn.item) totalCost += Number(sn.item.cost) || 0;
      if (sn.core) coreCount++;
    }
    const srcAids = viewState.replaceSourceAids;
    if (srcAids.length > 0) {
      let srcCost = 0;
      for (const aid of srcAids) {
        const it = getItem(itemById, aid);
        if (it) srcCost += Number(it.cost) || 0;
      }
      shellEls.replaceBanner.innerHTML = `
        <span class="adv-replace-text">已选中 ${sel.nodeIds.length} 件（${esc(formatSouls(totalCost))}）→ 待替换 ${srcAids.length} 件（${esc(formatSouls(srcCost))}）</span>
        <button type="button" class="adv-chip-btn adv-replace-confirm-btn" data-adv-replace-confirm="1" title="按所选顺序批量替换（Enter）">确认替换</button>
        <button type="button" class="adv-chip-btn" data-adv-replace-clear-src="1" title="清空商店/出装待替换队列">重选</button>
        <button type="button" class="adv-chip-btn" data-adv-replace-cancel="1">取消</button>`;
      shellEls.replaceBanner.hidden = false;
      return;
    }
    const allCore = sel.nodeIds.length > 0 && coreCount === sel.nodeIds.length;
    const coreBtnLabel = allCore ? '★ 取消核心' : '☆ 标为核心';
    shellEls.replaceBanner.innerHTML = `
      <span class="adv-replace-text">已选中 ${sel.nodeIds.length} 件（总价 ${esc(formatSouls(totalCost))}）· 右键单件 / Ctrl·Shift多选商店或出装替换 · Delete 删除</span>
      <button type="button" class="adv-chip-btn adv-core-toggle-btn${allCore ? ' on' : ''}" data-adv-toggle-core="1" title="切换选中装备的核心标记（仅在当前激活分支常显金黄外框与垂线，未选中分支悬停时显现）">${coreBtnLabel}</button>
      <button type="button" class="adv-chip-btn" data-adv-replace-cancel="1">取消</button>`;
    shellEls.replaceBanner.hidden = false;
  }

  function getProgressCursorKey() {
    const c = viewState.progressCursor;
    if (!c) return 'none';
    return `${c.separated ? 1 : 0}:${c.itemSouls}:${c.soulSouls}`;
  }

  function getEffectiveProgressCursor() {
    if (viewState.progressCursor) return viewState.progressCursor;
    if (scaleDragPreview && scaleDragPreview.key === 'cursorSoulScale' && Number.isFinite(scaleDragPreview.previewSouls)) {
      return {
        itemSouls: scaleDragPreview.previewSouls,
        soulSouls: scaleDragPreview.previewSouls,
        separated: false,
        isPreview: true,
      };
    }
    return null;
  }

  function buildProgressCursorOverlay() {
    if (!shellEls || !shellEls.cursorOverlay) return;
    const ov = shellEls.cursorOverlay;
    const c = getEffectiveProgressCursor();
    if (!c) {
      ov.innerHTML = '';
      ov.hidden = true;
      return;
    }
    ov.hidden = false;
    const previewCls = c.isPreview ? ' is-scale-preview' : '';
    const mkCursorEl = (kind, souls, title) => `
      <div class="adv-prog-cursor is-${kind}${previewCls}" data-cursor-kind="${kind}" title="${esc(title)}">
        <div class="adv-pc-line"></div>
        <div class="adv-pc-handle">
          <span class="adv-pc-glyph"></span>
          <span class="adv-pc-label">${esc(formatSouls(souls))}</span>
        </div>
      </div>`;
    if (!c.separated) {
      ov.innerHTML = mkCursorEl(
        'linked',
        c.itemSouls,
        c.isPreview
          ? `进度游标预览（${formatSouls(c.itemSouls)}）`
          : `进度游标（${formatSouls(c.itemSouls)}）· 拖动移动，右键分离/删除`,
      );
    } else {
      ov.innerHTML = mkCursorEl(
        'item',
        c.itemSouls,
        `物品进度游标（${formatSouls(c.itemSouls)}）· 拖动移动，右键合并/删除`,
      ) + mkCursorEl(
        'soul',
        c.soulSouls,
        `魂魄进度游标（${formatSouls(c.soulSouls)} · 恩赐 ${soulsToBoonLevel(c.soulSouls)}）· 拖动移动，右键合并/删除`,
      );
    }
    syncProgressCursorPositions();
  }

  function syncProgressCursorPositions(layout = lastRenderCtx && lastRenderCtx.layout) {
    if (!shellEls || !shellEls.cursorOverlay || !shellEls.viewport) return;
    const c = getEffectiveProgressCursor();
    const ov = shellEls.cursorOverlay;
    if (!c || !layout) {
      ov.hidden = true;
      return;
    }
    if (!c.isPreview && c.separated && c.soulSouls < c.itemSouls) {
      c.soulSouls = c.itemSouls;
    }
    ov.style.setProperty('--adv-cursor-soul-scale', String(Math.round(viewState.uiScale * viewState.cursorSoulScale * 1000) / 1000));
    const vpW = shellEls.viewport.clientWidth;
    const vpH = shellEls.viewport.clientHeight;
    if (vpW <= 0 || vpH <= 0) return;
    ov.hidden = false;

    const rawAxisScreenY = Math.round(viewState.panY + layout.axisY);
    const splitY = Math.max(36, Math.min(vpH - 36, rawAxisScreenY));

    const placeOne = (el, souls, topPx, heightPx, labelPrefix) => {
      if (!el) return;
      const sxScreen = viewState.panX + sx(souls, layout.originX);
      const oobLeft = sxScreen < 0;
      const oobRight = sxScreen > vpW;
      el.classList.toggle('is-oob-left', oobLeft);
      el.classList.toggle('is-oob-right', oobRight);
      el.style.top = `${Math.round(topPx)}px`;
      el.style.height = `${Math.max(28, Math.round(heightPx))}px`;
      if (oobLeft) {
        el.style.left = '0px';
        el.style.right = 'auto';
      } else if (oobRight) {
        el.style.left = `${vpW}px`;
        el.style.right = 'auto';
      } else {
        el.style.left = `${Math.round(sxScreen)}px`;
        el.style.right = 'auto';
      }
      const lbl = el.querySelector('.adv-pc-label');
      if (lbl) lbl.textContent = labelPrefix ? `${labelPrefix}${formatSouls(souls)}` : formatSouls(souls);
    };

    if (!c.separated) {
      placeOne(ov.querySelector('[data-cursor-kind="linked"]'), c.itemSouls, 0, vpH, '');
    } else {
      placeOne(ov.querySelector('[data-cursor-kind="item"]'), c.itemSouls, 0, splitY, '');
      placeOne(ov.querySelector('[data-cursor-kind="soul"]'), c.soulSouls, splitY, vpH - splitY, '');
    }
  }

  function clampDockHeight(h) {
    const maxH = Math.max(360, Math.round(window.innerHeight * 0.86));
    return Math.max(MIN_DOCK_H, Math.min(maxH, Math.round(h)));
  }

  function applyPanelHeight(panelEl) {
    if (!panelEl) return;
    const h = clampDockHeight(viewState.dockHeightPx);
    viewState.dockHeightPx = h;
    panelEl.style.height = `${h}px`;
    panelEl.style.maxHeight = `${h}px`;
    syncDockSpacer();
  }

  function buildSellPriorityMap(build) {
    const map = new Map();
    if (!build) return map;
    for (const cat of store.catsOf(build)) {
      for (const m of store.modsOf(cat)) {
        if (m && Number(m.sell_priority) > 0) {
          map.set(Number(m.ability_id), Number(m.sell_priority));
        }
      }
    }
    return map;
  }

  function buildImbueTargetMap(build) {
    const map = new Map();
    if (!build) return map;
    for (const cat of store.catsOf(build)) {
      for (const m of store.modsOf(cat)) {
        const tgt = Number(m && m.imbue_target_ability_id);
        if (Number.isFinite(tgt) && tgt > 0) {
          map.set(Number(m.ability_id), tgt);
        }
      }
    }
    return map;
  }

  function syncPlanFromEntry(entry) {
    if (scaleDragPreview && scaleDragPreview.cleanup) {
      scaleDragPreview.cleanup();
    }
    curEntryKey = entry ? entry.key : null;
    curPlan = (entry && entry.parsed && entry.build)
      ? readPlanFromBuild(entry.build)
      : createEmptyPlan();
    if (!curPlan.branches.some((b) => b.id === viewState.activeBranchId)) {
      viewState.activeBranchId = 1;
    }
    viewState.activeVariants = new Set();
    clearSelectedNodes();
    viewState.editingBranchId = null;
    setPickingSellNode(null);
    viewState.hoveredNodeId = null;
    viewState.hoveredStarNodeId = null;
    viewState.hoveredBranchId = null;
    viewState.hoveredParentNodeId = null;
    viewState.progressCursor = null;
    if (shellEls && shellEls.cursorOverlay) {
      shellEls.cursorOverlay.innerHTML = '';
      shellEls.cursorOverlay.hidden = true;
    }
  }

  function ensureActivePlanForEntry(entry) {
    if (!entry || !entry.parsed || !entry.build) return createEmptyPlan();
    if (curEntryKey !== entry.key) syncPlanFromEntry(entry);
    return curPlan;
  }

  let fixedSoulPill = null;
  let lastSoulAnchor = null;

  function ensureFixedSoulPill() {
    if (!fixedSoulPill || !fixedSoulPill.isConnected) {
      fixedSoulPill = document.createElement('div');
      fixedSoulPill.className = 'adv-crosshair-pill is-soul';
      fixedSoulPill.hidden = true;
      document.body.appendChild(fixedSoulPill);
    }
    return fixedSoulPill;
  }

  function syncFixedSoulPillPosition() {
    if (!fixedSoulPill || fixedSoulPill.hidden || !lastSoulAnchor || !shellEls || !shellEls.viewport) return;
    const vpRect = shellEls.viewport.getBoundingClientRect();
    if (vpRect.width <= 0 || vpRect.height <= 0) {
      fixedSoulPill.hidden = true;
      return;
    }
    let screenX = vpRect.left + viewState.panX + lastSoulAnchor.x;
    let screenY = vpRect.top + viewState.panY + lastSoulAnchor.axisY;
    if (lastSoulAnchor.clampToViewport) {
      screenX = Math.max(vpRect.left + 36, Math.min(vpRect.right - 36, screenX));
      screenY = Math.max(vpRect.top + 28, Math.min(vpRect.bottom - 28, screenY));
    } else if (screenX < vpRect.left || screenX > vpRect.right || screenY < vpRect.top || screenY > vpRect.bottom) {
      fixedSoulPill.hidden = true;
      return;
    }
    fixedSoulPill.style.setProperty('--adv-ui-scale', String(viewState.uiScale));
    fixedSoulPill.style.setProperty('--adv-hover-soul-scale', String(Math.round(viewState.uiScale * viewState.hoverSoulScale * 1000) / 1000));
    fixedSoulPill.style.left = `${screenX.toFixed(1)}px`;
    fixedSoulPill.style.top = `${Math.round(screenY)}px`;
  }

  function clampCameraPan(layout = lastRenderCtx && lastRenderCtx.layout) {
    if (!shellEls || !shellEls.viewport || !layout) return;
    const vpW = shellEls.viewport.clientWidth;
    const vpH = shellEls.viewport.clientHeight;
    if (vpW <= 0 || vpH <= 0) return;
    const minPanX = Math.min(0, Math.ceil(vpW - layout.worldW));
    if (viewState.panX > 0) viewState.panX = 0;
    else if (viewState.panX < minPanX) viewState.panX = minPanX;
    const zebraBottom = Number.isFinite(layout.zebraBottom) ? layout.zebraBottom : layout.worldH;
    const minPanY = Math.ceil(vpH - zebraBottom);
    if (viewState.panY < minPanY) viewState.panY = minPanY;
  }

  function applyWorldTransform(layout = lastRenderCtx && lastRenderCtx.layout) {
    if (!shellEls) return;
    clampCameraPan(layout);
    const { world, skillsSticky } = shellEls;
    const rx = Math.round(viewState.panX);
    const ry = Math.round(viewState.panY);
    if (world) {
      world.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
    }
    if (skillsSticky) {
      const stickyScreenX = Math.round(Math.max(0, viewState.panX));
      const stickyScreenY = Math.round(viewState.panY + viewState.curSkillTop);
      skillsSticky.style.transform = `translate3d(${stickyScreenX}px, ${stickyScreenY}px, 0)`;
    }
    if (fixedSoulPill && !fixedSoulPill.hidden) {
      syncFixedSoulPillPosition();
    }
    syncProgressCursorPositions(layout);
  }

  function scheduleTransform() {
    if (worldTransformRaf) return;
    worldTransformRaf = requestAnimationFrame(() => {
      worldTransformRaf = 0;
      applyWorldTransform();
    });
  }

  function scheduleWorldRelayout() {
    if (worldRelayoutRaf) return;
    worldRelayoutRaf = requestAnimationFrame(() => {
      worldRelayoutRaf = 0;
      const entry = store.currentEntry();
      if (!entry || !entry.parsed || !entry.build || !lastRenderCtx) return;
      const { sim, places, rows } = lastRenderCtx;
      const layout = computeLayout(sim, rows);
      viewState.curOriginX = layout.originX;
      renderWorld(entry, sim, places, rows, layout);
      if (viewState.prevAxisY != null && viewState.prevAxisY !== layout.axisY) {
        viewState.panY -= (layout.axisY - viewState.prevAxisY);
      }
      if (viewState.prevOriginX != null && viewState.prevOriginX !== layout.originX && viewState.panX < 0) {
        viewState.panX -= (layout.originX - viewState.prevOriginX);
      }
      viewState.prevAxisY = layout.axisY;
      viewState.prevOriginX = layout.originX;
      lastRenderCtx = { sim, places, rows, layout };
      applyWorldTransform(layout);
      applyScaleDragPreviewOverlay(sim, layout);
    });
  }

  function centerCamera(axisY, originX = viewState.curOriginX, layout = lastRenderCtx && lastRenderCtx.layout) {
    const vpH = (shellEls && shellEls.viewport && shellEls.viewport.clientHeight)
      || Math.max(200, viewState.dockHeightPx - 52);
    viewState.panX = 0;
    const refAxis = Number.isFinite(axisY) ? axisY : (BASE_TOP_PAD + BASE_LANE_H);
    viewState.panY = Math.round(vpH * 0.45 - refAxis);
    viewState.prevAxisY = refAxis;
    viewState.prevOriginX = originX;
    applyWorldTransform(layout);
  }

  function renderCatSpendPillHtml(catSpend) {
    return `<span class="adv-ch-cats">`
      + `<span class="adv-ch-cat Weapon" title="武器投入"><i class="adv-ch-ico" aria-hidden="true"></i>${esc(formatSouls(catSpend.Weapon))}</span>`
      + `<span class="adv-ch-cat Spirit" title="元灵投入"><i class="adv-ch-ico" aria-hidden="true"></i>${esc(formatSouls(catSpend.Spirit))}</span>`
      + `<span class="adv-ch-cat Vitality" title="活力投入"><i class="adv-ch-ico" aria-hidden="true"></i>${esc(formatSouls(catSpend.Vitality))}</span>`
      + `</span>`;
  }

  function computeCatSpendPillY(pos, simNode, { starHovered = false } = {}) {
    const effItemScale = viewState.uiScale * viewState.itemScale;
    const effStarScale = viewState.uiScale * viewState.starScale;
    const effCatSpendScale = viewState.uiScale * viewState.catSpendScale;
    if (simNode && simNode.starEvents && simNode.starEvents.length) {
      const starLiftPx = starHovered ? 5 : 9;
      const starScaleMult = starHovered ? 1.22 : 1.1;
      const starTopY = pos.bottomY - (127 + starLiftPx) * effItemScale - (25 * starScaleMult) * effStarScale;
      return starTopY - 24 * effCatSpendScale;
    }
    return pos.bottomY - 126 * effItemScale - 22 * effCatSpendScale;
  }

  function showCatSpendPill(x, catSpend, pillY) {
    const pill = shellEls && shellEls.crosshairPill;
    if (!pill || !lastRenderCtx || !lastRenderCtx.layout) return;
    if (!catSpend) {
      pill.hidden = true;
      return;
    }
    const { axisY } = lastRenderCtx.layout;
    pill.hidden = false;
    pill.style.left = `${x.toFixed(1)}px`;
    pill.style.top = `${Math.round(pillY != null ? pillY : (axisY - 32 * viewState.uiScale))}px`;
    pill.innerHTML = renderCatSpendPillHtml(catSpend);
  }

  function hideCatSpendPill() {
    if (shellEls && shellEls.crosshairPill) shellEls.crosshairPill.hidden = true;
  }

  function showCrosshair(x, souls, catSpend = null, pillY = null, { gold = false } = {}) {
    if (!shellEls || !shellEls.crosshair || !lastRenderCtx || !lastRenderCtx.layout) return;
    const { worldH, axisY } = lastRenderCtx.layout;
    const ch = shellEls.crosshair;
    ch.hidden = false;
    ch.classList.toggle('is-gold', !!gold);
    ch.style.left = `${x.toFixed(1)}px`;
    ch.style.height = `${worldH}px`;
    const soulPill = ensureFixedSoulPill();
    lastSoulAnchor = { x, axisY };
    soulPill.innerHTML = `<span>${esc(formatSouls(souls))}</span>`;
    soulPill.hidden = false;
    syncFixedSoulPillPosition();
    if (catSpend) showCatSpendPill(x, catSpend, pillY);
    else hideCatSpendPill();
  }

  function hideCrosshair() {
    if (shellEls && shellEls.crosshair) {
      shellEls.crosshair.hidden = true;
      shellEls.crosshair.classList.remove('is-gold');
    }
    hideCatSpendPill();
    lastSoulAnchor = null;
    if (fixedSoulPill) fixedSoulPill.hidden = true;
  }

  function rectIntersects(a, b) {
    if (!a || !b) return false;
    return !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
  }

  function findUnobstructedPreviewContext(key, sim, places, rows, layout) {
    const vpEl = shellEls && shellEls.viewport;
    const vpRect = vpEl ? vpEl.getBoundingClientRect() : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight, width: window.innerWidth, height: window.innerHeight };
    const popEl = shellEls && shellEls.toolbar ? shellEls.toolbar.querySelector('.adv-scale-pop') : null;
    const popRect = popEl ? popEl.getBoundingClientRect() : null;
    const effItemScale = viewState.uiScale * viewState.itemScale;
    const cardW = 76 * effItemScale;
    const cardH = 114 * effItemScale;

    let safeScreenX = vpRect.left + vpRect.width * 0.5;
    if (popRect && popRect.width > 0) {
      const leftW = Math.max(0, popRect.left - vpRect.left);
      const rightW = Math.max(0, vpRect.right - popRect.right);
      if (leftW >= rightW && leftW > 96) {
        safeScreenX = vpRect.left + leftW * 0.5;
      } else if (rightW > 96) {
        safeScreenX = popRect.right + rightW * 0.5;
      }
    }
    const maxAxisX = sx(MAX_SOULS_AXIS, layout.originX);
    const fallbackWx = Math.max(layout.originX, Math.min(maxAxisX, safeScreenX - vpRect.left - viewState.panX));
    const previewSouls = xToSouls(fallbackWx, layout.originX);

    const eff = resolveEffectiveActivePath(sim, viewState.activeBranchId, viewState.activeVariants);
    const lastSn = eff.effectiveChain.length ? eff.effectiveChain[eff.effectiveChain.length - 1] : null;
    const rawSpend = lastSn && lastSn.catSpend ? lastSn.catSpend : null;
    const fallbackCatSpend = (rawSpend && (rawSpend.Weapon > 0 || rawSpend.Spirit > 0 || rawSpend.Vitality > 0))
      ? { ...rawSpend }
      : { Weapon: 4800, Spirit: 4800, Vitality: 4800 };

    const editMode = !!store.state.editMode;
    let hasVisibleRealElement = false;
    let bestAnchor = null;
    let bestScore = Infinity;

    for (const pos of layout.nodePosMap.values()) {
      const sn = pos.sn;
      const sLeft = vpRect.left + viewState.panX + pos.cx - cardW * 0.5;
      const sRight = sLeft + cardW;
      const sBottom = vpRect.top + viewState.panY + pos.bottomY;
      const sTop = sBottom - cardH;
      const inVp = sRight > vpRect.left + 12 && sLeft < vpRect.right - 12 && sBottom > vpRect.top + 12 && sTop < vpRect.bottom - 12;
      if (!inVp) continue;

      const blockedByPop = rectIntersects({ left: sLeft, right: sRight, top: sTop, bottom: sBottom }, popRect);
      if (!blockedByPop) {
        if (key === 'starScale' && sn.starEvents && sn.starEvents.length > 0) hasVisibleRealElement = true;
        else if (key === 'sellChipScale' && sn.soldNode) hasVisibleRealElement = true;
        else if (key === 'priceDeltaScale' && sn.discount > 0) hasVisibleRealElement = true;
        else if (key === 'nodeToolScale' && editMode && !sn.soldNode && sn.eligibleSellTargets.length > 0) hasVisibleRealElement = true;
      }

      const dist = Math.abs((sLeft + sRight) * 0.5 - safeScreenX);
      const isAct = eff.activeNodeIds.has(sn.nodeId);
      let score = dist + (blockedByPop ? 10000 : 0) + (isAct ? 0 : 1200);
      if (key === 'starScale' && sn.starEvents && sn.starEvents.length > 0) score -= 500;
      else if (key === 'sellChipScale' && sn.soldNode) score -= 500;
      else if (key === 'priceDeltaScale' && sn.discount > 0) score -= 500;
      else if (key === 'nodeToolScale' && !sn.soldNode && sn.eligibleSellTargets.length > 0) score -= 500;
      if (score < bestScore) {
        bestScore = score;
        bestAnchor = sn.nodeId;
      }
    }

    void places;
    void rows;
    return {
      anchorNodeId: bestAnchor,
      hasVisibleRealElement,
      fallbackWx,
      previewSouls,
      fallbackCatSpend,
    };
  }

  function syncTempToolbarPreviewButtons() {
    if (!shellEls || !shellEls.toolbar) return;
    const pKey = scaleDragPreview ? scaleDragPreview.key : null;
    const boonBtn = shellEls.toolbar.querySelector('[data-adv-act="filter-boon"]');
    if (boonBtn) {
      const showBoonOn = viewState.showBoonTicks || (pKey === 'soulsScale' && !viewState.showPriceTicks && !viewState.showBoonTicks);
      boonBtn.classList.toggle('on', !!showBoonOn);
    }
    const skillsBtn = shellEls.toolbar.querySelector('[data-adv-act="filter-skills"]');
    if (skillsBtn) {
      skillsBtn.classList.toggle('on', !!(viewState.showAxisSkills || pKey === 'skillIconScale'));
    }
    const deltaBtn = shellEls.toolbar.querySelector('[data-adv-act="filter-price-delta"]');
    if (deltaBtn) {
      deltaBtn.classList.toggle('on', !!(viewState.showPriceDelta || pKey === 'priceDeltaScale'));
    }
  }

  function applyScaleDragPreviewOverlay(sim, layout) {
    if (!shellEls || !shellEls.world || !layout) return;
    const p = scaleDragPreview;
    shellEls.world.classList.toggle('is-preview-node-tool', !!(p && p.key === 'nodeToolScale'));
    if (!p) return;

    const anchorPos = p.anchorNodeId != null ? layout.nodePosMap.get(p.anchorNodeId) : null;
    const vpH = (shellEls.viewport && shellEls.viewport.clientHeight) || 0;

    if (p.key === 'catSpendScale') {
      const rawX = anchorPos ? anchorPos.cx : p.fallbackWx;
      const spend = anchorPos ? anchorPos.sn.catSpend : p.fallbackCatSpend;
      const rawPillY = anchorPos
        ? computeCatSpendPillY(anchorPos, anchorPos.sn, { starHovered: false })
        : (layout.axisY - 32 * viewState.uiScale);
      const minY = -viewState.panY + 34;
      const maxY = vpH > 0 ? (-viewState.panY + vpH - 34) : rawPillY;
      const clampedY = Math.max(minY, Math.min(maxY, rawPillY));
      showCatSpendPill(rawX, spend, clampedY);
    } else if (p.key === 'hoverSoulScale') {
      const x = anchorPos ? anchorPos.cx : p.fallbackWx;
      const souls = anchorPos ? anchorPos.sn.xSouls : p.previewSouls;
      const soulPill = ensureFixedSoulPill();
      lastSoulAnchor = { x, axisY: layout.axisY, clampToViewport: true };
      soulPill.innerHTML = `<span>${esc(formatSouls(souls))}</span>`;
      soulPill.hidden = false;
      syncFixedSoulPillPosition();
    } else if (p.key === 'cursorSoulScale') {
      buildProgressCursorOverlay();
    }
    void sim;
  }

  function rerenderWorldForScalePreview() {
    if (worldRelayoutRaf) {
      cancelAnimationFrame(worldRelayoutRaf);
      worldRelayoutRaf = 0;
    }
    const entry = store.currentEntry();
    if (!entry || !entry.parsed || !entry.build || !lastRenderCtx) return;
    const { sim, places, rows, layout } = lastRenderCtx;
    renderWorld(entry, sim, places, rows, layout);
    applyWorldTransform(layout);
    applyScaleDragPreviewOverlay(sim, layout);
    if (!scaleDragPreview) {
      buildProgressCursorOverlay();
    }
  }

  function computeLayout(sim, rows) {
    const uiScale = viewState.uiScale;
    const effSoulsScale = uiScale * viewState.soulsScale;
    const effBoonScale = uiScale * viewState.boonScale;
    const effItemScale = uiScale * viewState.itemScale;
    const effStarScale = uiScale * viewState.starScale;
    const effPriceDeltaScale = uiScale * viewState.priceDeltaScale;
    const { stickyW, originX } = computeSkillOriginMetrics(rows, uiScale);
    const cardCollisionW = BASE_CARD_COLLISION_W * effItemScale;
    const laneBaseH = Math.max(96 * uiScale, BASE_LANE_H * effItemScale);
    const staggerStepY = BASE_STAGGER_STEP_Y * effItemScale;
    const axisToLane0Gap = Math.max(BASE_AXIS_TO_LANE0_GAP * uiScale, 28 * effItemScale + 22 * effPriceDeltaScale + 24 * effSoulsScale);
    const topPad = Math.max(BASE_TOP_PAD * uiScale, 64 * effItemScale + Math.max(0, 25 * effStarScale - 20 * uiScale));
    const skillAreaOffset = Math.max(BASE_SKILL_AREA_OFFSET * uiScale, 18 * uiScale + 30 * effBoonScale);
    const skillRowH = Math.round(BASE_SKILL_ROW_H * uiScale);

    const branches = sim.branches;
    const laneCount = Math.max(1, branches.length);

    // 先按当前横轴比例尺与元素缩放估算每条轨道的防重叠错层数、横向区间与自身需求高度
    const prelimById = new Map();
    const prelim = branches.map((br, laneIdx) => {
      const tierRightEdge = [-Infinity, -Infinity, -Infinity, -Infinity];
      let maxStagger = 0;
      const placements = [];
      const forkX = sx(br.forkSouls, originX);
      let maxX = forkX + (laneIdx === 0 ? 240 : (br.mergeAfterNodeId != null ? 140 : 190)) * Math.max(uiScale, effItemScale);

      for (const sn of br.nodes) {
        const cx = sx(sn.xSouls, originX);
        let stagger = 0;
        for (let s = 0; s < tierRightEdge.length; s++) {
          if (cx - cardCollisionW * 0.5 >= tierRightEdge[s]) {
            stagger = s;
            break;
          }
          if (s === tierRightEdge.length - 1) stagger = s;
        }
        tierRightEdge[stagger] = cx + cardCollisionW * 0.5 + 4 * effItemScale;
        if (stagger > maxStagger) maxStagger = stagger;
        placements.push({ cx, stagger, sn });
        maxX = Math.max(maxX, cx + 118 * effItemScale);
      }

      let mergeX = null;
      if (br.mergeAfterNodeId != null && br.parentId != null) {
        const pSim = sim.branchMap.get(br.parentId);
        const mNode = pSim ? pSim.nodes.find((n) => n.nodeId === br.mergeAfterNodeId) : null;
        if (mNode) {
          const mSouls = mNode.parentOnlyXSouls != null ? mNode.parentOnlyXSouls : mNode.xSouls;
          mergeX = sx(mSouls, originX) + 52 * Math.max(uiScale, effItemScale);
          maxX = Math.max(maxX, mergeX + 18 * uiScale);
        }
      }

      const stepH = laneBaseH + maxStagger * staggerStepY;
      const obj = { br, laneIdx, forkX, mergeX, maxStagger, stepH, placements, maxX };
      prelimById.set(br.id, obj);
      return obj;
    });

    // 行分配（轨道原子性贪心装箱）：
    // - 主轴固定 Row 0
    // - 同一轨道（根变体 + 其续接分支）作为不可分割整体共用同一行
    // - 按 (父分支深度升序, 最早分叉点 forkX 升序, trackRootId 升序) 排序
    // - 任意不重叠轨道可共享同一行；若任意段重叠，最早分叉点靠左的保留低行，另一整组上移
    const rowPad = 24 * uiScale;
    const assignedRow = new Map();
    const rowOccupants = new Map(); // row -> prelim[]
    const ensureRowArr = (r) => {
      if (!rowOccupants.has(r)) rowOccupants.set(r, []);
      return rowOccupants.get(r);
    };
    const overlaps = (a, b) => !(a.maxX + rowPad <= b.forkX || b.maxX + rowPad <= a.forkX);
    const branchById = new Map(sim.plan.branches.map((b) => [b.id, b]));
    const depthOfBranch = (bid) => {
      let d = 0;
      let cur = branchById.get(Number(bid));
      const seen = new Set();
      while (cur && cur.parentId != null && !seen.has(cur.id)) {
        seen.add(cur.id);
        d++;
        cur = branchById.get(cur.parentId);
      }
      return d;
    };

    if (prelim.length) {
      assignedRow.set(prelim[0].br.id, 0);
      ensureRowArr(0).push(prelim[0]);
    }

    const trackMap = new Map();
    for (const p of prelim) {
      if (p.br.parentId == null) continue;
      const rootId = getTrackRootId(sim.plan, p.br.id);
      if (!trackMap.has(rootId)) {
        trackMap.set(rootId, { rootId, segments: [], earliestForkX: Infinity, parentId: p.br.parentId, depth: depthOfBranch(rootId) });
      }
      const tr = trackMap.get(rootId);
      tr.segments.push(p);
      if (p.forkX < tr.earliestForkX) tr.earliestForkX = p.forkX;
      if (p.br.id === rootId) tr.parentId = p.br.parentId;
    }

    const tracks = [...trackMap.values()].sort((a, b) => (
      (a.depth - b.depth)
      || (a.earliestForkX - b.earliestForkX)
      || (a.rootId - b.rootId)
    ));

    for (const tr of tracks) {
      const minRow = (assignedRow.get(tr.parentId) ?? 0) + 1;
      let chosenRow = minRow;
      while (chosenRow < 200) {
        const occ = rowOccupants.get(chosenRow) || [];
        const hit = tr.segments.some((seg) => occ.some((o) => overlaps(o, seg)));
        if (!hit) break;
        chosenRow++;
      }
      const occ = ensureRowArr(chosenRow);
      for (const seg of tr.segments) {
        assignedRow.set(seg.br.id, chosenRow);
        occ.push(seg);
      }
    }

    const maxRow = Math.max(0, ...[...assignedRow.values()]);
    const rowStepH = new Array(maxRow + 1).fill(laneBaseH);
    for (const p of prelim) {
      const r = assignedRow.get(p.br.id) || 0;
      rowStepH[r] = Math.max(rowStepH[r], p.stepH);
    }

    let totalLanesH = 0;
    for (let r = 0; r <= maxRow; r++) totalLanesH += rowStepH[r];

    const axisY = Math.round(topPad + totalLanesH + axisToLane0Gap);
    const skillTop = Math.round(axisY + skillAreaOffset);
    const zebraBottom = skillTop + Math.max(4, rows.length) * skillRowH;
    const worldH = zebraBottom;
    const vpW = (shellEls && shellEls.viewport && shellEls.viewport.clientWidth) || 0;
    const worldW = Math.ceil(Math.max(vpW, sx(MAX_SOULS_AXIS, originX) + Math.round(220 * Math.max(uiScale, effItemScale))));

    const rowLaneY = new Array(maxRow + 1);
    let curLaneY = axisY - axisToLane0Gap;
    for (let r = 0; r <= maxRow; r++) {
      rowLaneY[r] = curLaneY;
      curLaneY -= rowStepH[r];
    }

    const laneMeta = new Map();
    const nodePosMap = new Map();

    for (const p of prelim) {
      const rowIdx = assignedRow.get(p.br.id) || 0;
      const laneY = rowLaneY[rowIdx];
      const railY = laneY - 60 * effItemScale;
      for (const item of p.placements) {
        const bottomY = laneY - item.stagger * staggerStepY;
        nodePosMap.set(item.sn.nodeId, {
          cx: item.cx,
          bottomY,
          laneY,
          railY,
          laneIdx: rowIdx,
          stagger: item.stagger,
          sn: item.sn,
        });
      }
      laneMeta.set(p.br.id, {
        branch: p.br,
        laneIdx: rowIdx,
        laneY,
        railY,
        maxStagger: p.maxStagger,
        forkX: p.forkX,
        mergeX: p.mergeX,
        maxX: p.maxX,
      });
    }

    void laneCount;
    return {
      axisY,
      skillTop,
      skillRowH,
      zebraBottom,
      stickyW,
      originX,
      worldW,
      worldH,
      laneMeta,
      nodePosMap,
    };
  }

  function getSkillTooltipCeilingY(anchorEl) {
    const vpRect = shellEls && shellEls.viewport ? shellEls.viewport.getBoundingClientRect() : null;
    const axisLineEl = shellEls && shellEls.world ? shellEls.world.querySelector('.adv-axis-line') : null;
    let axisScreenY = null;
    if (axisLineEl) {
      axisScreenY = axisLineEl.getBoundingClientRect().top;
    } else if (vpRect && lastRenderCtx && lastRenderCtx.layout) {
      axisScreenY = vpRect.top + viewState.panY + lastRenderCtx.layout.axisY;
    }
    const effHoverSoulScale = viewState.uiScale * viewState.hoverSoulScale;
    let ceilingY = axisScreenY != null
      ? axisScreenY - Math.max(16, Math.round(18 * effHoverSoulScale))
      : (vpRect ? vpRect.top - 8 : anchorEl.getBoundingClientRect().top - 10);
    if (vpRect && axisScreenY != null && axisScreenY < vpRect.top) {
      ceilingY = vpRect.top - 8;
    }
    if (anchorEl && anchorEl.classList && anchorEl.classList.contains('adv-axis-skill')) {
      ceilingY = Math.min(ceilingY, anchorEl.getBoundingClientRect().top - 8);
    }
    return ceilingY;
  }

  function computeFixedSkillModifierMeta(entry, detail) {
    if (!lastRenderCtx || !entry || !entry.build || !detail) return null;
    const heroId = entry.build.hero_id;
    const activeBid = viewState.activeBranchId || 1;
    const imbueTargetMap = buildImbueTargetMap(entry.build);
    const c = viewState.progressCursor;
    let snapItems;
    let boonLevel;
    if (c && Number.isFinite(c.itemSouls)) {
      snapItems = getBranchSnapshotAtSouls(lastRenderCtx.sim, activeBid, c.itemSouls, viewState.activeVariants);
      boonLevel = soulsToBoonLevel(c.separated ? c.soulSouls : c.itemSouls);
    } else {
      const chain = getBranchNodeChain(lastRenderCtx.sim, activeBid, viewState.activeVariants);
      const lastSn = chain.length ? chain[chain.length - 1] : null;
      const endSt = lastSn
        ? (lastRenderCtx.sim.afterNodeStates && lastRenderCtx.sim.afterNodeStates.get(lastSn.nodeId))
        : (lastRenderCtx.sim.branchEndStates && lastRenderCtx.sim.branchEndStates.get(activeBid));
      snapItems = endSt || { activeOwned: [], catSpend: { Weapon: 0, Vitality: 0, Spirit: 0 } };
      boonLevel = soulsToBoonLevel(lastSn ? lastSn.xSouls : 0);
    }
    const ownedKey = (snapItems.activeOwned || []).map((x) => x.aid).sort((a, b) => a - b).join(',');
    const spend = snapItems.catSpend || { Weapon: 0, Vitality: 0, Spirit: 0 };
    const spendKey = `${spend.Weapon},${spend.Spirit},${spend.Vitality}`;
    const imbueKey = Array.from(imbueTargetMap.entries()).sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}:${v}`).join(',');
    return {
      modifierKey: `btn|${heroId}|${activeBid}|${boonLevel}|${getProgressCursorKey()}|${ownedKey}|${spendKey}|${imbueKey}`,
      computeModifiers: ({ isCharged }) => computeAbilityModifiersAtSnapshot({
        heroId,
        boonLevel,
        activeOwned: snapItems.activeOwned || [],
        catSpend: spend,
        abilityId: detail.id,
        parentAbilityId: detail.parentAbilityId,
        isUltimate: !!detail.isUltimate,
        isCharged,
        imbueTargetMap,
        costBonuses: shopMeta && shopMeta.costBonuses,
        heroStatGrowth: shopMeta && shopMeta.heroStatGrowth,
      }),
    };
  }

  function refreshSkillBtnTooltip(entry, baseAid, displayAid) {
    if (!abilityTooltip || !entry || !shellEls || !shellEls.skillsSticky) return;
    const nextBtn = shellEls.skillsSticky.querySelector(`.skill-btn[data-skill="${baseAid}"]`);
    const detail = skillDetailsMap && skillDetailsMap[String(displayAid)];
    if (detail && nextBtn) {
      const st = store.getSkillAllocatedState(entry, baseAid);
      const modMeta = computeFixedSkillModifierMeta(entry, detail);
      if (modMeta) Object.assign(st, modMeta);
      abilityTooltip.show(detail, nextBtn, null, st, {
        placement: 'above',
        ceilingY: getSkillTooltipCeilingY(nextBtn),
        centerAnchor: false,
      });
    }
  }

  function clearStarHover() {
    if (viewState.hoveredStarNodeId == null) return;
    viewState.hoveredStarNodeId = null;
    if (shellEls && shellEls.world) {
      for (const el of shellEls.world.querySelectorAll('.adv-node.is-star-hovered')) {
        el.classList.remove('is-star-hovered');
      }
    }
    if (viewState.hoveredNodeId == null && !scaleDragPreview) {
      hideCatSpendPill();
    }
  }

  function applyStarHover(simNode) {
    if (!shellEls || !shellEls.world || !lastRenderCtx || !simNode) return;
    viewState.hoveredStarNodeId = simNode.nodeId;
    for (const el of shellEls.world.querySelectorAll('.adv-node.is-star-hovered')) {
      el.classList.remove('is-star-hovered');
    }
    const nodeEl = shellEls.world.querySelector(`.adv-node[data-node-id="${simNode.nodeId}"]`);
    if (nodeEl) nodeEl.classList.add('is-star-hovered');
    const pos = lastRenderCtx.layout.nodePosMap.get(simNode.nodeId);
    if (pos) {
      const pillY = computeCatSpendPillY(pos, simNode, { starHovered: true });
      showCatSpendPill(pos.cx, simNode.catSpend, pillY);
    }
  }

  function clearNodeHover() {
    viewState.hoveredNodeId = null;
    viewState.hoveredStarNodeId = null;
    if (!shellEls || !shellEls.world) return;
    for (const el of shellEls.world.querySelectorAll('.rel-self, .rel-comp, .rel-up, .rel-sell, .is-star-hovered, .is-hover-core')) {
      el.classList.remove('rel-self', 'rel-comp', 'rel-up', 'rel-sell', 'is-star-hovered', 'is-hover-core');
    }
    for (const arc of shellEls.world.querySelectorAll('.adv-link-arc.hl')) {
      arc.classList.remove('hl');
    }
    hideCrosshair();
    tooltip.hide();
    if (onSourceHighlightPulse) onSourceHighlightPulse(null);
  }

  function applyNodeHover(simNode, { silent = false } = {}) {
    if (!shellEls || !shellEls.world || !lastRenderCtx) return;
    viewState.hoveredNodeId = simNode.nodeId;
    const compIds = new Set(simNode.consumedNodes.map((c) => c.nodeId));
    const upIds = new Set();
    const sellIds = new Set();
    if (simNode.soldNode) sellIds.add(simNode.soldNode.nodeId);
    const soldBySet = lastRenderCtx.sim.soldByNodeMap.get(simNode.nodeId);
    if (soldBySet) for (const bid of soldBySet) sellIds.add(bid);

    for (const link of lastRenderCtx.sim.upgradeLinks) {
      if (link.fromNodeId === simNode.nodeId) upIds.add(link.toNodeId);
    }

    for (const el of shellEls.world.querySelectorAll('.adv-node, .adv-node-shadow')) {
      const nid = Number(el.dataset.nodeId);
      el.classList.toggle('rel-self', nid === simNode.nodeId);
      el.classList.toggle('rel-comp', compIds.has(nid));
      el.classList.toggle('rel-up', upIds.has(nid));
      el.classList.toggle('rel-sell', sellIds.has(nid));
    }

    for (const arc of shellEls.world.querySelectorAll('.adv-link-arc')) {
      const a = Number(arc.dataset.fromNode);
      const b = Number(arc.dataset.toNode);
      const hit = a === simNode.nodeId || b === simNode.nodeId;
      arc.classList.toggle('hl', hit);
    }

    for (const stem of shellEls.world.querySelectorAll('.adv-stem-line[data-node-id]')) {
      stem.classList.toggle('is-hover-core', !!(simNode.core && Number(stem.dataset.nodeId) === simNode.nodeId));
    }

    const isShowingCore = !!simNode.core;
    const pos = lastRenderCtx.layout.nodePosMap.get(simNode.nodeId);
    if (pos) {
      const pillY = computeCatSpendPillY(pos, simNode, { starHovered: false });
      showCrosshair(pos.cx, simNode.xSouls, simNode.catSpend, pillY, { gold: isShowingCore });
    }

    const entry = store.currentEntry();
    const buildMeta = buildAxisModMeta(entry, simNode);
    const cardAnchor = shellEls.world.querySelector(`.adv-node[data-node-id="${simNode.nodeId}"] .mod-card-outer`);
    if (cardAnchor) {
      const avoidRect = (shellEls.crosshairPill && !shellEls.crosshairPill.hidden)
        ? shellEls.crosshairPill.getBoundingClientRect()
        : null;
      const heroId = entry && entry.build ? entry.build.hero_id : null;
      const snap = resolveItemHoverSnapshot(lastRenderCtx.sim, simNode, viewState.activeBranchId || 1, viewState.progressCursor, viewState.activeVariants);
      const modifierCtx = computeItemModifiersAtSnapshot({
        heroId,
        boonLevel: snap.boonLevel,
        activeOwned: snap.activeOwned,
        catSpend: snap.catSpend,
        costBonuses: shopMeta && shopMeta.costBonuses,
        heroStatGrowth: shopMeta && shopMeta.heroStatGrowth,
      });
      const ownedKey = snap.activeOwned.map((x) => x.aid).sort((a, b) => a - b).join(',');
      const modifierKey = `${heroId}|${snap.targetBranchId}|${snap.boonLevel}|${getProgressCursorKey()}|${ownedKey}|${snap.catSpend.Weapon},${snap.catSpend.Spirit},${snap.catSpend.Vitality}`;
      tooltip.show(simNode.item, cardAnchor, buildMeta, {
        alignTop: true,
        avoidRect,
        modifierCtx,
        modifierKey,
      });
      if (!silent) audio?.playCardHover(simNode.item.category, audio?.panFromElement(cardAnchor, shellEls.viewport));
    }
    if (onSourceHighlightPulse) onSourceHighlightPulse(simNode.aid);
  }

  function buildAxisModMeta(entry, simNode) {
    let modMeta = null;
    if (entry && entry.build) {
      for (const c of store.catsOf(entry.build)) {
        const hit = store.modsOf(c).find((m) => Number(m.ability_id) === Number(simNode.aid));
        if (hit) { modMeta = hit; break; }
      }
    }
    const out = {};
    if (modMeta) {
      if (modMeta.annotation) out.annotation = modMeta.annotation;
      if (Number(modMeta.sell_priority) > 0) out.sellPriority = modMeta.sell_priority;
      if (modMeta.imbue_target_ability_id) {
        const skDetail = skillDetailsMap && skillDetailsMap[String(modMeta.imbue_target_ability_id)];
        const skName = store.skillName(entry, modMeta.imbue_target_ability_id) || ('技能 #' + modMeta.imbue_target_ability_id);
        out.imbueSkill = {
          id: modMeta.imbue_target_ability_id,
          name: skName,
          icon: store.getSkillIcon(modMeta.imbue_target_ability_id) || (skDetail && skDetail.icon) || null,
        };
      }
    }
    if (simNode.replaceLabel) {
      out.advReplaceLine = simNode.replaceLabel;
    }
    return Object.keys(out).length ? out : null;
  }

  function resolveParentVariantNodeAtX(plan, branchId, clientX) {
    if (!shellEls || !shellEls.viewport || !lastRenderCtx || !lastRenderCtx.layout || !plan) return null;
    const bid = Number(branchId);
    const pBr = (plan.branches || []).find((b) => b.id === bid);
    if (!pBr || pBr.mergeAfterNodeId != null || pBr.continuationOfId != null) return null;
    const groups = getVariantGroupsOnBranch(plan, bid);
    if (!groups.length) return null;
    const vpRect = shellEls.viewport.getBoundingClientRect();
    const wx = clientX - vpRect.left - viewState.panX;
    const { laneMeta, nodePosMap } = lastRenderCtx.layout;
    for (const g of groups) {
      const startNode = pBr.items[g.startIdx];
      const endNode = pBr.items[g.endIdx];
      if (!startNode) continue;
      const sp = nodePosMap.get(startNode.id);
      const ep = endNode ? nodePosMap.get(endNode.id) : null;
      let lx = sp ? sp.cx - 48 * viewState.uiScale : Infinity;
      let rx = ep ? ep.cx + 48 * viewState.uiScale : -Infinity;
      for (const v of g.variants) {
        const vm = laneMeta.get(v.id);
        if (vm && vm.ribbon) {
          if (vm.ribbon.riserX != null) lx = Math.min(lx, vm.ribbon.riserX);
          if (vm.ribbon.downRiserX != null) rx = Math.max(rx, vm.ribbon.downRiserX);
        }
      }
      if (wx >= lx && wx <= rx) {
        return startNode.id;
      }
    }
    if (lastRenderCtx.sim) {
      const pMeta = lastRenderCtx.sim.branchParentMeta && lastRenderCtx.sim.branchParentMeta.get(bid);
      if (pMeta && pMeta.parentCutoff) {
        const lastValidPos = pMeta.lastValidNodeId != null ? nodePosMap.get(pMeta.lastValidNodeId) : null;
        if (!lastValidPos || wx >= lastValidPos.cx + 48 * viewState.uiScale) {
          const activeGroup = groups.find((g) => g.variants.some((v) => viewState.activeVariants.has(v.id)));
          if (activeGroup && pBr.items[activeGroup.startIdx]) {
            return pBr.items[activeGroup.startIdx].id;
          }
        }
      }
    }
    return null;
  }

  function applyBranchHover(branchId, hoverParentNodeId = null) {
    viewState.hoveredBranchId = branchId;
    viewState.hoveredParentNodeId = branchId == null ? null : hoverParentNodeId;
    if (!shellEls || !shellEls.viewport || !lastRenderCtx) return;
    const hoverLayer = shellEls.world.querySelector('.adv-hover-ribbon-layer');
    if (branchId == null) {
      shellEls.viewport.classList.remove('is-hovering-branch');
      for (const el of shellEls.world.querySelectorAll('.in-hover-path, .hover-path')) {
        el.classList.remove('in-hover-path', 'hover-path');
      }
      renderSvgHoverRibbon(hoverLayer, null, viewState.uiScale);
      return;
    }
    const plan = lastRenderCtx.sim.plan;
    const byId = new Map(plan.branches.map((b) => [b.id, b]));
    const targetBr = byId.get(Number(branchId));
    const chain = getBranchChain(plan, branchId);
    const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
    let hoverAv = viewState.activeVariants;
    let hoverTargetId = Number(branchId);
    let hoverSim = lastRenderCtx.sim;
    if (targetBr && (targetBr.mergeAfterNodeId != null || targetBr.continuationOfId != null)) {
      const actRes = activateVariantChoice(plan, viewState.activeVariants, targetBr.id);
      hoverAv = actRes.activeVariants;
      hoverTargetId = targetBr.mergeAfterNodeId != null ? targetBr.parentId : targetBr.id;
    } else if (targetBr && hoverParentNodeId != null) {
      const actRes = activateVariantChoice(plan, viewState.activeVariants, targetBr.id, hoverParentNodeId);
      hoverAv = actRes.activeVariants;
    }
    if (!sameSet(hoverAv, viewState.activeVariants)) {
      hoverSim = simulatePlan(plan, itemById, hoverAv);
    }
    const hoverEff = resolveEffectiveActivePath(hoverSim, hoverTargetId, hoverAv);
    const pathNodeIds = hoverEff.activeNodeIds;
    const chipHighlightSet = new Set(hoverEff.activeBranchIds);
    if (chain.length >= 2 && chain[1].forkAfterNodeId == null && !chain[0].items.some((it) => pathNodeIds.has(it.id))) {
      chipHighlightSet.delete(chain[0].id);
    }

    shellEls.viewport.classList.add('is-hovering-branch');
    const hoverGeom = buildHoverPathGeometry(
      plan,
      lastRenderCtx.layout.laneMeta,
      branchId,
      lastRenderCtx.layout.originX,
      viewState.uiScale,
      hoverAv,
      hoverSim,
      viewState.axisZoom,
      lastRenderCtx.layout.nodePosMap,
    );
    renderSvgHoverRibbon(hoverLayer, hoverGeom, viewState.uiScale);
    for (const chip of shellEls.world.querySelectorAll('.adv-branch-chip')) {
      chip.classList.toggle('in-hover-path', chipHighlightSet.has(Number(chip.dataset.branchId)));
    }
    for (const node of shellEls.world.querySelectorAll('.adv-node, .adv-node-shadow')) {
      node.classList.toggle('in-hover-path', pathNodeIds.has(Number(node.dataset.nodeId)));
    }
    for (const stem of shellEls.world.querySelectorAll('.adv-stem-line[data-node-id]')) {
      stem.classList.toggle('in-hover-path', pathNodeIds.has(Number(stem.dataset.nodeId)));
    }
  }

  function renderShellIfNeeded(panelEl) {
    if (shellEls && shellEls.panel === panelEl && panelEl.querySelector('.adv-root')) {
      return;
    }
    panelEl.innerHTML = `
      <div class="adv-root">
        <div class="adv-dock-resizer" data-adv-resizer="1" title="上下拖拽调整高级编辑器高度">
          <div class="adv-dock-grip"></div>
        </div>
        <div class="adv-toolbar" id="advToolbar"></div>
        <div class="adv-viewport" id="advViewport">
          <div class="adv-world" id="advWorld"></div>
          <div class="adv-cursor-overlay" id="advCursorOverlay" hidden></div>
          <div class="adv-sell-pick-banner" id="advSellPickBanner" hidden></div>
          <div class="adv-replace-banner" id="advReplaceBanner" hidden></div>
        </div>
      </div>`;

    const resizer = panelEl.querySelector('[data-adv-resizer]');
    const toolbar = panelEl.querySelector('#advToolbar');
    const viewport = panelEl.querySelector('#advViewport');
    const world = panelEl.querySelector('#advWorld');
    const cursorOverlay = panelEl.querySelector('#advCursorOverlay');
    const sellPickBanner = panelEl.querySelector('#advSellPickBanner');
    const replaceBanner = panelEl.querySelector('#advReplaceBanner');

    if (shellEls && shellEls.vpResizeObs) {
      shellEls.vpResizeObs.disconnect();
    }
    shellEls = {
      panel: panelEl,
      resizer,
      toolbar,
      viewport,
      world,
      cursorOverlay,
      sellPickBanner,
      replaceBanner,
      crosshair: null,
      crosshairPill: null,
      skillsSticky: null,
      vpResizeObs: null,
    };

    wireShellEvents();
  }

  function commitPlanChange(entry, { rerenderCanvas = true } = {}) {
    if (!entry || !entry.build) return;
    const prevStats = getCacheDescMaxBytes(entry.build);
    const prevPlan = readPlanFromBuild(entry.build);
    const catsBefore = store.catsOf(entry.build);
    const sel = store.state.selection;
    const selCatObj = (sel && (sel.type === 'category' || sel.type === 'mod')) ? (catsBefore[sel.ci] || null) : null;
    const selModObj = (sel && sel.type === 'mod' && selCatObj) ? (store.modsOf(selCatObj)[sel.mi] || null) : null;
    const pickCatObj = store.state.pickMode ? (catsBefore[store.state.pickMode.ci] || null) : null;

    const cachePruneRes = pruneRemovedPlanCacheMods(entry.build, prevPlan, curPlan);
    writePlanToBuild(entry.build, curPlan);

    const catsAfter = store.catsOf(entry.build);
    if (pickCatObj) {
      const nextPickCi = catsAfter.indexOf(pickCatObj);
      if (nextPickCi >= 0) store.state.pickMode.ci = nextPickCi;
      else store.state.pickMode = null;
    }
    if (selCatObj) {
      const nextSelCi = catsAfter.indexOf(selCatObj);
      if (nextSelCi < 0) {
        store.focusBuild();
      } else if (sel.type === 'category') {
        store.focusCategory(nextSelCi);
      } else if (sel.type === 'mod') {
        const nextSelMi = selModObj ? store.modsOf(selCatObj).indexOf(selModObj) : -1;
        if (nextSelMi >= 0) store.focusMod(nextSelCi, nextSelMi);
        else store.focusCategory(nextSelCi);
      }
    }
    store.validateSelection();

    const nextStats = getCacheDescMaxBytes(entry.build);
    let needRerender = rerenderCanvas;
    if (cachePruneRes.removedCount > 0 || cachePruneRes.removedCategory || nextStats.abeCount !== prevStats.abeCount) {
      needRerender = true;
    }
    if (nextStats.abeCount > prevStats.abeCount && nextStats.abeCount >= 2) {
      showToast(`高级路线已自动扩展至 ${nextStats.abeCount} 个 Cache 类别存储`, 'info', 3600);
    } else if (prevStats.abeCount >= 2 && nextStats.abeCount < prevStats.abeCount && nextStats.abeCount >= 1) {
      showToast(
        nextStats.abeCount === 1
          ? '高级路线体积缩小，已自动回收多余的 Cache 分片类别'
          : `高级路线已自动精简至 ${nextStats.abeCount} 个 Cache 类别`,
        'info',
        3200,
      );
    }
    if (nextStats.maxBytes > 1000) {
      showToast(`高级路线类别描述已达 ${nextStats.maxBytes}/1024 字节，接近游戏截断上限`, 'err', 4200);
    }
    store.markDirty();
    if (onPlanCommitted) onPlanCommitted(entry, { rerenderCanvas: needRerender });
    render(entry);
  }

  function handleClearItems() {
    const entry = store.currentEntry();
    if (!entry || !entry.parsed || !store.state.editMode) return;
    if (isPlanItemsEmpty(curPlan)) return;
    askConfirm('清空高级路线中的所有物品节点与分支？（将自动移除「Advance Build Editor Cache」中对应的暂存物品，不影响其他常规出装类别）', '清空物品路线')
      .then((ok) => {
        if (!ok) return;
        planClearItems(curPlan);
        viewState.activeBranchId = 1;
        viewState.activeVariants = new Set();
        clearSelectedNodes();
        setPickingSellNode(null);
        viewState.editingBranchId = null;
        audio?.playQuickbuyRemove();
        commitPlanChange(entry);
      });
  }

  function handlePruneCache() {
    const entry = store.currentEntry();
    if (!entry || !entry.parsed || !store.state.editMode) return;
    const res = pruneUnusedCacheMods(entry.build, curPlan);
    if (res.removedCount === 0 && !res.removedCategory) {
      showToast('暂存类别中没有多余的未用装备', 'info');
      return;
    }
    store.markDirty();
    if (onPlanCommitted) onPlanCommitted(entry, { rerenderCanvas: true });
    render(entry);
    showToast(
      res.removedCount > 0
        ? `已清理 ${res.removedCount} 件不在路线上的暂存装备`
        : '已移除空的暂存类别',
      'ok',
    );
  }

  async function handleRestoreMissingCache() {
    if (restoringMissingCache) return;
    const entry = store.currentEntry();
    if (!entry || !entry.parsed || !entry.build || !store.state.editMode) return;
    const missingAids = collectMissingPlanItemIds(entry.build, curPlan);
    if (!missingAids.length) return;

    restoringMissingCache = true;
    const entryKey = entry.key;
    const heroId = entry.heroId;
    const buildId = entry.buildId;
    const buildName = String(entry.build.name ?? '');
    let recovered = {};
    try {
      const resp = await fetch('/api/recover-mod-meta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ heroId, buildId, buildName, abilityIds: missingAids }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data && data.ok && data.recovered && typeof data.recovered === 'object') {
          recovered = data.recovered;
        }
      }
    } catch {
      recovered = {};
    } finally {
      restoringMissingCache = false;
    }

    const curEntry = store.currentEntry();
    if (!curEntry || curEntry.key !== entryKey || !store.state.editMode || !curEntry.build) return;
    const res = restoreMissingPlanModsToCache(curEntry.build, curPlan, recovered, {
      validateImbue: (aid, imbueId) => {
        const opts = store.getImbueOptions(curEntry, aid);
        return Array.isArray(opts) && opts.some((sk) => Number(sk.abilityId) === Number(imbueId));
      },
    });
    if (res.addedCount <= 0) return;
    store.markDirty();
    if (onPlanCommitted) onPlanCommitted(curEntry, { rerenderCanvas: true });
    render(curEntry);
    if (res.restoredMetaCount > 0) {
      showToast(`已补回 ${res.addedCount} 件缺失暂存装备（其中 ${res.restoredMetaCount} 件已从历史备份恢复备注与配置）`, 'ok', 3600);
    } else {
      showToast(`已补回 ${res.addedCount} 件缺失暂存装备`, 'ok', 2800);
    }
  }

  function wireShellEvents() {
    const { panel, resizer, toolbar, viewport } = shellEls;

    // 1. 顶部边缘拖拽拉高（反向补偿 panY，保持视口内元素在屏幕上的绝对 Y 坐标不动）
    resizer.addEventListener('mousedown', (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      const startY = ev.clientY;
      const startH = panel.offsetHeight || viewState.dockHeightPx;
      const startVpTop = viewport.getBoundingClientRect().top;
      const startPanY = viewState.panY;
      resizer.classList.add('dragging');

      const onMove = (mv) => {
        const dy = startY - mv.clientY;
        viewState.dockHeightPx = clampDockHeight(startH + dy);
        applyPanelHeight(panel);
        const curVpTop = viewport.getBoundingClientRect().top;
        viewState.panY = startPanY + (startVpTop - curVpTop);
        applyWorldTransform();
      };
      const onUp = () => {
        resizer.classList.remove('dragging');
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        notifyConfigChange(true);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });

    const syncScaleToolbarUi = () => {
      const masterPct = Math.round(viewState.uiScale * 100);
      const scaleBtn = toolbar.querySelector('.adv-scale-btn');
      const btnPct = toolbar.querySelector('.adv-scale-btn-pct');
      if (btnPct) btnPct.textContent = `${masterPct}%`;
      if (scaleBtn) scaleBtn.title = `元素缩放 · 整体 ${masterPct}%（滚轮缩放整体，Alt+滚轮缩放比例尺）`;
      for (const ch of SCALE_CHANNELS) {
        const pct = Math.round(viewState[ch.key] * 100);
        const row = toolbar.querySelector(`.adv-scale-row[data-scale-key="${ch.key}"]`);
        if (row) {
          row.classList.toggle('is-modified', pct !== 100);
          const slider = row.querySelector('.adv-scale-slider');
          const pctSpan = row.querySelector('.adv-scale-pct');
          const fillPct = ((pct - ch.min) / (ch.max - ch.min)) * 100;
          if (slider) {
            if (slider.value !== String(pct)) slider.value = String(pct);
            slider.style.setProperty('--slider-fill', `${fillPct.toFixed(2)}%`);
          }
          if (pctSpan) pctSpan.textContent = `${pct}%`;
        }
      }
      if (shellEls && shellEls.world) {
        applyScaleCssVars(shellEls.world);
      }
      if (scaleDragPreview) {
        if (scaleDragPreview.key === 'cursorSoulScale') syncProgressCursorPositions();
        else if (scaleDragPreview.key === 'hoverSoulScale') syncFixedSoulPillPosition();
      }
    };

    const openScalePctEditor = (ctrl, key = 'uiScale') => {
      if (!ctrl) return;
      const ch = SCALE_CHANNELS.find((c) => c.key === key) || SCALE_CHANNELS[0];
      if (ctrl.classList.contains('is-editing')) {
        const existingInp = ctrl.querySelector('.adv-scale-pct-input');
        if (existingInp) {
          existingInp.focus();
          existingInp.select();
        }
        return;
      }
      const row = ctrl.querySelector(`.adv-scale-row[data-scale-key="${ch.key}"]`);
      const pctSpan = row ? row.querySelector('.adv-scale-pct') : null;
      if (!pctSpan) return;
      updateScalePopDirection();
      ctrl.classList.add('is-editing');
      pctSpan.hidden = true;

      const inp = document.createElement('input');
      inp.type = 'text';
      inp.inputMode = 'numeric';
      inp.className = 'adv-scale-pct-input';
      inp.maxLength = 4;
      inp.setAttribute('aria-label', `输入${ch.label}缩放百分比`);
      inp.value = String(Math.round(viewState[ch.key] * 100));
      pctSpan.insertAdjacentElement('afterend', inp);

      let done = false;
      const finish = (commit) => {
        if (done) return;
        done = true;
        if (commit) {
          const raw = inp.value.replace(/%/g, '').trim();
          const num = Number(raw);
          if (raw !== '' && Number.isFinite(num)) {
            const clamped = Math.max(ch.min, Math.min(ch.max, Math.round(num)));
            viewState[ch.key] = clamped / 100;
            clearNodeHover();
            abilityTooltip?.hide();
            syncScaleToolbarUi();
            scheduleWorldRelayout();
            notifyConfigChange(true);
          }
        }
        inp.remove();
        pctSpan.hidden = false;
        ctrl.classList.remove('is-editing');
      };

      inp.addEventListener('pointerdown', (e) => e.stopPropagation());
      inp.addEventListener('mousedown', (e) => e.stopPropagation());
      inp.addEventListener('click', (e) => e.stopPropagation());
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      });
      inp.addEventListener('blur', () => finish(true));
      requestAnimationFrame(() => { inp.focus(); inp.select(); });
    };

    // 2. 顶部工具条交互
    toolbar.addEventListener('click', (ev) => {
      const dockActEl = ev.target.closest('[data-dock-act]');
      if (dockActEl) {
        ev.stopPropagation();
        const dact = dockActEl.dataset.dockAct;
        if (dact === 'toggle-edit-mode' && onToggleEditMode) onToggleEditMode();
        else if (dact === 'cancel-edit-mode' && onCancelEditMode) onCancelEditMode();
        else if (dact === 'advanced' && onExitAdvanced) onExitAdvanced();
        else if (dact === 'clear' && onClearSkillOrder) onClearSkillOrder();
        return;
      }

      const resetPartEl = ev.target.closest('[data-adv-reset-scale]');
      if (resetPartEl) {
        ev.stopPropagation();
        const key = resetPartEl.dataset.advResetScale;
        const ch = SCALE_CHANNELS.find((c) => c.key === key);
        if (ch) {
          viewState[ch.key] = ch.isMaster ? DEFAULT_UI_SCALE : DEFAULT_PART_SCALE;
          clearNodeHover();
          abilityTooltip?.hide();
          syncScaleToolbarUi();
          scheduleWorldRelayout();
          notifyConfigChange(true);
        }
        return;
      }

      const actEl = ev.target.closest('[data-adv-act]');
      if (!actEl) return;
      ev.stopPropagation();
      const act = actEl.dataset.advAct;

      if (act === 'reset-view') {
        viewState.axisZoom = 1.0;
        render(store.currentEntry());
        centerCamera(lastRenderCtx ? lastRenderCtx.layout.axisY : undefined, lastRenderCtx ? lastRenderCtx.layout.originX : ORIGIN_X);
        notifyConfigChange(true);
      } else if (act === 'cycle-scale') {
        // 严格只改主刻度步长（4x -> 3x -> 2x -> 1x 循环），绝不改动 axisZoom / panX / panY
        viewState.tickScaleIdx = (viewState.tickScaleIdx + TICK_SCALES.length - 1) % TICK_SCALES.length;
        render(store.currentEntry());
        notifyConfigChange(true);
      } else if (act === 'toggle-boon-mode') {
        const curIdx = BOON_MODES.indexOf(viewState.boonMode);
        viewState.boonMode = BOON_MODES[(curIdx + 1) % BOON_MODES.length];
        render(store.currentEntry());
        notifyConfigChange(true);
      } else if (act === 'filter-price') {
        viewState.showPriceTicks = !viewState.showPriceTicks;
        render(store.currentEntry());
        notifyConfigChange(true);
      } else if (act === 'filter-boon') {
        viewState.showBoonTicks = !viewState.showBoonTicks;
        render(store.currentEntry());
        notifyConfigChange(true);
      } else if (act === 'filter-skills') {
        viewState.showAxisSkills = !viewState.showAxisSkills;
        render(store.currentEntry());
        notifyConfigChange(true);
      } else if (act === 'filter-price-delta') {
        viewState.showPriceDelta = !viewState.showPriceDelta;
        render(store.currentEntry());
        notifyConfigChange(true);
      } else if (act === 'prune-cache') {
        handlePruneCache();
      } else if (act === 'restore-missing-cache') {
        handleRestoreMissingCache();
      } else if (act === 'clear-items') {
        handleClearItems();
      }
    });

    // 双击元素缩放数字（按钮上的百分比或音量合成器行内百分比）均可直接输入数值
    toolbar.addEventListener('dblclick', (ev) => {
      const pctTarget = ev.target.closest('.adv-scale-btn-pct, .adv-scale-pct');
      if (!pctTarget) return;
      ev.preventDefault();
      ev.stopPropagation();
      const ctrl = pctTarget.closest('.adv-scale-ctrl');
      const key = pctTarget.dataset.scalePct || 'uiScale';
      if (ctrl) openScalePctEditor(ctrl, key);
    });

    toolbar.addEventListener('input', (ev) => {
      const slider = ev.target.closest('.adv-scale-slider');
      if (!slider) return;
      const key = slider.dataset.scaleKey || 'uiScale';
      const ch = SCALE_CHANNELS.find((c) => c.key === key);
      if (!ch) return;
      const pct = Number(slider.value);
      if (!Number.isFinite(pct)) return;
      viewState[ch.key] = Math.max(ch.min / 100, Math.min(ch.max / 100, pct / 100));
      if (!scaleDragPreview) clearNodeHover();
      abilityTooltip?.hide();
      syncScaleToolbarUi();
      scheduleWorldRelayout();
      notifyConfigChange(false);
    });

    const startScaleSliderDrag = (ev) => {
      if (ev.button != null && ev.button !== 0) return;
      const slider = ev.target.closest('.adv-scale-slider');
      if (!slider) return;
      const ctrl = slider.closest('.adv-scale-ctrl');
      if (!ctrl) return;
      if (scaleDragPreview) return;
      const key = slider.dataset.scaleKey || 'uiScale';
      updateScalePopDirection();
      ctrl.classList.add('is-dragging');
      clearNodeHover();
      abilityTooltip?.hide();

      const endDrag = () => {
        if (!scaleDragPreview) return;
        const prevKey = scaleDragPreview.key;
        scaleDragPreview = null;
        ctrl.classList.remove('is-dragging');
        window.removeEventListener('pointerup', endDrag);
        window.removeEventListener('mouseup', endDrag);
        window.removeEventListener('pointercancel', endDrag);
        window.removeEventListener('blur', endDrag);
        syncTempToolbarPreviewButtons();
        if (prevKey) rerenderWorldForScalePreview();
      };

      if (lastRenderCtx) {
        const ctx = findUnobstructedPreviewContext(
          key,
          lastRenderCtx.sim,
          lastRenderCtx.places,
          lastRenderCtx.rows,
          lastRenderCtx.layout,
        );
        scaleDragPreview = { key, ctrl, cleanup: endDrag, ...ctx };
        syncTempToolbarPreviewButtons();
        rerenderWorldForScalePreview();
      } else {
        scaleDragPreview = { key, ctrl, cleanup: endDrag };
      }

      window.addEventListener('pointerup', endDrag);
      window.addEventListener('mouseup', endDrag);
      window.addEventListener('pointercancel', endDrag);
      window.addEventListener('blur', endDrag);
    };
    toolbar.addEventListener('pointerdown', startScaleSliderDrag);
    toolbar.addEventListener('mousedown', startScaleSliderDrag);
    toolbar.addEventListener('mouseover', (ev) => {
      if (ev.target.closest('.adv-scale-ctrl')) updateScalePopDirection();
    });

    // 3. 鼠标滚轮默认缩放整体元素大小；Alt + 滚轮以指针处魂魄值为锚点缩放魂魄轴比例尺
    viewport.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      if (!lastRenderCtx) return;

      if (ev.altKey) {
        const rect = viewport.getBoundingClientRect();
        const mx = ev.clientX - rect.left;
        const oldZoom = viewState.axisZoom;
        const curOrigin = viewState.curOriginX;
        const anchorSouls = (mx - viewState.panX - curOrigin) / (BASE_PX_PER_SOUL * oldZoom);
        const factor = Math.exp(-ev.deltaY * 0.0012);
        const nextZoom = Math.max(MIN_AXIS_ZOOM, Math.min(MAX_AXIS_ZOOM, oldZoom * factor));
        if (Math.abs(nextZoom - oldZoom) < 1e-5) return;

        clearNodeHover();
        applyBranchHover(null);
        abilityTooltip?.hide();
        viewState.axisZoom = nextZoom;
        viewState.panX = mx - curOrigin - anchorSouls * (BASE_PX_PER_SOUL * nextZoom);
        scheduleWorldRelayout();
        notifyConfigChange(false);
        return;
      }

      const oldScale = viewState.uiScale;
      const factor = Math.exp(-ev.deltaY * 0.0008);
      const rawNext = Math.max(MIN_UI_SCALE, Math.min(MAX_UI_SCALE, oldScale * factor));
      const nextScale = Math.round(rawNext * 1000) / 1000;
      if (Math.abs(nextScale - oldScale) < 1e-4) return;

      clearNodeHover();
      abilityTooltip?.hide();
      viewState.uiScale = nextScale;
      syncScaleToolbarUi();
      scheduleWorldRelayout();
      notifyConfigChange(false);
    }, { passive: false });

    // 4. 空白区左键拖拽平移 + 编辑模式轴上物品左键拖放排序/跨轴移动/拖出移除 + 技能点拖拽重排
    let panDrag = null;
    let nodeDrag = null;
    let skillDrag = null;
    let skillRowDrag = null;

    const setGhostState = (ghostEl, kind, noteText = '') => {
      if (!ghostEl) return;
      ghostEl.classList.toggle('is-remove', kind === 'remove');
      ghostEl.classList.toggle('is-invalid', kind === 'invalid');
      let noteEl = ghostEl.querySelector('.adv-drag-ghost-note');
      if (noteText) {
        if (!noteEl) {
          noteEl = document.createElement('span');
          noteEl.className = 'adv-drag-ghost-note';
          ghostEl.appendChild(noteEl);
        }
        noteEl.textContent = noteText;
      } else if (noteEl) {
        noteEl.remove();
      }
    };

    const computeLaneNodePositions = (brSim, lm, originX) => {
      const effItemScale = viewState.uiScale * viewState.itemScale;
      const cardCollisionW = BASE_CARD_COLLISION_W * effItemScale;
      const staggerStepY = BASE_STAGGER_STEP_Y * effItemScale;
      const tierRightEdge = [-Infinity, -Infinity, -Infinity, -Infinity];
      const out = new Map();
      if (!brSim || !lm) return out;
      for (const sn of brSim.nodes) {
        const cx = sx(sn.xSouls, originX);
        let stagger = 0;
        for (let s = 0; s < tierRightEdge.length; s++) {
          if (cx - cardCollisionW * 0.5 >= tierRightEdge[s]) {
            stagger = s;
            break;
          }
          if (s === tierRightEdge.length - 1) stagger = s;
        }
        tierRightEdge[stagger] = cx + cardCollisionW * 0.5 + 4 * effItemScale;
        const bottomY = lm.laneY - stagger * staggerStepY;
        out.set(sn.nodeId, {
          cx,
          bottomY,
          laneY: lm.laneY,
          railY: lm.railY,
          laneIdx: lm.laneIdx,
          stagger,
          branchId: brSim.id,
        });
      }
      return out;
    };

    const applyNodePositionToDom = (nodeId, pos, axisY, isActive) => {
      if (!shellEls || !shellEls.world || !pos) return;
      const nodeEl = shellEls.world.querySelector(`.adv-node[data-node-id="${nodeId}"]`);
      if (nodeEl) {
        nodeEl.style.left = `${pos.cx}px`;
        nodeEl.style.top = `${pos.bottomY}px`;
        nodeEl.classList.toggle('is-active-path', !!isActive);
        if (pos.branchId != null) nodeEl.dataset.branchId = String(pos.branchId);
      }
      const shadowEl = shellEls.world.querySelector(`.adv-node-shadow[data-node-id="${nodeId}"]`);
      if (shadowEl) {
        shadowEl.style.left = `${pos.cx}px`;
        shadowEl.style.top = `${pos.bottomY}px`;
      }
      const stemEl = shellEls.world.querySelector(`.adv-stem-line[data-node-id="${nodeId}"]`);
      if (stemEl) {
        stemEl.setAttribute('x1', String(pos.cx));
        stemEl.setAttribute('x2', String(pos.cx));
        stemEl.setAttribute('y1', String(pos.bottomY));
        stemEl.setAttribute('y2', String(axisY));
        stemEl.classList.remove('is-hover-core');
        stemEl.classList.toggle('active-branch', !!isActive);
      }
    };

    const clearRibbonDropHighlight = () => {
      if (!shellEls || !shellEls.world) return;
      for (const el of shellEls.world.querySelectorAll('.adv-lane-line.drop-target-lane')) {
        el.classList.remove('drop-target-lane');
      }
    };

    const setRibbonDropHighlight = (branchId) => {
      clearRibbonDropHighlight();
      if (branchId == null || !shellEls || !shellEls.world) return;
      const laneLine = shellEls.world.querySelector(`.adv-lane-line[data-branch-id="${branchId}"]`);
      if (laneLine) laneLine.classList.add('drop-target-lane');
    };

    const applyRibbonGeometryToDom = (branchId, rm) => {
      if (!shellEls || !shellEls.world || !rm) return;
      const g = shellEls.world.querySelector(`.adv-lane-ribbon[data-branch-id="${branchId}"]`);
      if (g) {
        g.querySelector('.adv-ribbon-shadow path')?.setAttribute('d', rm.borderShaftD);
        if (rm.headPoints) {
          g.querySelector('.adv-ribbon-shadow polygon')?.setAttribute('points', rm.headPoints);
          g.querySelector('.adv-ribbon-head-border')?.setAttribute('points', rm.headPoints);
          g.querySelector('.adv-ribbon-head-fill')?.setAttribute('points', rm.headPoints);
        }
        g.querySelector('.adv-ribbon-border')?.setAttribute('d', rm.borderShaftD);
        g.querySelector('.adv-ribbon-fill')?.setAttribute('d', rm.shaftD);
      }
      shellEls.world.querySelector(`path.adv-lane-hit[data-branch-id="${branchId}"]`)?.setAttribute('d', rm.hitShaftD);
      if (rm.headPoints) {
        shellEls.world.querySelector(`polygon.adv-lane-hit-head[data-branch-id="${branchId}"]`)?.setAttribute('points', rm.headPoints);
      }
    };

    // 仅原地更新受影响的分支节点、垂线与丝带长度，冻结子分支丝带及其余分支以节省性能开销
    const applyItemDragPreview = (candSim, activeBranchIds) => {
      if (!nodeDrag) return;
      const activeSet = new Set(activeBranchIds || []);
      for (const bid of activeSet) nodeDrag.dirtyBranchIds.add(bid);
      const { origSim, origLayout } = nodeDrag;
      const effItemScale = viewState.uiScale * viewState.itemScale;
      const candEffNodeIds = candSim
        ? resolveEffectiveActivePath(candSim, nodeDrag.dropState?.toBranchId ?? viewState.activeBranchId, viewState.activeVariants).activeNodeIds
        : null;
      const origEffNodeIds = resolveEffectiveActivePath(origSim, viewState.activeBranchId, viewState.activeVariants).activeNodeIds;

      for (const bid of nodeDrag.dirtyBranchIds) {
        const lm = origLayout.laneMeta.get(bid);
        if (!lm) continue;
        if (candSim && activeSet.has(bid)) {
          const brSim = candSim.branchMap.get(bid);
          if (!brSim) continue;
          const posMap = computeLaneNodePositions(brSim, lm, origLayout.originX);
          const order = brSim.nodes.map((sn) => sn.nodeId);
          nodeDrag.previewBranchOrder.set(bid, order);
          let previewMaxX = lm.forkX + (lm.laneIdx === 0 ? 240 : 190) * Math.max(viewState.uiScale, effItemScale);
          for (const [nid, pos] of posMap.entries()) {
            nodeDrag.previewNodePosMap.set(nid, pos);
            applyNodePositionToDom(nid, pos, origLayout.axisY, candEffNodeIds.has(nid));
            previewMaxX = Math.max(previewMaxX, pos.cx + 118 * effItemScale);
          }
          const rm = buildRibbonMetrics(lm.branch, { ...lm, maxX: previewMaxX }, origLayout.laneMeta, origLayout.originX, viewState.uiScale);
          applyRibbonGeometryToDom(bid, rm);
        } else {
          const brSim = origSim.branchMap.get(bid);
          if (!brSim) continue;
          const order = brSim.nodes.map((sn) => sn.nodeId);
          nodeDrag.previewBranchOrder.set(bid, order);
          for (const sn of brSim.nodes) {
            const origPos = origLayout.nodePosMap.get(sn.nodeId);
            if (!origPos) continue;
            const restored = { ...origPos, branchId: bid };
            nodeDrag.previewNodePosMap.set(sn.nodeId, restored);
            applyNodePositionToDom(sn.nodeId, restored, origLayout.axisY, origEffNodeIds.has(sn.nodeId));
          }
          const rm = lm.ribbon || buildRibbonMetrics(lm.branch, lm, origLayout.laneMeta, origLayout.originX, viewState.uiScale);
          applyRibbonGeometryToDom(bid, rm);
        }
      }
    };

    const computeItemDropCandidate = (clientX, clientY) => {
      if (!nodeDrag) return { kind: 'keep' };
      const vpRect = viewport.getBoundingClientRect();
      if (
        clientX < vpRect.left
        || clientX > vpRect.right
        || clientY < vpRect.top
        || clientY > vpRect.bottom
      ) {
        return { kind: 'remove' };
      }

      const wx = clientX - vpRect.left - viewState.panX;
      const wy = clientY - vpRect.top - viewState.panY;
      const stack = document.elementsFromPoint(clientX, clientY);

      const hitOtherNode = stack.find((el) => (
        el.classList
        && el.classList.contains('adv-node')
        && Number(el.dataset.nodeId) !== nodeDrag.nodeId
      ));
      if (hitOtherNode) {
        const laneBid = Number(hitOtherNode.dataset.branchId);
        const targetId = Number(hitOtherNode.dataset.nodeId);
        const rect = hitOtherNode.getBoundingClientRect();
        const insertAfter = clientX >= (rect.left + rect.width * 0.5);
        const others = (nodeDrag.previewBranchOrder.get(laneBid) || []).filter((id) => id !== nodeDrag.nodeId);
        const idx = others.indexOf(targetId);
        if (idx >= 0) {
          if (!insertAfter) {
            return { kind: 'move', toBranchId: laneBid, targetNodeId: others[idx], insertAfter: false };
          }
          if (idx + 1 < others.length) {
            return { kind: 'move', toBranchId: laneBid, targetNodeId: others[idx + 1], insertAfter: false };
          }
          return { kind: 'move', toBranchId: laneBid, targetNodeId: null, insertAfter: true };
        }
        return { kind: 'move', toBranchId: laneBid, targetNodeId: targetId, insertAfter };
      }

      const hitOwnNode = stack.find((el) => (
        el.classList
        && el.classList.contains('adv-node')
        && Number(el.dataset.nodeId) === nodeDrag.nodeId
      ));
      if (hitOwnNode) {
        return { kind: 'keep' };
      }

      let laneBid = null;
      const hitLane = stack.find((el) => (
        el.classList
        && (el.classList.contains('adv-lane-hit') || el.classList.contains('adv-branch-chip'))
        && el.dataset.branchId != null
      ));
      if (hitLane) {
        laneBid = Number(hitLane.dataset.branchId);
      } else {
        const effItemScale = viewState.uiScale * viewState.itemScale;
        let bestDist = Infinity;
        for (const [bid, lm] of nodeDrag.origLayout.laneMeta.entries()) {
          const topBound = lm.laneY - (lm.maxStagger || 0) * (BASE_STAGGER_STEP_Y * effItemScale) - 122 * effItemScale;
          const bottomBound = Math.min(nodeDrag.origLayout.axisY - 8, lm.laneY + 26 * effItemScale);
          const leftBound = lm.forkX - 24 * viewState.uiScale;
          const order = nodeDrag.previewBranchOrder.get(bid) || [];
          let maxPreviewCx = -Infinity;
          for (const oid of order) {
            const p = nodeDrag.previewNodePosMap.get(oid);
            if (p && p.cx > maxPreviewCx) maxPreviewCx = p.cx;
          }
          const rightBound = Math.max(
            lm.maxX,
            lm.ribbon ? lm.ribbon.tipX : lm.maxX,
            maxPreviewCx > -Infinity ? maxPreviewCx + 118 * effItemScale : -Infinity,
          ) + 56 * effItemScale;
          if (wx >= leftBound && wx <= rightBound && wy >= topBound && wy <= bottomBound) {
            const dist = Math.abs(wy - lm.railY);
            if (dist < bestDist) {
              bestDist = dist;
              laneBid = bid;
            }
          }
        }
      }

      if (laneBid == null) {
        return { kind: 'remove' };
      }

      const others = (nodeDrag.previewBranchOrder.get(laneBid) || []).filter((id) => id !== nodeDrag.nodeId);
      for (const oid of others) {
        const p = nodeDrag.previewNodePosMap.get(oid);
        if (p && p.cx > wx) {
          return { kind: 'move', toBranchId: laneBid, targetNodeId: oid, insertAfter: false };
        }
      }
      return { kind: 'move', toBranchId: laneBid, targetNodeId: null, insertAfter: true };
    };

    const updateNodeDropTarget = (clientX, clientY) => {
      if (!nodeDrag || !lastRenderCtx) return;
      const cand = computeItemDropCandidate(clientX, clientY);
      if (cand.kind === 'keep') return;

      const key = cand.kind === 'remove'
        ? 'remove'
        : `move:${cand.toBranchId}:${cand.targetNodeId == null ? 'end' : cand.targetNodeId}:${cand.insertAfter ? 1 : 0}`;
      if (key === nodeDrag.previewKey) return;
      nodeDrag.previewKey = key;

      if (cand.kind === 'remove') {
        const occ = findOccupyingUpgradeForNode(nodeDrag.origPlan, nodeDrag.fromBranchId, nodeDrag.nodeId, itemById, viewState.activeVariants);
        clearRibbonDropHighlight();
        if (occ.blocked) {
          const msg = `此物品已被「${occ.byName}」占用`;
          nodeDrag.dropState = { kind: 'remove-blocked', message: msg };
          setGhostState(nodeDrag.ghostEl, 'invalid', msg);
          nodeDrag.sourceEl?.classList.remove('is-drag-remove');
          nodeDrag.shadowEl?.classList.remove('is-drag-remove');
        } else {
          nodeDrag.dropState = { kind: 'remove' };
          setGhostState(nodeDrag.ghostEl, 'remove', '松手移出路线');
          nodeDrag.sourceEl?.classList.add('is-drag-remove');
          nodeDrag.shadowEl?.classList.add('is-drag-remove');
        }
        applyItemDragPreview(null, []);
        return;
      }

      nodeDrag.sourceEl?.classList.remove('is-drag-remove');
      nodeDrag.shadowEl?.classList.remove('is-drag-remove');
      const entry = store.currentEntry();
      const sellPrioMap = entry && entry.build ? buildSellPriorityMap(entry.build) : null;
      const candPlan = clonePlan(nodeDrag.origPlan);
      const res = planMoveNode(
        candPlan,
        nodeDrag.fromBranchId,
        nodeDrag.nodeId,
        cand.toBranchId,
        cand.targetNodeId,
        cand.insertAfter,
        itemById,
        sellPrioMap,
        viewState.activeVariants,
      );
      if (res.ok) {
        const candSim = simulatePlan(candPlan, itemById, viewState.activeVariants, sellPrioMap);
        nodeDrag.dropState = { kind: 'move', plan: candPlan, toBranchId: res.toBranchId };
        nodeDrag.lastValidMove = cand;
        setGhostState(nodeDrag.ghostEl, 'normal', '');
        setRibbonDropHighlight(res.toBranchId);
        applyItemDragPreview(candSim, [nodeDrag.fromBranchId, res.toBranchId]);
      } else if (res.reason === 'noop') {
        nodeDrag.dropState = { kind: 'noop' };
        nodeDrag.lastValidMove = cand;
        setGhostState(nodeDrag.ghostEl, 'normal', '');
        setRibbonDropHighlight(nodeDrag.fromBranchId);
        applyItemDragPreview(null, []);
      } else {
        const msg = res.message || '无法移动到该位置';
        nodeDrag.dropState = { kind: 'invalid', message: msg };
        setGhostState(nodeDrag.ghostEl, 'invalid', msg);
        clearRibbonDropHighlight();
        applyItemDragPreview(null, []);
      }
    };

    viewport.addEventListener('mousedown', (ev) => {
      // 抑制 Windows Chromium/WebView2 在物品卡片/技能格/轴上技能中键点击时弹出自动滚屏图标
      if (ev.button === 1) {
        const midNodeEl = ev.target.closest('.adv-node[data-node-id]');
        const midSkillEl = ev.target.closest('.adv-skill-cell[data-skill-node-aid], .adv-axis-skill[data-skill-node-aid]');
        if ((midNodeEl && !ev.target.closest('button, input, .adv-star-row')) || midSkillEl) {
          ev.preventDefault();
          ev.stopPropagation();
        }
        return;
      }
      if (ev.button !== 0) return;

      // 4a. 节点卡左键拖拽排序（仅编辑模式、非点选汰换态、点非交互按钮区域）
      const nodeEl = ev.target.closest('.adv-node[data-node-id]');
      if (nodeEl) {
        if (viewState.pickingSellForNodeId != null) return;
        if (!store.state.editMode || ev.target.closest('button, input, .adv-star-row')) return;
        const nid = Number(nodeEl.dataset.nodeId);
        const bid = Number(nodeEl.dataset.branchId);
        const sn = lastRenderCtx && lastRenderCtx.sim && lastRenderCtx.sim.nodeMap.get(nid);
        if (!sn) return;
        ev.preventDefault();
        ev.stopPropagation();

        nodeDrag = {
          startX: ev.clientX,
          startY: ev.clientY,
          lastX: ev.clientX,
          lastY: ev.clientY,
          fromBranchId: bid,
          nodeId: nid,
          sourceEl: nodeEl,
          shadowEl: shellEls && shellEls.world ? shellEls.world.querySelector(`.adv-node-shadow[data-node-id="${nid}"]`) : null,
          item: sn.item,
          active: false,
          ghostEl: null,
          origPlan: null,
          origSim: null,
          origLayout: null,
          previewNodePosMap: null,
          previewBranchOrder: null,
          dirtyBranchIds: null,
          previewKey: 'orig',
          dropState: { kind: 'noop' },
          lastValidMove: null,
          edgePanRaf: 0,
        };

        const stopEdgePan = () => {
          if (nodeDrag && nodeDrag.edgePanRaf) {
            cancelAnimationFrame(nodeDrag.edgePanRaf);
            nodeDrag.edgePanRaf = 0;
          }
        };

        const runEdgePan = () => {
          if (!nodeDrag || !nodeDrag.active) {
            stopEdgePan();
            return;
          }
          const vpRect = viewport.getBoundingClientRect();
          const inVerticalBounds = nodeDrag.lastY >= vpRect.top && nodeDrag.lastY <= vpRect.bottom;
          let stepX = 0;
          if (inVerticalBounds) {
            if (nodeDrag.lastX < vpRect.left + 44) stepX = 11;
            else if (nodeDrag.lastX > vpRect.right - 44) stepX = -11;
          }
          if (stepX !== 0) {
            viewState.panX += stepX;
            applyWorldTransform();
            updateNodeDropTarget(nodeDrag.lastX, nodeDrag.lastY);
            nodeDrag.edgePanRaf = requestAnimationFrame(runEdgePan);
          } else {
            nodeDrag.edgePanRaf = 0;
          }
        };

        const finishNodeDrag = (cancelled) => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          window.removeEventListener('keydown', onKeyDown);
          stopEdgePan();
          clearRibbonDropHighlight();
          viewport.classList.remove('is-dragging-node');
          if (nodeDrag && nodeDrag.sourceEl) {
            nodeDrag.sourceEl.classList.remove('is-drag-source', 'is-drag-remove');
          }
          if (nodeDrag && nodeDrag.shadowEl) {
            nodeDrag.shadowEl.classList.remove('is-drag-source', 'is-drag-remove');
          }
          if (nodeDrag && nodeDrag.ghostEl) nodeDrag.ghostEl.remove();

          const finished = nodeDrag;
          nodeDrag = null;
          if (!finished || !finished.active) return;

          justFinishedNodeDrag = true;
          requestAnimationFrame(() => { justFinishedNodeDrag = false; });

          const entry = store.currentEntry();
          if (cancelled || !finished.dropState || finished.dropState.kind === 'noop') {
            if (entry) render(entry);
            return;
          }
          if (!entry || !entry.parsed || !store.state.editMode) return;

          const ds = finished.dropState;
          if (ds.kind === 'move' && ds.plan) {
            curPlan.branches = ds.plan.branches;
            curPlan.nextBranchId = ds.plan.nextBranchId;
            curPlan.nextNodeId = ds.plan.nextNodeId;
            viewState.activeBranchId = ds.toBranchId;
            viewState.activeVariants = normalizeActiveVariants(curPlan, viewState.activeVariants);
            clearSelectedNodes();
            audio?.playQuickbuyAdd();
            commitPlanChange(entry, { rerenderCanvas: true });
            return;
          }
          if (ds.kind === 'remove') {
            const plan = ensureActivePlanForEntry(entry);
            const sellPrioMap = buildSellPriorityMap(entry.build);
            const doRemove = () => {
              const remRes = planRemoveNode(plan, finished.fromBranchId, finished.nodeId, itemById, sellPrioMap, viewState.activeVariants);
              if (!remRes.ok) {
                if (remRes.blocked) showToast(remRes.message, 'err', 3600);
                render(entry);
                return;
              }
              tooltip.hide();
              clearSelectedNodes();
              setPickingSellNode(null);
              if (!plan.branches.some((b) => b.id === viewState.activeBranchId)) {
                viewState.activeBranchId = 1;
              }
              viewState.activeVariants = normalizeActiveVariants(plan, viewState.activeVariants);
              audio?.playQuickbuyRemove();
              commitPlanChange(entry, { rerenderCanvas: true });
              if (remRes.detachedIds && remRes.detachedIds.length) {
                showToast(`已解除变体汇入，并将 ${remRes.detachedIds.length} 条续接分支解绑为独立分支（已自动补齐前置）`, 'info', 4200);
              }
            };
            if (willRemoveNodeDetachContinuations(plan, finished.fromBranchId, finished.nodeId, itemById, viewState.activeVariants)) {
              askConfirm(
                '移除此物品会使当前变体无法对齐原轴并解除汇入，其后方的续接分支将被解绑为独立分支（自动补齐缺失前置）。\n\n如果只是想换装，可取消后左键选中物品，再右键商店/出装装备替换。确定继续移除？',
                '移除变体物品',
              ).then((ok) => {
                if (ok) doRemove();
                else render(entry);
              });
              return;
            }
            doRemove();
            return;
          }
          if (ds.kind === 'invalid' || ds.kind === 'remove-blocked') {
            showToast(ds.message || '无法移动到该位置', 'err', 3400);
            render(entry);
          }
        };

        const onKeyDown = (ke) => {
          if (ke.key === 'Escape' && nodeDrag) {
            ke.preventDefault();
            finishNodeDrag(true);
          }
        };

        const onMove = (mv) => {
          if (!nodeDrag) return;
          nodeDrag.lastX = mv.clientX;
          nodeDrag.lastY = mv.clientY;
          if (!nodeDrag.active) {
            if (Math.hypot(mv.clientX - nodeDrag.startX, mv.clientY - nodeDrag.startY) <= 5) return;
            if (!lastRenderCtx || !lastRenderCtx.sim || !lastRenderCtx.layout) return;
            nodeDrag.active = true;
            clearNodeHover();
            applyBranchHover(null);
            abilityTooltip?.hide();
            if (viewState.pickingSellForNodeId != null) {
              setPickingSellNode(null);
            }
            nodeDrag.origPlan = clonePlan(curPlan);
            nodeDrag.origSim = lastRenderCtx.sim;
            nodeDrag.origLayout = lastRenderCtx.layout;
            nodeDrag.previewNodePosMap = new Map();
            for (const [k, v] of lastRenderCtx.layout.nodePosMap.entries()) {
              nodeDrag.previewNodePosMap.set(k, { ...v, branchId: v.sn ? v.sn.branchId : null });
            }
            nodeDrag.previewBranchOrder = new Map();
            for (const br of lastRenderCtx.sim.branches) {
              nodeDrag.previewBranchOrder.set(br.id, br.nodes.map((n) => n.nodeId));
            }
            nodeDrag.dirtyBranchIds = new Set([nodeDrag.fromBranchId]);
            nodeDrag.previewKey = 'orig';
            nodeDrag.dropState = { kind: 'noop' };

            viewport.classList.add('is-dragging-node');
            nodeDrag.sourceEl.classList.add('is-drag-source');
            nodeDrag.shadowEl?.classList.add('is-drag-source');
            setRibbonDropHighlight(nodeDrag.fromBranchId);

            const ghost = document.createElement('div');
            ghost.className = 'adv-drag-ghost';
            ghost.innerHTML = `${nodeDrag.item.icon ? `<img src="${esc(nodeDrag.item.icon)}" alt="">` : ''}<span>${esc(nodeDrag.item.name)}</span>`;
            document.body.appendChild(ghost);
            nodeDrag.ghostEl = ghost;
          }

          if (nodeDrag.ghostEl) {
            nodeDrag.ghostEl.style.left = `${Math.round(mv.clientX + 14)}px`;
            nodeDrag.ghostEl.style.top = `${Math.round(mv.clientY + 14)}px`;
          }
          updateNodeDropTarget(mv.clientX, mv.clientY);

          const vpRect = viewport.getBoundingClientRect();
          const inVerticalBounds = mv.clientY >= vpRect.top && mv.clientY <= vpRect.bottom;
          if (inVerticalBounds && (mv.clientX < vpRect.left + 44 || mv.clientX > vpRect.right - 44) && !nodeDrag.edgePanRaf) {
            nodeDrag.edgePanRaf = requestAnimationFrame(runEdgePan);
          }
        };

        const onUp = () => finishNodeDrag(false);

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
        window.addEventListener('keydown', onKeyDown);
        return;
      }

      // 4b. 技能点 / 轴上技能图标左键拖拽重排（仅编辑模式、非点选汰换态）
      const skNodeEl = ev.target.closest('.adv-skill-cell[data-skill-node-aid], .adv-axis-skill[data-skill-node-aid]');
      if (skNodeEl) {
        if (viewState.pickingSellForNodeId != null || !store.state.editMode) return;
        const entry = store.currentEntry();
        if (!entry || !entry.parsed || !lastRenderCtx) return;
        const aid = Number(skNodeEl.dataset.skillNodeAid);
        const level = Number(skNodeEl.dataset.skillNodeLevel);
        const grouped = groupSkillPlacements(lastRenderCtx.places);
        const g = grouped.find((x) => Number(x.aid) === aid && Number(x.level) === level);
        if (!g) return;
        if (g.kind === 'unlock' && store.isUltSkill(entry, aid)) return;

        ev.preventDefault();
        ev.stopPropagation();

        const isAxisSkill = skNodeEl.classList.contains('adv-axis-skill');
        const isPureUnlock = g.kind === 'unlock';
        const isUnlockUp = g.kind === 'unlock-up';
        const isUlt = store.isUltSkill(entry, aid);
        const allUpgradeTiers = g.upgradeTiers.slice();
        const initMode = isPureUnlock ? 'unlock' : 'upgrade';
        const initShift = !!ev.shiftKey;
        const initTiers = initMode === 'unlock'
          ? ['解锁']
          : ((initShift && allUpgradeTiers.length > 1)
            ? [allUpgradeTiers[allUpgradeTiers.length - 1]]
            : allUpgradeTiers.slice());
        const isUltFn = (id) => store.isUltSkill(entry, id);
        const detail = skillDetailsMap && skillDetailsMap[String(aid)];
        const icoPath = store.getSkillIcon(aid) || (detail && detail.icon) || null;
        const skName = store.skillName(entry, aid) || (detail && detail.name) || (`技能 #${aid}`);

        const formatSkillGhostLabel = (activeMode, activeTiers, shiftHeld) => {
          if (activeMode === 'unlock') {
            return isUnlockUp ? `${skName} · 调整解锁顺位` : `${skName} · 解锁`;
          }
          if (shiftHeld && allUpgradeTiers.length > 1) {
            return `${skName} · 仅拆 ${activeTiers[0]}`;
          }
          if (isUnlockUp) {
            return `${skName} · 仅重排 ${activeTiers.join(' + ')}`;
          }
          return `${skName} · ${activeTiers.join(' + ')}`;
        };

        const setSkillGhostLabel = (ghostEl, text) => {
          const lbl = ghostEl && ghostEl.querySelector('.adv-drag-ghost-label');
          if (lbl && lbl.textContent !== text) lbl.textContent = text;
        };

        skillDrag = {
          startX: ev.clientX,
          startY: ev.clientY,
          lastX: ev.clientX,
          lastY: ev.clientY,
          aid,
          isAxisSkill,
          origKind: g.kind,
          lockAxis: null,
          isPureUnlock,
          isUnlockUp,
          isUlt,
          allUpgradeTiers,
          shiftKey: initShift,
          activeMode: initMode,
          activeTiers: initTiers,
          isUltFn,
          icoPath,
          skName,
          active: false,
          ghostEl: null,
          origPlaces: null,
          origSim: null,
          origRows: null,
          origLayout: null,
          previewKey: 'orig',
          dropState: { kind: 'noop' },
          edgePanRaf: 0,
        };

        const stopSkillEdgePan = () => {
          if (skillDrag && skillDrag.edgePanRaf) {
            cancelAnimationFrame(skillDrag.edgePanRaf);
            skillDrag.edgePanRaf = 0;
          }
        };

        const updateSkillDropTarget = (clientX, clientY) => {
          if (!skillDrag || !lastRenderCtx) return;
          const vpRect = viewport.getBoundingClientRect();
          const wx = clientX - vpRect.left - viewState.panX;
          const {
            origPlaces, origSim, origRows, origLayout,
            aid: sAid, isPureUnlock: sPureUnlock, isUnlockUp: sUnlockUp, isUlt: sIsUltFlag,
            allUpgradeTiers: sAllTiers, shiftKey: sShift, isUltFn: sIsUlt,
            lockAxis, origKind,
          } = skillDrag;

          // 纵向锁轴：跨技能同阶互换 / 半成品自动改点与退高阶找零 / 纯解锁换位
          if (lockAxis === 'y') {
            const wy = clientY - vpRect.top - viewState.panY;
            const rowIdx = Math.floor((wy - origLayout.skillTop) / origLayout.skillRowH);
            const targetAid = (rowIdx >= 0 && rowIdx < origRows.length) ? Number(origRows[rowIdx].abilityId) : null;
            const vTiers = sPureUnlock
              ? ['解锁']
              : (sAllTiers.length > 1 ? [sAllTiers[sAllTiers.length - 1]] : sAllTiers.slice());
            const vMode = sPureUnlock ? 'unlock' : 'upgrade';
            const key = `vert:${targetAid}:${origKind}:${vTiers.join(',')}`;
            if (key === skillDrag.previewKey) return;
            skillDrag.previewKey = key;

            skillDrag.activeMode = vMode;
            skillDrag.activeTiers = vTiers;

            if (targetAid == null || targetAid === sAid) {
              skillDrag.dropState = { kind: 'noop' };
              viewState.draggingSkill = { aid: sAid, mode: vMode, tiers: vTiers, sourceRowAid: sAid, dropTargetAid: null };
              setSkillGhostLabel(skillDrag.ghostEl, `${skName} · ${sPureUnlock ? '解锁' : vTiers[0]}`);
              setGhostState(skillDrag.ghostEl, 'normal', '');
              renderWorld(entry, origSim, origPlaces, origRows, origLayout);
              applyWorldTransform();
              lastRenderCtx = { sim: origSim, places: origPlaces, rows: origRows, layout: origLayout };
              return;
            }

            const res = transferSkillNodeToRow(origPlaces, sAid, targetAid, origKind, vTiers, sIsUlt);
            if (!res.ok) {
              skillDrag.dropState = { kind: 'noop' };
              viewState.draggingSkill = { aid: sAid, mode: vMode, tiers: vTiers, sourceRowAid: sAid, dropTargetAid: null };
              setSkillGhostLabel(skillDrag.ghostEl, `${skName} · ${sPureUnlock ? '解锁' : vTiers[0]}`);
              setGhostState(skillDrag.ghostEl, 'normal', '');
              renderWorld(entry, origSim, origPlaces, origRows, origLayout);
              applyWorldTransform();
              lastRenderCtx = { sim: origSim, places: origPlaces, rows: origRows, layout: origLayout };
              return;
            }

            const targetDetail = skillDetailsMap && skillDetailsMap[String(targetAid)];
            const targetName = store.skillName(entry, targetAid) || (targetDetail && targetDetail.name) || (`技能 #${targetAid}`);
            let ghostText = `${skName} → ${targetName}`;
            if (res.actionKind === 'unlock_swap') {
              ghostText = `${skName} ⇄ ${targetName}（互换解锁）`;
            } else if (res.actionKind === 'tier_swap') {
              ghostText = `${skName} T${res.tierNum} ⇄ ${targetName} T${res.tierNum}`;
            } else if (res.actionKind === 'tier_transfer') {
              ghostText = `${skName} → ${targetName}（升至 T${res.tierNum}）`;
            } else if (res.actionKind === 'tier_refund_transfer') {
              ghostText = `${skName} 退 T${res.refundedTier} → ${targetName} T${res.tierNum}`;
            }

            skillDrag.dropState = {
              kind: 'reorder',
              places: res.places,
              currencyChanges: res.currencyChanges,
              vertAction: res.actionKind,
              targetAid,
              tierNum: res.tierNum,
              refundedTier: res.refundedTier,
            };
            const previewMarksPlan = { skillMarks: { ...(curPlan.skillMarks || {}) } };
            if (res.actionKind === 'tier_transfer') {
              let maxB = 0;
              for (const p of origPlaces) {
                if (Number(p.aid) === targetAid && p.tier !== '解锁') {
                  const tn = SKILL_TIER_ORDER[p.tier] || 0;
                  if (tn > maxB) maxB = tn;
                }
              }
              const moveNums = [];
              for (let t = maxB + 1; t <= res.tierNum; t++) moveNums.push(t);
              planTransferSkillMarks(previewMarksPlan, sAid, targetAid, moveNums);
            } else if (res.actionKind === 'tier_refund_transfer') {
              pruneOrphanSkillMarks(previewMarksPlan, res.places);
            }
            viewState.draggingSkill = {
              aid: targetAid,
              mode: res.actionKind === 'unlock_swap' ? 'unlock' : 'upgrade',
              tiers: res.actionKind === 'unlock_swap' ? ['解锁'] : [`T${res.tierNum}`],
              sourceRowAid: sAid,
              dropTargetAid: targetAid,
            };
            setSkillGhostLabel(skillDrag.ghostEl, ghostText);
            setGhostState(skillDrag.ghostEl, 'normal', '');
            renderWorld(entry, origSim, res.places, origRows, origLayout, previewMarksPlan.skillMarks);
            applyWorldTransform();
            lastRenderCtx = { sim: origSim, places: res.places, rows: origRows, layout: origLayout };
            return;
          }

          const normalUnlocks = origPlaces.filter((x) => x.tier === '解锁' && !sIsUlt(x.aid));
          const stack = document.elementsFromPoint(clientX, clientY);
          const hitCell = stack.find((el) => (
            el.classList
            && (el.classList.contains('adv-skill-cell') || el.classList.contains('adv-axis-skill'))
            && el.dataset.skillNodeAid != null
          ));

          let activeMode = 'upgrade';
          let targetSlotIdx = -1;

          if (sPureUnlock) {
            activeMode = 'unlock';
            const slotXs = [];
            for (let i = 0; i < normalUnlocks.length; i++) {
              const lv = UNLOCK_SLOTS[i] !== undefined ? UNLOCK_SLOTS[i] : UNLOCK_SLOTS[UNLOCK_SLOTS.length - 1];
              slotXs.push(sx(PROG_SOULS_NUM[lv] ?? 0, origLayout.originX));
            }
            targetSlotIdx = 0;
            for (let i = 0; i < slotXs.length - 1; i++) {
              if (wx >= (slotXs[i] + slotXs[i + 1]) * 0.5) targetSlotIdx = i + 1;
            }
          } else if (sUnlockUp && !sIsUltFlag && !sShift) {
            if (hitCell && hitCell.classList.contains('up')) {
              activeMode = 'upgrade';
            } else if (hitCell) {
              const hLv = Number(hitCell.dataset.skillNodeLevel);
              const sIdx = UNLOCK_SLOTS.indexOf(hLv);
              if (sIdx >= 0 && sIdx < normalUnlocks.length) {
                activeMode = 'unlock';
                targetSlotIdx = sIdx;
              }
            }
            if (activeMode !== 'unlock' && !(hitCell && hitCell.classList.contains('up'))) {
              for (let i = 0; i < Math.min(normalUnlocks.length, UNLOCK_SLOTS.length); i++) {
                const lv = UNLOCK_SLOTS[i];
                const slotX = sx(PROG_SOULS_NUM[lv] ?? 0, origLayout.originX);
                const nextX = sx(PROG_SOULS_NUM[lv + 1] ?? 0, origLayout.originX);
                const halfBand = Math.min(24 * viewState.uiScale, Math.abs(nextX - slotX) * 0.42);
                if (Math.abs(wx - slotX) <= halfBand) {
                  activeMode = 'unlock';
                  targetSlotIdx = i;
                  break;
                }
              }
            }
          }

          let res;
          let key;
          let activeTiers;
          if (activeMode === 'unlock') {
            activeTiers = ['解锁'];
            key = `unlock:${targetSlotIdx}`;
            if (key === skillDrag.previewKey) return;
            skillDrag.previewKey = key;
            res = reorderSkillUnlock(origPlaces, sAid, targetSlotIdx, sIsUlt);
          } else {
            activeTiers = (sShift && sAllTiers.length > 1)
              ? [sAllTiers[sAllTiers.length - 1]]
              : sAllTiers.slice();
            const dragSet = new Set(activeTiers);
            const curPlaces = lastRenderCtx.places;
            const others = [];
            for (const x of curPlaces) {
              if (x.tier === '解锁') continue;
              if (Number(x.aid) === sAid && dragSet.has(x.tier)) continue;
              others.push(x);
            }

            let insertIdx = null;
            if (hitCell) {
              const hAid = Number(hitCell.dataset.skillNodeAid);
              const hLv = Number(hitCell.dataset.skillNodeLevel);
              const hitIsSelf = hAid === sAid && others.findIndex((o) => Number(o.aid) === hAid && Number(o.level) === hLv) < 0;
              if (hitIsSelf) {
                const ghostLbl = formatSkillGhostLabel(activeMode, activeTiers, sShift);
                setSkillGhostLabel(skillDrag.ghostEl, ghostLbl);
                return;
              }
              let firstIdx = -1;
              let lastIdx = -1;
              for (let i = 0; i < others.length; i++) {
                if (Number(others[i].aid) === hAid && Number(others[i].level) === hLv) {
                  if (firstIdx < 0) firstIdx = i;
                  lastIdx = i;
                }
              }
              if (firstIdx >= 0) {
                const rect = hitCell.getBoundingClientRect();
                insertIdx = clientX >= (rect.left + rect.width * 0.5) ? lastIdx + 1 : firstIdx;
              }
            }
            if (insertIdx == null) {
              insertIdx = others.length;
              for (let i = 0; i < others.length; i++) {
                const ox = sx(PROG_SOULS_NUM[others[i].level] ?? 0, origLayout.originX);
                if (ox > wx) {
                  insertIdx = i;
                  break;
                }
              }
            }
            key = `upgrade:${activeTiers.join(',')}:${insertIdx}`;
            if (key === skillDrag.previewKey) return;
            skillDrag.previewKey = key;
            res = reorderSkillUpgrade(origPlaces, sAid, activeTiers, insertIdx, sIsUlt);
          }

          skillDrag.activeMode = activeMode;
          skillDrag.activeTiers = activeTiers;
          viewState.draggingSkill = { aid: sAid, mode: activeMode, tiers: activeTiers };
          setSkillGhostLabel(skillDrag.ghostEl, formatSkillGhostLabel(activeMode, activeTiers, sShift));

          if (res.ok) {
            skillDrag.dropState = { kind: 'reorder', places: res.places, currencyChanges: res.currencyChanges };
            setGhostState(skillDrag.ghostEl, 'normal', '');
            renderWorld(entry, origSim, res.places, origRows, origLayout);
            applyWorldTransform();
            lastRenderCtx = { sim: origSim, places: res.places, rows: origRows, layout: origLayout };
          } else if (res.reason === 'noop' || res.reason === 'useless_delay') {
            skillDrag.dropState = { kind: 'noop' };
            setGhostState(skillDrag.ghostEl, 'normal', '');
            renderWorld(entry, origSim, origPlaces, origRows, origLayout);
            applyWorldTransform();
            lastRenderCtx = { sim: origSim, places: origPlaces, rows: origRows, layout: origLayout };
          } else {
            const msg = res.message || '无法移动到该位置';
            skillDrag.dropState = { kind: 'invalid', message: msg };
            setGhostState(skillDrag.ghostEl, 'invalid', msg);
            renderWorld(entry, origSim, origPlaces, origRows, origLayout);
            applyWorldTransform();
            lastRenderCtx = { sim: origSim, places: origPlaces, rows: origRows, layout: origLayout };
          }
        };

        const runSkillEdgePan = () => {
          if (!skillDrag || !skillDrag.active || skillDrag.lockAxis !== 'x') {
            stopSkillEdgePan();
            return;
          }
          const vpRect = viewport.getBoundingClientRect();
          const inVerticalBounds = skillDrag.lastY >= vpRect.top && skillDrag.lastY <= vpRect.bottom;
          let stepX = 0;
          if (inVerticalBounds) {
            if (skillDrag.lastX < vpRect.left + 44) stepX = 11;
            else if (skillDrag.lastX > vpRect.right - 44) stepX = -11;
          }
          if (stepX !== 0) {
            viewState.panX += stepX;
            applyWorldTransform();
            updateSkillDropTarget(skillDrag.lastX, skillDrag.lastY);
            skillDrag.edgePanRaf = requestAnimationFrame(runSkillEdgePan);
          } else {
            skillDrag.edgePanRaf = 0;
          }
        };

        const finishSkillDrag = (cancelled) => {
          window.removeEventListener('mousemove', onSkMove);
          window.removeEventListener('mouseup', onSkUp);
          window.removeEventListener('keydown', onSkKeyDown);
          window.removeEventListener('keyup', onSkKeyUp);
          stopSkillEdgePan();
          viewport.classList.remove('is-dragging-skill');
          viewState.draggingSkill = null;
          if (skillDrag && skillDrag.ghostEl) skillDrag.ghostEl.remove();

          const finished = skillDrag;
          skillDrag = null;
          if (!finished || !finished.active) return;

          justFinishedNodeDrag = true;
          requestAnimationFrame(() => { justFinishedNodeDrag = false; });

          const curEntry = store.currentEntry();
          if (cancelled || !finished.dropState || finished.dropState.kind === 'noop') {
            if (curEntry) render(curEntry);
            return;
          }
          if (!curEntry || !curEntry.parsed || !store.state.editMode) return;

          const ds = finished.dropState;
          if (ds.kind === 'reorder') {
            store.applySkillOrder(curEntry, ds.currencyChanges);
            let marksChanged = false;
            const plan = ensureActivePlanForEntry(curEntry);
            if (ds.vertAction === 'tier_transfer' && finished.origPlaces) {
              let maxB = 0;
              for (const p of finished.origPlaces) {
                if (Number(p.aid) === ds.targetAid && p.tier !== '解锁') {
                  const tn = SKILL_TIER_ORDER[p.tier] || 0;
                  if (tn > maxB) maxB = tn;
                }
              }
              const moveNums = [];
              for (let t = maxB + 1; t <= ds.tierNum; t++) moveNums.push(t);
              marksChanged = planTransferSkillMarks(plan, finished.aid, ds.targetAid, moveNums).changed;
            } else if (ds.vertAction === 'tier_refund_transfer' && ds.places) {
              marksChanged = pruneOrphanSkillMarks(plan, ds.places).changed;
            }
            if (marksChanged) {
              writePlanToBuild(curEntry.build, plan);
            }
            if (finished.activeMode === 'unlock') audio?.playAbilityTrain();
            else audio?.playAbilityUpgrade();
            if (onPlanCommitted) onPlanCommitted(curEntry, { rerenderCanvas: false });
            render(curEntry);
            return;
          }
          if (ds.kind === 'invalid') {
            showToast(ds.message || '无法移动到该位置', 'err', 3200);
            render(curEntry);
          }
        };

        const onSkKeyDown = (ke) => {
          if (!skillDrag) return;
          if (ke.key === 'Escape') {
            ke.preventDefault();
            finishSkillDrag(true);
            return;
          }
          if (ke.key === 'Shift' && skillDrag.active && skillDrag.lockAxis === 'x' && !skillDrag.shiftKey) {
            skillDrag.shiftKey = true;
            updateSkillDropTarget(skillDrag.lastX, skillDrag.lastY);
          }
        };

        const onSkKeyUp = (ke) => {
          if (!skillDrag) return;
          if (ke.key === 'Shift' && skillDrag.active && skillDrag.lockAxis === 'x' && skillDrag.shiftKey) {
            skillDrag.shiftKey = false;
            updateSkillDropTarget(skillDrag.lastX, skillDrag.lastY);
          }
        };

        const onSkMove = (mv) => {
          if (!skillDrag) return;
          skillDrag.lastX = mv.clientX;
          skillDrag.lastY = mv.clientY;
          skillDrag.shiftKey = !!mv.shiftKey;
          if (!skillDrag.active) {
            const dx = mv.clientX - skillDrag.startX;
            const dy = mv.clientY - skillDrag.startY;
            if (Math.hypot(dx, dy) <= 8) return;
            if (!lastRenderCtx || !lastRenderCtx.sim || !lastRenderCtx.layout) return;
            skillDrag.active = true;
            skillDrag.lockAxis = skillDrag.isAxisSkill ? 'x' : (Math.abs(dy) > Math.abs(dx) * 1.15 ? 'y' : 'x');
            clearNodeHover();
            applyBranchHover(null);
            abilityTooltip?.hide();
            hideCrosshair();
            skillDrag.origPlaces = lastRenderCtx.places.map((p) => ({ ...p }));
            skillDrag.origSim = lastRenderCtx.sim;
            skillDrag.origRows = lastRenderCtx.rows;
            skillDrag.origLayout = lastRenderCtx.layout;
            skillDrag.activeMode = skillDrag.isPureUnlock ? 'unlock' : 'upgrade';
            skillDrag.activeTiers = skillDrag.activeMode === 'unlock'
              ? ['解锁']
              : (((skillDrag.lockAxis === 'y' || skillDrag.shiftKey) && skillDrag.allUpgradeTiers.length > 1)
                ? [skillDrag.allUpgradeTiers[skillDrag.allUpgradeTiers.length - 1]]
                : skillDrag.allUpgradeTiers.slice());
            viewState.draggingSkill = {
              aid: skillDrag.aid,
              mode: skillDrag.activeMode,
              tiers: skillDrag.activeTiers,
              sourceRowAid: skillDrag.lockAxis === 'y' ? skillDrag.aid : null,
              dropTargetAid: null,
            };
            viewport.classList.add('is-dragging-skill');

            const ghost = document.createElement('div');
            ghost.className = 'adv-drag-ghost';
            const icoHtml = skillDrag.icoPath
              ? `<span class="adv-drag-ghost-skill-ico" style="-webkit-mask-image:url('${esc(skillDrag.icoPath)}');mask-image:url('${esc(skillDrag.icoPath)}')"></span>`
              : '';
            const labelText = skillDrag.lockAxis === 'y'
              ? `${skillDrag.skName} · ${skillDrag.isPureUnlock ? '解锁' : skillDrag.activeTiers[0]}`
              : formatSkillGhostLabel(skillDrag.activeMode, skillDrag.activeTiers, skillDrag.shiftKey);
            ghost.innerHTML = `${icoHtml}<span class="adv-drag-ghost-label">${esc(labelText)}</span>`;
            document.body.appendChild(ghost);
            skillDrag.ghostEl = ghost;

            renderWorld(entry, skillDrag.origSim, skillDrag.origPlaces, skillDrag.origRows, skillDrag.origLayout);
            applyWorldTransform();
          }

          if (skillDrag.ghostEl) {
            skillDrag.ghostEl.style.left = `${Math.round(mv.clientX + 14)}px`;
            skillDrag.ghostEl.style.top = `${Math.round(mv.clientY + 14)}px`;
          }
          updateSkillDropTarget(mv.clientX, mv.clientY);

          if (skillDrag.lockAxis === 'x') {
            const vpRect = viewport.getBoundingClientRect();
            const inVerticalBounds = mv.clientY >= vpRect.top && mv.clientY <= vpRect.bottom;
            if (inVerticalBounds && (mv.clientX < vpRect.left + 44 || mv.clientX > vpRect.right - 44) && !skillDrag.edgePanRaf) {
              skillDrag.edgePanRaf = requestAnimationFrame(runSkillEdgePan);
            }
          }
        };

        const onSkUp = () => finishSkillDrag(false);

        window.addEventListener('mousemove', onSkMove);
        window.addEventListener('mouseup', onSkUp);
        window.addEventListener('keydown', onSkKeyDown);
        window.addEventListener('keyup', onSkKeyUp);
        return;
      }

      // 4b-2. 左侧技能按钮上下拖拽整行互换（普通↔普通全换，涉及大招仅换升级并保留解锁）
      const skBtnEl = ev.target.closest('.adv-skills-sticky .skill-btn[data-skill]');
      if (skBtnEl) {
        if (viewState.pickingSellForNodeId != null || !store.state.editMode) return;
        const entry = store.currentEntry();
        if (!entry || !entry.parsed || !lastRenderCtx) return;
        const sourceAid = Number(skBtnEl.dataset.skill);
        const isUltFn = (id) => store.isUltSkill(entry, id);
        const detail = skillDetailsMap && skillDetailsMap[String(sourceAid)];
        const icoPath = store.getSkillIcon(sourceAid) || (detail && detail.icon) || null;
        const srcName = store.skillName(entry, sourceAid) || (detail && detail.name) || (`技能 #${sourceAid}`);

        skillRowDrag = {
          startX: ev.clientX,
          startY: ev.clientY,
          sourceAid,
          srcName,
          icoPath,
          isUltFn,
          active: false,
          ghostEl: null,
          origPlaces: null,
          origSim: null,
          origRows: null,
          origLayout: null,
          previewKey: 'orig',
          dropState: { kind: 'noop' },
        };

        const setRowGhostLabel = (ghostEl, text) => {
          const lbl = ghostEl && ghostEl.querySelector('.adv-drag-ghost-label');
          if (lbl && lbl.textContent !== text) lbl.textContent = text;
        };

        const updateRowSwapTarget = (clientY) => {
          if (!skillRowDrag || !lastRenderCtx) return;
          const vpRect = viewport.getBoundingClientRect();
          const { origPlaces, origSim, origRows, origLayout, sourceAid: sAid, srcName: sName, isUltFn: sIsUlt } = skillRowDrag;
          const wy = clientY - vpRect.top - viewState.panY;
          const rowIdx = Math.floor((wy - origLayout.skillTop) / origLayout.skillRowH);
          const targetAid = (rowIdx >= 0 && rowIdx < origRows.length) ? Number(origRows[rowIdx].abilityId) : null;
          const key = `row:${targetAid}`;
          if (key === skillRowDrag.previewKey) return;
          skillRowDrag.previewKey = key;

          if (targetAid == null || targetAid === sAid) {
            skillRowDrag.dropState = { kind: 'noop' };
            viewState.draggingSkill = { aid: null, mode: 'row-swap', tiers: [], sourceRowAid: sAid, dropTargetAid: null };
            setRowGhostLabel(skillRowDrag.ghostEl, `${sName} · 上下拖拽互换`);
            renderWorld(entry, origSim, origPlaces, origRows, origLayout);
            applyWorldTransform();
            lastRenderCtx = { sim: origSim, places: origPlaces, rows: origRows, layout: origLayout };
            return;
          }

          const res = swapSkillRows(origPlaces, sAid, targetAid, sIsUlt);
          if (!res.ok) {
            skillRowDrag.dropState = { kind: 'noop' };
            viewState.draggingSkill = { aid: null, mode: 'row-swap', tiers: [], sourceRowAid: sAid, dropTargetAid: null };
            setRowGhostLabel(skillRowDrag.ghostEl, `${sName} · 上下拖拽互换`);
            renderWorld(entry, origSim, origPlaces, origRows, origLayout);
            applyWorldTransform();
            lastRenderCtx = { sim: origSim, places: origPlaces, rows: origRows, layout: origLayout };
            return;
          }

          const dstDetail = skillDetailsMap && skillDetailsMap[String(targetAid)];
          const dstName = store.skillName(entry, targetAid) || (dstDetail && dstDetail.name) || (`技能 #${targetAid}`);
          const tipText = res.swapKind === 'upgrade_row'
            ? `${sName} ⇄ ${dstName}（互换全部升级，解锁不变）`
            : `${sName} ⇄ ${dstName}（整行互换）`;
          skillRowDrag.dropState = {
            kind: 'reorder',
            places: res.places,
            currencyChanges: res.currencyChanges,
            targetAid,
            swapKind: res.swapKind,
          };
          const previewSwapPlan = { skillMarks: { ...(curPlan.skillMarks || {}) } };
          planSwapSkillMarks(previewSwapPlan, sAid, targetAid, { upgradeOnly: res.swapKind === 'upgrade_row' });
          viewState.draggingSkill = { aid: null, mode: 'row-swap', tiers: [], sourceRowAid: sAid, dropTargetAid: targetAid };
          setRowGhostLabel(skillRowDrag.ghostEl, tipText);
          renderWorld(entry, origSim, res.places, origRows, origLayout, previewSwapPlan.skillMarks);
          applyWorldTransform();
          lastRenderCtx = { sim: origSim, places: res.places, rows: origRows, layout: origLayout };
        };

        const finishRowDrag = (cancelled) => {
          window.removeEventListener('mousemove', onRowMove);
          window.removeEventListener('mouseup', onRowUp);
          window.removeEventListener('keydown', onRowKeyDown);
          viewport.classList.remove('is-dragging-skill');
          viewState.draggingSkill = null;
          if (skillRowDrag && skillRowDrag.ghostEl) skillRowDrag.ghostEl.remove();

          const finished = skillRowDrag;
          skillRowDrag = null;
          if (!finished || !finished.active) return;

          justFinishedNodeDrag = true;
          requestAnimationFrame(() => { justFinishedNodeDrag = false; });

          const curEntry = store.currentEntry();
          if (cancelled || !finished.dropState || finished.dropState.kind === 'noop') {
            if (curEntry) render(curEntry);
            return;
          }
          if (!curEntry || !curEntry.parsed || !store.state.editMode) return;

          if (finished.dropState.kind === 'reorder') {
            store.applySkillOrder(curEntry, finished.dropState.currencyChanges);
            if (finished.dropState.targetAid != null) {
              const plan = ensureActivePlanForEntry(curEntry);
              const sw = planSwapSkillMarks(plan, finished.sourceAid, finished.dropState.targetAid, {
                upgradeOnly: finished.dropState.swapKind === 'upgrade_row',
              });
              if (sw.changed) writePlanToBuild(curEntry.build, plan);
            }
            audio?.playAbilityUpgrade();
            if (onPlanCommitted) onPlanCommitted(curEntry, { rerenderCanvas: false });
            render(curEntry);
          }
        };

        const onRowKeyDown = (ke) => {
          if (ke.key === 'Escape' && skillRowDrag) {
            ke.preventDefault();
            finishRowDrag(true);
          }
        };

        const onRowMove = (mv) => {
          if (!skillRowDrag) return;
          if (!skillRowDrag.active) {
            const dx = mv.clientX - skillRowDrag.startX;
            const dy = mv.clientY - skillRowDrag.startY;
            if (Math.hypot(dx, dy) <= 8) return;
            if (!lastRenderCtx || !lastRenderCtx.sim || !lastRenderCtx.layout) return;
            skillRowDrag.active = true;
            clearNodeHover();
            applyBranchHover(null);
            abilityTooltip?.hide();
            hideCrosshair();
            skillRowDrag.origPlaces = lastRenderCtx.places.map((p) => ({ ...p }));
            skillRowDrag.origSim = lastRenderCtx.sim;
            skillRowDrag.origRows = lastRenderCtx.rows;
            skillRowDrag.origLayout = lastRenderCtx.layout;
            viewState.draggingSkill = { aid: null, mode: 'row-swap', tiers: [], sourceRowAid: skillRowDrag.sourceAid, dropTargetAid: null };
            viewport.classList.add('is-dragging-skill');

            const ghost = document.createElement('div');
            ghost.className = 'adv-drag-ghost';
            const icoHtml = skillRowDrag.icoPath
              ? `<span class="adv-drag-ghost-skill-ico" style="-webkit-mask-image:url('${esc(skillRowDrag.icoPath)}');mask-image:url('${esc(skillRowDrag.icoPath)}')"></span>`
              : '';
            ghost.innerHTML = `${icoHtml}<span class="adv-drag-ghost-label">${esc(`${skillRowDrag.srcName} · 上下拖拽互换`)}</span>`;
            document.body.appendChild(ghost);
            skillRowDrag.ghostEl = ghost;

            renderWorld(entry, skillRowDrag.origSim, skillRowDrag.origPlaces, skillRowDrag.origRows, skillRowDrag.origLayout);
            applyWorldTransform();
          }

          if (skillRowDrag.ghostEl) {
            skillRowDrag.ghostEl.style.left = `${Math.round(mv.clientX + 14)}px`;
            skillRowDrag.ghostEl.style.top = `${Math.round(mv.clientY + 14)}px`;
          }
          updateRowSwapTarget(mv.clientY);
        };

        const onRowUp = () => finishRowDrag(false);

        window.addEventListener('mousemove', onRowMove);
        window.addEventListener('mouseup', onRowUp);
        window.addEventListener('keydown', onRowKeyDown);
        return;
      }

      // 4c. 空白区左键拖拽平移
      if (ev.target.closest('.skill-btn, .adv-skill-cell, .adv-axis-skill, .adv-branch-chip, .adv-origin-fork-btn, .adv-sell-pick-banner, input, button')) {
        return;
      }
      ev.preventDefault();
      const laneHit = ev.target.closest('.adv-lane-hit');
      panDrag = {
        startX: ev.clientX,
        startY: ev.clientY,
        origPanX: viewState.panX,
        origPanY: viewState.panY,
        moved: false,
        laneBranchId: laneHit ? Number(laneHit.dataset.branchId) : null,
      };
      viewport.classList.add('is-panning');

      const onMove = (mv) => {
        if (!panDrag) return;
        const dx = mv.clientX - panDrag.startX;
        const dy = mv.clientY - panDrag.startY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) panDrag.moved = true;
        const rawX = panDrag.origPanX + dx;
        const rawY = panDrag.origPanY + dy;
        viewState.panX = rawX;
        viewState.panY = rawY;
        clampCameraPan();
        if (viewState.panX !== rawX) {
          panDrag.origPanX = viewState.panX;
          panDrag.startX = mv.clientX;
        }
        if (viewState.panY !== rawY) {
          panDrag.origPanY = viewState.panY;
          panDrag.startY = mv.clientY;
        }
        scheduleTransform();
      };
      const onUp = () => {
        viewport.classList.remove('is-panning');
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (panDrag && !panDrag.moved && panDrag.laneBranchId != null) {
          clearNodeHover();
          applyBranchHover(null);
          clearSelectedNodes();
          const entry = store.currentEntry();
          const plan = ensureActivePlanForEntry(entry);
          const clickedBid = panDrag.laneBranchId;
          const clickedParentNodeId = resolveParentVariantNodeAtX(plan, clickedBid, panDrag.startX);
          const res = activateVariantChoice(plan, viewState.activeVariants, clickedBid, clickedParentNodeId);
          viewState.activeVariants = res.activeVariants;
          viewState.activeBranchId = res.suggestedBranchId;
          if (onPlanCommitted) onPlanCommitted(entry, { rerenderCanvas: false });
          render(entry);
        } else if (panDrag && !panDrag.moved && viewState.selectedNodes.nodeIds.length > 0) {
          clearSelectedNodes();
          render(store.currentEntry());
        }
        panDrag = null;
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });

    // 5. 世界层点击（分叉、重命名、删分支、汰换目标、切换分支、技能按钮加点）
    viewport.addEventListener('click', (ev) => {
      if (justFinishedNodeDrag) return;
      const entry = store.currentEntry();
      const editMode = !!store.state.editMode;
      const plan = ensureActivePlanForEntry(entry);

      // 取消点选汰换目标
      if (ev.target.closest('[data-adv-sell-cancel]')) {
        ev.stopPropagation();
        setPickingSellNode(null);
        render(entry);
        return;
      }

      // 清除已绑定的非强制汰换目标
      if (ev.target.closest('[data-adv-sell-clear]')) {
        ev.stopPropagation();
        if (!editMode || !entry || viewState.pickingSellForNodeId == null || !lastRenderCtx) return;
        const buyerSim = lastRenderCtx.sim.nodeMap.get(viewState.pickingSellForNodeId);
        if (!buyerSim) {
          setPickingSellNode(null);
          render(entry);
          return;
        }
        const res = planSetNodeSell(plan, buyerSim.branchId, buyerSim.nodeId, null, itemById, viewState.activeVariants);
        if (!res.ok) {
          showToast(res.message || '无法取消汰换', 'err');
          return;
        }
        setPickingSellNode(null);
        audio?.playQuickbuyRemove();
        commitPlanChange(entry, { rerenderCanvas: true });
        return;
      }

      if (ev.target.closest('[data-adv-toggle-core]')) {
        ev.stopPropagation();
        if (!editMode || !entry || !lastRenderCtx) return;
        const sel = viewState.selectedNodes;
        if (!sel.nodeIds.length) return;
        let coreCount = 0;
        for (const nid of sel.nodeIds) {
          const sn = lastRenderCtx.sim.nodeMap.get(nid);
          if (sn && sn.core) coreCount++;
        }
        const nextCore = coreCount !== sel.nodeIds.length;
        const res = planSetNodesCore(plan, sel.branchId, sel.nodeIds, nextCore);
        if (res.changedCount > 0) {
          if (nextCore) audio?.playQuickbuyAdd();
          else audio?.playQuickbuyRemove();
          commitPlanChange(entry, { rerenderCanvas: false });
        }
        return;
      }

      if (ev.target.closest('[data-adv-replace-confirm]')) {
        ev.stopPropagation();
        if (!editMode || !entry) return;
        executeBatchReplace(entry);
        return;
      }

      if (ev.target.closest('[data-adv-replace-clear-src]')) {
        ev.stopPropagation();
        clearReplaceSourceSelection();
        updateReplaceBanner();
        return;
      }

      if (ev.target.closest('[data-adv-replace-cancel]')) {
        ev.stopPropagation();
        clearSelectedNodes();
        render(entry);
        return;
      }

      if (ev.target.closest('.adv-sell-pick-banner, .adv-replace-banner')) return;

      // 卡片角落「选择汰换」或底部汰换图标 -> 进入/退出轴上直接点选模式
      const sellTrigger = ev.target.closest('[data-adv-sell-trigger]');
      if (sellTrigger) {
        ev.stopPropagation();
        if (!editMode) {
          showToast('预览模式下不可修改汰换目标，请先点击「编辑出装」', 'info');
          return;
        }
        const nid = Number(sellTrigger.dataset.advSellTrigger);
        setPickingSellNode(viewState.pickingSellForNodeId === nid ? null : nid);
        clearNodeHover();
        tooltip.hide();
        render(entry);
        return;
      }

      // 处于点选汰换模式时：左键直接点击轴上候选装备完成绑定
      if (viewState.pickingSellForNodeId != null) {
        if (ev.target.closest('.adv-star-row')) return;
        const pickNodeEl = ev.target.closest('.adv-node[data-node-id]');
        if (pickNodeEl && lastRenderCtx) {
          ev.stopPropagation();
          const clickedNid = Number(pickNodeEl.dataset.nodeId);
          if (clickedNid === viewState.pickingSellForNodeId) {
            setPickingSellNode(null);
            render(entry);
            return;
          }
          if (pickNodeEl.classList.contains('is-sell-candidate')) {
            const buyerSim = lastRenderCtx.sim.nodeMap.get(viewState.pickingSellForNodeId);
            if (!buyerSim) {
              setPickingSellNode(null);
              render(entry);
              return;
            }
            const res = planSetNodeSell(plan, buyerSim.branchId, buyerSim.nodeId, clickedNid, itemById, viewState.activeVariants);
            if (!res.ok) {
              showToast(res.message || '无法绑定汰换目标', 'err');
              return;
            }
            setPickingSellNode(null);
            audio?.playQuickbuyAdd();
            commitPlanChange(entry, { rerenderCanvas: true });
            return;
          }
          showToast('只能选择该装备之前且仍持有的装备', 'info');
          return;
        }
      }

      // 卡角或 0 点分叉按钮
      const forkBtn = ev.target.closest('[data-adv-fork-branch]');
      if (forkBtn) {
        ev.stopPropagation();
        clearNodeHover();
        applyBranchHover(null);
        if (!editMode || !entry) {
          showToast('预览模式下不可创建分支，请先点击「编辑出装」', 'info');
          return;
        }
        const pBrId = Number(forkBtn.dataset.advForkBranch);
        const afterNid = forkBtn.dataset.advForkNode ? Number(forkBtn.dataset.advForkNode) : null;
        const res = planForkBranch(plan, pBrId, afterNid);
        if (res.ok) {
          viewState.activeBranchId = res.branch.id;
          setPickingSellNode(null);
          commitPlanChange(entry, { rerenderCanvas: true });
        }
        return;
      }

      // 分支删除按钮（若有续接分支则自动解绑并补齐前置，不连带误删）
      const delBrBtn = ev.target.closest('[data-adv-del-branch]');
      if (delBrBtn) {
        ev.stopPropagation();
        clearNodeHover();
        applyBranchHover(null);
        if (!editMode || !entry) return;
        const bid = Number(delBrBtn.dataset.advDelBranch);
        const hasConts = plan.branches.some((c) => c.continuationOfId === bid);
        const sellPrioMap = buildSellPriorityMap(entry.build);
        if (planDeleteBranch(plan, bid, itemById, sellPrioMap, viewState.activeVariants)) {
          if (!plan.branches.some((b) => b.id === viewState.activeBranchId)) {
            viewState.activeBranchId = 1;
          }
          viewState.activeVariants = normalizeActiveVariants(plan, viewState.activeVariants);
          clearSelectedNodes();
          viewState.editingBranchId = null;
          setPickingSellNode(null);
          commitPlanChange(entry, { rerenderCanvas: true });
          if (hasConts) {
            showToast('已删除该变体，其后方续接分支已解绑为独立分支并自动补齐前置', 'info', 4000);
          }
        }
        return;
      }

      // 分支重命名按钮（单击文字或铅笔图标触发，绝不用双击）
      const renBtn = ev.target.closest('[data-adv-rename-branch]');
      if (renBtn) {
        ev.stopPropagation();
        clearNodeHover();
        applyBranchHover(null);
        if (!editMode) {
          showToast('预览模式下不可重命名分支，请先点击「编辑出装」', 'info');
          return;
        }
        viewState.editingBranchId = Number(renBtn.dataset.advRenameBranch);
        render(entry);
        return;
      }

      // 点击分支胶囊切换到该分支/变体
      const chip = ev.target.closest('.adv-branch-chip');
      if (chip && !ev.target.closest('input')) {
        clearNodeHover();
        applyBranchHover(null);
        clearSelectedNodes();
        const bid = Number(chip.dataset.branchId);
        const res = activateVariantChoice(plan, viewState.activeVariants, bid);
        viewState.activeVariants = res.activeVariants;
        viewState.activeBranchId = res.suggestedBranchId;
        if (onPlanCommitted) onPlanCommitted(entry, { rerenderCanvas: false });
        render(entry);
        return;
      }

      // 技能按钮加点（左键）
      const skBtn = ev.target.closest('.skill-btn[data-skill]');
      if (skBtn && entry && entry.parsed) {
        if (!editMode) {
          showToast('预览模式下不可修改技能点，请先点击「编辑出装」', 'info');
          return;
        }
        const aid = Number(skBtn.dataset.skill);
        const subEl = ev.target.closest('.sk-sub[data-sub-skill]');
        const displayAid = subEl ? Number(subEl.dataset.subSkill) : aid;
        const res = store.addSkillTier(entry, aid);
        if (!res.ok) {
          showToast(res.reason, 'err');
          return;
        }
        if (res.tier === '解锁') audio?.playAbilityTrain();
        else audio?.playAbilityUpgrade();
        if (onPlanCommitted) onPlanCommitted(entry, { rerenderCanvas: false });
        render(entry);
        refreshSkillBtnTooltip(entry, aid, displayAid);
        return;
      }

      // 点击节点卡片：未激活变体/分支 -> 切换激活；激活路径编辑态 -> 单选 / Ctrl多选 / Shift区间选（用于右键替换）
      const nodeEl = ev.target.closest('.adv-node[data-branch-id]');
      if (nodeEl && !ev.target.closest('.adv-star-row') && lastRenderCtx) {
        const nid = Number(nodeEl.dataset.nodeId);
        const bid = Number(nodeEl.dataset.branchId);
        const eff = resolveEffectiveActivePath(lastRenderCtx.sim, viewState.activeBranchId, viewState.activeVariants);
        const isActiveNode = eff.activeNodeIds.has(nid);
        if (!isActiveNode) {
          const clickedBr = plan.branches.find((b) => b.id === bid);
          const isParentAxis = !!(clickedBr && clickedBr.mergeAfterNodeId == null && clickedBr.continuationOfId == null);
          let nextAv = viewState.activeVariants;
          let nextBid = viewState.activeBranchId;
          if (isParentAxis) {
            const pIdx = clickedBr.items.findIndex((it) => it.id === nid);
            const groups = getVariantGroupsOnBranch(plan, bid);
            const inGroup = pIdx >= 0 && groups.some((g) => pIdx >= g.startIdx && pIdx <= g.endIdx);
            if (!inGroup && pIdx >= 0) {
              const activeGroupsBefore = groups.filter((g) => g.endIdx < pIdx && g.variants.some((v) => nextAv.has(v.id)));
              if (activeGroupsBefore.length) {
                for (const g of activeGroupsBefore) {
                  const startNode = clickedBr.items[g.startIdx];
                  if (startNode) {
                    const stepRes = activateVariantChoice(plan, nextAv, bid, startNode.id);
                    nextAv = stepRes.activeVariants;
                    nextBid = stepRes.suggestedBranchId;
                  }
                }
              } else {
                const res = activateVariantChoice(plan, nextAv, bid, nid);
                nextAv = res.activeVariants;
                nextBid = res.suggestedBranchId;
              }
            } else {
              const res = activateVariantChoice(plan, nextAv, bid, nid);
              nextAv = res.activeVariants;
              nextBid = res.suggestedBranchId;
            }
          } else {
            const res = activateVariantChoice(plan, nextAv, bid, null);
            nextAv = res.activeVariants;
            nextBid = res.suggestedBranchId;
          }
          viewState.activeVariants = nextAv;
          viewState.activeBranchId = nextBid;
          if (editMode) {
            setSelectedNodes(bid, [nid], nid);
          } else {
            clearSelectedNodes();
          }
          if (onPlanCommitted) onPlanCommitted(entry, { rerenderCanvas: false });
          render(entry);
          return;
        }
        if (editMode) {
          const curSel = viewState.selectedNodes;
          const sameSeg = curSel.branchId === bid;
          if (ev.shiftKey && sameSeg && curSel.anchorNodeId != null) {
            const br = plan.branches.find((b) => b.id === bid);
            if (br) {
              const aIdx = br.items.findIndex((it) => it.id === curSel.anchorNodeId);
              const bIdx = br.items.findIndex((it) => it.id === nid);
              if (aIdx >= 0 && bIdx >= 0) {
                const lo = Math.min(aIdx, bIdx);
                const hi = Math.max(aIdx, bIdx);
                setSelectedNodes(bid, br.items.slice(lo, hi + 1).map((it) => it.id), curSel.anchorNodeId);
                render(entry);
                return;
              }
            }
          }
          if ((ev.ctrlKey || ev.metaKey) && sameSeg) {
            const nextIds = curSel.nodeIds.includes(nid)
              ? curSel.nodeIds.filter((x) => x !== nid)
              : curSel.nodeIds.concat(nid);
            setSelectedNodes(bid, nextIds, nid);
            render(entry);
            return;
          }
          if (sameSeg && curSel.nodeIds.length === 1 && curSel.nodeIds[0] === nid) {
            clearSelectedNodes();
          } else {
            setSelectedNodes(bid, [nid], nid);
          }
          render(entry);
        }
      }
    });

    // 2.9 进度游标拖拽（左键拖动移动，拖出所有分支/视口外松手删除，Esc 取消）
    let cursorDrag = null;
    if (shellEls.cursorOverlay) {
      shellEls.cursorOverlay.addEventListener('mousedown', (ev) => {
        if (ev.button !== 0 || !viewState.progressCursor) return;
        const pcEl = ev.target.closest('.adv-prog-cursor[data-cursor-kind]');
        if (!pcEl) return;
        ev.preventDefault();
        ev.stopPropagation();
        closeContextMenu?.();
        const kind = pcEl.dataset.cursorKind;
        const prevCursor = { ...viewState.progressCursor };
        cursorDrag = { kind, prevCursor, removing: false };
        pcEl.classList.add('is-dragging');
        clearNodeHover();
        abilityTooltip?.hide();

        const onCursorMove = (mv) => {
          if (!cursorDrag || !viewState.progressCursor) return;
          const vpRect = viewport.getBoundingClientRect();
          const wx = mv.clientX - vpRect.left - viewState.panX;
          const removing = cursorDrag.kind === 'soul'
            ? (mv.clientX < vpRect.left || mv.clientX > vpRect.right || mv.clientY < vpRect.top || mv.clientY > vpRect.bottom)
            : isPointOutsideAllBranches(mv.clientX, mv.clientY);
          cursorDrag.removing = removing;
          pcEl.classList.toggle('is-removing', removing);
          if (!removing) {
            if (cursorDrag.kind === 'linked') {
              const s = snapItemCursorSouls(wx);
              viewState.progressCursor.itemSouls = s;
              viewState.progressCursor.soulSouls = s;
            } else if (cursorDrag.kind === 'item') {
              const s = snapItemCursorSouls(wx);
              viewState.progressCursor.itemSouls = s;
              if (viewState.progressCursor.soulSouls < s) {
                viewState.progressCursor.soulSouls = s;
              }
            } else if (cursorDrag.kind === 'soul') {
              const s = xToSouls(wx);
              viewState.progressCursor.soulSouls = s;
              if (viewState.progressCursor.itemSouls > s) {
                viewState.progressCursor.itemSouls = s;
              }
            }
            syncProgressCursorPositions();
          }
        };

        const finishCursorDrag = (cancel) => {
          if (!cursorDrag) return;
          const d = cursorDrag;
          cursorDrag = null;
          window.removeEventListener('mousemove', onCursorMove);
          window.removeEventListener('mouseup', onCursorUp);
          window.removeEventListener('keydown', onCursorKey);
          if (cancel) {
            viewState.progressCursor = d.prevCursor;
            buildProgressCursorOverlay();
            return;
          }
          if (d.removing) {
            viewState.progressCursor = null;
            audio?.playQuickbuyRemove();
            buildProgressCursorOverlay();
            return;
          }
          buildProgressCursorOverlay();
        };

        const onCursorUp = () => finishCursorDrag(false);
        const onCursorKey = (ke) => {
          if (ke.key === 'Escape' && cursorDrag) {
            ke.preventDefault();
            finishCursorDrag(true);
          }
        };
        window.addEventListener('mousemove', onCursorMove);
        window.addEventListener('mouseup', onCursorUp);
        window.addEventListener('keydown', onCursorKey);
      });
    }

    // 5.1 鼠标中键点击物品卡 / 底轨技能格 / 轴上技能图标：快捷切换核心与重点标记
    viewport.addEventListener('auxclick', (ev) => {
      if (ev.button !== 1) return;
      if (viewState.pickingSellForNodeId != null) return;

      const skMarkEl = ev.target.closest('.adv-skill-cell[data-skill-node-aid], .adv-axis-skill[data-skill-node-aid]');
      if (skMarkEl) {
        ev.preventDefault();
        ev.stopPropagation();
        const entry = store.currentEntry();
        if (!entry || !entry.parsed || !lastRenderCtx) return;
        if (!store.state.editMode) {
          showToast('预览模式下不可标记技能升级，请先点击「编辑出装」', 'info');
          return;
        }
        const aid = Number(skMarkEl.dataset.skillNodeAid);
        const level = Number(skMarkEl.dataset.skillNodeLevel);
        const grouped = groupSkillPlacements(lastRenderCtx.places);
        const g = grouped.find((x) => Number(x.aid) === aid && Number(x.level) === level);
        if (!g) return;
        const plan = ensureActivePlanForEntry(entry);
        const souls = PROG_SOULS_NUM[level] ?? 0;
        if (g.kind === 'unlock') {
          const res = planToggleSkillTierMark(plan, aid, '解锁');
          if (res.marked) audio?.playQuickbuyAdd();
          else audio?.playQuickbuyRemove();
          commitPlanChange(entry, { rerenderCanvas: false });
          showCrosshair(sx(souls), souls, null, null, { gold: !!res.marked });
        } else if (g.upgradeTiers.length === 1) {
          const hasAny = getMarkedSkillTiers(plan, aid, g.tiers).length > 0;
          const res = hasAny
            ? planSetSkillTiersMark(plan, aid, g.tiers, false)
            : planSetSkillTierMark(plan, aid, g.upgradeTiers[0], true);
          if (res.marked) audio?.playQuickbuyAdd();
          else audio?.playQuickbuyRemove();
          commitPlanChange(entry, { rerenderCanvas: false });
          showCrosshair(sx(souls), souls, null, null, { gold: !!res.marked });
        } else if (openCustomContextMenu) {
          openCustomContextMenu(buildSkillMarkMenuItems(entry, plan, g), ev.clientX, ev.clientY);
        }
        return;
      }

      const nodeEl = ev.target.closest('.adv-node[data-node-id]');
      if (!nodeEl || ev.target.closest('button, input, .adv-star-row')) return;
      ev.preventDefault();
      ev.stopPropagation();
      const entry = store.currentEntry();
      if (!entry || !entry.parsed) return;
      if (!store.state.editMode) {
        showToast('预览模式下不可标记核心物品，请先点击「编辑出装」', 'info');
        return;
      }
      const plan = ensureActivePlanForEntry(entry);
      const nid = Number(nodeEl.dataset.nodeId);
      const bid = Number(nodeEl.dataset.branchId);
      const sn = lastRenderCtx && lastRenderCtx.sim && lastRenderCtx.sim.nodeMap.get(nid);
      const eff = lastRenderCtx && lastRenderCtx.sim
        ? resolveEffectiveActivePath(lastRenderCtx.sim, viewState.activeBranchId, viewState.activeVariants)
        : null;
      const isOnActivePath = !!(eff && eff.activeNodeIds.has(nid));
      const res = planToggleNodeCore(plan, bid, nid);
      if (!res.ok) return;
      if (res.core) audio?.playQuickbuyAdd();
      else audio?.playQuickbuyRemove();
      if (!isOnActivePath && !res.core && sn && sn.item) {
        showToast(`已取消「${sn.item.name}」的核心标记`, 'info', 2800);
      }
      commitPlanChange(entry, { rerenderCanvas: false });
      const freshSn = lastRenderCtx && lastRenderCtx.sim && lastRenderCtx.sim.nodeMap.get(nid);
      if (freshSn) {
        applyNodeHover(freshSn, { silent: true });
      }
    });

    const buildSkillMarkMenuItems = (entry, plan, g) => {
      if (!g) return [];
      const aid = Number(g.aid);
      const markedSet = new Set(getMarkedSkillTiers(plan, aid, g.tiers));
      const items = [];
      if (g.kind === 'unlock') {
        const isOn = markedSet.has('解锁');
        items.push({
          label: isOn ? '★ 取消核心标记（解锁）' : '☆ 标记为重点（解锁）',
          onClick: () => {
            const res = planToggleSkillTierMark(plan, aid, '解锁');
            if (!res.ok) return;
            if (res.marked) audio?.playQuickbuyAdd();
            else audio?.playQuickbuyRemove();
            commitPlanChange(entry, { rerenderCanvas: false });
          },
        });
      } else if (g.upgradeTiers.length === 1) {
        const singleTier = g.upgradeTiers[0];
        const hasAny = markedSet.size > 0;
        items.push({
          label: hasAny ? `★ 取消核心标记（${singleTier}）` : `☆ 标记为重点（${singleTier}）`,
          onClick: () => {
            const res = hasAny
              ? planSetSkillTiersMark(plan, aid, g.tiers, false)
              : planSetSkillTierMark(plan, aid, singleTier, true);
            if (!res.ok) return;
            if (res.marked) audio?.playQuickbuyAdd();
            else audio?.playQuickbuyRemove();
            commitPlanChange(entry, { rerenderCanvas: false });
          },
        });
      } else {
        for (const t of g.upgradeTiers) {
          const isOn = markedSet.has(t);
          items.push({
            label: isOn ? `★ 取消 ${t} 标记` : `☆ 标记 ${t}`,
            onClick: () => {
              const res = planToggleSkillTierMark(plan, aid, t);
              if (!res.ok) return;
              if (res.marked) audio?.playQuickbuyAdd();
              else audio?.playQuickbuyRemove();
              commitPlanChange(entry, { rerenderCanvas: false });
            },
          });
        }
        items.push({ separator: true });
        const allMarked = g.upgradeTiers.every((t) => markedSet.has(t));
        items.push({
          label: allMarked ? '取消全部标记' : '全部标记',
          onClick: () => {
            const res = allMarked
              ? planSetSkillTiersMark(plan, aid, g.tiers, false)
              : planSetSkillTiersMark(plan, aid, g.upgradeTiers, true);
            if (!res.ok) return;
            if (res.marked) audio?.playQuickbuyAdd();
            else audio?.playQuickbuyRemove();
            commitPlanChange(entry, { rerenderCanvas: false });
          },
        });
      }
      return items;
    };

    // 6. 右键交互：点选汰换态优先退出 / 游标菜单 / 技能按钮退点 / 轴上物品移除 / 技能格标记 / 物品轴与魂魄轴放置进度游标
    viewport.addEventListener('contextmenu', (ev) => {
      const entry = store.currentEntry();
      if (viewState.pickingSellForNodeId != null) {
        ev.preventDefault();
        ev.stopPropagation();
        setPickingSellNode(null);
        render(entry);
        return;
      }

      // 游标本体右键菜单（预览与编辑态均可用）
      const pcEl = ev.target.closest('.adv-prog-cursor[data-cursor-kind]');
      if (pcEl && viewState.progressCursor && openCustomContextMenu) {
        ev.preventDefault();
        ev.stopPropagation();
        const kind = pcEl.dataset.cursorKind;
        const c = viewState.progressCursor;
        const menuItems = [];
        if (!c.separated) {
          menuItems.push({
            label: '分离魂魄游标',
            onClick: () => {
              if (!viewState.progressCursor) return;
              viewState.progressCursor.separated = true;
              viewState.progressCursor.soulSouls = viewState.progressCursor.itemSouls;
              clearNodeHover();
              abilityTooltip?.hide();
              buildProgressCursorOverlay();
            },
          });
        } else {
          menuItems.push({
            label: '合并魂魄游标',
            onClick: () => {
              if (!viewState.progressCursor) return;
              const anchorSouls = kind === 'soul'
                ? viewState.progressCursor.soulSouls
                : viewState.progressCursor.itemSouls;
              viewState.progressCursor.separated = false;
              viewState.progressCursor.itemSouls = anchorSouls;
              viewState.progressCursor.soulSouls = anchorSouls;
              clearNodeHover();
              abilityTooltip?.hide();
              buildProgressCursorOverlay();
            },
          });
        }
        menuItems.push({ separator: true });
        menuItems.push({
          label: '删除游标',
          danger: true,
          onClick: () => {
            viewState.progressCursor = null;
            clearNodeHover();
            abilityTooltip?.hide();
            audio?.playQuickbuyRemove();
            buildProgressCursorOverlay();
          },
        });
        openCustomContextMenu(menuItems, ev.clientX, ev.clientY);
        return;
      }

      const skBtn = ev.target.closest('.skill-btn[data-skill]');
      if (skBtn) {
        ev.preventDefault();
        if (!entry || !entry.parsed) return;
        if (!store.state.editMode) {
          showToast('预览模式下不可修改技能点，请先点击「编辑出装」', 'info');
          return;
        }
        const aid = Number(skBtn.dataset.skill);
        const subEl = ev.target.closest('.sk-sub[data-sub-skill]');
        const displayAid = subEl ? Number(subEl.dataset.subSkill) : aid;
        const res = store.removeSkillTier(entry, aid);
        if (!res.ok) {
          showToast(res.reason, 'info');
          return;
        }
        const nextPlaces = store.computePlacements(entry, store.changesOf(entry.build));
        const plan = ensureActivePlanForEntry(entry);
        if (pruneOrphanSkillMarks(plan, nextPlaces).changed) {
          writePlanToBuild(entry.build, plan);
        }
        if (onPlanCommitted) onPlanCommitted(entry, { rerenderCanvas: false });
        render(entry);
        refreshSkillBtnTooltip(entry, aid, displayAid);
        return;
      }

      const nodeEl = ev.target.closest('.adv-node[data-node-id]');
      if (nodeEl) {
        if (ev.target.closest('.adv-star-row')) {
          ev.preventDefault();
          ev.stopPropagation();
          return;
        }
        ev.preventDefault();
        ev.stopPropagation();
        if (!entry || !entry.parsed) return;
        if (!store.state.editMode) {
          showToast('预览模式下不可移出轴上装备，请先点击「编辑出装」', 'info');
          return;
        }
        const plan = ensureActivePlanForEntry(entry);
        const nid = Number(nodeEl.dataset.nodeId);
        const bid = Number(nodeEl.dataset.branchId);
        const sellPrioMap = buildSellPriorityMap(entry.build);
        const doRemove = () => {
          const res = planRemoveNode(plan, bid, nid, itemById, sellPrioMap, viewState.activeVariants);
          if (!res.ok) {
            if (res.blocked) showToast(res.message, 'err', 3600);
            return;
          }
          tooltip.hide();
          clearSelectedNodes();
          setPickingSellNode(null);
          if (!plan.branches.some((b) => b.id === viewState.activeBranchId)) {
            viewState.activeBranchId = 1;
          }
          viewState.activeVariants = normalizeActiveVariants(plan, viewState.activeVariants);
          audio?.playQuickbuyRemove();
          commitPlanChange(entry, { rerenderCanvas: true });
          if (res.detachedIds && res.detachedIds.length) {
            showToast(`已解除变体汇入，并将 ${res.detachedIds.length} 条续接分支解绑为独立分支（已自动补齐前置）`, 'info', 4200);
          } else if (res.unmergedIds && res.unmergedIds.length) {
            showToast('总价不再对齐原轴，相关变体已自动解除汇入退回普通分支', 'info', 3600);
          } else if (res.resnappedIds && res.resnappedIds.length) {
            showToast('已自动将变体汇入点重新吸附到原轴同总价节点', 'info', 3000);
          }
        };
        if (willRemoveNodeDetachContinuations(plan, bid, nid, itemById, viewState.activeVariants)) {
          askConfirm(
            '移除此物品会使当前变体无法对齐原轴并解除汇入，其后方的续接分支将被解绑为独立分支（自动补齐缺失前置）。\n\n如果只是想换装，可取消后左键选中物品，再右键商店/出装装备替换。确定继续移除？',
            '移除变体物品',
          ).then((ok) => {
            if (ok) doRemove();
          });
          return;
        }
        doRemove();
        return;
      }

      // 底轨技能升级格右键屏蔽浏览器默认菜单（标记统一改用鼠标中键，避免与物品卡右键删除混淆）
      const skCellEl = ev.target.closest('.adv-skill-cell[data-skill-node-aid]');
      if (skCellEl) {
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }

      // 分支/变体丝带或胶囊右键 -> 汇入/取消汇入/作为变体汇入/设为续接/替换原轴（+ 下方保留进度游标项）
      const hitLaneOrChip = ev.target.closest('.adv-lane-hit[data-branch-id], .adv-branch-chip[data-branch-id]');
      const hitBranchId = hitLaneOrChip ? Number(hitLaneOrChip.dataset.branchId) : null;
      const isNonRootBranchMenu = !!(
        store.state.editMode
        && entry
        && entry.parsed
        && hitBranchId != null
        && hitBranchId !== 1
        && openCustomContextMenu
      );

      // 魂魄轴 / 物品轴空白处右键 -> 放置、分离或移动进度游标（预览/编辑态均可用）
      if ((isNonRootBranchMenu || (lastRenderCtx && lastRenderCtx.layout)) && openCustomContextMenu && entry && entry.parsed) {
        const vpRect = viewport.getBoundingClientRect();
        const wx = ev.clientX - vpRect.left - viewState.panX;
        const wy = ev.clientY - vpRect.top - viewState.panY;
        const { axisY } = lastRenderCtx && lastRenderCtx.layout ? lastRenderCtx.layout : { axisY: Infinity };
        const onSoulAxis = !!(
          ev.target.closest('.adv-axis-lbl, .adv-boon-lbl, .adv-axis-skill')
          || Math.abs(wy - axisY) <= 28 * viewState.uiScale
        );
        const onItemAxis = !onSoulAxis && wy < axisY - 28 * viewState.uiScale;
        if (isNonRootBranchMenu || onSoulAxis || onItemAxis) {
          ev.preventDefault();
          ev.stopPropagation();
          const menuItems = [];
          if (isNonRootBranchMenu) {
            const plan = ensureActivePlanForEntry(entry);
            const br = plan.branches.find((b) => b.id === hitBranchId);
            if (br && br.parentId != null) {
              const parentName = getBranchDisplayName(plan, br.parentId);
              const sellPrioMap = buildSellPriorityMap(entry.build);
              if (br.mergeAfterNodeId == null) {
                const chk = checkMergeEligibility(plan, br.id, itemById, viewState.activeVariants);
                menuItems.push({
                  label: `汇入 ${parentName}`,
                  disabled: !chk.ok,
                  title: chk.ok ? '将此分支汇入原轴同总价节点' : chk.message,
                  onClick: () => {
                    const res = planMergeBranch(plan, br.id, itemById, viewState.activeVariants, sellPrioMap);
                    if (!res.ok) { showToast(res.message || '无法汇入', 'err', 3600); return; }
                    const actRes = activateVariantChoice(plan, viewState.activeVariants, br.id);
                    viewState.activeVariants = actRes.activeVariants;
                    viewState.activeBranchId = actRes.suggestedBranchId;
                    clearSelectedNodes();
                    commitPlanChange(entry, { rerenderCanvas: true });
                    showToast(`已汇入「${parentName}」（总价 ${formatSouls(res.mergeSouls)}）`, 'ok', 2800);
                  },
                });
                const attachables = findAttachableVariantTracks(plan, br.id);
                const unmergedAttachables = attachables.filter((t) => t.canAttachUnmerged !== false);
                if (attachables.length === 1) {
                  const t = attachables[0];
                  const mChk = checkMergeEligibility(plan, br.id, itemById, viewState.activeVariants, t.trackRootId);
                  menuItems.push({
                    label: `作为 ${t.name} 汇入 ${parentName}`,
                    disabled: !mChk.ok,
                    title: mChk.ok ? '移除重复前置并作为该变体的后段汇入原轴' : mChk.message,
                    onClick: () => {
                      const res = planAttachAsContinuation(plan, br.id, t.trackRootId, itemById, {
                        alsoMerge: true,
                        activeVariants: viewState.activeVariants,
                        sellPriorityByAid: sellPrioMap,
                      });
                      if (!res.ok) { showToast(res.message || '无法汇入', 'err', 3600); return; }
                      const actRes = activateVariantChoice(plan, viewState.activeVariants, br.id);
                      viewState.activeVariants = actRes.activeVariants;
                      viewState.activeBranchId = actRes.suggestedBranchId;
                      clearSelectedNodes();
                      commitPlanChange(entry, { rerenderCanvas: true });
                      showToast(res.removedDupAids.length ? `已移除 ${res.removedDupAids.length} 件重复前置并作为「${t.name}」汇入` : `已作为「${t.name}」汇入「${parentName}」`, 'ok', 3400);
                    },
                  });
                } else if (attachables.length > 1) {
                  menuItems.push({
                    label: `作为已有变体汇入 ${parentName}`,
                    children: attachables.map((t) => {
                      const mChk = checkMergeEligibility(plan, br.id, itemById, viewState.activeVariants, t.trackRootId);
                      return {
                        label: t.name,
                        disabled: !mChk.ok,
                        title: mChk.ok ? '移除重复前置并作为该变体后段汇入' : mChk.message,
                        onClick: () => {
                          const res = planAttachAsContinuation(plan, br.id, t.trackRootId, itemById, {
                            alsoMerge: true,
                            activeVariants: viewState.activeVariants,
                            sellPriorityByAid: sellPrioMap,
                          });
                          if (!res.ok) { showToast(res.message || '无法汇入', 'err', 3600); return; }
                          const actRes = activateVariantChoice(plan, viewState.activeVariants, br.id);
                          viewState.activeVariants = actRes.activeVariants;
                          viewState.activeBranchId = actRes.suggestedBranchId;
                          clearSelectedNodes();
                          commitPlanChange(entry, { rerenderCanvas: true });
                          showToast(`已作为「${t.name}」汇入「${parentName}」`, 'ok', 3200);
                        },
                      };
                    }),
                  });
                }
                if (unmergedAttachables.length === 1) {
                  const t = unmergedAttachables[0];
                  menuItems.push({
                    label: `设为 ${t.name} 的续接`,
                    onClick: () => {
                      const res = planAttachAsContinuation(plan, br.id, t.trackRootId, itemById, {
                        alsoMerge: false,
                        activeVariants: viewState.activeVariants,
                        sellPriorityByAid: sellPrioMap,
                      });
                      if (!res.ok) { showToast(res.message || '无法设为续接', 'err', 3600); return; }
                      const actRes = activateVariantChoice(plan, viewState.activeVariants, br.id);
                      viewState.activeVariants = actRes.activeVariants;
                      viewState.activeBranchId = actRes.suggestedBranchId;
                      clearSelectedNodes();
                      commitPlanChange(entry, { rerenderCanvas: true });
                      showToast(res.removedDupAids.length ? `已移除 ${res.removedDupAids.length} 件重复前置并设为「${t.name}」的续接` : `已设为「${t.name}」的续接`, 'ok', 3400);
                    },
                  });
                } else if (unmergedAttachables.length > 1) {
                  menuItems.push({
                    label: '设为已有变体的续接',
                    children: unmergedAttachables.map((t) => ({
                      label: t.name,
                      onClick: () => {
                        const res = planAttachAsContinuation(plan, br.id, t.trackRootId, itemById, {
                          alsoMerge: false,
                          activeVariants: viewState.activeVariants,
                          sellPriorityByAid: sellPrioMap,
                        });
                        if (!res.ok) { showToast(res.message || '无法设为续接', 'err', 3600); return; }
                        const actRes = activateVariantChoice(plan, viewState.activeVariants, br.id);
                        viewState.activeVariants = actRes.activeVariants;
                        viewState.activeBranchId = actRes.suggestedBranchId;
                        clearSelectedNodes();
                        commitPlanChange(entry, { rerenderCanvas: true });
                        showToast(`已设为「${t.name}」的续接`, 'ok', 3200);
                      },
                    })),
                  });
                }
              } else {
                menuItems.push({
                  label: '取消汇入',
                  onClick: () => {
                    const res = planUnmergeBranch(plan, br.id, itemById, viewState.activeVariants, sellPrioMap);
                    if (!res.ok) return;
                    viewState.activeVariants = normalizeActiveVariants(plan, viewState.activeVariants);
                    viewState.activeBranchId = br.id;
                    clearSelectedNodes();
                    commitPlanChange(entry, { rerenderCanvas: true });
                    if (res.detachedIds && res.detachedIds.length) {
                      showToast(`已取消汇入，并将 ${res.detachedIds.length} 条续接分支解绑为独立分支（已自动补齐前置）`, 'info', 4000);
                    } else {
                      showToast('已取消汇入，恢复为普通分支', 'info', 2600);
                    }
                  },
                });
              }
              menuItems.push({
                label: `替换 ${parentName}`,
                onClick: () => {
                  const res = planSwapWithParent(plan, br.id, itemById, viewState.activeVariants, sellPrioMap);
                  if (!res.ok) { showToast(res.message || '无法替换', 'err', 3200); return; }
                  viewState.activeVariants = normalizeActiveVariants(plan, viewState.activeVariants);
                  clearSelectedNodes();
                  commitPlanChange(entry, { rerenderCanvas: true });
                  showToast(`已与「${parentName}」互换物品与名称`, 'ok', 3000);
                },
              });
            }
          }
          if (menuItems.length && (onSoulAxis || onItemAxis)) {
            menuItems.push({ separator: true });
          }
          if (onSoulAxis || onItemAxis) {
            const c = viewState.progressCursor;
            if (onSoulAxis) {
            const targetSouls = xToSouls(wx);
            if (!c) {
              menuItems.push({
                label: '放置进度游标',
                onClick: () => {
                  viewState.progressCursor = { itemSouls: targetSouls, soulSouls: targetSouls, separated: false };
                  clearNodeHover();
                  abilityTooltip?.hide();
                  buildProgressCursorOverlay();
                },
              });
            } else if (!c.separated) {
              if (targetSouls < c.itemSouls) {
                menuItems.push({
                  label: '移动进度游标至此',
                  onClick: () => {
                    if (!viewState.progressCursor) return;
                    viewState.progressCursor.itemSouls = targetSouls;
                    viewState.progressCursor.soulSouls = targetSouls;
                    clearNodeHover();
                    abilityTooltip?.hide();
                    buildProgressCursorOverlay();
                  },
                });
              } else {
                menuItems.push({
                  label: '分离魂魄游标至此',
                  onClick: () => {
                    if (!viewState.progressCursor) return;
                    viewState.progressCursor.separated = true;
                    viewState.progressCursor.soulSouls = targetSouls;
                    clearNodeHover();
                    abilityTooltip?.hide();
                    buildProgressCursorOverlay();
                  },
                });
              }
              menuItems.push({ separator: true });
              menuItems.push({
                label: '删除游标',
                danger: true,
                onClick: () => {
                  viewState.progressCursor = null;
                  clearNodeHover();
                  abilityTooltip?.hide();
                  audio?.playQuickbuyRemove();
                  buildProgressCursorOverlay();
                },
              });
            } else {
              menuItems.push({
                label: '移动魂魄游标至此',
                onClick: () => {
                  if (!viewState.progressCursor) return;
                  viewState.progressCursor.soulSouls = targetSouls;
                  if (viewState.progressCursor.itemSouls > targetSouls) {
                    viewState.progressCursor.itemSouls = targetSouls;
                  }
                  clearNodeHover();
                  abilityTooltip?.hide();
                  buildProgressCursorOverlay();
                },
              });
              menuItems.push({ separator: true });
              menuItems.push({
                label: '删除游标',
                danger: true,
                onClick: () => {
                  viewState.progressCursor = null;
                  clearNodeHover();
                  abilityTooltip?.hide();
                  audio?.playQuickbuyRemove();
                  buildProgressCursorOverlay();
                },
              });
            }
          } else {
            const targetSouls = snapItemCursorSouls(wx);
            if (!c) {
              menuItems.push({
                label: '放置进度游标',
                onClick: () => {
                  viewState.progressCursor = { itemSouls: targetSouls, soulSouls: targetSouls, separated: false };
                  clearNodeHover();
                  abilityTooltip?.hide();
                  buildProgressCursorOverlay();
                },
              });
            } else if (!c.separated) {
              menuItems.push({
                label: '移动进度游标至此',
                onClick: () => {
                  if (!viewState.progressCursor) return;
                  viewState.progressCursor.itemSouls = targetSouls;
                  viewState.progressCursor.soulSouls = targetSouls;
                  clearNodeHover();
                  abilityTooltip?.hide();
                  buildProgressCursorOverlay();
                },
              });
              menuItems.push({ separator: true });
              menuItems.push({
                label: '删除游标',
                danger: true,
                onClick: () => {
                  viewState.progressCursor = null;
                  clearNodeHover();
                  abilityTooltip?.hide();
                  audio?.playQuickbuyRemove();
                  buildProgressCursorOverlay();
                },
              });
            } else {
              menuItems.push({
                label: '移动物品游标至此',
                onClick: () => {
                  if (!viewState.progressCursor) return;
                  viewState.progressCursor.itemSouls = targetSouls;
                  if (viewState.progressCursor.soulSouls < targetSouls) {
                    viewState.progressCursor.soulSouls = targetSouls;
                  }
                  clearNodeHover();
                  abilityTooltip?.hide();
                  buildProgressCursorOverlay();
                },
              });
              menuItems.push({ separator: true });
              menuItems.push({
                label: '删除游标',
                danger: true,
                onClick: () => {
                  viewState.progressCursor = null;
                  clearNodeHover();
                  abilityTooltip?.hide();
                  audio?.playQuickbuyRemove();
                  buildProgressCursorOverlay();
                },
              });
            }
          }
          }
          if (menuItems.length) openCustomContextMenu(menuItems, ev.clientX, ev.clientY);
        }
      }
    });

    // 7. 悬停提示与竖向准星联动（五角星 / 物品卡 / 技能点时间快照 / 分支轨迹）
    viewport.addEventListener('mouseover', (ev) => {
      if ((nodeDrag && nodeDrag.active) || (skillDrag && skillDrag.active) || (skillRowDrag && skillRowDrag.active)) return;
      const starRowEl = ev.target.closest('.adv-star-row');
      if (starRowEl && !starRowEl.classList.contains('is-scale-preview') && lastRenderCtx) {
        const starNodeEl = starRowEl.closest('.adv-node[data-node-id]');
        if (starNodeEl) {
          const nid = Number(starNodeEl.dataset.nodeId);
          if (viewState.hoveredNodeId != null) clearNodeHover();
          if (viewState.hoveredStarNodeId !== nid) {
            const sn = lastRenderCtx.sim.nodeMap.get(nid);
            if (sn) applyStarHover(sn);
          }
          return;
        }
      }
      const nodeEl = ev.target.closest('.adv-node[data-node-id]');
      if (nodeEl && lastRenderCtx) {
        if (viewState.hoveredStarNodeId != null) clearStarHover();
        const nid = Number(nodeEl.dataset.nodeId);
        if (viewState.hoveredNodeId !== nid) {
          const sn = lastRenderCtx.sim.nodeMap.get(nid);
          if (sn) applyNodeHover(sn);
        }
        return;
      }

      const laneHit = ev.target.closest('.adv-lane-hit, .adv-branch-chip');
      if (laneHit) {
        const bid = Number(laneHit.dataset.branchId);
        const parentNid = (laneHit.classList.contains('adv-lane-hit') && lastRenderCtx)
          ? resolveParentVariantNodeAtX(lastRenderCtx.sim.plan, bid, ev.clientX)
          : null;
        if (viewState.hoveredBranchId !== bid || viewState.hoveredParentNodeId !== parentNid) {
          applyBranchHover(bid, parentNid);
        }
      }

      // 技能图标或下方技能格子悬停 -> 按该魂魄/恩赐节点当时等级、已有物品与三系投资计算快照卡！
      const skNodeEl = ev.target.closest('[data-skill-node-aid]');
      if (skNodeEl && lastRenderCtx) {
        const baseAid = Number(skNodeEl.dataset.skillNodeAid);
        const maxLevel = Number(skNodeEl.dataset.skillNodeLevel);
        const souls = PROG_SOULS_NUM[maxLevel] ?? 0;
        const grouped = groupSkillPlacements(lastRenderCtx.places);
        const g = grouped.find((x) => Number(x.aid) === baseAid && Number(x.level) === maxLevel);
        const isMarked = !!(g && getMarkedSkillTiers(curPlan, baseAid, g.tiers).length > 0);
        showCrosshair(sx(souls), souls, null, null, { gold: isMarked });
        const detail = skillDetailsMap && skillDetailsMap[String(baseAid)];
        if (detail && abilityTooltip) {
          const entry = store.currentEntry();
          const heroId = entry && entry.build ? entry.build.hero_id : null;
          const imbueTargetMap = entry && entry.build ? buildImbueTargetMap(entry.build) : new Map();
          const activeBid = viewState.activeBranchId || 1;
          const snapItems = getBranchSnapshotAtSouls(lastRenderCtx.sim, activeBid, souls, viewState.activeVariants);
          const ownedKey = snapItems.activeOwned.map((x) => x.aid).sort((a, b) => a - b).join(',');
          const spendKey = `${snapItems.catSpend.Weapon},${snapItems.catSpend.Spirit},${snapItems.catSpend.Vitality}`;
          const imbueKey = Array.from(imbueTargetMap.entries()).sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}:${v}`).join(',');
          const snapState = getSkillStateAtLevel(lastRenderCtx.places, baseAid, maxLevel);
          snapState.modifierKey = `${heroId}|${activeBid}|${maxLevel}|${ownedKey}|${spendKey}|${imbueKey}`;
          snapState.computeModifiers = ({ isCharged }) => computeAbilityModifiersAtSnapshot({
            heroId,
            boonLevel: maxLevel,
            activeOwned: snapItems.activeOwned,
            catSpend: snapItems.catSpend,
            abilityId: detail.id,
            parentAbilityId: detail.parentAbilityId,
            isUltimate: !!detail.isUltimate,
            isCharged,
            imbueTargetMap,
            costBonuses: shopMeta && shopMeta.costBonuses,
            heroStatGrowth: shopMeta && shopMeta.heroStatGrowth,
          });
          abilityTooltip.show(detail, skNodeEl, null, snapState, {
            placement: 'above',
            ceilingY: getSkillTooltipCeilingY(skNodeEl),
            centerAnchor: true,
          });
        }
        return;
      }

      // 左侧固定技能按钮悬停 -> 按游标进度（无游标则按当前活跃分支终态）联动实时数值
      const skBtn = ev.target.closest('.skill-btn[data-skill]');
      if (skBtn) {
        const entry = store.currentEntry();
        const baseAid = Number(skBtn.dataset.skill);
        const subEl = ev.target.closest('.sk-sub[data-sub-skill]');
        const displayAid = subEl ? Number(subEl.dataset.subSkill) : baseAid;
        const detail = skillDetailsMap && skillDetailsMap[String(displayAid)];
        if (entry && detail && abilityTooltip) {
          const st = store.getSkillAllocatedState(entry, baseAid);
          const modMeta = computeFixedSkillModifierMeta(entry, detail);
          if (modMeta) Object.assign(st, modMeta);
          abilityTooltip.show(detail, skBtn, null, st, {
            placement: 'above',
            ceilingY: getSkillTooltipCeilingY(skBtn),
            centerAnchor: false,
          });
        }
      }
    });

    viewport.addEventListener('mousemove', (ev) => {
      if ((nodeDrag && nodeDrag.active) || (skillDrag && skillDrag.active) || (skillRowDrag && skillRowDrag.active)) return;
      if (viewState.hoveredBranchId == null || !lastRenderCtx) return;
      const laneHit = ev.target.closest('.adv-lane-hit');
      if (!laneHit || Number(laneHit.dataset.branchId) !== viewState.hoveredBranchId) return;
      const parentNid = resolveParentVariantNodeAtX(lastRenderCtx.sim.plan, viewState.hoveredBranchId, ev.clientX);
      if (parentNid !== viewState.hoveredParentNodeId) {
        applyBranchHover(viewState.hoveredBranchId, parentNid);
      }
    });

    viewport.addEventListener('mouseout', (ev) => {
      const fromStar = ev.target.closest('.adv-star-row');
      if (fromStar) {
        const toStar = ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('.adv-star-row');
        if (toStar !== fromStar) {
          clearStarHover();
        }
      }
      const fromNode = ev.target.closest('.adv-node[data-node-id]');
      if (fromNode && !fromStar) {
        const toStar = ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('.adv-star-row');
        const toNode = !toStar && ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('.adv-node[data-node-id]');
        if (!toNode || Number(toNode.dataset.nodeId) !== Number(fromNode.dataset.nodeId)) {
          clearNodeHover();
        }
      }

      const fromBranch = ev.target.closest('.adv-lane-hit, .adv-branch-chip');
      if (fromBranch) {
        const toBranch = ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('.adv-lane-hit, .adv-branch-chip');
        if (!toBranch || Number(toBranch.dataset.branchId) !== Number(fromBranch.dataset.branchId)) {
          applyBranchHover(null);
        }
      }

      const fromSkill = ev.target.closest('[data-skill-node-aid], .skill-btn[data-skill]');
      if (fromSkill) {
        const toSkill = ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('[data-skill-node-aid], .skill-btn[data-skill]');
        if (!toSkill) {
          abilityTooltip.hide();
          if (!ev.relatedTarget || !ev.relatedTarget.closest('.adv-node[data-node-id]')) {
            hideCrosshair();
          }
        }
      }
    });

    viewport.addEventListener('mouseleave', () => {
      if ((nodeDrag && nodeDrag.active) || (skillDrag && skillDrag.active) || (skillRowDrag && skillRowDrag.active)) return;
      if (viewState.hoveredNodeId != null) clearNodeHover();
    });

    if (typeof ResizeObserver !== 'undefined') {
      const vpResizeObs = new ResizeObserver(() => {
        if (!shellEls || !lastRenderCtx || !lastRenderCtx.layout) return;
        if (viewport.clientWidth > lastRenderCtx.layout.worldW) {
          scheduleWorldRelayout();
        } else {
          applyWorldTransform();
        }
      });
      vpResizeObs.observe(viewport);
      shellEls.vpResizeObs = vpResizeObs;
    }
  }

  function renderToolbar(entry, sim) {
    if (!shellEls || !shellEls.toolbar) return;
    const editMode = !!store.state.editMode;
    const ch = (entry && entry.parsed && entry.build) ? store.changesOf(entry.build) : [];
    const curScale = TICK_SCALES[viewState.tickScaleIdx] || TICK_SCALES[0];
    const effPath = resolveEffectiveActivePath(sim, viewState.activeBranchId, viewState.activeVariants);
    const lastActiveNode = effPath.effectiveChain.length ? effPath.effectiveChain[effPath.effectiveChain.length - 1] : null;
    const curSlots = lastActiveNode ? lastActiveNode.slotCount : 0;
    const itemsEmpty = isPlanItemsEmpty(curPlan);

    const buildCats = entry && entry.build ? store.catsOf(entry.build) : [];
    const hasCacheMods = findAllCacheCategoryIndices(buildCats).some((ci) => store.modsOf(buildCats[ci]).length > 0);
    const missingAids = (entry && entry.parsed && entry.build) ? collectMissingPlanItemIds(entry.build, curPlan) : [];
    const boonLabel = BOON_MODE_LABELS[viewState.boonMode] || '技能点余量';
    const scaleRowsHtml = SCALE_CHANNELS.map((ch) => {
      const pct = Math.round(viewState[ch.key] * 100);
      const fillPct = ((pct - ch.min) / (ch.max - ch.min)) * 100;
      const modCls = pct !== 100 ? ' is-modified' : '';
      return `
        <div class="adv-scale-row${ch.isMaster ? ' is-master' : ''}${modCls}" data-scale-key="${ch.key}">
          <button type="button" class="adv-scale-lbl" data-adv-reset-scale="${ch.key}" title="重置「${esc(ch.label)}」为 100%">${esc(ch.label)}</button>
          <input type="range" class="adv-scale-slider" data-scale-key="${ch.key}" min="${ch.min}" max="${ch.max}" step="1" value="${pct}" style="--slider-fill:${fillPct.toFixed(2)}%" aria-label="${esc(ch.label)}缩放">
          <span class="adv-scale-pct" data-scale-pct="${ch.key}" title="双击输入百分比">${pct}%</span>
        </div>`;
    }).join('');

    shellEls.toolbar.innerHTML = `
      <div class="adv-tb-group adv-tb-left">
        <button type="button" class="b-btn sm sd-tool-btn ${editMode ? 'active' : 'primary'}" data-dock-act="toggle-edit-mode">${editMode ? '完成编辑' : '编辑出装'}</button>
        ${editMode ? '<button type="button" class="b-btn sm sd-tool-btn b-btn-cancel-edit" data-dock-act="cancel-edit-mode" title="放弃本次进入编辑模式后的所有改动并退出编辑">取消编辑</button>' : ''}
        <button type="button" class="b-btn sm sd-tool-btn sd-adv-btn active" data-dock-act="advanced" aria-pressed="true" title="切换高级模式">高级模式</button>
        <button type="button" class="adv-chip-btn" data-adv-act="reset-view" title="仅重置横轴比例尺与视口位置">复位</button>
        <button type="button" class="adv-chip-btn" data-adv-act="prune-cache"${(!editMode || !hasCacheMods) ? ' disabled' : ''}>清理暂存物品</button>
        ${missingAids.length > 0 ? `<button type="button" class="adv-chip-btn is-restore-missing" data-adv-act="restore-missing-cache"${!editMode ? ' disabled' : ''} title="高级路线中有 ${missingAids.length} 件装备不在当前出装中，点击补回 Cache 类别并尝试从历史备份恢复备注与配置">补齐缺失暂存 (${missingAids.length})</button>` : ''}
        <button type="button" class="b-btn sm danger" data-adv-act="clear-items"${(!editMode || itemsEmpty) ? ' disabled' : ''}>清空物品</button>
        <button type="button" class="b-btn sm danger" data-dock-act="clear"${(!editMode || !ch.length) ? ' disabled' : ''}>清空加点</button>
      </div>
      <div class="adv-tb-group adv-tb-center">
        <span class="adv-slot-badge${curSlots >= MAX_SLOTS ? ' full' : ''}" title="当前分支装备槽位占用">${curSlots}/${MAX_SLOTS}</span>
        <button type="button" class="adv-chip-btn on" data-adv-act="toggle-boon-mode" title="切换：技能点余量 → 技能点总数 → 恩赐等级">${esc(boonLabel)}</button>
        <span class="adv-tb-sep"></span>
        <button type="button" class="adv-chip-btn on" data-adv-act="cycle-scale" title="切换单价刻度步长（4x → 3x → 2x → 1x）">${esc(curScale.label)} · ${esc(formatSouls(curScale.step))}</button>
        <button type="button" class="adv-chip-btn${viewState.showPriceTicks ? ' on' : ''}" data-adv-act="filter-price">单价刻度</button>
        <button type="button" class="adv-chip-btn${viewState.showBoonTicks ? ' on' : ''}" data-adv-act="filter-boon">恩赐刻度</button>
        <button type="button" class="adv-chip-btn${viewState.showAxisSkills ? ' on' : ''}" data-adv-act="filter-skills">轴上技能</button>
        <button type="button" class="adv-chip-btn${viewState.showPriceDelta ? ' on' : ''}" data-adv-act="filter-price-delta" title="显示/隐藏物品卡下方的升级价格增量">价格增量</button>
        <span class="adv-tb-sep"></span>
        <div class="adv-scale-ctrl">
          <button type="button" class="adv-chip-btn adv-scale-btn" title="元素缩放 · 整体 ${Math.round(viewState.uiScale * 100)}%（滚轮缩放整体，Alt+滚轮缩放比例尺）">
            <svg class="adv-scale-ico" viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
              <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="1.8"/>
              <line x1="12.6" y1="12.6" x2="17" y2="17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
              <line x1="6.3" y1="8.5" x2="10.7" y2="8.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
              <line x1="8.5" y1="6.3" x2="8.5" y2="10.7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
            </svg>
            <span class="adv-scale-btn-pct">${Math.round(viewState.uiScale * 100)}%</span>
          </button>
          <div class="adv-scale-pop">
            <div class="adv-scale-pop-list">
              ${scaleRowsHtml}
            </div>
          </div>
        </div>
      </div>
      <div class="adv-tb-spacer" aria-hidden="true"></div>`;
    updateScalePopDirection();
  }

  function renderWorld(entry, sim, places, rows, layout, skillMarksOverride = null) {
    const { world } = shellEls;
    const editMode = !!store.state.editMode;
    const effSkillMarks = skillMarksOverride != null ? skillMarksOverride : (sim.plan && sim.plan.skillMarks);
    const markPlanRef = { skillMarks: effSkillMarks || {} };
    const previewKey = scaleDragPreview ? scaleDragPreview.key : null;
    const previewShowBoonTicks = previewKey === 'soulsScale' && !viewState.showPriceTicks && !viewState.showBoonTicks;
    const effShowBoonTicks = viewState.showBoonTicks || previewShowBoonTicks;
    const effShowAxisSkills = viewState.showAxisSkills || previewKey === 'skillIconScale';
    const effShowPriceDelta = viewState.showPriceDelta || previewKey === 'priceDeltaScale';
    const uiScale = viewState.uiScale;
    const effSoulsScale = uiScale * viewState.soulsScale;
    const effBoonScale = uiScale * viewState.boonScale;
    const effSkillIconScale = uiScale * viewState.skillIconScale;
    const effItemScale = uiScale * viewState.itemScale;
    const { axisY, skillTop, skillRowH, stickyW, originX, worldW, worldH, laneMeta, nodePosMap } = layout;

    if (shellEls.skillsSticky) {
      shellEls.skillsSticky.remove();
      shellEls.skillsSticky = null;
    }
    world.innerHTML = '';
    world.style.width = `${worldW}px`;
    world.style.height = `${worldH}px`;
    applyScaleCssVars(world);

    // 1. 贯通竖向光带准星（独立悬浮胶囊置于卡片上方最高层级，避免被遮挡）
    const crosshair = document.createElement('div');
    crosshair.className = 'adv-crosshair';
    crosshair.hidden = true;
    world.appendChild(crosshair);
    const crosshairPill = document.createElement('div');
    crosshairPill.className = 'adv-crosshair-pill';
    crosshairPill.hidden = true;
    world.appendChild(crosshairPill);
    shellEls.crosshair = crosshair;
    shellEls.crosshairPill = crosshairPill;
    hideCrosshair();

    // 2. SVG 骨架层（技能区淡蓝斑马纹、坐标轴、网格刻度、分支曲线、节点垂线、技能垂线、合成/汰换弧线）
    const svgParts = [];
    svgParts.push(`<svg class="adv-svg" width="${worldW}" height="${worldH}" viewBox="0 0 ${worldW} ${worldH}">`);

    const axisEndX = sx(MAX_SOULS_AXIS, originX);
    const scaleStep = (TICK_SCALES[viewState.tickScaleIdx] || TICK_SCALES[0]).step;

    // 下半技能区横向淡蓝斑马纹（无表格线，便于横向对照加点时间点）
    rows.forEach((_, rIdx) => {
      const zy = skillTop + rIdx * skillRowH;
      const zCls = rIdx % 2 === 0 ? 'even' : 'odd';
      svgParts.push(`<rect class="adv-skill-zebra ${zCls}" x="0" y="${zy}" width="${worldW}" height="${skillRowH}"/>`);
    });

    // 单价均匀刻度竖线
    const priceTickMap = new Set();
    const gridTopY = Math.max(8, Math.round(BASE_TOP_PAD * uiScale - 20 * uiScale));
    const gridBottomY = skillTop + Math.max(4, rows.length) * skillRowH;
    if (viewState.showPriceTicks) {
      for (let s = 0; s <= MAX_SOULS_AXIS; s += scaleStep) {
        priceTickMap.add(s);
        const x = sx(s, originX);
        svgParts.push(`<line class="adv-tick-price-grid" x1="${x}" y1="${gridTopY}" x2="${x}" y2="${gridBottomY}"/>`);
        svgParts.push(`<line class="adv-tick-price-line" x1="${x}" y1="${axisY - 7}" x2="${x}" y2="${axisY + 7}"/>`);
      }
    }

    // 恩赐刻度竖线
    if (effShowBoonTicks) {
      for (let L = 0; L < PROG_SOULS_NUM.length; L++) {
        const s = PROG_SOULS_NUM[L];
        if (priceTickMap.has(s)) continue;
        const x = sx(s, originX);
        svgParts.push(`<line class="adv-tick-boon-line" x1="${x}" y1="${axisY - 4}" x2="${x}" y2="${axisY + 9}"/>`);
      }
    }

    // 主横轴
    svgParts.push(`<line class="adv-axis-line" x1="${originX}" y1="${axisY}" x2="${axisEndX}" y2="${axisY}"/>`);

    // 计算当前生效复合路径（仅当有效激活路径实际经过已合并变体时启用复合高亮层；否则沿用原版单分支高亮，避免主轴与未选分支色差及同分叉点误高亮变体）
    const effPath = resolveEffectiveActivePath(sim, viewState.activeBranchId, viewState.activeVariants);
    const branchById = new Map(sim.plan.branches.map((b) => [b.id, b]));
    const useCompositeActive = [...effPath.activeBranchIds].some((id) => {
      const b = branchById.get(id);
      return !!(b && b.mergeAfterNodeId != null);
    });

    // 物品卡片垂线（独立 SVG 层置于卡片阴影层之上、魂魄数字与卡片本体之下，确保不受阴影影响；核心垂线后绘以压在普通蓝垂线之上）
    const stemSvgParts = [`<svg class="adv-svg adv-stems-svg" width="${worldW}" height="${worldH}" viewBox="0 0 ${worldW} ${worldH}">`];
    const stemNormalParts = [];
    const stemCoreParts = [];
    for (const pos of nodePosMap.values()) {
      const isAct = effPath.activeNodeIds.has(pos.sn.nodeId);
      const isCore = !!pos.sn.core;
      const cls = `adv-stem-line${isAct ? ' active-branch' : ''}${isCore ? ' is-core' : ''}`;
      const lineSvg = `<line class="${cls}" data-node-id="${pos.sn.nodeId}" x1="${pos.cx}" y1="${pos.bottomY}" x2="${pos.cx}" y2="${axisY}"/>`;
      if (isCore) stemCoreParts.push(lineSvg);
      else stemNormalParts.push(lineSvg);
    }
    stemSvgParts.push(...stemNormalParts, ...stemCoreParts);
    stemSvgParts.push('</svg>');

    // 分支宽丝带大箭头（先算几何并裁剪共用竖线命中区；未启用复合层时将激活分支移至最后绘制，防止低行蓝色竖线被高行灰色竖线盖住）
    for (const br of sim.branches) {
      const lm = laneMeta.get(br.id);
      lm.ribbon = buildRibbonMetrics(br, lm, laneMeta, originX, uiScale);
    }
    trimSharedVerticalHits(sim, laneMeta, uiScale);

    const orderedRibbons = !useCompositeActive
      ? sim.branches.filter((b) => b.id !== viewState.activeBranchId).concat(sim.branches.filter((b) => b.id === viewState.activeBranchId))
      : sim.branches;
    svgParts.push('<g class="adv-ribbons-layer">');
    for (let i = 0; i < orderedRibbons.length; i++) {
      const br = orderedRibbons[i];
      const lm = laneMeta.get(br.id);
      const rm = lm.ribbon;
      const isAct = !useCompositeActive && br.id === viewState.activeBranchId;
      svgParts.push(
        `<g class="adv-lane-line adv-lane-ribbon${isAct ? ' active' : ''}${rm.isMerged ? ' is-merged' : ''}" data-branch-id="${br.id}">`
        + `<g class="adv-ribbon-shadow" transform="translate(${-4 * uiScale}, ${4 * uiScale})">`
        + `<path d="${rm.borderShaftD}" stroke-width="${rm.ribbonW + rm.borderW * 2}"/>`
        + (rm.headPoints ? `<polygon points="${rm.headPoints}" stroke-width="${rm.borderW * 2}"/>` : '')
        + `</g>`
        + `<path class="adv-ribbon-border" d="${rm.borderShaftD}" stroke-width="${rm.ribbonW + rm.borderW * 2}"/>`
        + (rm.headPoints ? `<polygon class="adv-ribbon-head-border" points="${rm.headPoints}" stroke-width="${rm.borderW * 2}"/>` : '')
        + `<path class="adv-ribbon-fill" d="${rm.shaftD}" stroke-width="${rm.ribbonW}"/>`
        + (rm.headPoints ? `<polygon class="adv-ribbon-head-fill" points="${rm.headPoints}"/>` : '')
        + `</g>`
      );
    }
    svgParts.push('</g>');
    svgParts.push('<g class="adv-active-ribbon-layer" id="advActiveRibbonLayer"></g>');
    svgParts.push('<g class="adv-hover-ribbon-layer" id="advHoverRibbonLayer"></g>');

    svgParts.push('<g class="adv-lane-hit-layer">');
    for (const br of sim.branches) {
      const lm = laneMeta.get(br.id);
      const rm = lm.ribbon;
      svgParts.push(`<path class="adv-lane-hit" data-branch-id="${br.id}" d="${rm.hitShaftD}" stroke-width="${rm.ribbonW + 8 * uiScale}"/>`);
      if (rm.headPoints) {
        svgParts.push(`<polygon class="adv-lane-hit adv-lane-hit-head" data-branch-id="${br.id}" points="${rm.headPoints}"/>`);
      }
    }
    svgParts.push('</g>');

    // 合成升级连线 & 汰换虚弧线（锚定卡片可见上边缘中心：height 114px + margin-bottom 3px）
    const cardTopOffset = 117 * effItemScale;
    for (const link of sim.upgradeLinks) {
      const p1 = nodePosMap.get(link.fromNodeId);
      const p2 = nodePosMap.get(link.toNodeId);
      if (!p1 || !p2) continue;
      const y1 = p1.bottomY - cardTopOffset;
      const y2 = p2.bottomY - cardTopOffset;
      const midX = (p1.cx + p2.cx) * 0.5;
      const archLift = Math.max(46 * effItemScale, Math.min(110 * effItemScale, Math.abs(p2.cx - p1.cx) * 0.16));
      const ctrlY = Math.min(y1, y2) - archLift;
      svgParts.push(`<path class="adv-link-arc ${esc(link.cat)}" data-from-node="${link.fromNodeId}" data-to-node="${link.toNodeId}" d="M ${p1.cx} ${y1} Q ${midX} ${ctrlY} ${p2.cx} ${y2}"/>`);
    }
    for (const sl of sim.sellLinks) {
      const p1 = nodePosMap.get(sl.soldNodeId);
      const p2 = nodePosMap.get(sl.buyerNodeId);
      if (!p1 || !p2) continue;
      const y1 = p1.bottomY - cardTopOffset;
      const y2 = p2.bottomY - cardTopOffset;
      const midX = (p1.cx + p2.cx) * 0.5;
      const archLift = Math.max(54 * effItemScale, Math.min(126 * effItemScale, Math.abs(p2.cx - p1.cx) * 0.16));
      const ctrlY = Math.min(y1, y2) - archLift;
      svgParts.push(`<path class="adv-link-arc sell" data-from-node="${sl.soldNodeId}" data-to-node="${sl.buyerNodeId}" d="M ${p1.cx} ${y1} Q ${midX} ${ctrlY} ${p2.cx} ${y2}"/>`);
    }

    // 技能节点向下垂线（从魂魄轴引到对应技能轨行，按同技能同级分组去重绘制；已标记垂线后绘以压在普通垂线之上）
    const groupedPlaces = groupSkillPlacements(places);
    const aidToRow = new Map();
    rows.forEach((s, rIdx) => aidToRow.set(Number(s.abilityId), rIdx));
    const skStemNormal = [];
    const skStemMarked = [];
    for (const g of groupedPlaces) {
      const rIdx = aidToRow.get(Number(g.aid));
      if (rIdx == null) continue;
      const s = PROG_SOULS_NUM[g.level];
      if (s == null) continue;
      const x = Math.round(sx(s, originX));
      const yCell = skillTop + rIdx * skillRowH + skillRowH * 0.5;
      const yCellTop = Math.max(axisY, Math.round(yCell - 18 * uiScale));
      const isMarked = getMarkedSkillTiers(markPlanRef, g.aid, g.tiers).length > 0;
      const lineSvg = `<line class="adv-stem-line skill-stem${g.hasUnlock ? '' : ' up'}${isMarked ? ' is-marked' : ''}" x1="${x}" y1="${axisY}" x2="${x}" y2="${yCellTop}"/>`;
      if (isMarked) skStemMarked.push(lineSvg);
      else skStemNormal.push(lineSvg);
    }
    svgParts.push(...skStemNormal, ...skStemMarked);

    svgParts.push('</svg>');

    // 3. 轴标与轴上元素层（魂魄始终在上方，恩赐/技能点数在下方，低比例尺自动防重叠抽稀）
    const axisLayerParts = [];
    axisLayerParts.push('<div class="adv-axis-layer">');

    const priceLabels = [];
    const boonSoulLabels = [];
    const belowPlaced = [[], []];

    if (viewState.showPriceTicks) {
      for (let s = 0; s <= MAX_SOULS_AXIS; s += scaleStep) {
        const text = formatSouls(s);
        priceLabels.push({ x: sx(s, originX), hw: (text.length * 5.2 + 10) * effSoulsScale, text, isPrice: true });
      }
    }
    if (effShowBoonTicks) {
      for (let L = 0; L < PROG_SOULS_NUM.length; L++) {
        const s = PROG_SOULS_NUM[L];
        if (!priceTickMap.has(s)) {
          const x = sx(s, originX);
          const t = formatSouls(s);
          boonSoulLabels.push({ x, hw: (t.length * 4.9 + 9) * effSoulsScale, text: t, isPrice: false });
        }
      }
    }
    const remPoints = viewState.boonMode === 'remaining'
      ? computeRemainingSkillPoints(places, PROG_POINTS)
      : null;
    for (let L = 0; L < PROG_SOULS_NUM.length; L++) {
      const s = PROG_SOULS_NUM[L];
      const x = sx(s, originX);
      // 下方恩赐或技能点标（双行贪心防重叠，独立于恩赐刻度开关）
      let belowText = String(L);
      let isTag = false;
      let isZeroVal = false;
      if (viewState.boonMode === 'remaining') {
        const rem = remPoints ? remPoints[L] : 0;
        belowText = String(rem);
        isZeroVal = rem === 0;
        if (L === 0) { belowText = '解锁1'; isTag = true; isZeroVal = false; }
        else if (L === 2) { belowText = '解锁2'; isTag = true; isZeroVal = false; }
        else if (L === 4) { belowText = '解锁3'; isTag = true; isZeroVal = false; }
        else if (L === ULT_SLOT) { belowText = '大招'; isTag = true; isZeroVal = false; }
      } else if (viewState.boonMode === 'points') {
        belowText = String(PROG_POINTS[L]);
        if (L === 0) { belowText = '解锁1'; isTag = true; }
        else if (L === 2) { belowText = '解锁2'; isTag = true; }
        else if (L === 4) { belowText = '解锁3'; isTag = true; }
        else if (L === ULT_SLOT) { belowText = '大招'; isTag = true; }
      }
      const hw = (isTag ? 24 : (belowText.length * 5.2 + 8)) * effBoonScale;
      let chosenRow = -1;
      for (let r = 0; r < 2; r++) {
        const last = belowPlaced[r].length ? belowPlaced[r][belowPlaced[r].length - 1] : null;
        if (!last || (x - hw) - (last.x + last.hw) >= 4 * effBoonScale) {
          chosenRow = r;
          break;
        }
      }
      if (chosenRow >= 0) {
        belowPlaced[chosenRow].push({ x, hw });
        const topPx = axisY + Math.max(18 * uiScale, 21 * effBoonScale) + chosenRow * 19 * effBoonScale;
        axisLayerParts.push(`<span class="adv-tick-boon${isTag ? ' is-tag' : ''}${isZeroVal ? ' is-zero' : ''}" style="left:${x}px;top:${topPx}px">${esc(belowText)}</span>`);
      }
    }

    // 上方魂魄值标注：优先放置单价主刻度，再把恩赐魂魄刻度填入空隙，低缩放时自动抽稀不叠字
    const upperPlaced = [[], []];
    const canFitUpper = (rowArr, x, hw) => {
      for (let i = 0; i < rowArr.length; i++) {
        const it = rowArr[i];
        if (Math.abs(x - it.x) < (hw + it.hw + 5 * effSoulsScale)) return false;
      }
      return true;
    };
    const renderUpperLabel = (lp, r) => {
      upperPlaced[r].push({ x: lp.x, hw: lp.hw });
      const bottomEdgeY = axisY - (Math.max(16 * uiScale, 22 * effSoulsScale) + r * 20 * effSoulsScale);
      axisLayerParts.push(`<span class="adv-tick-souls${lp.isPrice ? '' : ' boon-only'}" style="left:${lp.x}px;top:${bottomEdgeY}px">${esc(lp.text)}</span>`);
    };
    for (const lp of priceLabels) {
      for (let r = 0; r < 2; r++) {
        if (canFitUpper(upperPlaced[r], lp.x, lp.hw)) {
          renderUpperLabel(lp, r);
          break;
        }
      }
    }
    for (const lp of boonSoulLabels) {
      for (let r = 0; r < 2; r++) {
        if (canFitUpper(upperPlaced[r], lp.x, lp.hw)) {
          renderUpperLabel(lp, r);
          break;
        }
      }
    }

    // 0 起点快速分叉按钮（编辑模式下露出，置于主轴物品轨起点避免遮挡 0 魂魄技能图标）
    if (editMode) {
      const rootLm = laneMeta.get(1);
      const originForkY = rootLm ? rootLm.railY : axisY;
      axisLayerParts.push(`<button type="button" class="adv-origin-fork-btn" style="left:${originX}px;top:${originForkY}px" data-adv-fork-branch="1" data-adv-fork-node="" title="从 0 魂魄新建并行分支">⑂</button>`);
    }

    // 轴上技能图标（含原版底框、边框及解锁/升级标记，同技能同级合并为单图标，低比例尺下轻微上下错层防叠）
    if (effShowAxisSkills) {
      const sortedGroups = groupedPlaces.slice().sort((a, b) => a.level - b.level);
      if (previewKey === 'skillIconScale' && sortedGroups.length === 0 && rows.length > 0) {
        const sampleSkill = rows[0];
        const sAid = Number(sampleSkill.abilityId);
        const sDetail = skillDetailsMap && skillDetailsMap[String(sAid)];
        const sIcoPath = store.getSkillIcon(sAid) || (sDetail && sDetail.icon);
        const sFrameFile = sDetail && sDetail.isPassive
          ? 'assets/ability-ui/frames/ability_frame_passive_0.svg'
          : 'assets/ability-ui/frames/ability_frame_0.svg';
        const px = Math.round(scaleDragPreview ? scaleDragPreview.fallbackWx : originX);
        axisLayerParts.push(`
          <div class="adv-axis-skill unlock is-scale-preview" style="left:${px}px;top:${Math.round(axisY)}px">
            <span class="adv-axis-skill-bg" style="-webkit-mask-image:url('${sFrameFile}');mask-image:url('${sFrameFile}')"></span>
            <span class="adv-axis-skill-border"></span>
            ${sIcoPath ? `<span class="adv-axis-skill-ico" style="-webkit-mask-image:url('${esc(sIcoPath)}');mask-image:url('${esc(sIcoPath)}')"></span>` : ''}
          </div>`);
      }
      let prevSkillX = -Infinity;
      let skillShiftDir = 0;
      const skillGapThreshold = 38 * effSkillIconScale;
      for (const g of sortedGroups) {
        const s = PROG_SOULS_NUM[g.level];
        if (s == null) continue;
        const x = Math.round(sx(s, originX));
        if (x - prevSkillX < skillGapThreshold) {
          skillShiftDir = skillShiftDir === 0 ? -1 : (skillShiftDir < 0 ? 1 : 0);
        } else {
          skillShiftDir = 0;
        }
        prevSkillX = x;
        const topPx = Math.round(axisY + skillShiftDir * 11 * effSkillIconScale);
        const aid = Number(g.aid);
        const detail = skillDetailsMap && skillDetailsMap[String(aid)];
        const icoPath = store.getSkillIcon(aid) || (detail && detail.icon);
        const isPassive = !!(detail && detail.isPassive);
        const tierNum = g.highestTierNum;
        const frameFile = isPassive
          ? `assets/ability-ui/frames/ability_frame_passive_${tierNum}.svg`
          : `assets/ability-ui/frames/ability_frame_${tierNum}.svg`;
        const tagText = g.kind === 'unlock' ? '' : `T${g.highestTierNum}`;
        const isSkMovable = editMode && !(g.kind === 'unlock' && store.isUltSkill(entry, aid));
        const isSkDragSrc = !!(
          viewState.draggingSkill
          && viewState.draggingSkill.aid != null
          && viewState.draggingSkill.aid === aid
          && Array.isArray(viewState.draggingSkill.tiers)
          && g.tiers.some((t) => viewState.draggingSkill.tiers.includes(t))
        );
        const markedTiers = getMarkedSkillTiers(markPlanRef, aid, g.tiers);
        const isMarked = markedTiers.length > 0;
        const markHint = isMarked
          ? (markedTiers.length === g.tiers.length || g.upgradeTiers.length <= 1
            ? ' · ★ 重点'
            : ` · ★ 已标 ${markedTiers.join('/')}`)
          : '';
        axisLayerParts.push(`
          <div class="adv-axis-skill ${g.kind}${isMarked ? ' is-marked' : ''}${isSkMovable ? ' is-draggable' : ''}${isSkDragSrc ? ' is-drag-source' : ''}" style="left:${x}px;top:${topPx}px" data-skill-node-aid="${aid}" data-skill-node-level="${g.level}" title="${esc(g.tooltipText + markHint)}">
            <span class="adv-axis-skill-bg" style="-webkit-mask-image:url('${frameFile}');mask-image:url('${frameFile}')"></span>
            <span class="adv-axis-skill-border"></span>
            ${icoPath ? `<span class="adv-axis-skill-ico" style="-webkit-mask-image:url('${esc(icoPath)}');mask-image:url('${esc(icoPath)}')"></span>` : ''}
            ${tagText ? `<span class="adv-axis-skill-tag">${esc(tagText)}</span>` : ''}
          </div>`);
      }
    }

    // 分支起点标签胶囊（主轴居于原点左端紧贴横穿线，子分支居中分叉弯道后；单击命名）
    for (const br of sim.branches) {
      const lm = laneMeta.get(br.id);
      const isAct = effPath.activeBranchIds.has(br.id);
      const isRoot = br.parentId == null;
      const chipX = isRoot
        ? originX - 16 * uiScale
        : lm.forkX + (lm.ribbon ? lm.ribbon.r * 2 : 60 * uiScale) + 6 * uiScale;
      const effBranchNameScale = uiScale * viewState.branchNameScale;
      const chipY = isRoot ? lm.railY : lm.laneY + 14 * effBranchNameScale;
      const isEditing = viewState.editingBranchId === br.id;
      const displayName = getBranchDisplayName(sim.plan, br.id);
      const hasName = !!((br.name && br.name.trim()) || (br.continuationOfId != null && displayName !== '分支'));
      if (isEditing) {
        axisLayerParts.push(`
          <div class="adv-branch-chip${isRoot ? ' is-root' : ''}${isAct ? ' active' : ''}" data-branch-id="${br.id}" style="left:${chipX}px;top:${chipY}px">
            <input class="adv-branch-input" data-branch-input="${br.id}" value="${esc(br.name || displayName || '')}" maxlength="32" placeholder="分支名称">
          </div>`);
      } else {
        axisLayerParts.push(`
          <div class="adv-branch-chip${isRoot ? ' is-root' : ''}${isAct ? ' active' : ''}${hasName ? '' : ' unnamed'}" data-branch-id="${br.id}" style="left:${chipX}px;top:${chipY}px">
            <span class="adv-branch-chip-name" ${editMode ? `data-adv-rename-branch="${br.id}"` : ''} title="点击切换或命名分支">${esc(displayName)}</span>
            ${editMode ? `<button type="button" class="adv-branch-mini-btn" data-adv-rename-branch="${br.id}" title="重命名分支">✎</button>` : ''}
            ${editMode && br.id !== 1 ? `<button type="button" class="adv-branch-mini-btn del" data-adv-del-branch="${br.id}" title="删除分支">✕</button>` : ''}
          </div>`);
      }
    }

    axisLayerParts.push('</div>');

    world.insertAdjacentHTML('beforeend', svgParts.join('') + stemSvgParts.join('') + axisLayerParts.join(''));

    // 仅当存在激活的合并变体时绘制复合高亮丝带（使用原版 #5C7FB3/#243A5E 配色）
    const activeRibbonLayer = world.querySelector('#advActiveRibbonLayer');
    if (activeRibbonLayer && useCompositeActive) {
      const activeGeom = buildCompositePathGeometry(sim, laneMeta, viewState.activeBranchId, viewState.activeVariants, originX, uiScale, viewState.axisZoom, nodePosMap);
      renderSvgHoverRibbon(activeRibbonLayer, activeGeom, uiScale);
    }

    // 绑定内联分支改名输入框（只一次渲染后自动聚焦）
    if (viewState.editingBranchId != null) {
      const inp = world.querySelector(`[data-branch-input="${viewState.editingBranchId}"]`);
      if (inp) {
        let done = false;
        const finish = (save) => {
          if (done) return;
          done = true;
          const bid = viewState.editingBranchId;
          viewState.editingBranchId = null;
          if (save) {
            planRenameBranch(curPlan, bid, inp.value);
            commitPlanChange(entry, { rerenderCanvas: true });
          } else {
            render(entry);
          }
        };
        inp.addEventListener('click', (e) => e.stopPropagation());
        inp.addEventListener('mousedown', (e) => e.stopPropagation());
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); finish(true); }
          else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
        });
        inp.addEventListener('blur', () => finish(true));
        requestAnimationFrame(() => { inp.focus(); inp.select(); });
      }
    }

    // 4. 独立卡片投影层（位于物品垂线之下） + 上半物品节点层（真实卡片 + 4.8k 五角星 + 差价 + 汰换图标 + 轴上点选汰换状态）
    const shadowsLayer = document.createElement('div');
    shadowsLayer.className = 'adv-shadows-layer';
    const itemsLayer = document.createElement('div');
    itemsLayer.className = 'adv-items-layer';
    let cardSeq = 0;

    let pickingBuyerSim = null;
    if (editMode && viewState.pickingSellForNodeId != null) {
      pickingBuyerSim = sim.nodeMap.get(viewState.pickingSellForNodeId) || null;
      if (!pickingBuyerSim || !pickingBuyerSim.eligibleSellTargets.length) {
        setPickingSellNode(null);
        pickingBuyerSim = null;
      }
    }
    const eligibleSellIds = pickingBuyerSim
      ? new Set(pickingBuyerSim.eligibleSellTargets.map((t) => t.nodeId))
      : null;

    if (shellEls.viewport) {
      shellEls.viewport.classList.toggle('is-picking-sell', !!pickingBuyerSim);
    }
    if (shellEls.sellPickBanner) {
      if (pickingBuyerSim) {
        const canClear = !!(pickingBuyerSim.soldNode && !pickingBuyerSim.mandatorySell);
        shellEls.sellPickBanner.innerHTML = `
          <span class="adv-sell-pick-text">左键选择要出售的装备</span>
          ${canClear ? '<button type="button" class="adv-chip-btn" data-adv-sell-clear="1">取消汰换</button>' : ''}
          <button type="button" class="adv-chip-btn" data-adv-sell-cancel="1">取消</button>`;
        shellEls.sellPickBanner.hidden = false;
      } else {
        shellEls.sellPickBanner.hidden = true;
        shellEls.sellPickBanner.innerHTML = '';
      }
    }

    const sel = viewState.selectedNodes;
    const hasSel = editMode && sel.nodeIds.length > 0;
    for (const pos of nodePosMap.values()) {
      const { sn, cx, bottomY } = pos;
      const isSellBuyer = !!(pickingBuyerSim && pickingBuyerSim.nodeId === sn.nodeId);
      const isSellCandidate = !!(pickingBuyerSim && eligibleSellIds.has(sn.nodeId));
      const isSellCurrent = !!(pickingBuyerSim && pickingBuyerSim.soldNode && pickingBuyerSim.soldNode.nodeId === sn.nodeId);
      const isSellIneligible = !!(pickingBuyerSim && !isSellBuyer && !isSellCandidate);
      const isSelected = hasSel && sel.branchId === sn.branchId && sel.nodeIds.includes(sn.nodeId);
      const isActivePathNode = effPath.activeNodeIds.has(sn.nodeId);
      const isCoreNode = !!sn.core;

      const shadowWrap = document.createElement('div');
      shadowWrap.className = 'adv-node-shadow'
        + (sn.item && sn.item.isActive ? ' is-active' : '')
        + (isSellIneligible ? ' is-sell-ineligible' : '');
      shadowWrap.dataset.nodeId = String(sn.nodeId);
      shadowWrap.style.left = `${cx}px`;
      shadowWrap.style.top = `${bottomY}px`;
      const shadowBox = document.createElement('div');
      shadowBox.className = 'adv-node-shadow-box';
      shadowWrap.appendChild(shadowBox);
      shadowsLayer.appendChild(shadowWrap);

      const nodeWrap = document.createElement('div');
      nodeWrap.className = 'adv-node'
        + (editMode ? ' is-draggable' : '')
        + (isActivePathNode ? ' is-active-path' : '')
        + (isCoreNode ? ' is-core' : '')
        + (isSelected ? ' is-selected' : '')
        + (isSellBuyer ? ' is-sell-buyer' : '')
        + (isSellCandidate ? ' is-sell-candidate' : '')
        + (isSellCurrent ? ' is-sell-current' : '')
        + (isSellIneligible ? ' is-sell-ineligible' : '');
      nodeWrap.dataset.nodeId = String(sn.nodeId);
      nodeWrap.dataset.branchId = String(sn.branchId);
      nodeWrap.style.left = `${cx}px`;
      nodeWrap.style.top = `${bottomY}px`;

      const hasStars = !!(sn.starEvents && sn.starEvents.length);
      if (hasStars) {
        const starRow = document.createElement('div');
        starRow.className = 'adv-star-row';
        starRow.innerHTML = sn.starEvents.map((ev) => makeStarSvg(ev.cat, ev.kind)).join('');
        nodeWrap.appendChild(starRow);
      } else if (
        previewKey === 'starScale'
        && scaleDragPreview
        && !scaleDragPreview.hasVisibleRealElement
        && sn.nodeId === scaleDragPreview.anchorNodeId
      ) {
        const starRow = document.createElement('div');
        starRow.className = 'adv-star-row is-scale-preview';
        starRow.innerHTML = makeStarSvg(sn.item.category, 'gain');
        nodeWrap.appendChild(starRow);
      }

      const cardEl = createItemCard(sn.item, cardSeq++, { showTier: true });
      nodeWrap.appendChild(cardEl);

      if (sn.soldNode) {
        const soldItem = getItem(itemById, sn.soldNode.aid);
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'adv-sold-chip';
        chip.dataset.advSellTrigger = String(sn.nodeId);
        chip.title = sn.replaceLabel || '';
        chip.innerHTML = soldItem && soldItem.icon
          ? `<img src="${esc(soldItem.icon)}" alt="${esc(soldItem.name || '')}">`
          : '<span>⇄</span>';
        nodeWrap.appendChild(chip);
      } else if (
        previewKey === 'sellChipScale'
        && scaleDragPreview
        && !scaleDragPreview.hasVisibleRealElement
        && sn.nodeId === scaleDragPreview.anchorNodeId
      ) {
        const chip = document.createElement('div');
        chip.className = 'adv-sold-chip is-scale-preview';
        chip.innerHTML = sn.item && sn.item.icon
          ? `<img src="${esc(sn.item.icon)}" alt="">`
          : '<span>⇄</span>';
        nodeWrap.appendChild(chip);
      }

      if (editMode) {
        const forkBtn = document.createElement('button');
        forkBtn.type = 'button';
        forkBtn.className = 'adv-node-tool fork';
        forkBtn.dataset.advForkBranch = String(sn.branchId);
        forkBtn.dataset.advForkNode = String(sn.nodeId);
        forkBtn.title = '从此处向上分叉';
        forkBtn.textContent = '⑂';
        nodeWrap.appendChild(forkBtn);

        if (sn.eligibleSellTargets.length > 0 && !sn.soldNode) {
          const sellBtn = document.createElement('button');
          sellBtn.type = 'button';
          sellBtn.className = 'adv-node-tool sell';
          sellBtn.dataset.advSellTrigger = String(sn.nodeId);
          sellBtn.title = '绑定购买此物品时汰换的旧装备';
          sellBtn.textContent = '⇄';
          nodeWrap.appendChild(sellBtn);
        } else if (
          previewKey === 'nodeToolScale'
          && scaleDragPreview
          && !scaleDragPreview.hasVisibleRealElement
          && sn.nodeId === scaleDragPreview.anchorNodeId
        ) {
          const sellBtn = document.createElement('span');
          sellBtn.className = 'adv-node-tool sell is-scale-preview';
          sellBtn.textContent = '⇄';
          nodeWrap.appendChild(sellBtn);
        }
      } else if (previewKey === 'nodeToolScale') {
        const forkBtn = document.createElement('span');
        forkBtn.className = 'adv-node-tool fork is-scale-preview';
        forkBtn.textContent = '⑂';
        nodeWrap.appendChild(forkBtn);

        if (
          (sn.eligibleSellTargets.length > 0 && !sn.soldNode)
          || (scaleDragPreview && !scaleDragPreview.hasVisibleRealElement && sn.nodeId === scaleDragPreview.anchorNodeId)
        ) {
          const sellBtn = document.createElement('span');
          sellBtn.className = 'adv-node-tool sell is-scale-preview';
          sellBtn.textContent = '⇄';
          nodeWrap.appendChild(sellBtn);
        }
      }

      if (effShowPriceDelta && sn.discount > 0) {
        const foot = document.createElement('div');
        foot.className = 'adv-node-foot';
        const diff = document.createElement('span');
        diff.className = 'adv-diff-tag';
        diff.textContent = `+${formatSouls(sn.netUpgradeCost)}`;
        diff.title = `升级净差价 +${formatSouls(sn.netUpgradeCost)}`;
        foot.appendChild(diff);
        nodeWrap.appendChild(foot);
      } else if (
        previewKey === 'priceDeltaScale'
        && scaleDragPreview
        && !scaleDragPreview.hasVisibleRealElement
        && sn.nodeId === scaleDragPreview.anchorNodeId
      ) {
        const foot = document.createElement('div');
        foot.className = 'adv-node-foot is-scale-preview';
        const diff = document.createElement('span');
        diff.className = 'adv-diff-tag';
        diff.textContent = '+1.6k';
        foot.appendChild(diff);
        nodeWrap.appendChild(foot);
      }

      itemsLayer.appendChild(nodeWrap);
    }
    world.appendChild(shadowsLayer);
    world.appendChild(itemsLayer);
    updateReplaceBanner(sim);

    // 5. 下半区：左边缘浮动技能按钮（独立挂载于 viewport，与 world 内物品卡片 GPU 合成层解耦） + 魂魄轴精准对齐的技能节点
    viewState.curSkillTop = skillTop;
    const sticky = document.createElement('div');
    sticky.className = 'adv-skills-sticky';
    sticky.style.width = `${stickyW}px`;
    sticky.style.height = `${rows.length * skillRowH}px`;
    sticky.style.setProperty('--adv-ui-scale', String(uiScale));

    const cellsLayer = document.createElement('div');
    cellsLayer.className = 'adv-skill-cells-layer';

    rows.forEach((s, rowIdx) => {
      const aid = Number(s.abilityId);
      const detail = skillDetailsMap && skillDetailsMap[String(aid)];
      const icoPath = store.getSkillIcon(aid) || (detail && detail.icon);
      const alloc = getAllocFromPlaces(places, aid);
      const frameTier = Math.min(3, alloc.upgradedTiers.size);
      const isPassive = !!(detail && detail.isPassive);
      const frameFile = isPassive
        ? `assets/ability-ui/frames/ability_frame_passive_${frameTier}.svg`
        : `assets/ability-ui/frames/ability_frame_${frameTier}.svg`;
      const rowY = Math.round(skillTop + rowIdx * skillRowH + skillRowH * 0.5);
      const subAb = detail && detail.subAbility;
      const pipsHtml = [
        `<span class="sk-pip-dot unlock${alloc.unlocked ? ' on' : ''}"></span>`,
        `<span class="sk-pip-dot tier${alloc.upgradedTiers.has(1) ? ' on' : ''}"></span>`,
        `<span class="sk-pip-dot tier${alloc.upgradedTiers.has(2) ? ' on' : ''}"></span>`,
        `<span class="sk-pip-dot tier${alloc.upgradedTiers.has(3) ? ' on' : ''}"></span>`,
      ].join('');

      const btnRow = document.createElement('div');
      const isRowSrc = !!(viewState.draggingSkill && viewState.draggingSkill.sourceRowAid === aid);
      const isRowTarget = !!(viewState.draggingSkill && viewState.draggingSkill.dropTargetAid === aid);
      btnRow.className = `adv-skill-btn-row ${rowIdx % 2 === 0 ? 'even' : 'odd'}${isRowSrc ? ' is-drag-row-source' : ''}${isRowTarget ? ' is-drop-row-target' : ''}`;
      btnRow.style.top = `${rowIdx * skillRowH}px`;
      btnRow.style.height = `${skillRowH}px`;
      btnRow.innerHTML = `
        <button type="button" class="skill-btn${alloc.unlocked ? ' unlocked' : ''}" data-skill="${esc(aid)}" data-slot="${rowIdx}">
          <span class="sk-frame${alloc.unlocked ? ' unlocked' : ''}${subAb ? ' has-sub' : ''}">
            <span class="sk-frame-bg" style="-webkit-mask-image:url('${frameFile}');mask-image:url('${frameFile}');"></span>
            <span class="sk-frame-border"></span>
            ${icoPath ? `<span class="sk-ico" style="-webkit-mask-image:url('${esc(icoPath)}');mask-image:url('${esc(icoPath)}');"></span>` : ''}
            ${subAb && subAb.icon ? `<span class="sk-sub" data-sub-skill="${esc(subAb.id)}"><span class="sk-sub-bg"></span><span class="sk-sub-ico" style="-webkit-mask-image:url('${esc(subAb.icon)}');mask-image:url('${esc(subAb.icon)}');"></span></span>` : ''}
          </span>
          <span class="sk-meta"><span class="sk-name">${esc(s.name || aid)}</span><span class="sk-pips">${pipsHtml}</span></span>
        </button>`;
      sticky.appendChild(btnRow);

      for (const g of groupedPlaces) {
        if (Number(g.aid) !== aid) continue;
        const soulNum = PROG_SOULS_NUM[g.level];
        if (soulNum == null) continue;
        const x = Math.round(sx(soulNum, originX));
        const cell = document.createElement('div');
        const isSkMovable = editMode && !(g.kind === 'unlock' && store.isUltSkill(entry, aid));
        const isSkDragSrc = !!(
          viewState.draggingSkill
          && viewState.draggingSkill.aid != null
          && viewState.draggingSkill.aid === aid
          && Array.isArray(viewState.draggingSkill.tiers)
          && g.tiers.some((t) => viewState.draggingSkill.tiers.includes(t))
        );
        const markedTiers = getMarkedSkillTiers(markPlanRef, aid, g.tiers);
        const isMarked = markedTiers.length > 0;
        const markHint = isMarked
          ? (markedTiers.length === g.tiers.length || g.upgradeTiers.length <= 1
            ? ' · ★ 重点'
            : ` · ★ 已标 ${markedTiers.join('/')}`)
          : '';
        cell.className = `adv-skill-cell ${g.kind}${isMarked ? ' is-marked' : ''}${isSkMovable ? ' is-draggable' : ''}${isSkDragSrc ? ' is-drag-source' : ''}`;
        cell.style.left = `${x}px`;
        cell.style.top = `${rowY}px`;
        cell.dataset.skillNodeAid = String(aid);
        cell.dataset.skillNodeLevel = String(g.level);
        cell.title = g.tooltipText + markHint;
        cell.innerHTML = g.kind === 'unlock'
          ? '<i class="pt-ico"></i>'
          : `<i class="pt-ico"></i><b>${g.totalCost}</b>`;
        cellsLayer.appendChild(cell);
      }
    });

    world.appendChild(cellsLayer);
    if (shellEls.viewport) {
      shellEls.viewport.insertBefore(sticky, shellEls.sellPickBanner || null);
    } else {
      world.appendChild(sticky);
    }
    shellEls.skillsSticky = sticky;
  }

  function render(entry) {
    const els = getEls ? getEls() : null;
    const panelEl = els && els.skillDockPanel;
    if (!panelEl) return;

    renderShellIfNeeded(panelEl);
    applyPanelHeight(panelEl);

    if (!entry || !entry.parsed || !entry.build) {
      curEntryKey = entry ? entry.key : null;
      curPlan = createEmptyPlan();
      setPickingSellNode(null);
      if (shellEls.viewport) shellEls.viewport.classList.remove('is-picking-sell');
      if (shellEls.sellPickBanner) {
        shellEls.sellPickBanner.hidden = true;
        shellEls.sellPickBanner.innerHTML = '';
      }
      shellEls.toolbar.innerHTML = `
        <div class="adv-tb-group adv-tb-left">
          <button type="button" class="b-btn sm sd-tool-btn sd-adv-btn active" data-dock-act="advanced" aria-pressed="true" title="切换高级模式">高级模式</button>
          <span class="bm-empty" style="padding:2px 8px">当前未选择可编辑配装</span>
        </div>`;
      shellEls.world.innerHTML = '';
      if (shellEls.skillsSticky) {
        shellEls.skillsSticky.remove();
        shellEls.skillsSticky = null;
      }
      lastRenderCtx = null;
      return;
    }

    if (!store.state.editMode && viewState.pickingSellForNodeId != null) {
      setPickingSellNode(null);
    }
    if (!store.state.editMode && viewState.selectedNodes.nodeIds.length > 0) {
      clearSelectedNodes();
    }

    const plan = ensureActivePlanForEntry(entry);
    viewState.activeVariants = normalizeActiveVariants(plan, viewState.activeVariants);
    const sellPrioMap = buildSellPriorityMap(entry.build);
    const sim = simulatePlan(plan, itemById, viewState.activeVariants, sellPrioMap);
    const ch = store.changesOf(entry.build);
    const places = store.computePlacements(entry, ch);
    const skills = store.heroSkills(entry.heroId);
    const rows = skills.slice();
    for (const c of ch) {
      if (!rows.some((s) => Number(s.abilityId) === Number(c.ability_id))) {
        rows.push({
          abilityId: c.ability_id,
          name: store.skillName(entry, c.ability_id) || ('技能 ' + c.ability_id),
        });
      }
    }

    const layout = computeLayout(sim, rows);
    viewState.curOriginX = layout.originX;

    renderToolbar(entry, sim);
    renderWorld(entry, sim, places, rows, layout);

    lastRenderCtx = { sim, places, rows, layout };
    if (viewState.cameraEntryKey !== entry.key) {
      viewState.cameraEntryKey = entry.key;
      centerCamera(layout.axisY, layout.originX, layout);
    } else {
      // 当增删分支或元素缩放引起 axisY / originX 变化时，保持屏幕上的魂魄轴与中后期节点原地不动
      if (viewState.prevAxisY != null && viewState.prevAxisY !== layout.axisY) {
        viewState.panY -= (layout.axisY - viewState.prevAxisY);
      }
      if (viewState.prevOriginX != null && viewState.prevOriginX !== layout.originX && viewState.panX < 0) {
        viewState.panX -= (layout.originX - viewState.prevOriginX);
      }
      viewState.prevAxisY = layout.axisY;
      viewState.prevOriginX = layout.originX;
      applyWorldTransform(layout);
    }
    applyScaleDragPreviewOverlay(sim, layout);
  }

  function clearAdvancedPanelStyle(panelEl) {
    if (scaleDragPreview && scaleDragPreview.cleanup) {
      scaleDragPreview.cleanup();
    }
    setPickingSellNode(null);
    clearSelectedNodes();
    hideCrosshair();
    if (shellEls && shellEls.vpResizeObs) {
      shellEls.vpResizeObs.disconnect();
    }
    if (!panelEl) return;
    panelEl.style.height = '';
    panelEl.style.maxHeight = '';
    shellEls = null;
    lastRenderCtx = null;
  }

  function executeBatchReplace(entry) {
    if (!entry || !entry.parsed || !entry.build || !store.state.editMode) return false;
    const sel = viewState.selectedNodes;
    const srcAids = viewState.replaceSourceAids.slice();
    if (!sel.nodeIds.length || !srcAids.length) return false;

    const plan = ensureActivePlanForEntry(entry);
    if (!plan.branches.some((b) => b.id === viewState.activeBranchId)) {
      viewState.activeBranchId = 1;
    }
    viewState.activeVariants = normalizeActiveVariants(plan, viewState.activeVariants);
    const sellPrioMap = buildSellPriorityMap(entry.build);

    const repRes = planReplaceNodes(
      plan,
      sel.branchId,
      sel.nodeIds,
      srcAids,
      itemById,
      viewState.activeVariants,
      sellPrioMap,
    );
    if (!repRes.ok) {
      showToast(repRes.message || '无法替换选中物品', 'err', 3800);
      return false;
    }
    const used = store.usedItemMap(entry);
    for (const aid of repRes.addedAids || []) {
      if (!used.has(Number(aid))) {
        const ci = ensureCacheCategory(entry.build);
        const addRes = store.addModToCategory(entry, ci, aid);
        if (addRes.ok) used.set(Number(aid), { ci, mi: addRes.mi });
      }
    }
    const firstItem = getItem(itemById, srcAids[0]);
    const label = srcAids.length === 1 && firstItem
      ? `已替换为「${firstItem.name}」`
      : `已批量替换为 ${srcAids.length} 件物品`;
    clearSelectedNodes();
    viewState.activeVariants = normalizeActiveVariants(plan, viewState.activeVariants);
    audio?.playQuickbuyAdd();
    commitPlanChange(entry, { rerenderCanvas: true });
    showToast(repRes.resnapped ? `${label}，并自动重新吸附变体汇入点` : label, 'ok', 2800);
    return true;
  }

  function handleSourceItemMultiSelect(entry, item, ev, scopeInfo = null) {
    if (!item || !entry || !entry.parsed || !entry.build) return false;
    if (!store.state.editMode || !viewState.selectedNodes.nodeIds.length) return false;
    if (isItemDisabledForHero && isItemDisabledForHero(entry, item)) {
      showToast(`当前英雄无法使用「${item.name}」`, 'err');
      return true;
    }
    const aid = Number(item.id);
    const next = viewState.replaceSourceAids.slice();
    const isShift = !!(ev && ev.shiftKey);
    const anchor = viewState.replaceSourceAnchor;
    let added = false;

    if (
      isShift
      && anchor
      && scopeInfo
      && scopeInfo.scopeKey
      && scopeInfo.scopeKey === anchor.scopeKey
      && Array.isArray(scopeInfo.orderedAids)
    ) {
      const aIdx = scopeInfo.orderedAids.indexOf(Number(anchor.aid));
      const bIdx = scopeInfo.orderedAids.indexOf(aid);
      if (aIdx >= 0 && bIdx >= 0) {
        if (aIdx === bIdx) {
          const exIdx = next.indexOf(aid);
          if (exIdx >= 0) {
            next.splice(exIdx, 1);
            added = false;
          } else {
            next.push(aid);
            added = true;
          }
        } else {
          const lo = Math.min(aIdx, bIdx);
          const hi = Math.max(aIdx, bIdx);
          for (let i = lo; i <= hi; i++) {
            const rangeAid = Number(scopeInfo.orderedAids[i]);
            if (!Number.isFinite(rangeAid) || rangeAid <= 0) continue;
            const rangeItem = getItem(itemById, rangeAid);
            if (!rangeItem || (isItemDisabledForHero && isItemDisabledForHero(entry, rangeItem))) continue;
            if (!next.includes(rangeAid)) {
              next.push(rangeAid);
              added = true;
            }
          }
        }
        viewState.replaceSourceAnchor = { scopeKey: scopeInfo.scopeKey, aid };
      } else {
        const exIdx = next.indexOf(aid);
        if (exIdx >= 0) {
          next.splice(exIdx, 1);
          added = false;
        } else {
          next.push(aid);
          added = true;
        }
        viewState.replaceSourceAnchor = { scopeKey: scopeInfo.scopeKey, aid };
      }
    } else {
      const exIdx = next.indexOf(aid);
      if (exIdx >= 0) {
        next.splice(exIdx, 1);
        added = false;
      } else {
        next.push(aid);
        added = true;
      }
      viewState.replaceSourceAnchor = (scopeInfo && scopeInfo.scopeKey)
        ? { scopeKey: scopeInfo.scopeKey, aid }
        : null;
    }

    viewState.replaceSourceAids = next;
    if (added) audio?.playQuickbuyAdd();
    else audio?.playQuickbuyRemove();
    if (onReplaceSourceChange) onReplaceSourceChange(next.slice());
    updateReplaceBanner();
    return true;
  }

  // 出装页 / 商店页右键卡片：若已加入当前分支路线则仅从轴上移除，否则加入当前激活分支（含自动补前置 & cache 类别维护）
  function handleSourceItemContextMenu(entry, item, ev, scopeInfo = null) {
    if (!item || !entry || !entry.parsed || !entry.build) return false;
    if (!store.state.editMode) {
      showToast('预览模式下不可修改高级路线，请先点击「编辑出装」', 'info');
      return true;
    }
    if (isItemDisabledForHero && isItemDisabledForHero(entry, item)) {
      showToast(`当前英雄无法使用「${item.name}」`, 'err');
      return true;
    }

    const plan = ensureActivePlanForEntry(entry);
    if (!plan.branches.some((b) => b.id === viewState.activeBranchId)) {
      viewState.activeBranchId = 1;
    }
    viewState.activeVariants = normalizeActiveVariants(plan, viewState.activeVariants);
    const sellPrioMap = buildSellPriorityMap(entry.build);

    // 若已左键选中轴上物品：带 Ctrl/Shift 或已有待替换队列时加入/切换多选队列；否则直接单件即时替换
    if (viewState.selectedNodes.nodeIds.length > 0) {
      if ((ev && (ev.ctrlKey || ev.metaKey || ev.shiftKey)) || viewState.replaceSourceAids.length > 0) {
        return handleSourceItemMultiSelect(entry, item, ev, scopeInfo);
      }
      const sel = viewState.selectedNodes;
      const repRes = planReplaceNodes(
        plan,
        sel.branchId,
        sel.nodeIds,
        item.id,
        itemById,
        viewState.activeVariants,
        sellPrioMap,
      );
      if (!repRes.ok) {
        showToast(repRes.message || '无法替换选中物品', 'err', 3800);
        return true;
      }
      const used = store.usedItemMap(entry);
      for (const aid of repRes.addedAids || []) {
        if (!used.has(Number(aid))) {
          const ci = ensureCacheCategory(entry.build);
          const addRes = store.addModToCategory(entry, ci, aid);
          if (addRes.ok) used.set(Number(aid), { ci, mi: addRes.mi });
        }
      }
      clearSelectedNodes();
      viewState.activeVariants = normalizeActiveVariants(plan, viewState.activeVariants);
      audio?.playQuickbuyAdd();
      commitPlanChange(entry, { rerenderCanvas: true });
      showToast(
        repRes.resnapped ? `已替换为「${item.name}」，并自动重新吸附变体汇入点` : `已替换为「${item.name}」`,
        'ok',
        2600,
      );
      return true;
    }

    // 若当前激活路径（含已激活变体）已有该物品，右键从路线移除，并同步清理 Cache 类别中不再使用的对应物品（不动常规出装类别）
    const simCur = simulatePlan(plan, itemById, viewState.activeVariants, sellPrioMap);
    const effCur = resolveEffectiveActivePath(simCur, viewState.activeBranchId, viewState.activeVariants);
    const existingNode = effCur.effectiveChain.find((sn) => Number(sn.aid) === Number(item.id));
    const existing = existingNode
      ? { branchId: existingNode.branchId, nodeId: existingNode.nodeId }
      : findItemOnBranchPath(plan, viewState.activeBranchId, item.id);
    if (existing) {
      const doRem = () => {
        const remRes = planRemoveNode(plan, existing.branchId, existing.nodeId, itemById, sellPrioMap, viewState.activeVariants);
        if (!remRes.ok) {
          if (remRes.blocked) showToast(remRes.message, 'err', 3600);
          return;
        }
        setPickingSellNode(null);
        clearSelectedNodes();
        if (!plan.branches.some((b) => b.id === viewState.activeBranchId)) {
          viewState.activeBranchId = 1;
        }
        viewState.activeVariants = normalizeActiveVariants(plan, viewState.activeVariants);
        audio?.playQuickbuyRemove();
        commitPlanChange(entry, { rerenderCanvas: true });
        if (remRes.detachedIds && remRes.detachedIds.length) {
          showToast(`已解除变体汇入，并将 ${remRes.detachedIds.length} 条续接分支解绑为独立分支（已自动补齐前置）`, 'info', 4200);
        } else {
          showToast(`已从路线移出「${item.name}」`, 'info');
        }
      };
      if (willRemoveNodeDetachContinuations(plan, existing.branchId, existing.nodeId, itemById, viewState.activeVariants)) {
        askConfirm(
          '移除此物品会使当前变体无法对齐原轴并解除汇入，其后方的续接分支将被解绑为独立分支（自动补齐缺失前置）。确定继续移除？',
          '移除变体物品',
        ).then((ok) => {
          if (ok) doRem();
        });
        return true;
      }
      doRem();
      return true;
    }

    const res = planAddItem(plan, viewState.activeBranchId, item.id, itemById, sellPrioMap, viewState.activeVariants);
    if (!res.ok) {
      showToast(res.message || '无法加入路线', 'info');
      return true;
    }
    if (res.createdContinuationBranch) {
      viewState.activeBranchId = res.createdContinuationBranch.id;
    }

    // 缺失物品（含自动补入的前置小件）自动放入 Advance Build Editor Cache 可选类别
    const used = store.usedItemMap(entry);
    const cacheAids = [];
    for (const aid of res.addedAids) {
      if (!used.has(Number(aid))) {
        const ci = ensureCacheCategory(entry.build);
        const addRes = store.addModToCategory(entry, ci, aid);
        if (addRes.ok) {
          used.set(Number(aid), { ci, mi: addRes.mi });
          cacheAids.push(aid);
        }
      }
    }

    audio?.playQuickbuyAdd();
    commitPlanChange(entry, { rerenderCanvas: true });
    if (res.createdContinuationBranch) {
      showToast(`已自动创建「${res.createdContinuationBranch.name}」续接分支并加入「${item.name}」`, 'ok', 3600);
    } else if (cacheAids.length > 0 && res.addedAids.length > 1) {
      showToast(`已将「${item.name}」及缺失前置加入路线并暂存至 Cache 类别`, 'ok');
    } else if (res.addedAids.length > 1) {
      showToast(`已自动补齐前置并将「${item.name}」加入路线`, 'ok');
    } else {
      showToast(`已将「${item.name}」加入路线`, 'ok');
    }
    void ev;
    return true;
  }

  // 出装/商店中移出装备时：全局检验占用并同步移出轴
  function removeAidFromBuildSync(entry, aid) {
    if (!entry || !entry.parsed || !entry.build) return { ok: true };
    const plan = (curEntryKey === entry.key) ? curPlan : readPlanFromBuild(entry.build);
    const sellPrioMap = buildSellPriorityMap(entry.build);
    const res = planRemoveAidEverywhere(plan, aid, itemById, sellPrioMap);
    if (!res.ok) {
      return { ok: false, message: res.message };
    }
    if (res.removedCount > 0) {
      writePlanToBuild(entry.build, plan);
      if (curEntryKey === entry.key) {
        curPlan = plan;
        if (!curPlan.branches.some((b) => b.id === viewState.activeBranchId)) {
          viewState.activeBranchId = 1;
        }
      }
    }
    return { ok: true, removedCount: res.removedCount };
  }

  function getAllPlanItemIds(entry) {
    if (!entry || !entry.parsed || !entry.build) return new Set();
    const plan = (curEntryKey === entry.key) ? curPlan : readPlanFromBuild(entry.build);
    return collectPlanItemIds(plan);
  }

  function getActiveBranchItemIds(entry) {
    if (!entry || !entry.parsed || !entry.build) return new Set();
    const plan = (curEntryKey === entry.key) ? curPlan : readPlanFromBuild(entry.build);
    const bid = plan.branches.some((b) => b.id === viewState.activeBranchId) ? viewState.activeBranchId : 1;
    if (lastRenderCtx && curEntryKey === entry.key && lastRenderCtx.sim) {
      const eff = resolveEffectiveActivePath(lastRenderCtx.sim, bid, viewState.activeVariants);
      return new Set(eff.effectiveChain.map((sn) => Number(sn.aid)));
    }
    return collectActiveBranchItemIds(plan, bid);
  }

  function clearSkillMarksForEntry(entry) {
    if (!entry || !entry.parsed || !entry.build) return false;
    const plan = (curEntryKey === entry.key) ? curPlan : readPlanFromBuild(entry.build);
    if (!planClearSkillMarks(plan).changed) return false;
    writePlanToBuild(entry.build, plan);
    if (curEntryKey === entry.key) curPlan = plan;
    return true;
  }

  function syncSkillMarksAfterOrderChange(entry) {
    if (!entry || !entry.parsed || !entry.build) return false;
    const plan = (curEntryKey === entry.key) ? curPlan : readPlanFromBuild(entry.build);
    const nextPlaces = store.computePlacements(entry, store.changesOf(entry.build));
    if (!pruneOrphanSkillMarks(plan, nextPlaces).changed) return false;
    writePlanToBuild(entry.build, plan);
    if (curEntryKey === entry.key) curPlan = plan;
    return true;
  }

  return {
    render,
    syncPlanFromEntry,
    clearAdvancedPanelStyle,
    hideCrosshair,
    handleSourceItemContextMenu,
    handleSourceItemMultiSelect,
    hasSelectedNodes: () => !!(store.state.editMode && viewState.selectedNodes.nodeIds.length > 0),
    getReplaceSourceAids: () => viewState.replaceSourceAids.slice(),
    removeAidFromBuildSync,
    getAllPlanItemIds,
    clearSkillMarksForEntry,
    syncSkillMarksAfterOrderChange,
    getActiveBranchItemIds,
    getPersistedConfig,
    applyPersistedConfig,
  };
}
