import { createItemCard } from './item-card.js';
import { createTooltipController } from './item-tooltip.js';
import { createAbilityTooltipController } from './ability-tooltip.js';
import { createShopFilters } from './shop-filters.js';
import { createBuildsController } from './builds-view.js';
import { createShopAudio } from './shop-audio.js';

const TIERS = [
  { tier: 1, cost: 800 },
  { tier: 2, cost: 1600 },
  { tier: 3, cost: 3200 },
  { tier: 4, cost: 6400 },
];
const CAT_ORDER = ['Weapon', 'Spirit', 'Vitality'];
const TAB_TO_CAT = { weapon: 'Weapon', spirit: 'Spirit', vitality: 'Vitality' };
const VALID_TABS = new Set(['builds', 'all', 'weapon', 'spirit', 'vitality']);
const VALID_UI_THEMES = new Set(['warm', 'graphite', 'classic']);

try {
  const cachedTheme = localStorage.getItem('dbe.ui.theme');
  document.documentElement.dataset.uiTheme = VALID_UI_THEMES.has(cachedTheme) ? cachedTheme : 'warm';
} catch {
  document.documentElement.dataset.uiTheme = 'warm';
}

const $ = (id) => document.getElementById(id);

const viewportEl = $('shopViewport');
const stageEl = $('shopStage');
const mainPanelEl = $('mainPanel');
const canvasEl = $('shopCanvas');
const navEl = $('shopNavigation');
const viewBuildsEl = $('viewBuilds');
const viewAllEl = $('viewAll');
const viewCatEl = $('viewCategory');
const allTiersEl = $('allTiersContainer');
const navTooltipEl = $('navTooltip');

const tooltip = createTooltipController($('itemTooltipRoot'), {
  getHeroBuildupRate: () => {
    if (!buildsApi) return null;
    const heroId = buildsApi.getCurrentHeroId();
    if (heroId == null) return null;
    const rate = shopData && shopData.heroBuildupRates ? shopData.heroBuildupRates[String(heroId)] : null;
    return {
      heroId,
      rate: (Number.isFinite(rate) && rate > 0) ? rate : null,
      heroIcon: buildsApi.getHeroIconById(heroId),
    };
  },
});
const abilityTooltip = createAbilityTooltipController($('abilityTooltipRoot'), {
  getHeroIcon: (heroId) => (buildsApi ? buildsApi.getHeroIconById(heroId) : null),
});
const audio = createShopAudio();

let shopData = null;
let skillDetailsMap = {};
let itemById = new Map();
let filtersApi = null;
let buildsApi = null;
let activeTab = 'builds';
let currentStageScale = 1;

function fitStageToViewport() {
  const vw = viewportEl.clientWidth;
  const vh = viewportEl.clientHeight;
  if (vw <= 0 || vh <= 0) return;
  currentStageScale = Math.min(vw / 1200, vh / 960);
  stageEl.style.transform = `scale(${currentStageScale.toFixed(4)})`;
}

function activeHighlightScope() {
  if (activeTab === 'builds') return null;
  if (activeTab === 'all') return viewAllEl;
  return viewCatEl;
}

function applyRelationHighlight(hoveredItem) {
  if (activeTab === 'builds') {
    clearRelationHighlight();
    return;
  }
  const scope = activeHighlightScope();
  if (!scope) return;
  const compIds = new Set((hoveredItem.components || []).map((c) => String(c.id)));
  const upIds = new Set((hoveredItem.upgradesInto || []).map((u) => String(u.id)));
  const selfId = String(hoveredItem.id);
  const selfCat = hoveredItem.category;
  const selfTier = String(hoveredItem.tier);

  canvasEl.classList.add('hovering-item');
  for (const el of scope.querySelectorAll('.mod-card-outer')) {
    const id = el.dataset.id;
    const isSelf = id === selfId;
    const isComp = compIds.has(id);
    const isUp = upIds.has(id);
    el.classList.toggle('rel-self', isSelf);
    el.classList.toggle('rel-component', isComp);
    el.classList.toggle('rel-upgrade', isUp);
    const isDim = !isSelf && !isComp && !isUp
      && el.dataset.cat === selfCat
      && el.dataset.tier !== selfTier;
    el.classList.toggle('hover-dimmed', isDim);
  }
}

