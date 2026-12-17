// 高级模式（高级编辑器）自由缩放平移画布与思维导图分支视图

import {
  PROG_SOULS_NUM,
  MAX_SOULS_AXIS,
  MAX_SLOTS,
  TICK_SCALES,
  TIER_ROMAN_SHORT,
  formatSouls,
  createEmptyPlan,
  isPlanEmpty,
  readPlanFromBuild,
  writePlanToBuild,
  ensureCacheCategory,
  pruneUnusedCacheMods,
  simulatePlan,
  planAddItem,
  planRemoveNode,
  planRemoveAidEverywhere,
  planForkBranch,
  planRenameBranch,
  planDeleteBranch,
  planSetNodeSell,
  planClearItems,
  planMoveNode,
  findItemOnBranchPath,
  getSkillStateAtLevel,
  collectBranchAncestorIds,
  collectActiveBranchItemIds,
  getItem,
} from './advanced-model.js';
import { PROG_SOULS, PROG_POINTS, ULT_SLOT } from './build-store.js';

const BASE_PX_PER_SOUL = 0.13; // 1.0x 时 0.8k = 104px, 76.8k = 9984px
const MIN_AXIS_ZOOM = 0.12;
const MAX_AXIS_ZOOM = 3.2;
const MIN_UI_SCALE = 0.5;
const MAX_UI_SCALE = 1.6;
const DEFAULT_UI_SCALE = 1.0;
const ORIGIN_X = 252;
const BASE_LANE_H = 192;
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
  const originX = stickyW + Math.round(22 * uiScale);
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
        <line x1="3" y1="17" x2="17" y2="3" stroke="#10130D" stroke-width="4.2" stroke-linecap="round"/>
        <line x1="3" y1="17" x2="17" y2="3" stroke="#FF6B5B" stroke-width="2.2" stroke-linecap="round"/>
      </svg>`;
  }
  return `
    <svg class="adv-star-ico is-gain" viewBox="0 0 20 20" aria-label="${esc(label)}">
      <path d="${starPath}" fill="${fill}" stroke="#10130D" stroke-width="1.3" stroke-linejoin="round"/>
    </svg>`;
}

export function createAdvancedController({
  store,
  itemById,
  skillDetailsMap,
  tooltip,
  abilityTooltip,
  audio,
  showToast,
  askConfirm,
  syncDockSpacer,
  onToggleEditMode,
  onExitAdvanced,
  onClearSkillOrder,
  onPlanCommitted,
  onSourceHighlightPulse,
  isItemDisabledForHero,
  createItemCard,
  getEls,
}) {
  const viewState = {
    dockHeightPx: DEFAULT_DOCK_H,
    axisZoom: 1.0,
    uiScale: DEFAULT_UI_SCALE,
    panX: 12,
    panY: 0,
    cameraEntryKey: null,
    prevAxisY: null,
    prevOriginX: null,
    curOriginX: ORIGIN_X,
    tickScaleIdx: 0,     // 0=1x(0.8k), 1=2x(1.6k), 2=3x(3.2k), 3=4x(6.4k)
    boonMode: 'level',   // 'level' | 'points'（严格互斥，二选一）
    showPriceTicks: true,
    showBoonTicks: true,
    showAxisSkills: true,
    activeBranchId: 1,
    editingBranchId: null,
    pickingSellForNodeId: null,
    hoveredNodeId: null,
    hoveredBranchId: null,
  };

  let curEntryKey = null;
  let curPlan = createEmptyPlan();
  let lastRenderCtx = null;

  let shellEls = null;
  let worldTransformRaf = 0;
  let worldRelayoutRaf = 0;
  let justFinishedNodeDrag = false;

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

  function syncPlanFromEntry(entry) {
    curEntryKey = entry ? entry.key : null;
    curPlan = (entry && entry.parsed && entry.build)
      ? readPlanFromBuild(entry.build)
      : createEmptyPlan();
    if (!curPlan.branches.some((b) => b.id === viewState.activeBranchId)) {
      viewState.activeBranchId = 1;
    }
    viewState.editingBranchId = null;
    setPickingSellNode(null);
    viewState.hoveredNodeId = null;
    viewState.hoveredBranchId = null;
  }

  function ensureActivePlanForEntry(entry) {
    if (!entry || !entry.parsed || !entry.build) return createEmptyPlan();
    if (curEntryKey !== entry.key) syncPlanFromEntry(entry);
    return curPlan;
  }

  function applyWorldTransform() {
    if (!shellEls) return;
    const { world, skillsSticky } = shellEls;
    if (world) {
      world.style.transform = `translate(${viewState.panX.toFixed(1)}px, ${viewState.panY.toFixed(1)}px)`;
    }
    if (skillsSticky) {
      const stickyOffset = Math.max(0, -viewState.panX);
      skillsSticky.style.transform = `translateX(${stickyOffset.toFixed(1)}px)`;
    }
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
      applyWorldTransform();
      lastRenderCtx = { sim, places, rows, layout };
    });
  }

  function resetCamera(axisY, originX = viewState.curOriginX) {
    const vpH = (shellEls && shellEls.viewport && shellEls.viewport.clientHeight) || 400;
    viewState.axisZoom = 1.0;
    viewState.panX = 12;
    const refAxis = Number.isFinite(axisY) ? axisY : (BASE_TOP_PAD + BASE_LANE_H);
    viewState.panY = Math.round(vpH * 0.45 - refAxis);
    viewState.prevAxisY = refAxis;
    viewState.prevOriginX = originX;
    applyWorldTransform();
  }

  function showCrosshair(x, souls, catSpend = null, pillY = null) {
    if (!shellEls || !shellEls.crosshair || !lastRenderCtx || !lastRenderCtx.layout) return;
    const { worldH, axisY } = lastRenderCtx.layout;
    const uiScale = viewState.uiScale;
    const ch = shellEls.crosshair;
    ch.hidden = false;
    ch.style.left = `${x.toFixed(1)}px`;
    ch.style.height = `${worldH}px`;
    const pill = shellEls.crosshairPill;
    if (pill) {
      pill.hidden = false;
      pill.style.left = `${x.toFixed(1)}px`;
      pill.style.top = `${Math.round(pillY != null ? pillY : (axisY - 32 * uiScale))}px`;
      let catHtml = '';
      if (catSpend) {
        catHtml = `<span class="adv-ch-cats">`
          + `<span class="adv-ch-cat Weapon">武 ${esc(formatSouls(catSpend.Weapon))}</span>`
          + `<span class="adv-ch-cat Spirit">灵 ${esc(formatSouls(catSpend.Spirit))}</span>`
          + `<span class="adv-ch-cat Vitality">活 ${esc(formatSouls(catSpend.Vitality))}</span>`
          + `</span>`;
      }
      pill.innerHTML = `<span>${esc(formatSouls(souls))}</span>${catHtml}`;
    }
  }

  function hideCrosshair() {
    if (shellEls && shellEls.crosshair) shellEls.crosshair.hidden = true;
    if (shellEls && shellEls.crosshairPill) shellEls.crosshairPill.hidden = true;
  }

  function computeLayout(sim, rows) {
    const uiScale = viewState.uiScale;
    const { stickyW, originX } = computeSkillOriginMetrics(rows, uiScale);
    const cardCollisionW = BASE_CARD_COLLISION_W * uiScale;
    const laneBaseH = BASE_LANE_H * uiScale;
    const staggerStepY = BASE_STAGGER_STEP_Y * uiScale;
    const axisToLane0Gap = BASE_AXIS_TO_LANE0_GAP * uiScale;
    const topPad = BASE_TOP_PAD * uiScale;
    const skillAreaOffset = BASE_SKILL_AREA_OFFSET * uiScale;
    const skillRowH = BASE_SKILL_ROW_H * uiScale;

    const branches = sim.branches;
    const laneCount = Math.max(1, branches.length);

    // 先按当前横轴比例尺与元素缩放估算每条轨道的防重叠错层数与自身需求高度
    const prelim = branches.map((br, laneIdx) => {
      const tierRightEdge = [-Infinity, -Infinity, -Infinity, -Infinity];
      let maxStagger = 0;
      const placements = [];
      let maxX = sx(br.forkSouls, originX) + (laneIdx === 0 ? 240 : 190) * uiScale;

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
        tierRightEdge[stagger] = cx + cardCollisionW * 0.5 + 4 * uiScale;
        if (stagger > maxStagger) maxStagger = stagger;
        placements.push({ cx, stagger, sn });
        maxX = Math.max(maxX, cx + 118 * uiScale);
      }

      const stepH = laneBaseH + maxStagger * staggerStepY;
      return { br, laneIdx, maxStagger, stepH, placements, maxX };
    });

    let totalLanesH = 0;
    for (const p of prelim) totalLanesH += p.stepH;

    const axisY = topPad + totalLanesH + axisToLane0Gap;
    const skillTop = axisY + skillAreaOffset;
    const skillRowsCount = Math.max(4, rows.length);
    const worldH = skillTop + skillRowsCount * skillRowH + Math.round(32 * uiScale);
    const worldW = sx(MAX_SOULS_AXIS, originX) + Math.round(220 * uiScale);

    const laneMeta = new Map();
    const nodePosMap = new Map();

    let curLaneY = axisY - axisToLane0Gap;
    for (const p of prelim) {
      const laneY = curLaneY;
      const railY = laneY - 60 * uiScale;
      for (const item of p.placements) {
        const bottomY = laneY - item.stagger * staggerStepY;
        nodePosMap.set(item.sn.nodeId, {
          cx: item.cx,
          bottomY,
          laneY,
          railY,
          laneIdx: p.laneIdx,
          stagger: item.stagger,
          sn: item.sn,
        });
      }
      laneMeta.set(p.br.id, {
        branch: p.br,
        laneIdx: p.laneIdx,
        laneY,
        railY,
        forkX: sx(p.br.forkSouls, originX),
        maxX: p.maxX,
      });
      curLaneY -= p.stepH;
    }

    void laneCount;
    return {
      axisY,
      skillTop,
      skillRowH,
      stickyW,
      originX,
      worldW,
      worldH,
      laneMeta,
      nodePosMap,
    };
  }

  function refreshSkillBtnTooltip(entry, baseAid, displayAid) {
    if (!abilityTooltip || !entry || !shellEls || !shellEls.skillsSticky) return;
    const nextBtn = shellEls.skillsSticky.querySelector(`.skill-btn[data-skill="${baseAid}"]`);
    const detail = skillDetailsMap && skillDetailsMap[String(displayAid)];
    if (detail && nextBtn) {
      const st = store.getSkillAllocatedState(entry, baseAid);
      abilityTooltip.show(detail, nextBtn, null, st, { placement: 'side' });
    }
  }

  function clearNodeHover() {
    viewState.hoveredNodeId = null;
    if (!shellEls || !shellEls.world) return;
    for (const el of shellEls.world.querySelectorAll('.rel-self, .rel-comp, .rel-up, .rel-sell')) {
      el.classList.remove('rel-self', 'rel-comp', 'rel-up', 'rel-sell');
    }
    for (const arc of shellEls.world.querySelectorAll('.adv-link-arc.hl')) {
      arc.classList.remove('hl');
    }
    hideCrosshair();
    tooltip.hide();
    if (onSourceHighlightPulse) onSourceHighlightPulse(null);
  }

  function applyNodeHover(simNode) {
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

    for (const el of shellEls.world.querySelectorAll('.adv-node')) {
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

    const pos = lastRenderCtx.layout.nodePosMap.get(simNode.nodeId);
    if (pos) {
      const pillY = pos.bottomY - 148 * viewState.uiScale;
      showCrosshair(pos.cx, simNode.xSouls, simNode.catSpend, pillY);
    }

    const entry = store.currentEntry();
    const buildMeta = buildAxisModMeta(entry, simNode);
    const cardAnchor = shellEls.world.querySelector(`.adv-node[data-node-id="${simNode.nodeId}"] .mod-card-outer`);
    if (cardAnchor) {
      const avoidRect = (shellEls.crosshairPill && !shellEls.crosshairPill.hidden)
        ? shellEls.crosshairPill.getBoundingClientRect()
        : null;
      tooltip.show(simNode.item, cardAnchor, buildMeta, { alignTop: true, avoidRect });
      audio?.playCardHover(simNode.item.category, audio?.panFromElement(cardAnchor, shellEls.viewport));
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

  function applyBranchHover(branchId) {
    viewState.hoveredBranchId = branchId;
    if (!shellEls || !shellEls.viewport || !lastRenderCtx) return;
    if (branchId == null) {
      shellEls.viewport.classList.remove('is-hovering-branch');
      for (const el of shellEls.world.querySelectorAll('.in-hover-path, .hover-path')) {
        el.classList.remove('in-hover-path', 'hover-path');
      }
      return;
    }
    const ancestors = collectBranchAncestorIds(lastRenderCtx.sim.plan, branchId);
    const activeSet = collectActiveBranchItemIds(lastRenderCtx.sim.plan, branchId);
    // 需要的是这条路径上精确的 nodeId 集合
    const pathNodeIds = new Set();
    let cur = lastRenderCtx.sim.plan.branches.find((b) => b.id === Number(branchId));
    let stopAfterId = Infinity;
    while (cur) {
      if (stopAfterId === Infinity) {
        for (const it of cur.items) pathNodeIds.add(it.id);
      } else if (stopAfterId != null) {
        for (const it of cur.items) {
          pathNodeIds.add(it.id);
          if (it.id === stopAfterId) break;
        }
      }
      stopAfterId = cur.forkAfterNodeId;
      cur = cur.parentId != null ? lastRenderCtx.sim.plan.branches.find((b) => b.id === cur.parentId) : null;
    }
    void activeSet;

    shellEls.viewport.classList.add('is-hovering-branch');
    for (const line of shellEls.world.querySelectorAll('.adv-lane-line')) {
      line.classList.toggle('hover-path', ancestors.has(Number(line.dataset.branchId)));
    }
    for (const chip of shellEls.world.querySelectorAll('.adv-branch-chip')) {
      chip.classList.toggle('in-hover-path', ancestors.has(Number(chip.dataset.branchId)));
    }
    for (const node of shellEls.world.querySelectorAll('.adv-node')) {
      node.classList.toggle('in-hover-path', pathNodeIds.has(Number(node.dataset.nodeId)));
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
          <div class="adv-sell-pick-banner" id="advSellPickBanner" hidden></div>
        </div>
      </div>`;

    const resizer = panelEl.querySelector('[data-adv-resizer]');
    const toolbar = panelEl.querySelector('#advToolbar');
    const viewport = panelEl.querySelector('#advViewport');
    const world = panelEl.querySelector('#advWorld');
    const sellPickBanner = panelEl.querySelector('#advSellPickBanner');

    shellEls = {
      panel: panelEl,
      resizer,
      toolbar,
      viewport,
      world,
      sellPickBanner,
      crosshair: null,
      crosshairPill: null,
      skillsSticky: null,
    };

    wireShellEvents();
  }

  function commitPlanChange(entry, { rerenderCanvas = true } = {}) {
    if (!entry || !entry.build) return;
    writePlanToBuild(entry.build, curPlan);
    store.markDirty();
    if (onPlanCommitted) onPlanCommitted(entry, { rerenderCanvas });
    render(entry);
  }

  function handleClearItems() {
    const entry = store.currentEntry();
    if (!entry || !entry.parsed || !store.state.editMode) return;
    if (isPlanEmpty(curPlan)) return;
    askConfirm('清空高级路线中的所有物品节点与分支？（不会删除出装类别里的装备，可用「清理暂存」整理）', '清空物品路线')
      .then((ok) => {
        if (!ok) return;
        planClearItems(curPlan);
        viewState.activeBranchId = 1;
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

  function wireShellEvents() {
    const { panel, resizer, toolbar, viewport } = shellEls;

    // 1. 顶部边缘拖拽拉高
    resizer.addEventListener('mousedown', (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      const startY = ev.clientY;
      const startH = panel.offsetHeight || viewState.dockHeightPx;
      resizer.classList.add('dragging');

      const onMove = (mv) => {
        const dy = startY - mv.clientY;
        viewState.dockHeightPx = clampDockHeight(startH + dy);
        applyPanelHeight(panel);
      };
      const onUp = () => {
        resizer.classList.remove('dragging');
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });

    const syncScaleToolbarUi = () => {
      const pct = Math.round(viewState.uiScale * 100);
      const scaleBtn = toolbar.querySelector('.adv-scale-btn');
      const btnPct = toolbar.querySelector('.adv-scale-btn-pct');
      const popPct = toolbar.querySelector('.adv-scale-pct');
      const slider = toolbar.querySelector('.adv-scale-slider');
      if (btnPct) btnPct.textContent = `${pct}%`;
      if (popPct) popPct.textContent = `${pct}%`;
      if (slider && slider.value !== String(pct)) slider.value = String(pct);
      if (scaleBtn) scaleBtn.title = `元素缩放 ${pct}%`;
      if (shellEls && shellEls.world) {
        shellEls.world.style.setProperty('--adv-ui-scale', String(viewState.uiScale));
      }
    };

    const updateScalePopDirection = () => {
      const ctrl = toolbar.querySelector('.adv-scale-ctrl');
      if (!ctrl) return;
      const r = ctrl.getBoundingClientRect();
      ctrl.classList.toggle('pop-left', r.right + 196 > window.innerWidth);
    };

    const applyUiScaleReset = () => {
      viewState.uiScale = DEFAULT_UI_SCALE;
      clearNodeHover();
      abilityTooltip?.hide();
      syncScaleToolbarUi();
      scheduleWorldRelayout();
    };

    let scaleBtnResetTimer = 0;

    const openScalePctEditor = (ctrl) => {
      if (!ctrl) return;
      if (ctrl.classList.contains('is-editing')) {
        const existingInp = ctrl.querySelector('.adv-scale-pct-input');
        if (existingInp) {
          existingInp.focus();
          existingInp.select();
        }
        return;
      }
      const pctSpan = ctrl.querySelector('.adv-scale-pct');
      if (!pctSpan) return;
      updateScalePopDirection();
      ctrl.classList.add('is-editing');
      pctSpan.hidden = true;

      const inp = document.createElement('input');
      inp.type = 'text';
      inp.inputMode = 'numeric';
      inp.className = 'adv-scale-pct-input';
      inp.maxLength = 4;
      inp.setAttribute('aria-label', '输入元素缩放百分比');
      inp.value = String(Math.round(viewState.uiScale * 100));
      pctSpan.insertAdjacentElement('afterend', inp);

      let done = false;
      const finish = (commit) => {
        if (done) return;
        done = true;
        if (commit) {
          const raw = inp.value.replace(/%/g, '').trim();
          const num = Number(raw);
          if (raw !== '' && Number.isFinite(num)) {
            const clamped = Math.max(Math.round(MIN_UI_SCALE * 100), Math.min(Math.round(MAX_UI_SCALE * 100), Math.round(num)));
            viewState.uiScale = clamped / 100;
            clearNodeHover();
            abilityTooltip?.hide();
            syncScaleToolbarUi();
            scheduleWorldRelayout();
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
        else if (dact === 'advanced' && onExitAdvanced) onExitAdvanced();
        else if (dact === 'clear' && onClearSkillOrder) onClearSkillOrder();
        return;
      }

      const actEl = ev.target.closest('[data-adv-act]');
      if (!actEl) return;
      ev.stopPropagation();
      const act = actEl.dataset.advAct;

      if (act === 'reset-view') {
        clearTimeout(scaleBtnResetTimer);
        scaleBtnResetTimer = 0;
        viewState.axisZoom = 1.0;
        viewState.uiScale = DEFAULT_UI_SCALE;
        render(store.currentEntry());
        resetCamera(lastRenderCtx ? lastRenderCtx.layout.axisY : undefined, lastRenderCtx ? lastRenderCtx.layout.originX : ORIGIN_X);
      } else if (act === 'reset-ui-scale') {
        // 双击缩放数字保留编辑输入窗口，单击图标立即重置 100%
        if (ev.target.closest('.adv-scale-btn-pct')) {
          clearTimeout(scaleBtnResetTimer);
          scaleBtnResetTimer = setTimeout(() => {
            scaleBtnResetTimer = 0;
            applyUiScaleReset();
          }, 220);
        } else {
          clearTimeout(scaleBtnResetTimer);
          scaleBtnResetTimer = 0;
          applyUiScaleReset();
        }
      } else if (act === 'cycle-scale') {
        // 严格只改主刻度步长，绝不改动 axisZoom / panX / panY
        viewState.tickScaleIdx = (viewState.tickScaleIdx + 1) % TICK_SCALES.length;
        render(store.currentEntry());
      } else if (act === 'toggle-boon-mode') {
        viewState.boonMode = viewState.boonMode === 'level' ? 'points' : 'level';
        render(store.currentEntry());
      } else if (act === 'filter-price') {
        viewState.showPriceTicks = !viewState.showPriceTicks;
        render(store.currentEntry());
      } else if (act === 'filter-boon') {
        viewState.showBoonTicks = !viewState.showBoonTicks;
        render(store.currentEntry());
      } else if (act === 'filter-skills') {
        viewState.showAxisSkills = !viewState.showAxisSkills;
        render(store.currentEntry());
      } else if (act === 'prune-cache') {
        handlePruneCache();
      } else if (act === 'clear-items') {
        handleClearItems();
      }
    });

    // 双击元素缩放数字（按钮上的百分比或弹层百分比）均可直接输入数值
    toolbar.addEventListener('dblclick', (ev) => {
      const pctTarget = ev.target.closest('.adv-scale-btn-pct, .adv-scale-pct');
      if (!pctTarget) return;
      ev.preventDefault();
      ev.stopPropagation();
      clearTimeout(scaleBtnResetTimer);
      scaleBtnResetTimer = 0;
      const ctrl = pctTarget.closest('.adv-scale-ctrl');
      if (ctrl) openScalePctEditor(ctrl);
    });

    toolbar.addEventListener('input', (ev) => {
      const slider = ev.target.closest('.adv-scale-slider');
      if (!slider) return;
      const pct = Number(slider.value);
      if (!Number.isFinite(pct)) return;
      viewState.uiScale = Math.max(MIN_UI_SCALE, Math.min(MAX_UI_SCALE, pct / 100));
      clearNodeHover();
      abilityTooltip?.hide();
      syncScaleToolbarUi();
      scheduleWorldRelayout();
    });

    const startScaleSliderDrag = (ev) => {
      const slider = ev.target.closest('.adv-scale-slider');
      if (!slider) return;
      const ctrl = slider.closest('.adv-scale-ctrl');
      if (!ctrl) return;
      updateScalePopDirection();
      ctrl.classList.add('is-dragging');
      const endDrag = () => {
        ctrl.classList.remove('is-dragging');
        window.removeEventListener('pointerup', endDrag);
        window.removeEventListener('mouseup', endDrag);
        window.removeEventListener('blur', endDrag);
      };
      window.addEventListener('pointerup', endDrag);
      window.addEventListener('mouseup', endDrag);
      window.addEventListener('blur', endDrag);
    };
    toolbar.addEventListener('pointerdown', startScaleSliderDrag);
    toolbar.addEventListener('mousedown', startScaleSliderDrag);
    toolbar.addEventListener('mouseover', (ev) => {
      if (ev.target.closest('.adv-scale-ctrl')) updateScalePopDirection();
    });

    // 3. 鼠标滚轮以指针处的魂魄值为锚点，仅缩放魂魄轴比例尺（保持元素由独立缩放条控制的当前大小）
    viewport.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      if (!lastRenderCtx) return;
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
    }, { passive: false });

    // 4. 空白区左键拖拽平移 + 编辑模式轴上物品左键拖放排序/跨轴移动
    let panDrag = null;
    let nodeDrag = null;

    const clearDropIndicators = () => {
      if (!shellEls || !shellEls.world) return;
      for (const el of shellEls.world.querySelectorAll('.drop-before, .drop-after')) {
        el.classList.remove('drop-before', 'drop-after');
      }
      for (const el of shellEls.world.querySelectorAll('.adv-lane-line.drop-target-lane')) {
        el.classList.remove('drop-target-lane');
      }
    };

    const updateNodeDropTarget = (clientX, clientY) => {
      if (!nodeDrag || !lastRenderCtx) return;
      clearDropIndicators();
      nodeDrag.dropTarget = null;
      const stack = document.elementsFromPoint(clientX, clientY);
      const hitNode = stack.find((el) => (
        el.classList
        && el.classList.contains('adv-node')
        && Number(el.dataset.nodeId) !== nodeDrag.nodeId
      ));
      if (hitNode) {
        const rect = hitNode.getBoundingClientRect();
        const insertAfter = clientX >= (rect.left + rect.width * 0.5);
        hitNode.classList.add(insertAfter ? 'drop-after' : 'drop-before');
        nodeDrag.dropTarget = {
          toBranchId: Number(hitNode.dataset.branchId),
          targetNodeId: Number(hitNode.dataset.nodeId),
          insertAfter,
        };
        return;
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
        const vpRect = viewport.getBoundingClientRect();
        const wx = clientX - vpRect.left - viewState.panX;
        const wy = clientY - vpRect.top - viewState.panY;
        let bestDist = Math.max(54, 72 * viewState.uiScale);
        for (const [bid, lm] of lastRenderCtx.layout.laneMeta.entries()) {
          if (wx < lm.forkX - 10) continue;
          const dist = Math.abs(wy - lm.railY);
          if (dist < bestDist) {
            bestDist = dist;
            laneBid = bid;
          }
        }
      }

      if (laneBid != null) {
        const laneLine = shellEls.world.querySelector(`.adv-lane-line[data-branch-id="${laneBid}"]`);
        if (laneLine) laneLine.classList.add('drop-target-lane');
        nodeDrag.dropTarget = {
          toBranchId: laneBid,
          targetNodeId: null,
          insertAfter: true,
        };
      }
    };

    viewport.addEventListener('mousedown', (ev) => {
      if (ev.button !== 0) return;

      // 4a. 节点卡左键拖拽排序（仅编辑模式、非点选汰换态、点非交互按钮区域）
      const nodeEl = ev.target.closest('.adv-node[data-node-id]');
      if (nodeEl) {
        if (viewState.pickingSellForNodeId != null) return;
        if (!store.state.editMode || ev.target.closest('button, input')) return;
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
          item: sn.item,
          active: false,
          ghostEl: null,
          dropTarget: null,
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
          let stepX = 0;
          if (nodeDrag.lastX < vpRect.left + 44) stepX = 11;
          else if (nodeDrag.lastX > vpRect.right - 44) stepX = -11;
          if (stepX !== 0) {
            viewState.panX += stepX;
            applyWorldTransform();
            updateNodeDropTarget(nodeDrag.lastX, nodeDrag.lastY);
            nodeDrag.edgePanRaf = requestAnimationFrame(runEdgePan);
          } else {
            nodeDrag.edgePanRaf = 0;
          }
        };

        const onMove = (mv) => {
          if (!nodeDrag) return;
          nodeDrag.lastX = mv.clientX;
          nodeDrag.lastY = mv.clientY;
          if (!nodeDrag.active) {
            if (Math.hypot(mv.clientX - nodeDrag.startX, mv.clientY - nodeDrag.startY) <= 5) return;
            nodeDrag.active = true;
            clearNodeHover();
            applyBranchHover(null);
            abilityTooltip?.hide();
            if (viewState.pickingSellForNodeId != null) {
              setPickingSellNode(null);
            }
            viewport.classList.add('is-dragging-node');
            nodeDrag.sourceEl.classList.add('is-drag-source');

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
          if ((mv.clientX < vpRect.left + 44 || mv.clientX > vpRect.right - 44) && !nodeDrag.edgePanRaf) {
            nodeDrag.edgePanRaf = requestAnimationFrame(runEdgePan);
          }
        };

        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          stopEdgePan();
          clearDropIndicators();
          viewport.classList.remove('is-dragging-node');
          if (nodeDrag && nodeDrag.sourceEl) nodeDrag.sourceEl.classList.remove('is-drag-source');
          if (nodeDrag && nodeDrag.ghostEl) nodeDrag.ghostEl.remove();

          const finished = nodeDrag;
          nodeDrag = null;
          if (!finished || !finished.active) return;

          justFinishedNodeDrag = true;
          requestAnimationFrame(() => { justFinishedNodeDrag = false; });

          if (!finished.dropTarget) return;
          const entry = store.currentEntry();
          if (!entry || !entry.parsed || !store.state.editMode) return;
          const plan = ensureActivePlanForEntry(entry);
          const sellPrioMap = buildSellPriorityMap(entry.build);
          const dt = finished.dropTarget;
          const res = planMoveNode(
            plan,
            finished.fromBranchId,
            finished.nodeId,
            dt.toBranchId,
            dt.targetNodeId,
            dt.insertAfter,
            itemById,
            sellPrioMap,
          );
          if (!res.ok) {
            if (res.reason !== 'noop') {
              showToast(res.message || '无法移动到该位置', 'err', 3200);
            }
            return;
          }
          viewState.activeBranchId = res.toBranchId;
          audio?.playQuickbuyAdd();
          commitPlanChange(entry, { rerenderCanvas: true });
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
        return;
      }

      // 4b. 空白区左键拖拽平移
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
        viewState.panX = panDrag.origPanX + dx;
        viewState.panY = panDrag.origPanY + dy;
        scheduleTransform();
      };
      const onUp = () => {
        viewport.classList.remove('is-panning');
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (panDrag && !panDrag.moved && panDrag.laneBranchId != null) {
          clearNodeHover();
          applyBranchHover(null);
          if (viewState.activeBranchId !== panDrag.laneBranchId) {
            viewState.activeBranchId = panDrag.laneBranchId;
            if (onPlanCommitted) onPlanCommitted(store.currentEntry(), { rerenderCanvas: false });
            render(store.currentEntry());
          }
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
        const res = planSetNodeSell(plan, buyerSim.branchId, buyerSim.nodeId, null, itemById);
        if (!res.ok) {
          showToast(res.message || '无法取消汰换', 'err');
          return;
        }
        setPickingSellNode(null);
        audio?.playQuickbuyRemove();
        commitPlanChange(entry, { rerenderCanvas: true });
        return;
      }

      if (ev.target.closest('.adv-sell-pick-banner')) return;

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
            const res = planSetNodeSell(plan, buyerSim.branchId, buyerSim.nodeId, clickedNid, itemById);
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

      // 分支删除按钮
      const delBrBtn = ev.target.closest('[data-adv-del-branch]');
      if (delBrBtn) {
        ev.stopPropagation();
        clearNodeHover();
        applyBranchHover(null);
        if (!editMode || !entry) return;
        const bid = Number(delBrBtn.dataset.advDelBranch);
        if (planDeleteBranch(plan, bid)) {
          if (!plan.branches.some((b) => b.id === viewState.activeBranchId)) {
            viewState.activeBranchId = 1;
          }
          viewState.editingBranchId = null;
          setPickingSellNode(null);
          commitPlanChange(entry, { rerenderCanvas: true });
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

      // 点击分支胶囊切换到该分支
      const chip = ev.target.closest('.adv-branch-chip');
      if (chip && !ev.target.closest('input')) {
        clearNodeHover();
        applyBranchHover(null);
        const bid = Number(chip.dataset.branchId);
        if (viewState.activeBranchId !== bid) {
          viewState.activeBranchId = bid;
          if (onPlanCommitted) onPlanCommitted(entry, { rerenderCanvas: false });
          render(entry);
        }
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

      // 点击同一条节点卡片若在其他分支则可便捷把该分支设为激活
      const nodeEl = ev.target.closest('.adv-node[data-branch-id]');
      if (nodeEl) {
        const bid = Number(nodeEl.dataset.branchId);
        if (viewState.activeBranchId !== bid) {
          viewState.activeBranchId = bid;
          if (onPlanCommitted) onPlanCommitted(entry, { rerenderCanvas: false });
          render(entry);
        }
      }
    });

    // 6. 右键交互：点选汰换态优先退出 / 技能按钮退点 / 轴上物品移除（仅移轴，不动 cache）
    viewport.addEventListener('contextmenu', (ev) => {
      const entry = store.currentEntry();
      if (viewState.pickingSellForNodeId != null) {
        ev.preventDefault();
        ev.stopPropagation();
        setPickingSellNode(null);
        render(entry);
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
        if (onPlanCommitted) onPlanCommitted(entry, { rerenderCanvas: false });
        render(entry);
        refreshSkillBtnTooltip(entry, aid, displayAid);
        return;
      }

      const nodeEl = ev.target.closest('.adv-node[data-node-id]');
      if (nodeEl) {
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
        const res = planRemoveNode(plan, bid, nid, itemById, sellPrioMap);
        if (!res.ok) {
          if (res.blocked) showToast(res.message, 'err', 3600);
          return;
        }
        tooltip.hide();
        setPickingSellNode(null);
        if (!plan.branches.some((b) => b.id === viewState.activeBranchId)) {
          viewState.activeBranchId = 1;
        }
        audio?.playQuickbuyRemove();
        commitPlanChange(entry, { rerenderCanvas: true });
      }
    });

    // 7. 悬停提示与竖向准星联动（物品卡 / 技能点时间快照 / 分支轨迹）
    viewport.addEventListener('mouseover', (ev) => {
      const nodeEl = ev.target.closest('.adv-node[data-node-id]');
      if (nodeEl && lastRenderCtx) {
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
        if (viewState.hoveredBranchId !== bid) applyBranchHover(bid);
      }

      // 技能图标或下方技能格子悬停 -> 按该魂魄/恩赐节点当时等级计算快照卡！
      const skNodeEl = ev.target.closest('[data-skill-node-aid]');
      if (skNodeEl && lastRenderCtx) {
        const baseAid = Number(skNodeEl.dataset.skillNodeAid);
        const maxLevel = Number(skNodeEl.dataset.skillNodeLevel);
        const souls = PROG_SOULS_NUM[maxLevel] || 0;
        showCrosshair(sx(souls), souls, null);
        const detail = skillDetailsMap && skillDetailsMap[String(baseAid)];
        if (detail && abilityTooltip) {
          const snapState = getSkillStateAtLevel(lastRenderCtx.places, baseAid, maxLevel);
          abilityTooltip.show(detail, skNodeEl, null, snapState, { placement: 'side' });
        }
        return;
      }

      // 左侧固定技能按钮悬停 -> 当前配装最终加点态
      const skBtn = ev.target.closest('.skill-btn[data-skill]');
      if (skBtn) {
        const entry = store.currentEntry();
        const baseAid = Number(skBtn.dataset.skill);
        const subEl = ev.target.closest('.sk-sub[data-sub-skill]');
        const displayAid = subEl ? Number(subEl.dataset.subSkill) : baseAid;
        const detail = skillDetailsMap && skillDetailsMap[String(displayAid)];
        if (entry && detail && abilityTooltip) {
          const st = store.getSkillAllocatedState(entry, baseAid);
          abilityTooltip.show(detail, skBtn, null, st, { placement: 'side' });
        }
      }
    });

    viewport.addEventListener('mouseout', (ev) => {
      const fromNode = ev.target.closest('.adv-node[data-node-id]');
      if (fromNode) {
        const toNode = ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('.adv-node[data-node-id]');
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
  }

  function renderToolbar(entry, sim) {
    if (!shellEls || !shellEls.toolbar) return;
    const editMode = !!store.state.editMode;
    const ch = (entry && entry.parsed && entry.build) ? store.changesOf(entry.build) : [];
    const curScale = TICK_SCALES[viewState.tickScaleIdx] || TICK_SCALES[0];
    const activeBranchSim = sim.branchMap.get(viewState.activeBranchId) || sim.branches[0];
    const curSlots = activeBranchSim ? activeBranchSim.endSlots : 0;
    const itemsEmpty = isPlanEmpty(curPlan);

    const cacheIdx = entry && entry.build ? store.catsOf(entry.build).findIndex((c) => c && (c.name === 'Advance Build Editor Cache' || c.name === 'cache' || /<<ABE1:/.test(c.description || ''))) : -1;
    const hasCacheMods = cacheIdx >= 0 && store.modsOf(store.catsOf(entry.build)[cacheIdx]).length > 0;

    shellEls.toolbar.innerHTML = `
      <div class="adv-tb-group adv-tb-left">
        <button type="button" class="b-btn sm sd-tool-btn ${editMode ? 'active' : 'primary'}" data-dock-act="toggle-edit-mode">${editMode ? '退出编辑' : '编辑出装'}</button>
        <button type="button" class="b-btn sm sd-tool-btn sd-adv-btn active" data-dock-act="advanced" aria-pressed="true" title="切换高级模式">高级模式</button>
        <button type="button" class="adv-chip-btn" data-adv-act="reset-view">复位</button>
        <button type="button" class="adv-chip-btn" data-adv-act="prune-cache"${(!editMode || !hasCacheMods) ? ' disabled' : ''}>清理暂存物品</button>
        <button type="button" class="b-btn sm danger" data-adv-act="clear-items"${(!editMode || itemsEmpty) ? ' disabled' : ''}>清空物品</button>
        <button type="button" class="b-btn sm danger" data-dock-act="clear"${(!editMode || !ch.length) ? ' disabled' : ''}>清空加点</button>
      </div>
      <div class="adv-tb-group adv-tb-center">
        <span class="adv-slot-badge${curSlots >= MAX_SLOTS ? ' full' : ''}" title="当前分支装备槽位占用">${curSlots}/${MAX_SLOTS}</span>
        <button type="button" class="adv-chip-btn on" data-adv-act="cycle-scale" title="切换单价刻度步长">${esc(curScale.label)} · ${esc(formatSouls(curScale.step))}</button>
        <button type="button" class="adv-chip-btn on" data-adv-act="toggle-boon-mode" title="切换恩赐等级 / 技能点总数显示">${viewState.boonMode === 'level' ? '恩赐等级' : '技能点总数'}</button>
        <span class="adv-tb-sep"></span>
        <button type="button" class="adv-chip-btn${viewState.showPriceTicks ? ' on' : ''}" data-adv-act="filter-price">单价刻度</button>
        <button type="button" class="adv-chip-btn${viewState.showBoonTicks ? ' on' : ''}" data-adv-act="filter-boon">恩赐刻度</button>
        <button type="button" class="adv-chip-btn${viewState.showAxisSkills ? ' on' : ''}" data-adv-act="filter-skills">轴上技能</button>
        <span class="adv-tb-sep"></span>
        <div class="adv-scale-ctrl">
          <button type="button" class="adv-chip-btn adv-scale-btn" data-adv-act="reset-ui-scale" title="元素缩放 ${Math.round(viewState.uiScale * 100)}%">
            <svg class="adv-scale-ico" viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
              <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="1.8"/>
              <line x1="12.6" y1="12.6" x2="17" y2="17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
              <line x1="6.3" y1="8.5" x2="10.7" y2="8.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
              <line x1="8.5" y1="6.3" x2="8.5" y2="10.7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
            </svg>
            <span class="adv-scale-btn-pct">${Math.round(viewState.uiScale * 100)}%</span>
          </button>
          <div class="adv-scale-pop">
            <input type="range" class="adv-scale-slider" min="50" max="160" step="1" value="${Math.round(viewState.uiScale * 100)}" aria-label="画布元素缩放">
            <span class="adv-scale-pct">${Math.round(viewState.uiScale * 100)}%</span>
          </div>
        </div>
      </div>
      <div class="adv-tb-spacer" aria-hidden="true"></div>`;
  }

  function renderWorld(entry, sim, places, rows, layout) {
    const { world } = shellEls;
    const editMode = !!store.state.editMode;
    const uiScale = viewState.uiScale;
    const { axisY, skillTop, skillRowH, stickyW, originX, worldW, worldH, laneMeta, nodePosMap } = layout;

    world.innerHTML = '';
    world.style.width = `${worldW}px`;
    world.style.height = `${worldH}px`;
    world.style.setProperty('--adv-ui-scale', String(uiScale));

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
    if (viewState.showBoonTicks) {
      for (let L = 0; L < PROG_SOULS_NUM.length; L++) {
        const s = PROG_SOULS_NUM[L];
        const x = sx(s, originX);
        svgParts.push(`<line class="adv-tick-boon-line" x1="${x}" y1="${axisY - 4}" x2="${x}" y2="${axisY + 9}"/>`);
      }
    }

    // 主横轴
    svgParts.push(`<line class="adv-axis-line" x1="${originX}" y1="${axisY}" x2="${axisEndX}" y2="${axisY}"/>`);

    // 分支轨道线条（沿卡片中部横穿，避开双排魂魄数字；命中透明宽路径用于单击切换）
    for (const br of sim.branches) {
      const lm = laneMeta.get(br.id);
      const isAct = br.id === viewState.activeBranchId;
      let pathD;
      if (br.parentId == null) {
        pathD = `M ${originX} ${lm.railY} L ${lm.maxX} ${lm.railY}`;
      } else {
        const pm = laneMeta.get(br.parentId) || laneMeta.get(1);
        const parentRailY = pm ? pm.railY : (axisY - BASE_AXIS_TO_LANE0_GAP * uiScale - 60 * uiScale);
        const curveEndX = lm.forkX + 38 * uiScale;
        pathD = `M ${lm.forkX} ${parentRailY} C ${lm.forkX + 18 * uiScale} ${parentRailY}, ${lm.forkX + 16 * uiScale} ${lm.railY}, ${curveEndX} ${lm.railY} L ${lm.maxX} ${lm.railY}`;
      }
      svgParts.push(`<path class="adv-lane-line${isAct ? ' active' : ''}" data-branch-id="${br.id}" d="${pathD}"/>`);
      svgParts.push(`<path class="adv-lane-hit" data-branch-id="${br.id}" d="${pathD}"/>`);
    }

    // 物品卡片垂线（根分支连到魂魄轴，子分支在错层高于横轴时连到所在轨道横线）
    for (const pos of nodePosMap.values()) {
      const isAct = pos.sn.branchId === viewState.activeBranchId;
      if (pos.laneIdx === 0) {
        svgParts.push(`<line class="adv-stem-line${isAct ? ' active-branch' : ''}" x1="${pos.cx}" y1="${pos.bottomY}" x2="${pos.cx}" y2="${axisY}"/>`);
      } else if (pos.bottomY < pos.railY) {
        svgParts.push(`<line class="adv-stem-line${isAct ? ' active-branch' : ''}" x1="${pos.cx}" y1="${pos.bottomY}" x2="${pos.cx}" y2="${pos.railY}"/>`);
      }
    }

    // 合成升级连线 & 汰换虚弧线
    for (const link of sim.upgradeLinks) {
      const p1 = nodePosMap.get(link.fromNodeId);
      const p2 = nodePosMap.get(link.toNodeId);
      if (!p1 || !p2) continue;
      const y1 = p1.bottomY - 56 * uiScale;
      const y2 = p2.bottomY - 56 * uiScale;
      const midX = (p1.cx + p2.cx) * 0.5;
      const archLift = Math.max(46 * uiScale, Math.min(110 * uiScale, Math.abs(p2.cx - p1.cx) * 0.16));
      const ctrlY = Math.min(y1, y2) - archLift;
      svgParts.push(`<path class="adv-link-arc ${esc(link.cat)}" data-from-node="${link.fromNodeId}" data-to-node="${link.toNodeId}" d="M ${p1.cx} ${y1} Q ${midX} ${ctrlY} ${p2.cx} ${y2}"/>`);
    }
    for (const sl of sim.sellLinks) {
      const p1 = nodePosMap.get(sl.soldNodeId);
      const p2 = nodePosMap.get(sl.buyerNodeId);
      if (!p1 || !p2) continue;
      const y1 = p1.bottomY - 58 * uiScale;
      const y2 = p2.bottomY - 58 * uiScale;
      const midX = (p1.cx + p2.cx) * 0.5;
      const archLift = Math.max(54 * uiScale, Math.min(126 * uiScale, Math.abs(p2.cx - p1.cx) * 0.16));
      const ctrlY = Math.min(y1, y2) - archLift;
      svgParts.push(`<path class="adv-link-arc sell" data-from-node="${sl.soldNodeId}" data-to-node="${sl.buyerNodeId}" d="M ${p1.cx} ${y1} Q ${midX} ${ctrlY} ${p2.cx} ${y2}"/>`);
    }

    // 技能节点向下垂线（从魂魄轴引到对应技能轨行）
    const aidToRow = new Map();
    rows.forEach((s, rIdx) => aidToRow.set(Number(s.abilityId), rIdx));
    for (const pl of places) {
      const rIdx = aidToRow.get(Number(pl.aid));
      if (rIdx == null) continue;
      const s = PROG_SOULS_NUM[pl.level];
      if (!s) continue;
      const x = sx(s, originX);
      const yCell = skillTop + rIdx * skillRowH + skillRowH * 0.5;
      svgParts.push(`<line class="adv-stem-line skill-stem${pl.tier === '解锁' ? '' : ' up'}" x1="${x}" y1="${axisY}" x2="${x}" y2="${yCell}"/>`);
    }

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
        priceLabels.push({ x: sx(s, originX), hw: (text.length * 5.2 + 10) * uiScale, text, isPrice: true });
      }
    }
    if (viewState.showBoonTicks) {
      for (let L = 0; L < PROG_SOULS_NUM.length; L++) {
        const s = PROG_SOULS_NUM[L];
        const x = sx(s, originX);
        if (!priceTickMap.has(s)) {
          const t = PROG_SOULS[L];
          boonSoulLabels.push({ x, hw: (t.length * 4.9 + 9) * uiScale, text: t, isPrice: false });
        }
        // 下方恩赐或技能点标（双行贪心防重叠）
        let belowText = String(L);
        let isTag = false;
        if (viewState.boonMode === 'points') {
          belowText = String(PROG_POINTS[L]);
          if (L === 0) { belowText = '解锁1'; isTag = true; }
          else if (L === 2) { belowText = '解锁2'; isTag = true; }
          else if (L === 4) { belowText = '解锁3'; isTag = true; }
          else if (L === ULT_SLOT) { belowText = '大招'; isTag = true; }
        }
        const hw = (isTag ? 24 : (belowText.length * 5.2 + 8)) * uiScale;
        let chosenRow = -1;
        for (let r = 0; r < 2; r++) {
          const last = belowPlaced[r].length ? belowPlaced[r][belowPlaced[r].length - 1] : null;
          if (!last || (x - hw) - (last.x + last.hw) >= 4 * uiScale) {
            chosenRow = r;
            break;
          }
        }
        if (chosenRow >= 0) {
          belowPlaced[chosenRow].push({ x, hw });
          const topPx = axisY + (21 + chosenRow * 19) * uiScale;
          axisLayerParts.push(`<span class="adv-tick-boon${isTag ? ' is-tag' : ''}" style="left:${x}px;top:${topPx}px">${esc(belowText)}</span>`);
        }
      }
    }

    // 上方魂魄值标注：优先放置单价主刻度，再把恩赐魂魄刻度填入空隙，低缩放时自动抽稀不叠字
    const upperPlaced = [[], []];
    const canFitUpper = (rowArr, x, hw) => {
      for (let i = 0; i < rowArr.length; i++) {
        const it = rowArr[i];
        if (Math.abs(x - it.x) < (hw + it.hw + 5 * uiScale)) return false;
      }
      return true;
    };
    const renderUpperLabel = (lp, r) => {
      upperPlaced[r].push({ x: lp.x, hw: lp.hw });
      const bottomEdgeY = axisY - (22 + r * 20) * uiScale;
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

    // 0 起点快速分叉按钮（编辑模式下露出）
    if (editMode) {
      axisLayerParts.push(`<button type="button" class="adv-origin-fork-btn" style="left:${originX}px;top:${axisY}px" data-adv-fork-branch="1" data-adv-fork-node="" title="从 0 魂魄新建并行分支">⑂</button>`);
    }

    // 轴上技能图标（含原版底框、边框及解锁/升级标记，低比例尺下轻微上下错层防叠）
    if (viewState.showAxisSkills) {
      const sortedPlaces = places.slice().sort((a, b) => a.level - b.level);
      let prevSkillX = -Infinity;
      let skillShiftDir = 0;
      const skillGapThreshold = 38 * uiScale;
      for (const pl of sortedPlaces) {
        const s = PROG_SOULS_NUM[pl.level];
        if (!s) continue;
        const x = sx(s, originX);
        if (x - prevSkillX < skillGapThreshold) {
          skillShiftDir = skillShiftDir === 0 ? -1 : (skillShiftDir < 0 ? 1 : 0);
        } else {
          skillShiftDir = 0;
        }
        prevSkillX = x;
        const topPx = axisY + skillShiftDir * 11 * uiScale;
        const aid = Number(pl.aid);
        const detail = skillDetailsMap && skillDetailsMap[String(aid)];
        const icoPath = store.getSkillIcon(aid) || (detail && detail.icon);
        const isPassive = !!(detail && detail.isPassive);
        const tierNum = pl.tier === '解锁' ? 0 : pl.tier === 'T1' ? 1 : pl.tier === 'T2' ? 2 : 3;
        const frameFile = isPassive
          ? `assets/ability-ui/frames/ability_frame_passive_${tierNum}.svg`
          : `assets/ability-ui/frames/ability_frame_${tierNum}.svg`;
        const tagText = pl.tier === '解锁' ? '解' : pl.tier;
        axisLayerParts.push(`
          <div class="adv-axis-skill ${pl.tier === '解锁' ? 'unlock' : 'up'}" style="left:${x}px;top:${topPx}px" data-skill-node-aid="${aid}" data-skill-node-level="${pl.level}">
            <span class="adv-axis-skill-bg" style="-webkit-mask-image:url('${frameFile}');mask-image:url('${frameFile}')"></span>
            <span class="adv-axis-skill-border"></span>
            ${icoPath ? `<span class="adv-axis-skill-ico" style="-webkit-mask-image:url('${esc(icoPath)}');mask-image:url('${esc(icoPath)}')"></span>` : ''}
            <span class="adv-axis-skill-tag">${esc(tagText)}</span>
          </div>`);
      }
    }

    // 分支名称胶囊（主轴居于原点左端紧贴横穿线，子分支居中分叉弯道后；单击命名）
    for (const br of sim.branches) {
      const lm = laneMeta.get(br.id);
      const isAct = br.id === viewState.activeBranchId;
      const isRoot = br.parentId == null;
      const chipX = isRoot ? originX - 10 * uiScale : lm.forkX + 42 * uiScale;
      const chipY = isRoot ? lm.railY : lm.laneY + 14 * uiScale;
      const isEditing = viewState.editingBranchId === br.id;
      const hasName = !!(br.name && br.name.trim());
      if (isEditing) {
        axisLayerParts.push(`
          <div class="adv-branch-chip${isRoot ? ' is-root' : ''}${isAct ? ' active' : ''}" data-branch-id="${br.id}" style="left:${chipX}px;top:${chipY}px">
            <input class="adv-branch-input" data-branch-input="${br.id}" value="${esc(br.name || '')}" maxlength="32" placeholder="分支名称">
          </div>`);
      } else {
        axisLayerParts.push(`
          <div class="adv-branch-chip${isRoot ? ' is-root' : ''}${isAct ? ' active' : ''}${hasName ? '' : ' unnamed'}" data-branch-id="${br.id}" style="left:${chipX}px;top:${chipY}px">
            <span class="adv-branch-chip-name" ${editMode ? `data-adv-rename-branch="${br.id}"` : ''} title="点击切换或命名分支">${esc(hasName ? br.name : (br.id === 1 ? '主轴' : '分支'))}</span>
            ${editMode ? `<button type="button" class="adv-branch-mini-btn" data-adv-rename-branch="${br.id}" title="重命名分支">✎</button>` : ''}
            ${editMode && br.id !== 1 ? `<button type="button" class="adv-branch-mini-btn del" data-adv-del-branch="${br.id}" title="删除分支">✕</button>` : ''}
          </div>`);
      }
    }

    axisLayerParts.push('</div>');

    world.insertAdjacentHTML('beforeend', svgParts.join('') + axisLayerParts.join(''));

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

    // 4. 上半物品节点层（真实卡片 + 4.8k 五角星 + 差价 + 汰换图标 + 轴上点选汰换状态）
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

    for (const pos of nodePosMap.values()) {
      const { sn, cx, bottomY } = pos;
      const isSellBuyer = !!(pickingBuyerSim && pickingBuyerSim.nodeId === sn.nodeId);
      const isSellCandidate = !!(pickingBuyerSim && eligibleSellIds.has(sn.nodeId));
      const isSellCurrent = !!(pickingBuyerSim && pickingBuyerSim.soldNode && pickingBuyerSim.soldNode.nodeId === sn.nodeId);
      const isSellIneligible = !!(pickingBuyerSim && !isSellBuyer && !isSellCandidate);

      const nodeWrap = document.createElement('div');
      nodeWrap.className = 'adv-node'
        + (editMode ? ' is-draggable' : '')
        + (isSellBuyer ? ' is-sell-buyer' : '')
        + (isSellCandidate ? ' is-sell-candidate' : '')
        + (isSellCurrent ? ' is-sell-current' : '')
        + (isSellIneligible ? ' is-sell-ineligible' : '');
      nodeWrap.dataset.nodeId = String(sn.nodeId);
      nodeWrap.dataset.branchId = String(sn.branchId);
      nodeWrap.style.left = `${cx}px`;
      nodeWrap.style.top = `${bottomY}px`;

      if (sn.starEvents && sn.starEvents.length) {
        const starRow = document.createElement('div');
        starRow.className = 'adv-star-row';
        starRow.innerHTML = sn.starEvents.map((ev) => makeStarSvg(ev.cat, ev.kind)).join('');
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
        }
      }

      if (sn.discount > 0) {
        const foot = document.createElement('div');
        foot.className = 'adv-node-foot';
        const diff = document.createElement('span');
        diff.className = 'adv-diff-tag';
        diff.textContent = `+${formatSouls(sn.netUpgradeCost)}`;
        diff.title = `升级净差价 +${formatSouls(sn.netUpgradeCost)}`;
        foot.appendChild(diff);
        nodeWrap.appendChild(foot);
      }

      itemsLayer.appendChild(nodeWrap);
    }
    world.appendChild(itemsLayer);

    // 5. 下半区：左边缘浮动技能按钮 + 魂魄轴精准对齐的技能节点（严格限制在技能区高度内，与斑马纹无缝对齐）
    const stickyTop = skillTop;
    const sticky = document.createElement('div');
    sticky.className = 'adv-skills-sticky';
    sticky.style.top = `${stickyTop}px`;
    sticky.style.width = `${stickyW}px`;
    sticky.style.height = `${rows.length * skillRowH}px`;

    const cellsLayer = document.createElement('div');
    cellsLayer.className = 'adv-skill-cells-layer';

    const COST = { T1: 1, T2: 2, T3: 5 };
    rows.forEach((s, rowIdx) => {
      const aid = Number(s.abilityId);
      const detail = skillDetailsMap && skillDetailsMap[String(aid)];
      const icoPath = store.getSkillIcon(aid) || (detail && detail.icon);
      const alloc = store.getSkillAllocatedState(entry, aid);
      const frameTier = Math.min(3, alloc.upgradedTiers.size);
      const isPassive = !!(detail && detail.isPassive);
      const frameFile = isPassive
        ? `assets/ability-ui/frames/ability_frame_passive_${frameTier}.svg`
        : `assets/ability-ui/frames/ability_frame_${frameTier}.svg`;
      const rowY = skillTop + rowIdx * skillRowH + skillRowH * 0.5;
      const subAb = detail && detail.subAbility;
      const pipsHtml = [
        `<span class="sk-pip-dot unlock${alloc.unlocked ? ' on' : ''}"></span>`,
        `<span class="sk-pip-dot tier${alloc.upgradedTiers.has(1) ? ' on' : ''}"></span>`,
        `<span class="sk-pip-dot tier${alloc.upgradedTiers.has(2) ? ' on' : ''}"></span>`,
        `<span class="sk-pip-dot tier${alloc.upgradedTiers.has(3) ? ' on' : ''}"></span>`,
      ].join('');

      const btnRow = document.createElement('div');
      btnRow.className = `adv-skill-btn-row ${rowIdx % 2 === 0 ? 'even' : 'odd'}`;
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

      for (const pl of places) {
        if (Number(pl.aid) !== aid) continue;
        const soulNum = PROG_SOULS_NUM[pl.level];
        if (!soulNum) continue;
        const x = sx(soulNum, originX);
        const cell = document.createElement('div');
        cell.className = `adv-skill-cell ${pl.tier === '解锁' ? 'unlock' : 'up'}`;
        cell.style.left = `${x}px`;
        cell.style.top = `${rowY}px`;
        cell.dataset.skillNodeAid = String(aid);
        cell.dataset.skillNodeLevel = String(pl.level);
        cell.innerHTML = pl.tier === '解锁'
          ? '<i class="pt-ico"></i>'
          : `<i class="pt-ico"></i><b>${COST[pl.tier] || ''}</b>`;
        cellsLayer.appendChild(cell);
      }
    });

    world.appendChild(cellsLayer);
    world.appendChild(sticky);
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
      lastRenderCtx = null;
      return;
    }

    if (!store.state.editMode && viewState.pickingSellForNodeId != null) {
      setPickingSellNode(null);
    }

    const plan = ensureActivePlanForEntry(entry);
    const sim = simulatePlan(plan, itemById);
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

    if (viewState.cameraEntryKey !== entry.key) {
      viewState.cameraEntryKey = entry.key;
      resetCamera(layout.axisY, layout.originX);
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
      applyWorldTransform();
    }

    lastRenderCtx = { sim, places, rows, layout };
  }

  function clearAdvancedPanelStyle(panelEl) {
    setPickingSellNode(null);
    if (!panelEl) return;
    panelEl.style.height = '';
    panelEl.style.maxHeight = '';
    shellEls = null;
    lastRenderCtx = null;
  }

  // 出装页 / 商店页右键卡片：若已加入当前分支路线则仅从轴上移除，否则加入当前激活分支（含自动补前置 & cache 类别维护）
  function handleSourceItemContextMenu(entry, item, ev) {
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
    const sellPrioMap = buildSellPriorityMap(entry.build);

    // 若当前激活分支路径（含继承自父分支的部分）已有该物品，右键从路线移除，不动出装与 cache 类别
    const existing = findItemOnBranchPath(plan, viewState.activeBranchId, item.id);
    if (existing) {
      const remRes = planRemoveNode(plan, existing.branchId, existing.nodeId, itemById, sellPrioMap);
      if (!remRes.ok) {
        if (remRes.blocked) showToast(remRes.message, 'err', 3600);
        return true;
      }
      setPickingSellNode(null);
      if (!plan.branches.some((b) => b.id === viewState.activeBranchId)) {
        viewState.activeBranchId = 1;
      }
      audio?.playQuickbuyRemove();
      commitPlanChange(entry, { rerenderCanvas: true });
      showToast(`已从路线移出「${item.name}」`, 'info');
      return true;
    }

    const res = planAddItem(plan, viewState.activeBranchId, item.id, itemById, sellPrioMap);
    if (!res.ok) {
      showToast(res.message || '无法加入路线', 'info');
      return true;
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
    if (cacheAids.length > 0 && res.addedAids.length > 1) {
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

  function getActiveBranchItemIds(entry) {
    if (!entry || !entry.parsed || !entry.build) return new Set();
    const plan = (curEntryKey === entry.key) ? curPlan : readPlanFromBuild(entry.build);
    const bid = plan.branches.some((b) => b.id === viewState.activeBranchId) ? viewState.activeBranchId : 1;
    return collectActiveBranchItemIds(plan, bid);
  }

  return {
    render,
    syncPlanFromEntry,
    clearAdvancedPanelStyle,
    handleSourceItemContextMenu,
    removeAidFromBuildSync,
    getActiveBranchItemIds,
  };
}