function clearRelationHighlight() {
  canvasEl.classList.remove('hovering-item');
  for (const el of canvasEl.querySelectorAll('.mod-card-outer')) {
    el.classList.remove('rel-self', 'rel-component', 'rel-upgrade', 'hover-dimmed');
  }
}

function wireCardInteractions(cardEl, item) {
  cardEl.addEventListener('mouseenter', () => {
    tooltip.show(item, cardEl);
    applyRelationHighlight(item);
    audio.playCardHover(item.category, audio.panFromElement(cardEl, canvasEl));
  });
  cardEl.addEventListener('mouseleave', () => {
    tooltip.hide();
    clearRelationHighlight();
  });
  cardEl.addEventListener('mousedown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey || ev.shiftKey) && buildsApi && buildsApi.isAdvReplaceSelectActive && buildsApi.isAdvReplaceSelectActive()) {
      ev.preventDefault();
    }
  });
  cardEl.addEventListener('click', (ev) => {
    if (buildsApi && buildsApi.handleSourceItemClick && buildsApi.handleSourceItemClick(item, ev)) {
      ev.preventDefault();
      ev.stopPropagation();
      return;
    }
    if (buildsApi && buildsApi.isPickingMode()) {
      ev.preventDefault();
      buildsApi.handleShopCardClick(item);
    }
  });
  cardEl.addEventListener('contextmenu', (ev) => {
    if (buildsApi && buildsApi.handleSourceItemContextMenu && buildsApi.handleSourceItemContextMenu(item, ev)) {
      ev.preventDefault();
    }
  });
}

function renderAllItemsGrid() {
  allTiersEl.innerHTML = '';
  let idx = 0;

  for (const t of TIERS) {
    const row = document.createElement('div');
    row.className = 'tier-row';
    row.dataset.tier = String(t.tier);

    const costEl = document.createElement('div');
    costEl.className = 'tier-cost-label';
    costEl.textContent = String(t.cost);
    row.appendChild(costEl);

    const listsEl = document.createElement('div');
    listsEl.className = 'tier-mod-lists';
    for (const cat of CAT_ORDER) {
      const col = document.createElement('div');
      col.className = `tier-mod-col ${cat}`;
      const list = shopData.items.filter((it) => it.category === cat && it.tier === t.tier);
      for (const it of list) {
        const card = createItemCard(it, idx++, { showTier: false });
        wireCardInteractions(card, it);
        col.appendChild(card);
      }
      listsEl.appendChild(col);
    }
    row.appendChild(listsEl);

    allTiersEl.appendChild(row);
  }
}

function renderSingleCategoryView(cat) {
  viewCatEl.innerHTML = '';
  viewCatEl.dataset.cat = cat;
  let idx = 0;

  for (const t of TIERS) {
    const quad = document.createElement('div');
    quad.className = 'quad-tier';
    quad.dataset.tier = String(t.tier);

    const hdr = document.createElement('div');
    hdr.className = 'quad-tier-hdr';
    hdr.innerHTML = `<span class="quad-tier-cost">${t.cost}</span>`;
    quad.appendChild(hdr);

    const cardsWrap = document.createElement('div');
    cardsWrap.className = 'quad-cards';
    const list = shopData.items.filter((it) => it.category === cat && it.tier === t.tier);
    for (const it of list) {
      const card = createItemCard(it, idx++, { showTier: false });
      wireCardInteractions(card, it);
      cardsWrap.appendChild(card);
    }
    quad.appendChild(cardsWrap);
    viewCatEl.appendChild(quad);
  }
}

function applyFilterDimming() {
  if (!filtersApi || !shopData) return;
  for (const el of allTiersEl.querySelectorAll('.mod-card-outer')) {
    const item = itemById.get(el.dataset.id);
    const ok = item ? filtersApi.itemMatches(item) : true;
    el.classList.toggle('filter-dimmed', !ok);
  }
}

function switchTab(tab) {
  if (tab === 'popular' || !VALID_TABS.has(tab)) return;
  activeTab = tab;
  tooltip.hide();
  clearRelationHighlight();

  canvasEl.dataset.mode = tab;

  for (const btn of navEl.querySelectorAll('.nav-btn')) {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  }

  viewBuildsEl.hidden = tab !== 'builds';
  viewAllEl.hidden = tab !== 'all';
  viewCatEl.hidden = tab === 'builds' || tab === 'all';

  if (tab === 'builds') {
    if (buildsApi) {
      buildsApi.applyPanelsState();
      buildsApi.renderAll();
    }
  } else if (tab === 'all') {
    applyFilterDimming();
    if (buildsApi) {
      buildsApi.applyPanelsState();
      buildsApi.syncShopPickHighlights();
    }
  } else {
    renderSingleCategoryView(TAB_TO_CAT[tab]);
    if (buildsApi) {
      buildsApi.applyPanelsState();
      buildsApi.syncShopPickHighlights();
    }
  }

  requestAnimationFrame(fitStageToViewport);
}

function showNavTooltip(btn) {
  const text = btn && btn.dataset.tooltip;
  if (!text) return;
  navTooltipEl.textContent = text;
  navTooltipEl.hidden = false;
  const r = btn.getBoundingClientRect();
  const ttW = navTooltipEl.offsetWidth || 80;
  const ttH = navTooltipEl.offsetHeight || 30;
  let left = r.left - ttW - 10;
  if (left < 8) left = r.right + 10;
  let top = r.top + (r.height - ttH) / 2;
  top = Math.max(8, Math.min(window.innerHeight - ttH - 8, top));
  navTooltipEl.style.left = `${Math.round(left)}px`;
  navTooltipEl.style.top = `${Math.round(top)}px`;
}

function hideNavTooltip() {
  navTooltipEl.hidden = true;
}

function initAudioControls() {
  const ctrl = $('audioCtrl');
  const muteBtn = $('audioMuteBtn');
  const slider = $('audioVolumeSlider');
  const pctEl = $('audioVolumePct');
  if (!ctrl || !muteBtn || !slider || !pctEl) return;

  const syncUi = ({ volume, muted }) => {
    const pct = Math.round(volume * 100);
    ctrl.classList.toggle('is-muted', muted);
    ctrl.classList.toggle('is-low', !muted && pct <= 45);
    muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    muteBtn.title = muted ? '已静音' : `音量 ${pct}%`;
    slider.value = String(pct);
    pctEl.textContent = `${pct}%`;
  };

  syncUi({ volume: audio.getVolume(), muted: audio.isMuted() });
  audio.onChange(syncUi);

  muteBtn.addEventListener('click', () => audio.toggleMute());
  slider.addEventListener('input', () => audio.setVolume(Number(slider.value) / 100));

  const endDrag = () => ctrl.classList.remove('is-dragging');
  slider.addEventListener('pointerdown', () => ctrl.classList.add('is-dragging'));
  slider.addEventListener('mousedown', () => ctrl.classList.add('is-dragging'));
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('mouseup', endDrag);
  window.addEventListener('blur', endDrag);

  // 双击音量数字：切换为输入框直接填写 0~100 音量百分比
  pctEl.addEventListener('dblclick', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (ctrl.classList.contains('is-editing')) return;
    ctrl.classList.add('is-editing');
    pctEl.hidden = true;

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.inputMode = 'numeric';
    inp.className = 'audio-pct-input';
    inp.maxLength = 4;
    inp.setAttribute('aria-label', '输入音量百分比');
    inp.value = String(Math.round(audio.getVolume() * 100));
    pctEl.insertAdjacentElement('afterend', inp);

    let done = false;
    const finish = (commit) => {
      if (done) return;
      done = true;
      if (commit) {
        const raw = inp.value.replace(/%/g, '').trim();
        const num = Number(raw);
        if (raw !== '' && Number.isFinite(num)) {
          const val = Math.max(0, Math.min(100, Math.round(num)));
          audio.setVolume(val / 100);
        }
      }
      inp.remove();
      pctEl.hidden = false;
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
  });
}

async function boot() {
  initAudioControls();
  fitStageToViewport();
  window.addEventListener('resize', fitStageToViewport);
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(fitStageToViewport).observe(viewportEl);
  }

  if (mainPanelEl) {
    mainPanelEl.addEventListener('mouseenter', () => mainPanelEl.classList.add('shop-hovered'));
    mainPanelEl.addEventListener('mouseleave', () => mainPanelEl.classList.remove('shop-hovered'));
  }

  for (const btn of navEl.querySelectorAll('.nav-btn')) {
    btn.addEventListener('mouseenter', () => showNavTooltip(btn));
    btn.addEventListener('mouseleave', hideNavTooltip);
  }

  navEl.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.nav-btn');
    if (!btn || btn.classList.contains('disabled')) return;
    const nextTab = btn.dataset.tab;
    if (nextTab !== activeTab && VALID_TABS.has(nextTab)) {
      audio.playTabClick(nextTab);
    }
    hideNavTooltip();
    switchTab(nextTab);
  });

  try {
    const [shopRes, skillRes] = await Promise.all([
      fetch('/api/shop-data', { cache: 'no-store' }),
      fetch('/api/skill-details', { cache: 'no-store' }).catch(() => null),
    ]);
    if (!shopRes.ok) throw new Error('HTTP ' + shopRes.status);
    shopData = await shopRes.json();
    if (skillRes && skillRes.ok) {
      const skJson = await skillRes.json();
      skillDetailsMap = (skJson && skJson.skills) || {};
    }
    itemById = new Map(shopData.items.map((it) => [String(it.id), it]));

    renderAllItemsGrid();
    filtersApi = createShopFilters({
      filtersRoot: $('filtersRoot'),
      activeBar: $('activeFiltersBar'),
      breadcrumbsList: $('breadcrumbsList'),
      andOrSwitch: $('andOrSwitch'),
      clearBtn: $('clearFiltersBtn'),
      filterGroups: shopData.filterGroups,
      filterMeta: shopData.filterMeta,
      items: shopData.items,
      onChange: applyFilterDimming,
      audio,
    });

    buildsApi = createBuildsController({
      els: {
        shopCanvas: canvasEl,
        viewBuilds: viewBuildsEl,
        pickFileBtn: $('pickFileBtn'),
        reloadBtn: $('reloadBuildsBtn'),
        saveBtn: $('saveBuildsBtn'),
        backupDirBtn: $('backupDirBtn'),
        themeCtrl: $('themeCtrl'),
        themeBtn: $('themeBtn'),
        themePop: $('themePop'),
        updateCtrl: $('updateCtrl'),
        updateBtn: $('updateBtn'),
        updateVerLabel: $('updateVerLabel'),
        updateDot: $('updateDot'),
        updatePop: $('updatePop'),
        sideUpdateDot: $('sideUpdateDot'),
        helpBtn: $('helpBtn'),
        buildStatus: $('buildStatus'),
        sideWrap: $('buildSidebarWrap'),
        sideToggle: $('sideToggle'),
        heroSearch: $('heroBuildSearch'),
        newBuildBtn: $('newBuildBtn'),
        onlyOfficialChk: $('onlyOfficialChk'),
        onlyWithBuildsChk: $('onlyWithBuildsChk'),
        sortHeroBtn: $('sortHeroBtn'),
        sortBuildBtn: $('sortBuildBtn'),
        heroList: $('heroBuildList'),
        inspectorWrap: $('buildInspectorWrap'),
        inspectorToggle: $('inspectorToggle'),
        inspectorBody: $('buildInspectorBody'),
        pickBanner: $('pickModeBanner'),
        pickBannerText: $('pickModeText'),
        skillDock: $('skillDock'),
        skillDockTab: $('skillDockTab'),
        skillDockArrow: $('skillDockArrow'),
        skillDockPanel: $('skillDockPanel'),
        skillDockScrollSpacer: $('skillDockScrollSpacer'),
        ctxMenu: $('ctxMenu'),
        toastRoot: $('toastRoot'),
        modalBackdrop: $('modalBackdrop'),
        modalTitle: $('modalTitle'),
        modalBody: $('modalBody'),
        modalOk: $('modalOk'),
        modalCancel: $('modalCancel'),
        modalClose: $('modalClose'),
        tagPickerModal: $('tagPickerModal'),
      },
      itemById,
      shopMeta: {
        costBonuses: shopData.costBonuses || null,
        heroStatGrowth: shopData.heroStatGrowth || null,
      },
      skillDetailsMap,
      tooltip,
      abilityTooltip,
      audio,
      applyRelationHighlight,
      clearRelationHighlight,
      switchTab,
      getActiveTab: () => activeTab,
      getStageScale: () => currentStageScale,
    });

    const urlTab = new URLSearchParams(window.location.search).get('tab');
    const initialTab = VALID_TABS.has(urlTab) ? urlTab : 'builds';
    switchTab(initialTab);
    await buildsApi.init();
  } catch (err) {
    const st = $('buildStatus');
    if (st) {
      st.textContent = '加载失败: ' + err.message;
      st.className = 'util-status err';
    }
  }
}

boot();
