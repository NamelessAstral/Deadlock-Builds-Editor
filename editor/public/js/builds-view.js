import { createItemCard } from './item-card.js';
import { createAdvancedController } from './advanced-view.js';
import {
  describeUpdatePlan,
  formatBytes,
  formatSpeed,
  normalizeVersion,
  shouldHighlightUpdate,
} from './updater-utils.js';
import {
  ABE_ANY_RE,
  createEmptyPlan,
  isCacheCategory,
  migrateModsToCache,
  getSkillStateAtLevel,
  stripAbeMarkersFromDesc,
  writePlanToBuild,
} from './advanced-model.js';
import {
  createBuildStore,
  groupSkillPlacements,
  reorderSkillUnlock,
  reorderSkillUpgrade,
  swapSkillRows,
  transferSkillNodeToRow,
  SKILL_TIER_ORDER,
  PROG_SOULS,
  PROG_POINTS,
  UNLOCK_SLOTS,
  ULT_SLOT,
  MAX_LEVEL,
  HERO_SORT_LABELS,
  BUILD_SORT_LABELS,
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

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtNum(v) {
  if (typeof v !== 'number' || !isFinite(v)) return '?';
  return String(Math.round(v * 100) / 100);
}

function fmtUpdated(ts) {
  if (!ts) return '未知';
  const d = new Date(ts * 1000);
  const wk = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
  const hh = d.getHours();
  const ap = hh < 12 ? '上午' : '下午';
  let h12 = hh % 12;
  if (h12 === 0) h12 = 12;
  const mm = ('0' + d.getMinutes()).slice(-2);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${wk} ${ap}${h12}:${mm}`;
}

export function createBuildsController({
  els,
  itemById,
  shopMeta = null,
  skillDetailsMap,
  tooltip,
  abilityTooltip,
  audio,
  applyRelationHighlight,
  clearRelationHighlight,
  switchTab,
  getActiveTab,
  getStageScale,
  onSyncShopHighlights,
}) {
  const store = createBuildStore();
  const S = store.state;

  let favDropdownOpen = false;
  let dragModPayload = null;
  let dragModEl = null;
  let dragModOrigin = null;
  let dragModPreview = null;
  let dragModDropped = false;
  let dragCatIndex = -1;
  let basicSkillDrag = null;
  let basicSkillRowDrag = null;
  let justFinishedBasicSkillDrag = false;
  let toastTimer = null;
  let hoveredSkillState = null; // null | { kind: 'btn'|'cell', baseAid: number, displayAid: number, level?: number }
  let lastBasicSkillPlaces = [];
  let advancedModeOn = false;
  let advUiSaveTimer = 0;
  let audioUiSaveTimer = 0;
  let lastRenderedBuildsKey = null;
  let savedBuildsScrollTop = 0;
  let lastRenderedInspKey = null;
  const hasDesktopUpdater = !!(window.chrome && window.chrome.webview);
  const updateState = {
    status: 'idle', // idle | checking | up-to-date | available | downloading | verifying | extracting | ready | error
    currentVersion: '',
    latestVersion: '',
    releaseUrl: 'https://github.com/NamelessAstral/Deadlock-Builds-Editor/releases/latest',
    releaseNotes: '',
    publishedAt: '',
    planMode: '',
    canSelfUpdate: false,
    isPortable: hasDesktopUpdater,
    downloadBytes: 0,
    downloadedBytes: 0,
    percent: 0,
    speedBps: 0,
    error: '',
    checkedAt: '',
  };
  let updateAutoChecked = false;
  let updateNotifiedVer = '';
  let updatePopOpen = false;
  let updateNotesExpanded = false;

  function schedulePersistAdvancedUi(advCfg, { immediate = false } = {}) {
    if (!advCfg) return;
    S.advancedUi = { ...advCfg, enabled: !!advancedModeOn };
    if (advUiSaveTimer) {
      clearTimeout(advUiSaveTimer);
      advUiSaveTimer = 0;
    }
    if (immediate) {
      store.persistUi();
    } else {
      advUiSaveTimer = setTimeout(() => {
        advUiSaveTimer = 0;
        store.persistUi();
      }, 250);
    }
  }

  function schedulePersistAudioUi({ immediate = false } = {}) {
    if (audioUiSaveTimer) {
      clearTimeout(audioUiSaveTimer);
      audioUiSaveTimer = 0;
    }
    if (immediate) {
      store.persistUi();
    } else {
      audioUiSaveTimer = setTimeout(() => {
        audioUiSaveTimer = 0;
        store.persistUi();
      }, 200);
    }
  }

  function flushPendingUiPersist({ beacon = false } = {}) {
    if (!advUiSaveTimer && !audioUiSaveTimer) return;
    if (advUiSaveTimer) {
      clearTimeout(advUiSaveTimer);
      advUiSaveTimer = 0;
    }
    if (audioUiSaveTimer) {
      clearTimeout(audioUiSaveTimer);
      audioUiSaveTimer = 0;
    }
    store.persistUi({ beacon });
  }

  const advancedCtrl = createAdvancedController({
    store,
    itemById,
    shopMeta,
    skillDetailsMap,
    tooltip,
    abilityTooltip,
    audio,
    showToast,
    askConfirm,
    openCustomContextMenu,
    closeContextMenu,
    syncDockSpacer,
    onToggleEditMode: () => toggleEditMode(),
    onCancelEditMode: () => {
      if (store.cancelEditMode()) {
        advancedCtrl.syncPlanFromEntry(store.currentEntry());
        renderAll();
        showToast('已取消本次编辑改动', 'info');
      }
    },
    onExitAdvanced: () => {
      advancedModeOn = false;
      schedulePersistAdvancedUi(advancedCtrl.getPersistedConfig(), { immediate: true });
      audio?.playAdvancedOff();
      renderSkillDock();
      renderBuildsCanvas();
      syncShopPickHighlights();
    },
    onConfigChange: (advCfg, opts) => {
      schedulePersistAdvancedUi(advCfg, opts);
    },
    onClearSkillOrder: async () => {
      const e = store.currentEntry();
      if (!e || !e.build || !S.editMode) return;
      const ok = await askConfirm(`清空「${e.build.name || ('#' + e.buildId)}」的所有技能点解锁与升级？`, '清空技能点');
      if (ok) {
        store.clearSkillOrder(e);
        advancedCtrl.clearSkillMarksForEntry(e);
        renderSkillDock();
        renderStatus();
      }
    },
    onPlanCommitted: (entry, { rerenderCanvas = true } = {}) => {
      const allScrollEl = document.getElementById('allTiersScroll');
      const prevAllScrollTop = allScrollEl ? allScrollEl.scrollTop : 0;
      if (entry && entry.build) {
        if (S.pickMode && !store.catsOf(entry.build)[S.pickMode.ci]) {
          S.pickMode = null;
        }
        store.validateSelection();
      }
      renderStatus();
      if (rerenderCanvas) {
        renderBuildsCanvas();
        renderInspector();
      }
      syncShopPickHighlights();
      if (allScrollEl && prevAllScrollTop > 0 && allScrollEl.scrollTop !== prevAllScrollTop) {
        allScrollEl.scrollTop = prevAllScrollTop;
      }
    },
    onSourceHighlightPulse: (aid) => {
      applySourceAxisPulse(aid);
    },
    onReplaceSourceChange: () => {
      syncReplaceSourceHighlights();
    },
    isItemDisabledForHero,
    createItemCard,
    getEls: () => els,
  });

  function applySourceAxisPulse(aid) {
    if (!els.shopCanvas) return;
    const target = aid != null ? Number(aid) : null;
    for (const el of els.shopCanvas.querySelectorAll('.mod-card-outer')) {
      el.classList.toggle('adv-pulse', target != null && Number(el.dataset.id) === target);
    }
  }

  function syncReplaceSourceHighlights() {
    if (!els.shopCanvas) return;
    const pickedAids = (advancedModeOn && S.editMode) ? advancedCtrl.getReplaceSourceAids() : [];
    const idxMap = new Map();
    pickedAids.forEach((aid, i) => idxMap.set(Number(aid), i + 1));
    for (const el of els.shopCanvas.querySelectorAll('.mod-card-outer')) {
      const idx = idxMap.get(Number(el.dataset.id));
      if (idx != null) {
        el.classList.add('adv-replace-picked');
        el.dataset.advReplaceIdx = String(idx);
      } else {
        el.classList.remove('adv-replace-picked');
        delete el.dataset.advReplaceIdx;
      }
    }
  }

  function resolveSourceScopeInfo(ev) {
    const tgt = ev && ev.target;
    if (!tgt || !tgt.closest) return null;
    const buildCat = tgt.closest('.build-cat[data-ci]');
    if (buildCat) {
      const orderedAids = Array.from(buildCat.querySelectorAll('.build-mod-entry .mod-card-outer'))
        .filter((el) => !el.classList.contains('hero-disabled'))
        .map((el) => Number(el.dataset.id))
        .filter((n) => Number.isFinite(n) && n > 0);
      return { scopeKey: `build-cat:${buildCat.dataset.ci}`, orderedAids };
    }
    const tierCol = tgt.closest('.tier-mod-col');
    const tierRow = tgt.closest('.tier-row[data-tier]');
    if (tierCol && tierRow) {
      const cat = ['Weapon', 'Spirit', 'Vitality'].find((c) => tierCol.classList.contains(c)) || '';
      const orderedAids = Array.from(tierCol.querySelectorAll('.mod-card-outer'))
        .filter((el) => !el.classList.contains('filter-dimmed') && !el.classList.contains('hero-disabled'))
        .map((el) => Number(el.dataset.id))
        .filter((n) => Number.isFinite(n) && n > 0);
      return { scopeKey: `shop-all:${tierRow.dataset.tier}:${cat}`, orderedAids };
    }
    const viewCat = tgt.closest('#viewCategory');
    if (viewCat) {
      const orderedAids = Array.from(viewCat.querySelectorAll('.mod-card-outer'))
        .filter((el) => !el.classList.contains('filter-dimmed') && !el.classList.contains('hero-disabled'))
        .map((el) => Number(el.dataset.id))
        .filter((n) => Number.isFinite(n) && n > 0);
      return { scopeKey: `shop-cat:${viewCat.dataset.cat || ''}`, orderedAids };
    }
    return null;
  }

  function isAdvReplaceSelectActive() {
    return !!(advancedModeOn && S.editMode && advancedCtrl.hasSelectedNodes());
  }

  function handleSourceItemClick(item, ev) {
    if (!item || !isAdvReplaceSelectActive()) return false;
    if (!ev || !(ev.ctrlKey || ev.metaKey || ev.shiftKey)) return false;
    const e = store.currentEntry();
    return advancedCtrl.handleSourceItemMultiSelect(e, item, ev, resolveSourceScopeInfo(ev));
  }

  function handleSourceItemContextMenu(item, ev) {
    if (!advancedModeOn || !item) return false;
    const e = store.currentEntry();
    return advancedCtrl.handleSourceItemContextMenu(e, item, ev, resolveSourceScopeInfo(ev));
  }

  // ---- Toast & Status ----
  function showToast(msg, kind = 'info', duration = 2400) {
    if (!els.toastRoot) return;
    els.toastRoot.textContent = msg;
    els.toastRoot.dataset.kind = kind;
    els.toastRoot.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toastRoot.hidden = true;
    }, duration);
  }

  function renderStatus() {
    if (!els.buildStatus) return;
    els.buildStatus.textContent = S.statusText || '';
    els.buildStatus.className = 'util-status' + (S.statusKind ? ' ' + S.statusKind : '');
    if (els.saveBtn) {
      els.saveBtn.classList.toggle('is-dirty', S.dirty);
      els.saveBtn.disabled = !S.dirty;
      els.saveBtn.title = S.dirty ? 'Ctrl+S 保存至 cached_hero_builds.kv3' : '暂无未保存的更改';
    }
    if (updatePopOpen && updateState.status === 'ready') renderUpdateUi();
  }

  const THEME_LABELS = {
    warm: '暖炭墨',
    graphite: '石墨灰',
    classic: '深海蓝',
  };

  function setThemePopOpen(open) {
    const isOpen = !!open;
    if (isOpen && updatePopOpen) setUpdatePopOpen(false);
    if (els.themePop) els.themePop.hidden = !isOpen;
    if (els.themeBtn) {
      els.themeBtn.classList.toggle('open', isOpen);
      els.themeBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    }
  }

  function escUpdate(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function sendDesktopMessage(msg) {
    if (!hasDesktopUpdater) return false;
    try {
      window.chrome.webview.postMessage(msg);
      return true;
    } catch {
      return false;
    }
  }

  function setUpdatePopOpen(open) {
    const isOpen = !!open;
    if (isOpen && els.themePop && !els.themePop.hidden) setThemePopOpen(false);
    updatePopOpen = isOpen;
    if (els.updatePop) els.updatePop.hidden = !isOpen;
    if (els.updateBtn) {
      els.updateBtn.classList.toggle('open', isOpen);
      els.updateBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    }
    if (isOpen) renderUpdateUi();
  }

  function applyIncomingUpdateState(payload, { silentAuto = false } = {}) {
    if (!payload || typeof payload !== 'object') return;
    Object.assign(updateState, payload);
    if (!updateState.currentVersion && S.model && S.model.appVersion) {
      updateState.currentVersion = S.model.appVersion;
    }
    const highlight = shouldHighlightUpdate(updateState, S.ignoredUpdateVersion);
    if (
      highlight
      && updateState.latestVersion
      && updateState.latestVersion !== updateNotifiedVer
      && (S.sideCollapsed || silentAuto)
    ) {
      updateNotifiedVer = updateState.latestVersion;
      if (S.sideCollapsed && !updatePopOpen) {
        showToast(`发现新版本 v${normalizeVersion(updateState.latestVersion)}，展开左侧栏可查看更新`, 'info', 4200);
      }
    }
    renderUpdateUi();
  }

  async function triggerUpdateCheck({ manual = true } = {}) {
    if (hasDesktopUpdater) {
      sendDesktopMessage({ type: 'updater:check', manual: !!manual });
      return;
    }
    if (updateState.status === 'checking') return;
    if (manual) {
      updateState.status = 'checking';
      updateState.error = '';
      renderUpdateUi();
    }
    try {
      const res = await fetch('/api/update-check', { cache: 'no-store' });
      const data = await res.json();
      if (!data.ok) {
        if (manual) {
          updateState.status = 'error';
          updateState.error = data.error || '检查更新失败';
          if (data.releaseUrl) updateState.releaseUrl = data.releaseUrl;
        }
      } else {
        applyIncomingUpdateState(data, { silentAuto: !manual });
        return;
      }
    } catch (err) {
      if (manual) {
        updateState.status = 'error';
        updateState.error = '无法连接本地更新接口：' + (err && err.message ? err.message : err);
      }
    }
    renderUpdateUi();
  }

  function renderUpdateUi() {
    const curVer = normalizeVersion(updateState.currentVersion || (S.model && S.model.appVersion) || '');
    const latestVer = updateState.latestVersion ? normalizeVersion(updateState.latestVersion) : '';
    const highlight = shouldHighlightUpdate(updateState, S.ignoredUpdateVersion);
    const busy = updateState.status === 'checking'
      || updateState.status === 'downloading'
      || updateState.status === 'verifying'
      || updateState.status === 'extracting';

    if (els.updateBtn) {
      els.updateBtn.classList.toggle('has-update', highlight);
      els.updateBtn.classList.toggle('is-busy', busy);
      els.updateBtn.title = highlight && latestVer
        ? `发现新版本 v${latestVer}（点击查看更新）`
        : (curVer && curVer !== '0.0.0' ? `当前版本 v${curVer}（点击检查更新）` : '检查更新');
    }
    if (els.updateDot) els.updateDot.hidden = !highlight;
    if (els.sideUpdateDot) els.sideUpdateDot.hidden = !highlight;
    if (els.updateVerLabel) {
      if (highlight && latestVer) {
        els.updateVerLabel.textContent = `v${latestVer} ↑`;
      } else if (curVer && curVer !== '0.0.0') {
        els.updateVerLabel.textContent = `v${curVer}`;
      } else {
        els.updateVerLabel.textContent = '版本';
      }
    }

    if (!els.updatePop || els.updatePop.hidden) return;
    const st = updateState.status;
    let statusCls = '';
    let statusText = '点击「检查更新」查询 GitHub 最新版本。';
    if (st === 'checking') statusText = '正在检查 GitHub 最新版本…';
    else if (st === 'up-to-date') { statusCls = 'is-ok'; statusText = '当前已是最新版本。'; }
    else if (st === 'available') {
      statusCls = 'is-ok';
      statusText = updateState.canSelfUpdate
        ? '发现新版本，可下载并在本地安全替换安装。'
        : (updateState.isPortable
          ? '发现新版本（当前版本未提供可校验增量包，请前往 GitHub 下载）。'
          : '发现新版本（源码运行模式不支持原地覆盖，请前往 GitHub 获取）。');
    } else if (st === 'downloading') statusText = '正在下载更新包…';
    else if (st === 'verifying') statusText = '正在校验 SHA256 文件完整性…';
    else if (st === 'extracting') statusText = '正在解压更新包到暂存目录…';
    else if (st === 'ready') { statusCls = 'is-ok'; statusText = '更新已就绪，点击「重启并安装」即可生效。'; }
    else if (st === 'error') { statusCls = 'is-err'; statusText = updateState.error || '更新失败，请稍后重试。'; }

    const planDesc = (st === 'available' || st === 'downloading' || st === 'verifying' || st === 'extracting' || st === 'ready')
      ? describeUpdatePlan(updateState.planMode, updateState.downloadBytes)
      : '';
    const showProgress = st === 'downloading' || st === 'verifying' || st === 'extracting';
    const pct = Math.max(0, Math.min(100, Number(updateState.percent) || 0));
    const progLeft = updateState.downloadBytes > 0
      ? `${formatBytes(updateState.downloadedBytes)} / ${formatBytes(updateState.downloadBytes)}`
      : `${pct}%`;
    const speedTxt = st === 'downloading' ? formatSpeed(updateState.speedBps) : (st === 'verifying' ? '校验中' : (st === 'extracting' ? '解压中' : ''));
    const hasNotes = !!(updateState.releaseNotes && String(updateState.releaseNotes).trim());
    const relUrl = updateState.releaseUrl || 'https://github.com/NamelessAstral/Deadlock-Builds-Editor/releases/latest';
    const ignoredThis = !!(S.ignoredUpdateVersion && latestVer && normalizeVersion(S.ignoredUpdateVersion) === latestVer);

    const actions = [];
    if (st === 'ready') {
      actions.push('<button type="button" class="util-btn update-install" data-upd-act="install">重启并安装</button>');
      actions.push('<button type="button" class="util-btn" data-upd-act="check">重新检查</button>');
    } else if (st === 'downloading' || st === 'verifying' || st === 'extracting') {
      actions.push(`<button type="button" class="util-btn" data-upd-act="cancel"${st === 'downloading' ? '' : ' disabled'}>取消下载</button>`);
    } else if (st === 'available') {
      if (updateState.canSelfUpdate) {
        actions.push('<button type="button" class="util-btn primary" data-upd-act="download">下载并更新</button>');
      }
      actions.push('<button type="button" class="util-btn" data-upd-act="check">重新检查</button>');
      if (latestVer && !ignoredThis) {
        actions.push('<button type="button" class="util-btn" data-upd-act="ignore">忽略此版本</button>');
      }
    } else {
      actions.push(`<button type="button" class="util-btn primary" data-upd-act="check"${st === 'checking' ? ' disabled' : ''}>${st === 'checking' ? '检查中…' : '检查更新'}</button>`);
    }
    if (hasNotes && (st === 'available' || st === 'ready' || st === 'up-to-date')) {
      actions.push(`<button type="button" class="util-btn" data-upd-act="toggle-notes">${updateNotesExpanded ? '收起日志' : '更新日志'}</button>`);
    }

    const verPairHtml = latestVer && latestVer !== curVer
      ? `v${escUpdate(curVer || '—')} → <span class="is-new">v${escUpdate(latestVer)}</span>`
      : `当前 v${escUpdate(curVer || '—')}`;

    els.updatePop.innerHTML = `
      <div class="update-pop-head">
        <span class="update-pop-title">软件更新</span>
        <span class="update-ver-pair">${verPairHtml}</span>
      </div>
      <div class="update-status-line ${statusCls}">${escUpdate(statusText)}</div>
      ${planDesc ? `<div class="update-plan-chip">${escUpdate(planDesc)}</div>` : ''}
      ${showProgress ? `
        <div class="update-progress-wrap">
          <div class="update-progress-track"><div class="update-progress-fill" style="width:${pct}%"></div></div>
          <div class="update-progress-meta"><span>${escUpdate(progLeft)}</span><span>${escUpdate(speedTxt)}</span></div>
        </div>` : ''}
      ${st === 'ready' && S.dirty ? '<div class="update-dirty-warn">检测到未保存的配装改动，建议先点「保存」再重启安装。</div>' : ''}
      ${hasNotes && updateNotesExpanded ? `<div class="update-notes">${escUpdate(String(updateState.releaseNotes).trim())}</div>` : ''}
      <div class="update-actions">${actions.join('')}</div>
      <div class="update-foot">
        <label title="启动后延迟数秒在后台静默检查更新，有新版本时仅亮绿点提醒">
          <input type="checkbox" data-upd-act="auto-check"${S.autoCheckUpdate !== false ? ' checked' : ''}> 启动时自动检查更新
        </label>
        <a href="${escUpdate(relUrl)}" target="_blank" rel="noopener noreferrer" data-upd-act="open-release">GitHub Releases</a>
      </div>`;
  }

  function applyTheme(theme, { persist = false } = {}) {
    const next = Object.prototype.hasOwnProperty.call(THEME_LABELS, theme) ? theme : 'warm';
    S.theme = next;
    document.documentElement.dataset.uiTheme = next;
    try { localStorage.setItem('dbe.ui.theme', next); } catch { /* ignore */ }
    if (els.themeBtn) {
      els.themeBtn.title = `切换界面主题 · 当前：${THEME_LABELS[next]}`;
    }
    if (els.themePop) {
      for (const opt of els.themePop.querySelectorAll('.theme-opt[data-theme-choice]')) {
        const active = opt.dataset.themeChoice === next;
        opt.classList.toggle('active', active);
        opt.setAttribute('aria-checked', active ? 'true' : 'false');
      }
    }
    if (persist) store.persistUi();
  }

  function applyPanelsState() {
    if (els.sideWrap) {
      els.sideWrap.classList.toggle('collapsed', S.sideCollapsed);
    }
    if (els.sideToggle) {
      const txt = S.sideCollapsed ? '展开英雄列表' : '收起英雄列表';
      els.sideToggle.title = txt;
      els.sideToggle.setAttribute('aria-label', txt);
      els.sideToggle.setAttribute('aria-expanded', S.sideCollapsed ? 'false' : 'true');
    }
    if (els.inspectorWrap) {
      els.inspectorWrap.hidden = false;
      els.inspectorWrap.classList.toggle('collapsed', S.inspectorCollapsed);
    }
    if (els.inspectorToggle) {
      const txt = S.inspectorCollapsed ? '展开编辑属性栏' : '收起编辑属性栏';
      els.inspectorToggle.title = txt;
      els.inspectorToggle.setAttribute('aria-label', txt);
      els.inspectorToggle.setAttribute('aria-expanded', S.inspectorCollapsed ? 'false' : 'true');
    }
  }

  function expandInspectorIfCollapsed() {
    if (S.editMode && S.inspectorCollapsed) {
      S.inspectorCollapsed = false;
      applyPanelsState();
    }
  }

  // ---- Generic Modal / Confirm / Select / Tag Picker ----
  let modalState = null;

  function closeModal(val = null) {
    if (els.modalBackdrop) {
      els.modalBackdrop.hidden = true;
      els.modalBackdrop.querySelector('.bm-dialog')?.classList.remove('help-dialog');
    }
    const st = modalState;
    modalState = null;
    if (st && st.resolve) st.resolve(val);
  }

  function openHelpDialog() {
    if (!els.modalBackdrop) return;
    modalState = { type: 'help', resolve: null };
    els.modalBackdrop.querySelector('.bm-dialog')?.classList.add('help-dialog');
    els.modalTitle.textContent = '使用说明';
    els.modalCancel.hidden = true;
    els.modalOk.textContent = '知道了';
    els.modalOk.disabled = false;
    els.modalBody.innerHTML = `
      <div class="help-doc">
        <div class="help-sec">
          <div class="help-sec-title">左侧英雄与配装栏</div>
          <div class="help-list">
            <div class="help-row">
              <span class="help-where">配装条目</span>
              <span class="help-kbd">右键</span>
              <span class="help-desc">打开操作菜单（复制配装、复制并发送到其他英雄、删除配装）</span>
            </div>
            <div class="help-row">
              <span class="help-where">音量百分比</span>
              <span class="help-kbd">双击</span>
              <span class="help-desc">直接输入 0–100% 音量（左键喇叭静音，悬停拖滑条）</span>
            </div>
          </div>
        </div>
        <div class="help-sec">
          <div class="help-sec-title">商店与出装页</div>
          <div class="help-list">
            <div class="help-row">
              <span class="help-where">装备卡片（高级模式）</span>
              <span class="help-kbd">右键 / Ctrl·Shift+左键</span>
              <span class="help-desc">加入当前激活的购买轴；已在当前轴上则移出。轴上选中装备后，右键单件即时替换；按住 Ctrl 或 Shift 多选商店/出装卡片，在底部提示栏点「确认替换」（或按 Enter）批量替换</span>
            </div>
            <div class="help-row">
              <span class="help-where">全部物品筛选器</span>
              <span class="help-kbd">左键 / 右键</span>
              <span class="help-desc">左键单选；右键或 Ctrl + 左键多选叠加</span>
            </div>
            <div class="help-row">
              <span class="help-where">编辑撤回 / 重做</span>
              <span class="help-kbd">Ctrl + Z / Y / Shift + Z</span>
              <span class="help-desc">编辑模式下撤回与重做（完成编辑后保留记录，取消编辑则抛弃本次记录）</span>
            </div>
          </div>
        </div>
        <div class="help-sec">
          <div class="help-sec-title">技能加点（基础表 / 高级模式）</div>
          <div class="help-list">
            <div class="help-row">
              <span class="help-where">左侧技能按钮</span>
              <span class="help-kbd">左键 / 右键 / 上下拖</span>
              <span class="help-desc">编辑模式下左键加点、右键退点；上下拖拽可与其他技能互换整行加点（涉及大招仅互换升级，解锁时间不变）</span>
            </div>
            <div class="help-row">
              <span class="help-where">解锁 / 升级标记</span>
              <span class="help-kbd">悬停 / 拖拽</span>
              <span class="help-desc">悬停查看该节点受当前装备与升级加成的实时技能详述卡；编辑模式下起手横拖调时序（合并格拖至 0/2/4 级换解锁位），起手纵拖跨技能同阶互换或自动改点并补解锁</span>
            </div>
            <div class="help-row">
              <span class="help-where">合并技能节点</span>
              <span class="help-kbd">Shift + 拖拽</span>
              <span class="help-desc">强制拆出升级重排（不触发换解锁位）；同级多阶连升（如 T1+T2）时仅拆出最高阶升级单独移动</span>
            </div>
          </div>
        </div>
        <div class="help-sec">
          <div class="help-sec-title">高级编辑器（购买轴画布）</div>
          <div class="help-list">
            <div class="help-row">
              <span class="help-where">轴上装备卡片</span>
              <span class="help-kbd">左键</span>
              <span class="help-desc">点击激活分支并选中装备；Ctrl + 左键多选、Shift + 左键区间选（选中后右键单件或 Ctrl/Shift 多选商店/出装卡并确认批量替换，按 Delete 直接批量移出）；按住拖拽可实时重排插入卡片之间、跨分支移动，拖出分支外松手移出</span>
            </div>
            <div class="help-row">
              <span class="help-where">轴上装备 / 技能节点</span>
              <span class="help-kbd">中键</span>
              <span class="help-desc">编辑模式下切换核心物品标记（金框 + 金垂线，未选中分支悬停时显示）或重点技能标记（多阶合并格弹逐阶勾选菜单）</span>
            </div>
            <div class="help-row">
              <span class="help-where">轴上装备卡片</span>
              <span class="help-kbd">右键</span>
              <span class="help-desc">编辑模式下从购买轴移出装备（同步清理 Cache 暂存类别中不再使用的对应物品，不影响其他常规出装类别）</span>
            </div>
            <div class="help-row">
              <span class="help-where">分支 / 变体丝带</span>
              <span class="help-kbd">右键</span>
              <span class="help-desc">打开分支菜单：可将同总价的平行分支「汇入原轴」为变体（或取消汇入）、设为已有变体的续接（或直接作为已有变体汇入）、与原轴互换物品与名称</span>
            </div>
            <div class="help-row">
              <span class="help-where">变体段落</span>
              <span class="help-kbd">左键 / 悬停</span>
              <span class="help-desc">点击切换当前生效变体（多组变体各自独立记住生效项）；悬停平行段落可预览该路线；变体后添加依赖其前置的高级物品时会自动生成同轨道续接分支</span>
            </div>
            <div class="help-row">
              <span class="help-where">进度游标（物品 / 魂魄轴）</span>
              <span class="help-kbd">右键 / 拖拽</span>
              <span class="help-desc">右键物品轴或魂魄轴放置进度游标（悬停物品/左侧技能按钮实时按该经济与恩赐计算数值）；拖拽可移动或插入两卡间，拖出全部分支外删除；右键游标可分离/合并魂魄游标或删除游标（魂魄游标始终不低于物品游标，出界时在左右边缘变形为 &lt; / &gt;）</span>
            </div>
            <div class="help-row">
              <span class="help-where">汰换点选模式</span>
              <span class="help-kbd">左键 / 右键</span>
              <span class="help-desc">点装备上的汰换图标后，左键点此前已持有的装备绑定为汰换目标；右键任意处退出</span>
            </div>
            <div class="help-row">
              <span class="help-where">分支名称</span>
              <span class="help-kbd">左键</span>
              <span class="help-desc">编辑模式下单击分支名或铅笔图标重命名</span>
            </div>
            <div class="help-row">
              <span class="help-where">画布空白处</span>
              <span class="help-kbd">左键 / 滚轮</span>
              <span class="help-desc">左键拖拽平移画布；滚轮缩放整体元素大小；Alt + 滚轮缩放魂魄轴比例尺</span>
            </div>
            <div class="help-row">
              <span class="help-where">顶栏「元素缩放」</span>
              <span class="help-kbd">左键 / 双击</span>
              <span class="help-desc">单击某项标签重置该项为 100%；双击百分比直接输入数值</span>
            </div>
          </div>
        </div>
      </div>`;
    els.modalBackdrop.hidden = false;
  }

  function askConfirm(text, title = '确认') {
    return new Promise((resolve) => {
      modalState = { type: 'confirm', resolve };
      els.modalTitle.textContent = title;
      els.modalBody.innerHTML = `<div class="bm-confirm-text">${esc(text)}</div>`;
      els.modalOk.textContent = '确定';
      els.modalOk.disabled = false;
      els.modalCancel.hidden = false;
      els.modalBackdrop.hidden = false;
    });
  }

  function openSelectDialog(title, rows, onOk) {
    return new Promise((resolve) => {
      let picked = -1;
      modalState = {
        type: 'select',
        getValue: () => picked,
        resolve: (ok) => {
          if (ok && picked >= 0 && rows[picked] && !rows[picked].disabled && onOk) onOk(picked);
          resolve(ok ? picked : -1);
        },
      };
      els.modalTitle.textContent = title;
      els.modalCancel.hidden = false;
      els.modalOk.textContent = '确定';
      els.modalOk.disabled = true;

      const listHtml = rows.length
        ? rows.map((r, i) => `
          <div class="bm-sel-row${r.disabled ? ' disabled' : ''}" data-i="${i}">
            <span class="bm-sel-main">${esc(r.label)}</span>
            ${r.sub ? `<span class="bm-sel-sub">${esc(r.sub)}</span>` : ''}
          </div>`).join('')
        : '<div class="bm-empty">没有可选项</div>';

      els.modalBody.innerHTML = `<div class="bm-sel-list">${listHtml}</div>`;
      const listEl = els.modalBody.querySelector('.bm-sel-list');
      listEl.addEventListener('click', (ev) => {
        const row = ev.target.closest('.bm-sel-row');
        if (!row || row.classList.contains('disabled')) return;
        picked = Number(row.dataset.i);
        for (const el of listEl.querySelectorAll('.bm-sel-row.sel')) el.classList.remove('sel');
        row.classList.add('sel');
        els.modalOk.disabled = false;
      });
      listEl.addEventListener('dblclick', (ev) => {
        const row = ev.target.closest('.bm-sel-row');
        if (!row || row.classList.contains('disabled')) return;
        picked = Number(row.dataset.i);
        closeModal(true);
      });
      els.modalBackdrop.hidden = false;
    });
  }

  function openTagPicker(slotIndex) {
    const e = store.currentEntry();
    if (!e || !e.build || !els.tagPickerModal) return;
    const tags = Array.isArray(e.build.tags) ? e.build.tags : [];
    const currentId = tags[slotIndex];
    const catalog = store.getTagCatalog();
    const heroSkillList = store.heroSkills(e.heroId);

    let activeSub = 'tags';
    let q = '';

    const renderBody = () => {
      const tabsEl = els.tagPickerModal.querySelector('.tp-tabs');
      const gridEl = els.tagPickerModal.querySelector('.tp-grid');
      for (const b of tabsEl.querySelectorAll('.tp-tab')) {
        b.classList.toggle('active', b.dataset.sub === activeSub);
      }

      let entries = [];
      if (activeSub === 'tags') {
        entries = catalog.tags.map((t) => ({
          id: t.id,
          name: t.zhName || t.englishName || String(t.id),
          en: t.englishName || '',
          file: t.file,
        }));
      } else if (activeSub === 'skills') {
        entries = heroSkillList.map((s) => {
          const info = store.getTagIcon(s.abilityId);
          return {
            id: s.abilityId,
            name: s.name || s.englishName || String(s.abilityId),
            en: s.englishName || '',
            file: info ? info.file : null,
          };
        });
      } else {
        entries = catalog.items.map((it) => ({
          id: it.id,
          name: it.zhName || it.englishName || String(it.id),
          en: it.englishName || '',
          file: it.file,
        }));
      }

      const needle = q.trim().toLowerCase();
      if (needle) {
        entries = entries.filter((x) => `${x.name} ${x.en} ${x.id}`.toLowerCase().includes(needle));
      }

      if (!entries.length) {
        gridEl.innerHTML = '<div class="bm-empty">没有匹配的图标</div>';
        return;
      }

      gridEl.innerHTML = entries.map((x) => {
        const isSel = Number(currentId) === Number(x.id);
        const ico = x.file
          ? `<img src="${esc(x.file)}" alt="" loading="lazy">`
          : `<span class="tp-fallback">#${esc(x.id)}</span>`;
        return `
          <button type="button" class="tp-item${isSel ? ' sel' : ''}" data-tid="${esc(x.id)}" title="${esc(x.name)} ${esc(x.en)} (#${esc(x.id)})">
            <span class="tp-item-ico">${ico}</span>
            <span class="tp-item-lbl">${esc(x.name)}</span>
          </button>`;
      }).join('');
    };

    els.tagPickerModal.dataset.slot = String(slotIndex);
    els.tagPickerModal.querySelector('.tp-title').textContent = `选择标签图标（槽位 ${slotIndex + 1} / 3）`;
    const searchEl = els.tagPickerModal.querySelector('.tp-search');
    searchEl.value = '';
    q = '';
    els.tagPickerModal.hidden = false;
    renderBody();

    els.tagPickerModal.onclick = (ev) => {
      if (ev.target === els.tagPickerModal || ev.target.closest('.tp-close')) {
        els.tagPickerModal.hidden = true;
        return;
      }
      const tabBtn = ev.target.closest('.tp-tab');
      if (tabBtn) {
        activeSub = tabBtn.dataset.sub;
        renderBody();
        return;
      }
      if (ev.target.closest('.tp-clear')) {
        store.setBuildTag(e, slotIndex, 0);
        els.tagPickerModal.hidden = true;
        renderAll();
        return;
      }
      const pick = ev.target.closest('.tp-item');
      if (pick) {
        store.setBuildTag(e, slotIndex, Number(pick.dataset.tid));
        els.tagPickerModal.hidden = true;
        renderAll();
      }
    };
    searchEl.oninput = () => {
      q = searchEl.value;
      renderBody();
    };
  }

  // ---- Tag Icon HTML Helper ----
  function renderTagSlotHtml(tagId, size = 'md', clickable = false, slotIdx = 0) {
    const info = store.getTagIcon(tagId);
    const cls = `build-tag-slot size-${size}` + (clickable ? ' clickable' : '') + (tagId ? '' : ' empty');
    const attrs = clickable ? `data-act="tag-pick" data-slot="${slotIdx}"` : '';
    if (!tagId) {
      if (!clickable) return '';
      return `<button type="button" class="${cls}" ${attrs} title="点击添加图标（槽位 ${slotIdx + 1}）"><span>+</span></button>`;
    }
    const label = info ? `${info.zhName || info.englishName}${info.englishName && info.zhName ? ' · ' + info.englishName : ''} (#${tagId})` : `旧版标签 #${tagId}`;
    const inner = info && info.file
      ? `<img src="${esc(info.file)}" alt="${esc(info.zhName || info.englishName || tagId)}" class="kind-${esc(info.kind || 'tag')}">`
      : `<span class="build-tag-num">${esc(String(tagId).slice(-4))}</span>`;
    if (clickable) {
      return `<button type="button" class="${cls}" ${attrs} title="${esc(label)}">${inner}</button>`;
    }
    return `<span class="${cls}" title="${esc(label)}">${inner}</span>`;
  }

  // ---- Left Collapsible Sidebar (Heroes & Builds) ----
  function heroSortCmp(a, b) {
    const ia = a.g.id, ib = b.g.id;
    if (S.heroSort === 0 || S.heroSort === 1) {
      if (ia == null && ib == null) return 0;
      if (ia == null) return 1;
      if (ib == null) return -1;
      return S.heroSort === 0 ? ia - ib : ib - ia;
    }
    const na = (a.g.en || a.g.label || '').toLowerCase();
    const nb = (b.g.en || b.g.label || '').toLowerCase();
    const r = na.localeCompare(nb);
    return S.heroSort === 2 ? r : -r;
  }

  function heroCmpRaw(a, b) {
    if (S.heroSort === 0 || S.heroSort === 1) {
      return S.heroSort === 0 ? a.heroField - b.heroField : b.heroField - a.heroField;
    }
    const na = (a.englishName || a.zhName || a.heroKey || '').toLowerCase();
    const nb = (b.englishName || b.zhName || b.heroKey || '').toLowerCase();
    let r = na.localeCompare(nb);
    if (r === 0) r = a.heroField - b.heroField;
    return S.heroSort === 2 ? r : -r;
  }

  function buildSortCmp(e1, e2) {
    if (S.buildSort === 0 || S.buildSort === 1) {
      const a = e1.buildId == null ? 0 : e1.buildId;
      const b = e2.buildId == null ? 0 : e2.buildId;
      return S.buildSort === 0 ? a - b : b - a;
    }
    const t1 = (e1.build && e1.build.last_updated_timestamp) || 0;
    const t2 = (e2.build && e2.build.last_updated_timestamp) || 0;
    return S.buildSort === 2 ? t1 - t2 : t2 - t1;
  }

  function renderSidebar() {
    if (!els.heroList) return;
    if (!S.model) {
      els.heroList.innerHTML = '<div class="bm-empty">正在加载存档…</div>';
      return;
    }
    if (els.sortHeroBtn) els.sortHeroBtn.textContent = HERO_SORT_LABELS[S.heroSort];
    if (els.sortBuildBtn) els.sortBuildBtn.textContent = BUILD_SORT_LABELS[S.buildSort];
    if (els.onlyOfficialChk) els.onlyOfficialChk.checked = S.onlyOfficial;
    if (els.onlyWithBuildsChk) els.onlyWithBuildsChk.checked = S.onlyWithBuilds;

    const q = S.filter.trim().toLowerCase();
    const items = store.visibleEntries();
    const groups = {};
    const order = [];
    const ensure = (key, id, label, en, icon = null) => {
      if (!groups[key]) {
        groups[key] = { id, label, en, icon: icon || null, items: [] };
        order.push(key);
      } else if (!groups[key].icon && icon) {
        groups[key].icon = icon;
      }
      return groups[key];
    };

    for (const h of store.heroCatalog(S.onlyOfficial)) {
      const d = store.heroLabelOf(h);
      ensure('id' + h.heroField, h.heroField, d.label, d.en, h.smallIcon || null);
    }
    for (const e of items) {
      let g;
      if (e.heroId != null) {
        const meta = store.heroMeta(e.heroId);
        g = ensure(
          'id' + e.heroId,
          e.heroId,
          e.heroZh || e.heroName || ('英雄 ' + e.heroId),
          e.heroZh ? (e.heroEn || '') : '',
          (meta && meta.smallIcon) || null
        );
      } else {
        g = ensure('x' + (e.heroName || '?'), null, e.heroZh || e.heroName || '未知英雄', '', null);
      }
      g.items.push(e);
    }

    let rows = order.map((k) => ({ key: k, g: groups[k] }));
    if (q) {
      rows = rows.map((r) => {
        const heroHit = `${r.g.label} ${r.g.en || ''} ${r.g.id == null ? '' : r.g.id}`.toLowerCase().includes(q);
        const matched = r.g.items.filter((e) =>
          [e.title, e.heroName, e.heroZh, e.heroEn, e.heroKey, e.buildId, e.build && e.build.name]
            .join(' ').toLowerCase().includes(q));
        return { key: r.key, g: { ...r.g, items: heroHit ? r.g.items : matched } };
      });
    }
    rows = rows.filter((r) => (S.onlyWithBuilds ? r.g.items.length > 0 : true));
    rows.sort(heroSortCmp);

    if (!rows.length) {
      els.heroList.innerHTML = '<div class="bm-empty">没有匹配的配装</div>';
      return;
    }

    const html = [];
    for (const r of rows) {
      const g = r.g;
      const arr = g.items.slice().sort(buildSortCmp);
      const favCount = arr.filter(store.isFav).length;
      const openAttr = S.openGroups[r.key] ? ' open' : '';
      const avatarHtml = g.icon
        ? `<img class="hg-avatar" src="${esc(g.icon)}" alt="" width="34" height="34" loading="lazy" decoding="async" draggable="false">`
        : `<span class="hg-avatar hg-avatar-empty" aria-hidden="true"></span>`;
      html.push(`<details class="hero-group" data-hero="${esc(r.key)}"${openAttr}><summary>`);
      html.push(`<span class="hg-title"><span class="hg-caret" aria-hidden="true"></span>${g.id == null ? '' : `<span class="hg-id">${esc(g.id)}</span>`}${avatarHtml}<span class="hg-name">${esc(g.label)}</span>${g.en ? `<span class="hg-en">${esc(g.en)}</span>` : ''}</span>`);
      html.push(`<span class="hg-count">${arr.length} 条${favCount ? ' · ★' + favCount : ''}</span>`);
      html.push(`</summary>`);
      for (const e of arr) {
        const title = e.parsed ? (e.build.name || '(未命名)') : (e.title || '(标题读不出)');
        const tags = ((e.build && e.build.tags) || []).slice(0, 3).filter(Boolean);
        const tagHtml = tags.length
          ? `<span class="bi-tags">${tags.map((tid) => renderTagSlotHtml(tid, 'sm', false)).join('')}</span>`
          : '';
        const idHtml = e.buildId != null
          ? `<span class="bi-id" title="出装编号 #${esc(e.buildId)}">#${esc(e.buildId)}</span>`
          : `<span class="bi-id" title="未知编号">#?</span>`;
        const fav = store.isFav(e);
        html.push(`<div class="build-item${e.key === S.selKey ? ' sel' : ''}" data-key="${esc(e.key)}">`);
        html.push(`<div class="bi-top">${idHtml}${tagHtml}<span class="bi-name">${esc(title)}</span>${e.parsed ? '' : '<span class="bi-ro">只读</span>'}<button type="button" class="bi-star${fav ? ' on' : ''}" data-fav="${esc(e.key)}" title="${fav ? '取消收藏' : '收藏'}">${fav ? '★' : '☆'}</button></div>`);
        html.push(`</div>`);
      }
      if (!arr.length) {
        html.push(`<div class="bi-empty-row"><span>暂无配装</span><button type="button" class="bi-new-btn" data-new-hero="${esc(g.id)}">+ 新建</button></div>`);
      }
      html.push(`</details>`);
    }
    els.heroList.innerHTML = html.join('');
  }

  // ---- Center Builds View (CitadelShopModsBuild inside #shopCanvas) ----
  function buildModMetaForTooltip(entry, mod) {
    if (!mod) return null;
    const hasNote = !!(mod.annotation && String(mod.annotation).trim());
    const imbId = mod.imbue_target_ability_id;
    const hasImbue = !!(imbId && Number(imbId) > 0);
    const sell = Number(mod.sell_priority) > 0 ? Number(mod.sell_priority) : 0;
    if (!hasNote && !hasImbue && !sell) return null;
    let imbueSkill = null;
    if (hasImbue) {
      const name = store.skillName(entry, imbId) || `技能 #${imbId}`;
      const icon = store.getSkillIcon(imbId);
      imbueSkill = { id: imbId, name, icon };
    }
    return {
      annotation: hasNote ? mod.annotation : '',
      sellPriority: sell,
      imbueSkill,
    };
  }

  function renderFavoriteSwitcher(entry) {
    if (!favDropdownOpen || !entry) return '';
    const sameHero = store.visibleEntries()
      .filter((x) => Number(x.heroId) === Number(entry.heroId))
      .sort(buildSortCmp);
    if (!sameHero.length) {
      return `<div class="build-fav-dropdown"><div class="bm-empty">该英雄暂无其他配装</div></div>`;
    }
    const itemsHtml = sameHero.map((x) => {
      const name = x.parsed ? (x.build.name || '(未命名)') : (x.title || '(只读)');
      const tags = ((x.build && x.build.tags) || []).slice(0, 3)
        .filter(Boolean)
        .map((tid) => renderTagSlotHtml(tid, 'sm', false)).join('');
      const fav = store.isFav(x);
      return `
        <div class="bfd-row${x.key === entry.key ? ' active' : ''}" data-pick-build="${esc(x.key)}">
          <span class="bfd-star${fav ? ' on' : ''}">${fav ? '★' : '☆'}</span>
          <span class="bfd-name">${esc(name)}</span>
          <span class="bfd-id">#${esc(x.buildId)}</span>
          <span class="bfd-tags">${tags}</span>
        </div>`;
    }).join('');
    return `<div class="build-fav-dropdown">${itemsHtml}</div>`;
  }

  function renderUnknownCard(mod) {
    const el = document.createElement('div');
    el.className = 'mod-card-outer mod-card-unknown';
    el.dataset.id = String(mod.ability_id || 0);
    el.innerHTML = `
      <div class="mod-card-inner">
        <div class="mod-unknown-ico">?</div>
        <div class="mod-name-area"><span class="mod-name-text" style="color:#FFD18D">未知装备 #${esc(mod.ability_id)}</span></div>
      </div>`;
    return el;
  }

  function syncDockSpacer() {
    if (!els.skillDockScrollSpacer) return;
    if (!S.skillDockOpen || !els.skillDockPanel || els.skillDockPanel.hidden) {
      els.skillDockScrollSpacer.style.height = '0px';
      return;
    }
    requestAnimationFrame(() => {
      const h = els.skillDockPanel ? els.skillDockPanel.offsetHeight : 0;
      els.skillDockScrollSpacer.style.height = `${Math.max(0, h)}px`;
    });
  }

  function refreshHoveredAbilityTooltip(entry) {
    if (!abilityTooltip || !hoveredSkillState || !S.skillDockOpen || !entry || advancedModeOn) return;
    if (hoveredSkillState.kind === 'cell') {
      const { baseAid, level } = hoveredSkillState;
      const detail = skillDetailsMap && skillDetailsMap[String(baseAid)];
      const cellEl = els.skillDockPanel && els.skillDockPanel.querySelector(`.pk-cell[data-skill-node-aid="${baseAid}"][data-skill-node-level="${level}"]`);
      if (!detail || !cellEl) {
        abilityTooltip.hide();
        return;
      }
      const snapState = getSkillStateAtLevel(lastBasicSkillPlaces, baseAid, level);
      abilityTooltip.show(detail, cellEl, els.skillDockPanel.getBoundingClientRect(), snapState, { centerAnchor: true });
      return;
    }
    const { baseAid, displayAid } = hoveredSkillState;
    const detail = skillDetailsMap && skillDetailsMap[String(displayAid)];
    const btn = els.skillDockPanel && els.skillDockPanel.querySelector(`.skill-btn[data-skill="${baseAid}"]`);
    if (!detail || !btn) {
      abilityTooltip.hide();
      return;
    }
    const st = store.getSkillAllocatedState(entry, baseAid);
    abilityTooltip.show(detail, btn, els.skillDockPanel.getBoundingClientRect(), st);
  }

  function toggleEditMode() {
    if (!S.editMode) {
      if (!store.enterEditMode()) return;
    } else {
      store.exitEditMode();
    }
    renderBuildsCanvas();
    renderInspector();
    renderSkillDock();
    syncShopPickHighlights();
  }

  function setSkillDockOpen(open) {
    S.skillDockOpen = !!open;
    if (!S.skillDockOpen) {
      hoveredSkillState = null;
      if (abilityTooltip) abilityTooltip.hide();
      advancedCtrl.hideCrosshair?.();
    }
    renderSkillDock();
    if (!S.skillDockOpen && window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function renderSkillDock({ overridePlaces = null, draggingSkill = null } = {}) {
    const e = store.currentEntry();
    const ch = (e && e.parsed && e.build) ? store.changesOf(e.build) : [];
    const hasValidBuild = !!(e && e.parsed && e.build);
    const prevAoWrap = els.skillDockPanel ? els.skillDockPanel.querySelector('.ao-wrap') : null;
    const prevAoScrollLeft = prevAoWrap ? prevAoWrap.scrollLeft : 0;

    if (els.skillDock) {
      els.skillDock.hidden = !S.model;
    }
    if (els.skillDockTab) {
      els.skillDockTab.setAttribute('aria-expanded', S.skillDockOpen ? 'true' : 'false');
      const tabLbl = els.skillDockTab.querySelector('.sdt-label');
      if (tabLbl) tabLbl.textContent = advancedModeOn ? '高级编辑器' : '技能点分配顺序';
    }
    if (els.skillDockArrow) {
      els.skillDockArrow.textContent = S.skillDockOpen ? '▼' : '▲';
    }
    if (!els.skillDockPanel) return;

    els.skillDockPanel.hidden = !S.skillDockOpen;
    els.skillDockPanel.classList.toggle('readonly-mode', !S.editMode);
    els.skillDockPanel.classList.toggle('is-advanced', !!advancedModeOn);
    if (!S.skillDockOpen) {
      if (!advancedModeOn) advancedCtrl.clearAdvancedPanelStyle(els.skillDockPanel);
      syncDockSpacer();
      return;
    }

    if (advancedModeOn) {
      hoveredSkillState = null;
      lastBasicSkillPlaces = [];
      abilityTooltip?.hide();
      tooltip?.hide();
      advancedCtrl.render(e);
      syncDockSpacer();
      return;
    }
    advancedCtrl.clearAdvancedPanelStyle(els.skillDockPanel);

    if (!hasValidBuild) {
      lastBasicSkillPlaces = [];
      els.skillDockPanel.innerHTML = `<div class="bm-empty">${e ? '当前配装为只读损坏条目，无法编辑技能加点。' : '尚未选择配装。'}</div>`;
      syncDockSpacer();
      return;
    }

    const places = overridePlaces || store.computePlacements(e, ch);
    if (!overridePlaces) lastBasicSkillPlaces = places;
    const skills = store.heroSkills(e.heroId);
    const rows = skills.slice();
    for (const c of ch) {
      if (!rows.some((s) => Number(s.abilityId) === Number(c.ability_id))) {
        rows.push({
          abilityId: c.ability_id,
          name: store.skillName(e, c.ability_id) || ('技能 ' + c.ability_id),
        });
      }
    }

    const clearDisabledAttr = (!S.editMode || !ch.length) ? ' disabled' : '';
    const clearTitleAttr = S.editMode ? '' : ' title="请先点击「编辑出装」"';

    let tableHtml = '';
    if (!rows.length) {
      tableHtml = '<div class="bm-empty">当前英雄没有技能表数据</div>';
    } else {
      let maxL = MAX_LEVEL;
      for (const x of places) if (x.level > maxL) maxL = x.level;

      const out = [];
      out.push('<div class="ao-wrap"><table class="ao2"><thead>');
      out.push(`<tr class="ref ref-souls"><th class="rowh"><div class="ao-rowh-inner"><span class="ao-rowh-edit-wrap"><button type="button" class="b-btn sm sd-tool-btn ${S.editMode ? 'active' : 'primary'}" data-dock-act="toggle-edit-mode" title="切换编辑模式与预览模式">${S.editMode ? '完成编辑' : '编辑出装'}</button>${S.editMode ? '<button type="button" class="b-btn sm sd-tool-btn b-btn-cancel-edit ao-rowh-cancel-float" data-dock-act="cancel-edit-mode" title="放弃本次进入编辑模式后的所有改动并退出编辑">取消编辑</button>' : ''}</span><span class="ao-soul-label"><span class="ao-soul-ico-wrap" aria-hidden="true"><span class="ao-soul-ico"></span></span><span>魂魄</span></span></div></th>`);
      for (let L = 0; L <= maxL; L++) out.push(`<th class="ao-soul-num">${esc(PROG_SOULS[L] || '')}</th>`);
      out.push(`</tr><tr class="ref ref-boon"><th class="rowh"><div class="ao-rowh-inner"><button type="button" class="b-btn sm sd-tool-btn sd-adv-btn${advancedModeOn ? ' active' : ''}" data-dock-act="advanced" aria-pressed="${advancedModeOn ? 'true' : 'false'}" title="切换高级模式">高级模式</button><span class="ao-rowh-label">恩赐等级</span></div></th>`);
      for (let L = 0; L <= maxL; L++) out.push(`<th class="ao-boon-num">${L}</th>`);
      out.push(`</tr><tr class="ref ref-points"><th class="rowh"><div class="ao-rowh-inner"><button type="button" class="b-btn sm danger sd-tool-btn" data-dock-act="clear"${clearDisabledAttr}${clearTitleAttr}>清空</button><span class="ao-rowh-label">技能点总数</span></div></th>`);
      for (let L = 0; L <= maxL; L++) {
        let label = PROG_POINTS[L];
        let isTag = false;
        if (L === 0) { label = '解锁1'; isTag = true; }
        else if (L === 2) { label = '解锁2'; isTag = true; }
        else if (L === 4) { label = '解锁3'; isTag = true; }
        else if (L === ULT_SLOT) { label = '大招'; isTag = true; }
        out.push(`<th class="${isTag ? 'ao-pt-tag' : 'ao-pt-num'}">${esc(label)}</th>`);
      }
      out.push('</tr></thead><tbody>');

      const clsOf = { '解锁': 'unlock', T1: 't1', T2: 't2', T3: 't3' };
      const groupedPlaces = groupSkillPlacements(places);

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
        const pipsHtml = [
          `<span class="sk-pip-dot unlock${alloc.unlocked ? ' on' : ''}"></span>`,
          `<span class="sk-pip-dot tier${alloc.upgradedTiers.has(1) ? ' on' : ''}"></span>`,
          `<span class="sk-pip-dot tier${alloc.upgradedTiers.has(2) ? ' on' : ''}"></span>`,
          `<span class="sk-pip-dot tier${alloc.upgradedTiers.has(3) ? ' on' : ''}"></span>`,
        ].join('');

        const subAb = detail && detail.subAbility;
        const isRowSrc = !!(draggingSkill && draggingSkill.sourceRowAid === aid);
        const isRowTarget = !!(draggingSkill && draggingSkill.dropTargetAid === aid);
        const trCls = `${isRowSrc ? 'is-drag-row-source' : ''}${isRowTarget ? ' is-drop-row-target' : ''}`.trim();
        out.push(`<tr${trCls ? ` class="${trCls}"` : ''}><td class="rowh"><button type="button" class="skill-btn${alloc.unlocked ? ' unlocked' : ''}" data-skill="${esc(aid)}" data-slot="${rowIdx}">`);
        out.push(`<span class="sk-frame${alloc.unlocked ? ' unlocked' : ''}${subAb ? ' has-sub' : ''}">`);
        out.push(`<span class="sk-frame-bg" style="-webkit-mask-image:url('${frameFile}');mask-image:url('${frameFile}');"></span>`);
        out.push(`<span class="sk-frame-border"></span>`);
        if (icoPath) {
          out.push(`<span class="sk-ico" style="-webkit-mask-image:url('${esc(icoPath)}');mask-image:url('${esc(icoPath)}');"></span>`);
        }
        if (subAb && subAb.icon) {
          out.push(`<span class="sk-sub" data-sub-skill="${esc(subAb.id)}" aria-label="狼人形态：${esc(subAb.name)}">`);
          out.push(`<span class="sk-sub-bg"></span>`);
          out.push(`<span class="sk-sub-ico" style="-webkit-mask-image:url('${esc(subAb.icon)}');mask-image:url('${esc(subAb.icon)}');"></span>`);
          out.push(`</span>`);
        }
        out.push(`</span>`);
        out.push(`<span class="sk-meta"><span class="sk-name">${esc(s.name || aid)}</span><span class="sk-pips">${pipsHtml}</span></span>`);
        out.push(`</button></td>`);

        const cellByLevel = new Map();
        for (const g of groupedPlaces) {
          if (Number(g.aid) === aid) cellByLevel.set(g.level, g);
        }
        for (let L = 0; L <= maxL; L++) {
          const g = cellByLevel.get(L);
          if (!g) {
            out.push('<td></td>');
            continue;
          }
          const tip = esc(g.tooltipText);
          const nodeAttrs = `data-skill-node-aid="${esc(aid)}" data-skill-node-level="${L}"`;
          const isMovable = S.editMode && !(g.kind === 'unlock' && store.isUltSkill(e, aid));
          const isDragPreview = !!(
            draggingSkill
            && draggingSkill.aid != null
            && draggingSkill.aid === aid
            && Array.isArray(draggingSkill.tiers)
            && g.tiers.some((t) => draggingSkill.tiers.includes(t))
          );
          const cellExtraCls = `${isMovable ? ' is-draggable' : ''}${isDragPreview ? ' is-drag-preview' : ''}`;
          if (g.kind === 'unlock') {
            out.push(`<td class="unlock"><span class="pk-cell unlock${cellExtraCls}" ${nodeAttrs} title="${tip}"><i class="pt-ico"></i></span></td>`);
          } else if (g.kind === 'unlock-up') {
            out.push(`<td class="unlock-up"><span class="pk-cell unlock-up${cellExtraCls}" ${nodeAttrs} title="${tip}"><i class="pt-ico"></i><b>${g.totalCost}</b></span></td>`);
          } else {
            const cls = clsOf[g.upgradeTiers[g.upgradeTiers.length - 1]] || 'up';
            out.push(`<td class="${cls}"><span class="pk-cell up${cellExtraCls}" ${nodeAttrs} title="${tip}"><i class="pt-ico"></i><b>${g.totalCost}</b></span></td>`);
          }
        }
        out.push('</tr>');
      });
      out.push('</tbody></table></div>');
      tableHtml = out.join('');
    }

    els.skillDockPanel.innerHTML = tableHtml;
    if (prevAoScrollLeft > 0) {
      const nextAoWrap = els.skillDockPanel.querySelector('.ao-wrap');
      if (nextAoWrap) nextAoWrap.scrollLeft = prevAoScrollLeft;
    }

    syncDockSpacer();
    if (!draggingSkill) refreshHoveredAbilityTooltip(e);
  }

  const CAT_DESC_LINE_H = 18;
  function applyCategoryBoxMetrics(catEl, cat) {
    if (!catEl || !cat) return;
    const mods = store.modsOf(cat);
    const rawW = Number(cat.width);
    const colW = Number.isFinite(rawW) && rawW >= 80
      ? Math.max(100, rawW)
      : Math.max(100, Math.min(12, Math.max(1, mods.length)) * 82 + 12);
    const rawH = Number(cat.height);
    const colH = Number.isFinite(rawH) && rawH >= 40
      ? Math.max(60, rawH)
      : 164.25;
    catEl.style.width = `${colW}px`;
    catEl.style.minHeight = `${colH}px`;

    // 计算装备区所需高度：空类别占 0；有装备时按卡片外框宽 81.5px、高 120px + 容器上下 padding 8px 计算
    let modsH = 0;
    if (mods.length > 0) {
      const innerW = Math.max(82, colW - 12);
      const cols = Math.max(1, Math.floor((innerW + 0.5) / 81.5));
      const rows = Math.ceil(mods.length / cols);
      modsH = rows * 120 + 8;
    }
    // 顶栏可用高度 = 框体高度 - 上下边框 4px - 装备区高度（至少保留 32px 单行顶栏）
    const availHdrH = Math.max(32, colH - 4 - modsH);
    const maxLines = Math.max(1, Math.floor((availHdrH - 8) / CAT_DESC_LINE_H));
    catEl.style.setProperty('--desc-lines', String(maxLines));
  }

  function renderBuildsCanvas() {
    const viewEl = els.viewBuilds;
    if (!viewEl) return;

    const e = store.currentEntry();
    if (!e || e.key !== lastRenderedBuildsKey) {
      savedBuildsScrollTop = 0;
      lastRenderedBuildsKey = e ? e.key : null;
    } else if (!viewEl.hidden) {
      const oldContainer = viewEl.querySelector('#buildCatContainer');
      if (oldContainer) savedBuildsScrollTop = oldContainer.scrollTop;
    }
    viewEl.classList.toggle('editing-builds', !!(e && e.parsed && S.editMode));

    if (!S.model) {
      viewEl.innerHTML = '<div class="build-empty-state">正在读取 cached_hero_builds.kv3…</div>';
      return;
    }

    if (!e) {
      viewEl.innerHTML = '';
      return;
    }

    const b = e.build;
    const fav = store.isFav(e);
    const title = e.parsed ? (b.name || '(未命名)') : (e.title || '(标题读不出)');
    const tags = (b && b.tags) || [];
    const headerTags = [0, 1, 2].map((i) => renderTagSlotHtml(tags[i], 'md', !!(e.parsed && S.editMode), i)).join('');
    const favIconUrl = fav ? 'assets/shop/ui/icon_fave_active.svg' : 'assets/shop/ui/icon_fave_inactive.svg';

    const canEdit = !!e.parsed;
    const actionsHtml = canEdit
      ? `
        ${S.editMode ? '<button type="button" class="b-btn" data-act="compact-all" title="按装备数量整理全部类别尺寸">整理尺寸</button>' : ''}
        ${S.editMode ? '<button type="button" class="b-btn primary" data-act="cat-add">+ 添加类别</button>' : ''}
        ${S.editMode ? '<button type="button" class="b-btn b-btn-cancel-edit" data-act="cancel-edit-mode" title="放弃本次进入编辑模式后的所有改动并退出编辑">取消编辑</button>' : ''}
        <button type="button" class="b-btn b-btn-edit-toggle ${S.editMode ? 'active' : 'primary'}" data-act="toggle-edit-mode" title="切换编辑模式与预览模式">${S.editMode ? '完成编辑' : '编辑出装'}</button>`
      : `<button type="button" class="b-btn danger" data-act="delete-cur-build">删除此只读配装</button>`;

    const headerHtml = `
      <div class="build-header">
        <button type="button" class="build-header-fav" data-act="toggle-cur-fav" title="${fav ? '点击取消收藏' : '点击加入收藏'}">
          <span class="fav-ico-mask" style="-webkit-mask-image:url('${favIconUrl}');mask-image:url('${favIconUrl}')"></span>
        </button>
        <div class="build-header-selector" data-act="toggle-fav-dropdown" title="点击快速切换当前英雄的其他配装">
          <span class="build-header-name">${esc(title)}</span>
          <span class="build-header-caret">▾</span>
        </div>
        <div class="build-header-tags">${headerTags}</div>
        <div class="build-header-actions">${actionsHtml}</div>
      </div>
      ${renderFavoriteSwitcher(e)}`;

    if (!e.parsed) {
      viewEl.innerHTML = `
        ${headerHtml}
        <div class="build-readonly-banner">
          这条配装的二进制内容不是完整 protobuf（${esc(e.error || '写入不完整')}），因此以只读模式保留原样字节；可继续编辑其他配装或删除此条目。
        </div>`;
      return;
    }

    viewEl.innerHTML = `${headerHtml}<div class="build-cat-container" id="buildCatContainer"></div>`;
    const container = viewEl.querySelector('#buildCatContainer');
    const cats = store.catsOf(b);

    if (!cats.length) {
      const emptyBox = document.createElement('div');
      emptyBox.className = 'build-cat-empty';
      emptyBox.innerHTML = `当前配装还没有装备类别。${S.editMode ? '<button type="button" class="b-btn primary" data-act="cat-add">+ 添加首个类别</button>' : ''}`;
      container.appendChild(emptyBox);
    }

    let cardSeq = 0;
    cats.forEach((cat, ci) => {
      const mods = store.modsOf(cat);
      const isFocusedCat = S.editMode && S.selection.type === 'category' && S.selection.ci === ci;
      const catEl = document.createElement('div');
      catEl.className = 'build-cat' + (cat.optional ? ' optional' : '') + (isFocusedCat ? ' focused' : '');
      catEl.dataset.ci = String(ci);

      applyCategoryBoxMetrics(catEl, cat);

      const hdr = document.createElement('div');
      const dispCatDesc = stripAbeMarkersFromDesc(cat.description);
      hdr.className = 'build-cat-hdr' + (dispCatDesc ? ' has-desc' : '');
      const dispCatName = store.displayCategoryName(cat.name);
      hdr.innerHTML = `
        <div class="build-cat-title-row">
          <span class="build-cat-name" title="${esc(dispCatName)}">${esc(dispCatName)}</span>
          ${cat.optional ? '<span class="build-cat-opt">可选</span>' : ''}
          ${dispCatDesc ? `<span class="build-cat-desc" title="${esc(dispCatDesc)}">${esc(dispCatDesc)}</span>` : ''}
        </div>`;
      catEl.appendChild(hdr);

      if (S.editMode) {
        const tools = document.createElement('div');
        tools.className = 'build-cat-tools';
        tools.innerHTML = `
          <button type="button" class="bcat-tool drag" draggable="true" data-cat-drag="${ci}" title="拖拽调整类别顺序">⋮⋮</button>
          <button type="button" class="bcat-tool compact" data-act="cat-compact" data-ci="${ci}" title="整理尺寸（按当前装备数自动调整框体大小）" aria-label="整理尺寸"><svg viewBox="0 0 14 14" width="12" height="12" aria-hidden="true"><polygon points="1.5,3.5 12.5,3.5 7,11" fill="currentColor"/></svg></button>
          <button type="button" class="bcat-tool danger" data-act="cat-del" data-ci="${ci}" title="删除该类别">×</button>`;
        catEl.appendChild(tools);
      }

      const modsWrap = document.createElement('div');
      modsWrap.className = 'build-cat-mods' + (mods.length === 0 ? ' is-empty' : '');
      mods.forEach((mod, mi) => {
        const shopItem = itemById.get(String(mod.ability_id));
        const isFocusedMod = S.editMode && S.selection.type === 'mod' && S.selection.ci === ci && S.selection.mi === mi;
        const entryWrap = document.createElement('div');
        entryWrap.className = 'build-mod-entry' + (isFocusedMod ? ' focused' : '');
        entryWrap.dataset.ci = String(ci);
        entryWrap.dataset.mi = String(mi);
        entryWrap.draggable = S.editMode;

        const cardEl = shopItem ? createItemCard(shopItem, cardSeq++, { showTier: true }) : renderUnknownCard(mod);
        entryWrap.appendChild(cardEl);

        if (mod.imbue_target_ability_id) {
          const skIcon = store.getSkillIcon(mod.imbue_target_ability_id);
          const skName = store.skillName(e, mod.imbue_target_ability_id) || ('技能 #' + mod.imbue_target_ability_id);
          const imbBadge = document.createElement('span');
          imbBadge.className = 'bmod-badge-imbue';
          imbBadge.title = '强化技能：' + skName;
          imbBadge.innerHTML = skIcon ? `<img src="${esc(skIcon)}" alt="${esc(skName)}" draggable="false">` : '⚡';
          entryWrap.appendChild(imbBadge);
        }
        if (Number(mod.sell_priority) > 0) {
          const sellBadge = document.createElement('span');
          sellBadge.className = 'bmod-badge-sell';
          sellBadge.title = `出售优先级 #${mod.sell_priority}`;
          sellBadge.textContent = `卖${mod.sell_priority}`;
          entryWrap.appendChild(sellBadge);
        }

        if (shopItem) {
          entryWrap.addEventListener('mouseenter', () => {
            if (dragModPayload || dragCatIndex >= 0) return;
            const buildMeta = buildModMetaForTooltip(e, mod);
            tooltip.show(shopItem, cardEl, buildMeta);
            audio?.playCardHover(shopItem.category, audio?.panFromElement(cardEl, els.shopCanvas));
          });
          entryWrap.addEventListener('mouseleave', () => {
            tooltip.hide();
          });
          entryWrap.addEventListener('contextmenu', (ev) => {
            if (handleSourceItemContextMenu(shopItem, ev)) {
              ev.preventDefault();
            }
          });
        }

        modsWrap.appendChild(entryWrap);
      });

      catEl.appendChild(modsWrap);

      if (S.editMode) {
        const resizer = document.createElement('div');
        resizer.className = 'build-cat-resize';
        resizer.dataset.resizeCi = String(ci);
        resizer.title = '拖拽调整类别宽度与高度（已缩放自适应）';
        catEl.appendChild(resizer);
      }

      container.appendChild(catEl);
    });
    if (savedBuildsScrollTop > 0) {
      container.scrollTop = savedBuildsScrollTop;
    }
    syncReplaceSourceHighlights();
  }

  // ---- Right Collapsible Build Inspector ----
  function autoGrowTextarea(el, { force = false } = {}) {
    if (!el) return;
    if (!force && el.dataset.userResized === '1') return;
    const minH = el.classList.contains('single-line') ? 36 : 57;
    const maxAutoH = 400;
    el.style.height = 'auto';
    const border = Math.max(0, el.offsetHeight - el.clientHeight);
    const targetH = Math.max(minH, Math.min(maxAutoH, el.scrollHeight + border));
    el.style.height = `${targetH}px`;
  }

  function autoGrowInspectorTextareas() {
    if (!els.inspectorBody) return;
    for (const ta of els.inspectorBody.querySelectorAll('.insp-textarea.auto-grow')) {
      autoGrowTextarea(ta, { force: true });
    }
  }

  function renderInspector() {
    if (!els.inspectorBody) return;
    const e = store.currentEntry();
    const sameInspEntry = !!(e && e.key === lastRenderedInspKey);
    const prevInspScroll = sameInspEntry ? els.inspectorBody.scrollTop : 0;
    lastRenderedInspKey = e ? e.key : null;
    if (!e || !e.parsed || !e.build) {
      els.inspectorBody.innerHTML = `
        <div class="insp-section">
          <div class="insp-title">属性编辑栏</div>
          <div class="bm-empty">${e ? '当前选中的是只读损坏条目，无法编辑属性。' : '请在左侧选择一条配装。'}</div>
        </div>`;
      return;
    }

    const b = e.build;
    const tags = Array.isArray(b.tags) ? b.tags : [];
    const extrasStr = (e.extras && e.extras.length)
      ? e.extras.map((x) => `${x.field}=${x.text === undefined ? '' : x.text}`).join(' ')
      : '无';

    const sections = [];

    const heroLabel = e.heroZh || e.heroName || ('英雄 ' + e.heroId);
    // 1. 配装基本信息
    const disAttr = S.editMode ? '' : ' disabled';
    const tagRowHtml = S.editMode
      ? [0, 1, 2].map((i) => renderTagSlotHtml(tags[i], 'lg', true, i)).join('')
      : (tags.some(Boolean)
        ? [0, 1, 2].filter((i) => tags[i]).map((i) => renderTagSlotHtml(tags[i], 'lg', false, i)).join('')
        : '<span class="insp-lbl" style="margin-top:0">未设置图标</span>');
    sections.push(`
      <div class="insp-section">
        <div class="insp-head">
          <span class="insp-title">出装信息</span>
          <span class="insp-id">${esc(heroLabel)} · #${esc(e.buildId)}</span>
        </div>
        <label class="insp-lbl">出装名称</label>
        <input class="insp-input" data-bind="build.name" maxlength="50" placeholder="（空配装：在这里填名字）" value="${esc(b.name)}"${disAttr}>
        <label class="insp-lbl">出装描述</label>
        <textarea class="insp-textarea auto-grow" data-bind="build.description" rows="2" maxlength="512" placeholder="填写玩法思路、加点或出装备注"${disAttr}>${esc(b.description)}</textarea>
        <label class="insp-lbl">分配标签</label>
        <div class="insp-tag-row">
          ${tagRowHtml}
        </div>
        <div class="insp-meta">
          <div>${esc(e.section)}[${e.index}] · 版本 ${esc(b.version != null ? b.version : '-')} · ${e.bytes}B</div>
          <div>更新于 ${esc(fmtUpdated(b.last_updated_timestamp))}</div>
          <div>外壳 ${esc(extrasStr)}</div>
        </div>
      </div>`);

    // 2. 类别或装备详情（与 Panorama CitadelHudHeroBuilds 一致，按焦点互斥展开）
    const cats = store.catsOf(b);
    if (S.selection.type === 'mod') {
      const ci = S.selection.ci;
      const mi = S.selection.mi;
      const cat = cats[ci];
      const mod = cat && store.modsOf(cat)[mi];
      if (mod) {
        const shopItem = itemById.get(String(mod.ability_id));
        const itemLabel = shopItem ? shopItem.name : `未知装备 #${mod.ability_id}`;
        const modCatCls = shopItem && shopItem.category ? ` cat-${shopItem.category.toLowerCase()}` : '';
        const imbueOpts = shopItem && shopItem.imbue ? store.getImbueOptions(e.heroId, shopItem) : [];
        const sellInputHtml = `<input class="insp-input narrow" type="number" min="0" max="99" data-mod-bind="sell" data-ci="${ci}" data-mi="${mi}" value="${mod.sell_priority > 0 ? esc(mod.sell_priority) : ''}">`;
        let footerHtml = sellInputHtml;
        if (shopItem && shopItem.imbue) {
          const curImb = Number(mod.imbue_target_ability_id) || 0;
          const curImbIcon = curImb ? store.getSkillIcon(curImb) : null;
          const curImbName = curImb ? (store.skillName(e, curImb) || ('技能 #' + curImb)) : '';
          const optsHtml = imbueOpts.map((sk) =>
            `<option value="${sk.abilityId}"${Number(sk.abilityId) === curImb ? ' selected' : ''}>${esc(sk.name)}</option>`
          ).join('');
          footerHtml = `
            <div class="insp-mod-footer">
              <div class="insp-mod-footer-left">
                ${sellInputHtml}
                <label class="insp-lbl">加强目标</label>
                <select class="insp-select" data-mod-bind="imbue" data-ci="${ci}" data-mi="${mi}">
                  <option value="">不指定</option>
                  ${optsHtml}
                </select>
              </div>
              ${curImbIcon ? `<span class="insp-imbue-ico" title="${esc(curImbName)}"><img src="${esc(curImbIcon)}" alt="${esc(curImbName)}"></span>` : '<span class="insp-imbue-ico empty" title="未指定加强目标"></span>'}
            </div>`;
        }

        sections.push(`
          <div class="insp-section highlight-mod${modCatCls}">
            <div class="insp-head">
              <span class="insp-title">编辑物品</span>
            </div>
            <div class="insp-mod-card">
              ${shopItem ? `<img src="${esc(shopItem.icon)}" alt="">` : '<div class="imc-unk">?</div>'}
              <div class="imc-info">
                <div class="imc-name">${esc(itemLabel)}</div>
                <div class="imc-sub">${shopItem ? `${esc(shopItem.categoryZh)} · ${shopItem.cost} 魂魄` : `ID #${esc(mod.ability_id)}`}</div>
              </div>
            </div>
            <label class="insp-lbl">物品注释</label>
            <textarea class="insp-textarea auto-grow" data-mod-bind="annotation" data-ci="${ci}" data-mi="${mi}" rows="2" maxlength="200" placeholder="说明何时购买、替代方案或对局用途">${esc(mod.annotation || '')}</textarea>
            <label class="insp-lbl">出售优先级（1–99，留空或 0 表示不设）</label>
            ${footerHtml}
          </div>`);
      }
    } else if (S.selection.type === 'category') {
      const ci = S.selection.ci;
      const cat = cats[ci];
      if (cat) {
        sections.push(`
          <div class="insp-section highlight-cat">
            <div class="insp-head">
              <span class="insp-title">编辑类别</span>
            </div>
            <label class="insp-lbl">名称</label>
            <textarea class="insp-textarea auto-grow single-line" rows="1" data-cat-bind="name" data-ci="${ci}">${esc(store.displayCategoryName(cat.name))}</textarea>
            <label class="insp-lbl">描述</label>
            <textarea class="insp-textarea auto-grow" data-cat-bind="description" data-ci="${ci}" rows="2" placeholder="可选：简述本阶段购买节奏">${esc(cat.description)}</textarea>
            <label class="insp-chk">
              <input type="checkbox" data-cat-bind="optional" data-ci="${ci}"${cat.optional ? ' checked' : ''}> 可选
            </label>
            <div class="insp-row-2">
              <div>
                <label class="insp-lbl">框体宽度 (px)</label>
                <input class="insp-input" type="number" min="100" max="1200" step="10" data-cat-bind="width" data-ci="${ci}" value="${esc(fmtNum(cat.width || 328.5))}">
              </div>
              <div>
                <label class="insp-lbl">框体高度 (px)</label>
                <input class="insp-input" type="number" min="60" max="1200" step="10" data-cat-bind="height" data-ci="${ci}" value="${esc(fmtNum(cat.height || 176.25))}">
              </div>
            </div>
          </div>`);
      }
    }

    els.inspectorBody.innerHTML = sections.join('');
    autoGrowInspectorTextareas();
    if (sameInspEntry && prevInspScroll > 0) {
      els.inspectorBody.scrollTop = prevInspScroll;
    }
  }

  // ---- Shop Picking Mode Bridge & Hero Item Restrictions ----
  function heroHasChargedAbility(heroId) {
    const skills = store.heroSkills(heroId);
    if (!skills || !skills.length || !skillDetailsMap) return true;
    let matchedAny = false;
    for (const s of skills) {
      const det = skillDetailsMap[String(s.abilityId)];
      if (!det) continue;
      matchedAny = true;
      if (det.hasCharges) return true;
    }
    return !matchedAny;
  }

  function isItemDisabledForHero(entry, item) {
    if (!entry || !item) return false;
    if (entry.heroKey && Array.isArray(item.disabledOnHeroes) && item.disabledOnHeroes.includes(entry.heroKey)) {
      return true;
    }
    if (item.requiresChargedAbility && !heroHasChargedAbility(entry.heroId)) {
      return true;
    }
    return false;
  }

  function getActivePickState() {
    const e = store.currentEntry();
    if (!e || !e.parsed || !e.build || !S.editMode) return null;
    if (S.pickMode && S.pickMode.mode === 'replace') {
      const cat = store.catsOf(e.build)[S.pickMode.ci];
      if (cat && store.modsOf(cat)[S.pickMode.mi]) return S.pickMode;
      S.pickMode = null;
    }
    const cats = store.catsOf(e.build);
    if (S.selection.type === 'category' && S.selection.ci >= 0 && cats[S.selection.ci]) {
      return { mode: 'add', ci: S.selection.ci, mi: -1 };
    }
    if (S.selection.type === 'mod' && S.selection.ci >= 0 && cats[S.selection.ci]) {
      const cat = cats[S.selection.ci];
      if (store.modsOf(cat)[S.selection.mi]) {
        return { mode: 'add', ci: S.selection.ci, mi: S.selection.mi };
      }
    }
    return null;
  }

  function syncShopPickHighlights() {
    if (!els.shopCanvas) return;
    const e = store.currentEntry();
    const pm = getActivePickState();
    const isPicking = !!(pm && e && e.parsed && getActiveTab() !== 'builds');
    const hasHero = !!(e && e.heroId != null);

    if (els.pickBanner) {
      els.pickBanner.hidden = !isPicking;
      if (isPicking) {
        const cat = store.catsOf(e.build)[pm.ci];
        const catName = store.displayCategoryName(cat && cat.name) || `第 ${pm.ci + 1} 类`;
        if (pm.mode === 'add') {
          const count = cat ? store.modsOf(cat).length : 0;
          els.pickBannerText.textContent = `正在为「${catName}」添加装备（已含 ${count} 件）— 点击商店装备卡即可添加，再点已添加卡片可移除`;
        } else {
          const oldMod = cat && store.modsOf(cat)[pm.mi];
          const oldItem = oldMod && itemById.get(String(oldMod.ability_id));
          els.pickBannerText.textContent = `正在替换「${catName}」中的「${oldItem ? oldItem.name : '#' + (oldMod && oldMod.ability_id)}」— 点击商店任意未占用装备卡完成替换`;
        }
      }
    }

    const used = (isPicking && e) ? store.usedItemMap(e) : new Map();
    for (const scopeSelector of ['#viewAll .mod-card-outer', '#viewCategory .mod-card-outer']) {
      for (const el of els.shopCanvas.querySelectorAll(scopeSelector)) {
        const id = Number(el.dataset.id);
        const shopItem = itemById.get(String(id));
        const heroDisabled = hasHero && isItemDisabledForHero(e, shopItem);
        el.classList.toggle('hero-disabled', heroDisabled);

        const where = isPicking ? used.get(id) : null;
        const inTarget = !!(where && where.ci === pm.ci);
        const inOther = !!(where && where.ci !== pm.ci);
        const inBuild = inTarget || inOther;
        el.classList.toggle('in-build', inBuild);
        el.classList.toggle('in-build-target', inTarget);
        el.classList.toggle('in-build-other', inOther);

        const oldBadge = el.querySelector('.mod-pick-badge');
        if (oldBadge) oldBadge.remove();

        const host = el.querySelector('.mod-card-inner') || el;
        let overlay = host.querySelector('.mod-in-build-overlay');
        if (inBuild) {
          if (!overlay) {
            overlay = document.createElement('div');
            overlay.className = 'mod-in-build-overlay';
            overlay.innerHTML = '<span>已在出装中</span>';
            host.appendChild(overlay);
          }
        } else if (overlay) {
          overlay.remove();
        }
      }
    }
    if (onSyncShopHighlights) onSyncShopHighlights(isPicking);
    syncReplaceSourceHighlights();
  }

  function cleanupEmptyCacheCategory(e, cat) {
    if (!e || !e.build || !cat || !isCacheCategory(cat)) return false;
    if (store.modsOf(cat).length > 0) return false;
    if (stripAbeMarkersFromDesc(cat.description) || ABE_ANY_RE.test(String(cat.description || ''))) return false;
    const cats = store.catsOf(e.build);
    const ci = cats.indexOf(cat);
    if (ci < 0) return false;
    store.deleteCategory(e, ci);
    return true;
  }

  function handleShopCardClick(item) {
    const pm = getActivePickState();
    if (!pm || !item) return false;
    const e = store.currentEntry();
    if (!e || !e.parsed) return false;

    if (pm.mode === 'add') {
      const used = store.usedItemMap(e);
      const where = used.get(Number(item.id));
      if (where) {
        const whereCat = store.catsOf(e.build)[where.ci];
        const pmCat = store.catsOf(e.build)[pm.ci];
        const isCacheWhere = isCacheCategory(whereCat);
        const onPlan = advancedCtrl.getAllPlanItemIds(e).has(Number(item.id));
        if (!isCacheWhere) {
          const origMod = whereCat && store.modsOf(whereCat)[where.mi];
          const modCopy = (onPlan && origMod) ? JSON.parse(JSON.stringify(origMod)) : null;
          const liveWhereCi = store.catsOf(e.build).indexOf(whereCat);
          if (liveWhereCi >= 0) {
            store.removeModFromCategory(e, liveWhereCi, where.mi);
          }
          if (modCopy) {
            migrateModsToCache(e.build, [modCopy]);
            store.markDirty();
          }
          audio?.playModActivate(item);
          if (modCopy) {
            showToast(
              whereCat === pmCat
                ? `已从当前类别移出「${item.name}」，因高级路线仍在使用已转存至 Cache 类别`
                : `已从「${where.catName}」移除「${item.name}」，因高级路线仍在使用已转存至 Cache 类别`,
              'info',
              3200,
            );
          } else if (whereCat === pmCat) {
            showToast(`已从当前类别移出「${item.name}」`);
          } else {
            showToast(`已从「${where.catName}」类别移除此装备`);
          }
          renderAll();
          return true;
        }
        const syncRes = advancedCtrl.removeAidFromBuildSync(e, item.id);
        if (!syncRes.ok) {
          showToast(syncRes.message, 'err', 3600);
          return true;
        }
        const liveWhereCi = store.catsOf(e.build).indexOf(whereCat);
        if (liveWhereCi >= 0) {
          store.removeModFromCategory(e, liveWhereCi, where.mi);
        }
        cleanupEmptyCacheCategory(e, whereCat);
        audio?.playModActivate(item);
        if (whereCat === pmCat) {
          showToast(`已从当前类别移出「${item.name}」`);
        } else {
          showToast(`已从「${where.catName}」类别移除此装备`);
        }
        renderAll();
        return true;
      }
      if (isItemDisabledForHero(e, item)) {
        showToast(`当前英雄无法使用「${item.name}」`, 'err');
        return true;
      }
      const res = store.addModToCategory(e, pm.ci, item.id);
      if (res.ok) {
        audio?.playModActivate(item);
        store.focusMod(pm.ci, res.mi);
        showToast(`已添加「${item.name}」`, 'ok');
        renderAll();
      } else {
        showToast(res.reason, 'err');
      }
      return true;
    }

    // replace mode
    if (isItemDisabledForHero(e, item)) {
      showToast(`当前英雄无法使用「${item.name}」`, 'err');
      return true;
    }
    const targetCat = store.catsOf(e.build)[pm.ci];
    const oldMod = targetCat && store.modsOf(targetCat)[pm.mi];
    if (!oldMod) {
      showToast('槽位不存在', 'err');
      return true;
    }
    const used = store.usedItemMap(e);
    const dup = used.get(Number(item.id));
    if (dup && !(dup.ci === pm.ci && dup.mi === pm.mi)) {
      showToast(`「${item.name}」已存在于「${dup.catName}」，不可重复替换`, 'err');
      return true;
    }
    const oldAid = Number(oldMod.ability_id);
    const changingAid = oldAid !== Number(item.id);
    const isCacheTarget = isCacheCategory(targetCat);
    const oldOnPlan = changingAid && advancedCtrl.getAllPlanItemIds(e).has(oldAid);

    if (changingAid && isCacheTarget) {
      const syncRes = advancedCtrl.removeAidFromBuildSync(e, oldAid);
      if (!syncRes.ok) {
        showToast(syncRes.message, 'err', 3600);
        return true;
      }
      const liveCi = store.catsOf(e.build).indexOf(targetCat);
      const res = store.replaceModInCategory(e, liveCi, pm.mi, item.id, item);
      if (!res.ok) {
        showToast(res.reason, 'err');
        return true;
      }
      audio?.playModActivate(item);
      S.pickMode = null;
      showToast(`已替换为「${item.name}」`, 'ok');
      renderAll();
      return true;
    }

    const oldModCopy = (oldOnPlan && !isCacheTarget) ? JSON.parse(JSON.stringify(oldMod)) : null;
    const res = store.replaceModInCategory(e, pm.ci, pm.mi, item.id, item, { resetMeta: !!oldModCopy });
    if (!res.ok) {
      if (res.existing) {
        showToast(`「${item.name}」已存在于「${res.existing.catName}」，不可重复替换`, 'err');
      } else {
        showToast(res.reason, 'err');
      }
      return true;
    }
    if (oldModCopy) {
      migrateModsToCache(e.build, [oldModCopy]);
      store.markDirty();
      const oldItem = itemById.get(String(oldAid));
      showToast(`已替换为「${item.name}」，原「${oldItem ? oldItem.name : ('#' + oldAid)}」仍在高级路线中已转存至 Cache 类别`, 'info', 3400);
    } else {
      showToast(`已替换为「${item.name}」`, 'ok');
    }
    audio?.playModActivate(item);
    S.pickMode = null;
    renderAll();
    return true;
  }

  // ---- Context Menu (Sidebar build item) ----
  let ctxCloseHook = null;

  function closeContextMenu() {
    if (els.ctxMenu) els.ctxMenu.hidden = true;
    ctxCloseHook = null;
  }

  function openCustomContextMenu(items, x, y) {
    if (!els.ctxMenu || !Array.isArray(items) || !items.length) return;
    els.ctxMenu.innerHTML = items.map((it, idx) => {
      if (it.separator) return '<div class="ctx-sep"></div>';
      const hasSub = Array.isArray(it.children) && it.children.length > 0;
      const cls = ['ctx-item'];
      if (it.danger) cls.push('danger');
      if (it.disabled) cls.push('disabled');
      if (hasSub) {
        cls.push('ctx-has-sub');
        const subHtml = it.children.map((ch, sIdx) => {
          const sCls = ['ctx-item'];
          if (ch.danger) sCls.push('danger');
          if (ch.disabled) sCls.push('disabled');
          const subTitle = ch.title ? ` title="${esc(ch.title)}"` : '';
          return `<div class="${sCls.join(' ')}" data-cidx="${idx}" data-sidx="${sIdx}"${subTitle}>${esc(ch.label)}</div>`;
        }).join('');
        return `<div class="${cls.join(' ')}" data-cidx="${idx}"><span>${esc(it.label)}</span><span class="ctx-arrow">›</span><div class="ctx-submenu">${subHtml}</div></div>`;
      }
      const titleAttr = it.title ? ` title="${esc(it.title)}"` : '';
      return `<div class="${cls.join(' ')}" data-cidx="${idx}"${titleAttr}>${esc(it.label)}</div>`;
    }).join('');
    positionMenu(els.ctxMenu, x, y);
    // 若靠近视口右缘，让子菜单向左展开防截断
    const menuRect = els.ctxMenu.getBoundingClientRect();
    for (const sub of els.ctxMenu.querySelectorAll('.ctx-submenu')) {
      if (menuRect.right + 220 > window.innerWidth) {
        sub.style.left = 'auto';
        sub.style.right = 'calc(100% - 2px)';
      } else {
        sub.style.left = '';
        sub.style.right = '';
      }
    }
    els.ctxMenu.onclick = (ev) => {
      const mi = ev.target.closest('.ctx-item[data-cidx]');
      if (!mi || mi.classList.contains('disabled')) return;
      const item = items[Number(mi.dataset.cidx)];
      if (mi.dataset.sidx != null) {
        const subItem = item && Array.isArray(item.children) ? item.children[Number(mi.dataset.sidx)] : null;
        closeContextMenu();
        if (subItem && typeof subItem.onClick === 'function') subItem.onClick();
        return;
      }
      if (item && Array.isArray(item.children) && item.children.length > 0) return;
      closeContextMenu();
      if (item && typeof item.onClick === 'function') item.onClick();
    };
  }

  function positionMenu(el, x, y) {
    el.hidden = false;
    el.style.left = '0px';
    el.style.top = '0px';
    const w = el.offsetWidth || 180;
    const h = el.offsetHeight || 120;
    el.style.left = `${Math.max(6, Math.min(x, window.innerWidth - w - 8))}px`;
    el.style.top = `${Math.max(6, Math.min(y, window.innerHeight - h - 8))}px`;
  }

  function openBuildContextMenu(entry, x, y) {
    if (!els.ctxMenu || !entry) return;
    const canEdit = !!entry.build;
    const subs = store.heroCatalog(S.onlyOfficial)
      .filter((h) => h.heroField !== entry.heroId)
      .sort(heroCmpRaw)
      .map((h) => {
        const d = store.heroLabelOf(h);
        return `<div class="ctx-item" data-send-hero="${h.heroField}"><span>${esc(d.label)}</span><span class="ctx-sub-lbl">${esc(d.en)}</span></div>`;
      }).join('');

    els.ctxMenu.innerHTML = `
      <div class="ctx-item${canEdit ? '' : ' disabled'}" data-bact="copy">复制配装</div>
      <div class="ctx-item ctx-has-sub${canEdit ? '' : ' disabled'}"><span>复制并发送到其他英雄</span><span class="ctx-arrow">›</span><div class="ctx-submenu">${subs}</div></div>
      <div class="ctx-item danger" data-bact="delete">删除配装</div>`;

    positionMenu(els.ctxMenu, x, y);
    els.ctxMenu.onclick = async (ev) => {
      const mi = ev.target.closest('.ctx-item');
      if (!mi || mi.classList.contains('disabled')) return;
      const sendTo = mi.dataset.sendHero;
      if (sendTo != null) {
        closeContextMenu();
        const cloned = store.cloneBuildToHero(entry, Number(sendTo));
        if (!cloned) return;
        advancedCtrl.clearSkillMarksForEntry(cloned);
        const targetLabel = cloned.heroZh || cloned.heroEn || cloned.heroName;
        renderAll();
        showToast(`已复制并发送到「${targetLabel}」（已清空技能加点顺序与强化技能指向）`, 'ok', 4200);
        return;
      }
      const act = mi.dataset.bact;
      closeContextMenu();
      if (act === 'copy') {
        store.cloneBuild(entry);
        renderAll();
        showToast('已复制新配装', 'ok');
      } else if (act === 'delete') {
        const ok = await askConfirm(`确定删除「${entry.title || '#' + entry.buildId}」？保存后生效。`, '删除配装');
        if (!ok) return;
        store.deleteBuild(entry.key);
        renderAll();
      }
    };
  }

  // ---- File / Profile / Backup / New Build Actions ----
  async function handleOpenFileDialog() {
    store.setStatus('正在检测 Steam 账号…', '');
    renderStatus();
    let data;
    try {
      data = await store.fetchProfiles();
    } catch {
      store.setStatus('无法读取 Steam 账号列表', 'err');
      renderStatus();
      return;
    }
    if (data.error) {
      store.setStatus(data.error, 'err');
      renderStatus();
      return;
    }
    const rows = (data.accounts || []).map((a) => ({
      label: `${a.persona || '未知用户'} (${a.steamId3})`,
      sub: a.exists ? '已有配装文件' : '尚未生成配装文件（先在游戏里打开一次配装界面）',
      file: a.file,
      exists: a.exists,
    }));
    rows.push({ label: '浏览本机文件…', sub: '打开系统文件选择框选择 cached_hero_builds.kv3', browse: true });

    store.setStatus(data.accounts && data.accounts.length ? `检测到 ${data.accounts.length} 个 Steam 账号` : '可手动浏览配装文件', 'ok');
    renderStatus();

    openSelectDialog('选择配装文件', rows, async (idx) => {
      const row = rows[idx];
      if (row.browse) {
        try {
          const jb = await store.browseFile();
          if (jb.error) { store.setStatus(jb.error, 'err'); renderStatus(); return; }
          if (jb.cancelled) return;
          if (S.dirty && !(await askConfirm('当前有未保存修改，确定丢弃并切换文件？', '丢弃修改'))) return;
          await reloadFrom(jb.file, { playSound: true });
        } catch {
          store.setStatus('打开系统文件选择框失败', 'err');
          renderStatus();
        }
        return;
      }
      if (!row.exists) {
        store.setStatus('该账号尚未生成配装文件：' + row.file, 'err');
        renderStatus();
        return;
      }
      if (S.dirty && !(await askConfirm('当前有未保存修改，确定丢弃并切换文件？', '丢弃修改'))) return;
      await reloadFrom(row.file, { playSound: true });
    });
  }

  async function handlePickBackupDir() {
    let j;
    try {
      j = await store.pickBackupFolder();
    } catch {
      store.setStatus('无法打开文件夹选择框', 'err');
      renderStatus();
      return;
    }
    if (j.error) { store.setStatus(j.error, 'err'); renderStatus(); return; }
    if (j.cancelled) return;
    const cur = (S.model && S.model.backupDir) ? S.model.backupDir : '(默认备份目录)';
    const ok = await askConfirm(`把备份文件夹从：\n${cur}\n\n改为：\n${j.dir}\n\n旧备份文件会自动迁移至新路径。`, '设置备份路径');
    if (!ok) return;
    const j2 = await store.setBackupDir(j.dir);
    if (j2.error) { store.setStatus(j2.error, 'err'); renderStatus(); return; }
    if (S.model) S.model.backupDir = j2.dir;
    let extra = j2.unchanged ? '（路径未变化）' : (j2.migrated ? ` · 已迁移 ${j2.migrated} 个备份` : '');
    if (j2.skipped) extra += ` · ${j2.skipped} 个迁移失败`;
    store.setStatus(`备份路径已设为 ${j2.dir}${extra}`, 'ok');
    renderStatus();
  }

  async function handleSave() {
    if (!S.model || !S.dirty) return;
    const counts = {};
    for (const e of S.model.entries) counts[e.section] = (counts[e.section] || 0) + 1;
    const summary = Object.keys(counts).map((k) => `${k} ${counts[k]} 条`).join('、');
    const bdir = (S.model && S.model.backupDir) ? S.model.backupDir : '默认备份目录';
    const ok = await askConfirm(
      `即将写入：\n${S.model.file}\n\n${summary}（共 ${S.model.entries.length} 条）\n原文件会先备份至：\n${bdir}\n请确认 Deadlock 游戏已关闭。\n\n确定保存？`,
      '保存到游戏存档',
    );
    if (!ok) return;
    renderStatus();
    try {
      await store.saveAll();
      audio?.playFileSave();
      renderAll();
      showToast('已保存并校验写入', 'ok');
    } catch (err) {
      renderStatus();
      await askConfirm(err.message, '保存未执行');
    }
  }

  async function handleNewBuildPrompt(presetHeroId = null) {
    if (presetHeroId != null) {
      store.createNewBuild(Number(presetHeroId));
      switchTab('builds');
      renderAll();
      showToast('已创建新配装', 'ok');
      return;
    }
    const heroes = store.heroCatalog(S.onlyOfficial).slice().sort(heroCmpRaw);
    const rows = heroes.map((h) => {
      const d = store.heroLabelOf(h);
      return { label: d.label, sub: d.en ? `${d.en} · #${d.id}` : `#${d.id}`, id: d.id };
    });
    openSelectDialog('新建配装：选择英雄', rows, (idx) => {
      store.createNewBuild(rows[idx].id);
      switchTab('builds');
      renderAll();
      showToast(`已为「${rows[idx].label}」新建配装`, 'ok');
    });
  }

  async function reloadFrom(file = '', { playSound = false, preserveCurrent = false } = {}) {
    const prevEntry = preserveCurrent ? store.currentEntry() : null;
    const prevMatch = prevEntry
      ? { buildId: Number(prevEntry.buildId), heroId: Number(prevEntry.heroId) }
      : null;
    const prevDockOpen = preserveCurrent ? !!S.skillDockOpen : false;
    const prevAdvMode = preserveCurrent ? !!advancedModeOn : false;
    try {
      flushPendingUiPersist();
      await store.loadFile(file);
      if (S.advancedUi) {
        advancedModeOn = S.advancedUi.enabled === true;
        advancedCtrl.applyPersistedConfig(S.advancedUi);
      }
      if (S.audioUi && audio && typeof audio.hydrate === 'function') {
        audio.hydrate(S.audioUi);
      }
      if (prevMatch) {
        const matched = store.visibleEntries().find(
          (e) => Number(e.buildId) === prevMatch.buildId && Number(e.heroId) === prevMatch.heroId
        );
        if (matched) {
          store.selectEntry(matched.key);
          S.skillDockOpen = prevDockOpen;
          if (prevDockOpen) advancedModeOn = prevAdvMode;
        }
      }
      if (playSound) audio?.playFileOpen();
      applyTheme(S.theme, { persist: false });
      if (S.model && S.model.appVersion && !updateState.currentVersion) {
        updateState.currentVersion = S.model.appVersion;
      }
      favDropdownOpen = false;
      advancedCtrl.syncPlanFromEntry(store.currentEntry());
      renderAll();
      renderUpdateUi();
      if (!updateAutoChecked) {
        updateAutoChecked = true;
        if (hasDesktopUpdater) sendDesktopMessage({ type: 'updater:getState' });
        if (S.autoCheckUpdate !== false) {
          setTimeout(() => {
            if (S.autoCheckUpdate !== false) triggerUpdateCheck({ manual: false });
          }, 2500);
        }
      }
    } catch (err) {
      store.setStatus('加载存档失败：' + err.message, 'err');
      renderStatus();
    }
  }

  function renderAll() {
    renderStatus();
    applyPanelsState();
    renderSidebar();
    renderBuildsCanvas();
    renderInspector();
    renderSkillDock();
    syncShopPickHighlights();
  }

  // ---- Event Wiring ----
  function wireEvents() {
    // Modal
    els.modalOk?.addEventListener('click', () => closeModal(true));
    els.modalCancel?.addEventListener('click', () => closeModal(false));
    els.modalClose?.addEventListener('click', () => closeModal(false));
    els.modalBackdrop?.addEventListener('click', (ev) => {
      if (ev.target === els.modalBackdrop) closeModal(false);
    });

    // Global keydown & context dismissal
    const isTextEditingTarget = (el) => {
      if (!el || el.nodeType !== 1) return false;
      if (el.isContentEditable) return true;
      const tag = el.tagName;
      if (tag === 'TEXTAREA') return !el.readOnly && !el.disabled;
      if (tag === 'INPUT') {
        const type = String(el.type || 'text').toLowerCase();
        return ['text', 'search', 'number', 'url', 'email', 'password', 'tel'].includes(type) && !el.readOnly && !el.disabled;
      }
      return false;
    };

    document.addEventListener('keydown', (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.isComposing) {
        const k = ev.key.toLowerCase();
        if (k === 's') {
          ev.preventDefault();
          handleSave();
          return;
        }
        const isUndo = k === 'z' && !ev.shiftKey;
        const isRedo = (k === 'y' && !ev.shiftKey) || (k === 'z' && ev.shiftKey);
        if (isUndo || isRedo) {
          if (els.modalBackdrop && !els.modalBackdrop.hidden) return;
          if (els.tagPickerModal && !els.tagPickerModal.hidden) return;
          if (isTextEditingTarget(ev.target) || isTextEditingTarget(document.activeElement)) return;
          const e = store.currentEntry();
          if (!e || !e.parsed || !e.build) return;
          if (!S.editMode) {
            if (isUndo && store.canUndo(e)) {
              ev.preventDefault();
              showToast('当前为预览模式，请先点击「编辑出装」后再撤回', 'info', 2800);
            } else if (isRedo && store.canRedo(e)) {
              ev.preventDefault();
              showToast('当前为预览模式，请先点击「编辑出装」后再重做', 'info', 2800);
            }
            return;
          }
          ev.preventDefault();
          if (isUndo) {
            if (store.undo()) {
              tooltip.hide();
              abilityTooltip.hide();
              advancedCtrl.syncPlanFromEntry(store.currentEntry());
              renderAll();
              showToast('已撤回', 'info', 1400);
            } else {
              showToast('没有可撤回的操作', 'info', 1600);
            }
          } else if (store.redo()) {
            tooltip.hide();
            abilityTooltip.hide();
            advancedCtrl.syncPlanFromEntry(store.currentEntry());
            renderAll();
            showToast('已重做', 'info', 1400);
          } else {
            showToast('没有可重做的操作', 'info', 1600);
          }
          return;
        }
      }
      if (ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && ev.key === 'Enter' && !ev.isComposing) {
        if (window.chrome && window.chrome.webview) return;
        if (!document.fullscreenEnabled) return;
        ev.preventDefault();
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          document.documentElement.requestFullscreen().catch(() => {});
        }
        return;
      }
      if (ev.key === 'Escape') {
        if (ev.defaultPrevented) return;
        if (els.modalBackdrop && !els.modalBackdrop.hidden) { closeModal(false); return; }
        if (els.tagPickerModal && !els.tagPickerModal.hidden) { els.tagPickerModal.hidden = true; return; }
        if (els.themePop && !els.themePop.hidden) { setThemePopOpen(false); return; }
        if (els.updatePop && !els.updatePop.hidden) { setUpdatePopOpen(false); return; }
        if (els.ctxMenu && !els.ctxMenu.hidden) { closeContextMenu(); return; }
        if (favDropdownOpen) { favDropdownOpen = false; renderBuildsCanvas(); return; }
        if (window.__dbeFullScreen && window.chrome && window.chrome.webview) {
          ev.preventDefault();
          window.chrome.webview.postMessage({ type: 'exitFullscreen' });
          return;
        }
        if (S.skillDockOpen) { setSkillDockOpen(false); return; }
        if (getActivePickState()) {
          S.pickMode = null;
          store.focusBuild();
          renderAll();
        }
      }
    });
    document.addEventListener('mousedown', (ev) => {
      if (els.ctxMenu && !els.ctxMenu.hidden && !ev.target.closest('#ctxMenu')) closeContextMenu();
      if (els.themePop && !els.themePop.hidden && !ev.target.closest('#themeCtrl')) setThemePopOpen(false);
      if (els.updatePop && !els.updatePop.hidden && !ev.target.closest('#updateCtrl') && !ev.target.closest('#updatePop')) setUpdatePopOpen(false);
      if (favDropdownOpen && !ev.target.closest('.build-fav-dropdown') && !ev.target.closest('[data-act="toggle-fav-dropdown"]')) {
        favDropdownOpen = false;
        renderBuildsCanvas();
      }
    });
    window.addEventListener('blur', closeContextMenu);
    window.addEventListener('pagehide', () => {
      flushPendingUiPersist({ beacon: true });
    });
    window.addEventListener('beforeunload', (ev) => {
      flushPendingUiPersist({ beacon: true });
      if (S.dirty) {
        ev.preventDefault();
        ev.returnValue = '';
      }
    });

    // Top bar actions
    els.pickFileBtn?.addEventListener('click', handleOpenFileDialog);
    els.reloadBtn?.addEventListener('click', async () => {
      if (S.dirty && !(await askConfirm('确定重新加载并丢弃所有未保存的修改？', '重新加载'))) return;
      reloadFrom((S.model && S.model.file) || '', { playSound: true, preserveCurrent: true });
    });
    els.saveBtn?.addEventListener('click', handleSave);
    els.backupDirBtn?.addEventListener('click', handlePickBackupDir);
    els.themeBtn?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const willOpen = !!(els.themePop && els.themePop.hidden);
      setThemePopOpen(willOpen);
    });
    els.themePop?.addEventListener('click', (ev) => {
      const opt = ev.target.closest('.theme-opt[data-theme-choice]');
      if (!opt) return;
      ev.stopPropagation();
      const next = opt.dataset.themeChoice;
      applyTheme(next, { persist: true });
      setThemePopOpen(false);
    });
    if (hasDesktopUpdater && window.chrome.webview.addEventListener) {
      window.chrome.webview.addEventListener('message', (ev) => {
        const msg = ev && ev.data;
        if (msg && msg.type === 'updater:state' && msg.payload) {
          applyIncomingUpdateState(msg.payload, { silentAuto: !updatePopOpen });
        }
      });
    }
    els.updateBtn?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      setUpdatePopOpen(!updatePopOpen);
    });
    els.updatePop?.addEventListener('change', (ev) => {
      const chk = ev.target.closest('input[data-upd-act="auto-check"]');
      if (!chk) return;
      S.autoCheckUpdate = !!chk.checked;
      store.persistUi();
    });
    els.updatePop?.addEventListener('click', async (ev) => {
      const link = ev.target.closest('a[data-upd-act="open-release"]');
      if (link && hasDesktopUpdater) {
        ev.preventDefault();
        sendDesktopMessage({ type: 'updater:openUrl', url: link.href });
        return;
      }
      const btn = ev.target.closest('[data-upd-act]');
      if (!btn || btn.tagName === 'INPUT' || btn.tagName === 'A') return;
      ev.stopPropagation();
      const act = btn.dataset.updAct;
      if (act === 'check') {
        if (S.ignoredUpdateVersion) {
          S.ignoredUpdateVersion = '';
          store.persistUi();
        }
        triggerUpdateCheck({ manual: true });
      } else if (act === 'download') {
        sendDesktopMessage({ type: 'updater:download' });
      } else if (act === 'cancel') {
        sendDesktopMessage({ type: 'updater:cancel' });
      } else if (act === 'toggle-notes') {
        updateNotesExpanded = !updateNotesExpanded;
        renderUpdateUi();
      } else if (act === 'ignore') {
        if (updateState.latestVersion) {
          S.ignoredUpdateVersion = normalizeVersion(updateState.latestVersion);
          store.persistUi();
          renderUpdateUi();
          showToast(`已忽略 v${S.ignoredUpdateVersion} 提示（手动检查可恢复）`, 'info', 2600);
        }
      } else if (act === 'install') {
        if (S.dirty) {
          const ok = await askConfirm('当前有未保存的配装更改。建议先取消并保存再更新。\n\n仍要立即重启并安装更新吗？', '未保存提醒');
          if (!ok) return;
        }
        sendDesktopMessage({ type: 'updater:install' });
      }
    });
    els.helpBtn?.addEventListener('click', openHelpDialog);
    audio?.onChange((snap) => {
      if (!snap || snap.fromHydrate) return;
      S.audioUi = { volume: Number(snap.volume), muted: !!snap.rawMuted };
      schedulePersistAudioUi();
    });

    // Sidebars collapse/expand
    els.sideToggle?.addEventListener('click', () => {
      S.sideCollapsed = !S.sideCollapsed;
      applyPanelsState();
      store.persistUi();
    });
    els.inspectorToggle?.addEventListener('click', () => {
      S.inspectorCollapsed = !S.inspectorCollapsed;
      applyPanelsState();
    });

    // Left sidebar filters & list
    els.heroSearch?.addEventListener('input', () => {
      S.filter = els.heroSearch.value;
      renderSidebar();
    });
    els.onlyOfficialChk?.addEventListener('change', () => {
      S.onlyOfficial = els.onlyOfficialChk.checked;
      renderSidebar();
      store.persistUi();
    });
    els.onlyWithBuildsChk?.addEventListener('change', () => {
      S.onlyWithBuilds = els.onlyWithBuildsChk.checked;
      renderSidebar();
      store.persistUi();
    });
    els.sortHeroBtn?.addEventListener('click', () => {
      S.heroSort = (S.heroSort + 1) % 4;
      renderSidebar();
      store.persistUi();
    });
    els.sortBuildBtn?.addEventListener('click', () => {
      S.buildSort = (S.buildSort + 1) % 4;
      renderSidebar();
      store.persistUi();
    });
    els.newBuildBtn?.addEventListener('click', () => handleNewBuildPrompt(null));

    els.heroList?.addEventListener('toggle', (ev) => {
      const d = ev.target;
      if (!d || !d.classList || !d.classList.contains('hero-group')) return;
      const key = d.dataset.hero;
      if (d.open) S.openGroups[key] = true;
      else delete S.openGroups[key];
      store.persistUi();
    }, true);

    els.heroList?.addEventListener('click', (ev) => {
      const favBtn = ev.target.closest('[data-fav]');
      if (favBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        const target = store.entryByKey(favBtn.dataset.fav);
        if (target) {
          store.toggleFav(target);
          renderAll();
        }
        return;
      }
      const newBtn = ev.target.closest('[data-new-hero]');
      if (newBtn) {
        handleNewBuildPrompt(Number(newBtn.dataset.newHero));
        return;
      }
      const row = ev.target.closest('.build-item');
      if (!row) return;
      store.selectEntry(row.dataset.key);
      favDropdownOpen = false;
      if (getActiveTab() !== 'builds') switchTab('builds');
      renderAll();
    });

    els.heroList?.addEventListener('contextmenu', (ev) => {
      const row = ev.target.closest('.build-item');
      if (!row) return;
      ev.preventDefault();
      const target = store.entryByKey(row.dataset.key);
      if (target) openBuildContextMenu(target, ev.clientX, ev.clientY);
    });

    // Center Builds canvas interactions
    els.viewBuilds?.addEventListener('scroll', (ev) => {
      if (ev.target && ev.target.id === 'buildCatContainer') {
        savedBuildsScrollTop = ev.target.scrollTop;
      }
    }, true);
    els.viewBuilds?.addEventListener('click', async (ev) => {
      const e = store.currentEntry();

      const tagPick = ev.target.closest('[data-act="tag-pick"]');
      if (tagPick) {
        if (!S.editMode) return;
        openTagPicker(Number(tagPick.dataset.slot));
        return;
      }

      const pickBuild = ev.target.closest('[data-pick-build]');
      if (pickBuild) {
        store.selectEntry(pickBuild.dataset.pickBuild);
        favDropdownOpen = false;
        renderAll();
        return;
      }

      const actEl = ev.target.closest('[data-act]');
      if (actEl) {
        const act = actEl.dataset.act;
        if (act === 'new-build') { handleNewBuildPrompt(null); return; }
        if (!e) return;
        if (act === 'toggle-cur-fav') { store.toggleFav(e); renderAll(); return; }
        if (act === 'toggle-fav-dropdown') { favDropdownOpen = !favDropdownOpen; renderBuildsCanvas(); return; }
        if (act === 'toggle-edit-mode') {
          toggleEditMode();
          return;
        }
        if (act === 'cancel-edit-mode') {
          if (store.cancelEditMode()) {
            advancedCtrl.syncPlanFromEntry(store.currentEntry());
            renderAll();
            showToast('已取消本次编辑改动', 'info');
          }
          return;
        }
        if (act === 'compact-all') { if (!S.editMode) return; store.compactAllCategories(e); renderBuildsCanvas(); renderInspector(); renderStatus(); return; }
        if (act === 'cat-add') { if (!S.editMode) return; S.pickMode = null; store.addCategory(e); expandInspectorIfCollapsed(); renderAll(); return; }
        if (act === 'delete-cur-build') {
          const ok = await askConfirm(`确定删除「${e.title || '#' + e.buildId}」？保存后生效。`, '删除只读配装');
          if (ok) { store.deleteBuild(e.key); renderAll(); }
          return;
        }
        if (act === 'cat-compact') {
          if (!S.editMode) return;
          const ci = Number(actEl.dataset.ci);
          store.compactCategory(store.catsOf(e.build)[ci]);
          store.markDirty();
          renderBuildsCanvas();
          renderInspector();
          renderStatus();
          return;
        }
        if (act === 'cat-del') {
          if (!S.editMode) return;
          const ci = Number(actEl.dataset.ci);
          const cats = store.catsOf(e.build);
          const cat = cats[ci];
          const isCacheCat = isCacheCategory(cat);
          const hadAbeData = !!(cat && ABE_ANY_RE.test(String(cat.description || '')));
          const dispName = store.displayCategoryName(cat && cat.name) || '未命名';
          const modCount = (cat && store.modsOf(cat).length) || 0;
          const confirmMsg = hadAbeData
            ? `删除该 Cache 类别将同时清空高级编辑器路线数据，确定删除「${dispName}」（含 ${modCount} 件装备）？`
            : `确定删除类别「${dispName}」（含 ${modCount} 件装备）？`;
          const ok = await askConfirm(confirmMsg, '删除类别');
          if (!ok) return;
          if (!isCacheCat && cat) {
            const planIds = advancedCtrl.getAllPlanItemIds(e);
            const toMigrate = store.modsOf(cat)
              .filter((m) => m && planIds.has(Number(m.ability_id)))
              .map((m) => JSON.parse(JSON.stringify(m)));
            const liveCi = store.catsOf(e.build).indexOf(cat);
            if (liveCi >= 0) {
              store.deleteCategory(e, liveCi);
            }
            if (toMigrate.length > 0) {
              const mRes = migrateModsToCache(e.build, toMigrate);
              store.markDirty();
              showToast(`已删除类别「${dispName}」（其中 ${mRes.migratedCount} 件高级路线装备已转存至 Cache 类别）`, 'info', 3400);
            }
            renderAll();
            return;
          }
          const liveCi = store.catsOf(e.build).indexOf(cat);
          if (liveCi >= 0) {
            store.deleteCategory(e, liveCi);
          }
          if (isCacheCat) {
            if (hadAbeData) {
              writePlanToBuild(e.build, createEmptyPlan());
            }
            advancedCtrl.syncPlanFromEntry(e);
          }
          renderAll();
          return;
        }
      }

      // Focus mod card or category
      if (e && e.parsed && S.editMode) {
        const modEntry = ev.target.closest('.build-mod-entry');
        if (modEntry) {
          if ((ev.ctrlKey || ev.metaKey || ev.shiftKey) && isAdvReplaceSelectActive()) {
            const cat = store.catsOf(e.build)[Number(modEntry.dataset.ci)];
            const mod = cat && store.modsOf(cat)[Number(modEntry.dataset.mi)];
            const shopItem = mod && itemById.get(String(mod.ability_id));
            if (shopItem) {
              ev.preventDefault();
              ev.stopPropagation();
              advancedCtrl.handleSourceItemMultiSelect(e, shopItem, ev, resolveSourceScopeInfo(ev));
              return;
            }
          }
          S.pickMode = null;
          store.focusMod(Number(modEntry.dataset.ci), Number(modEntry.dataset.mi));
          expandInspectorIfCollapsed();
          renderBuildsCanvas();
          renderInspector();
          syncShopPickHighlights();
          return;
        }
        const catEl = ev.target.closest('.build-cat');
        if (catEl) {
          S.pickMode = null;
          store.focusCategory(Number(catEl.dataset.ci));
          expandInspectorIfCollapsed();
          renderBuildsCanvas();
          renderInspector();
          syncShopPickHighlights();
          return;
        }
        if (ev.target.closest('#buildCatContainer')) {
          if (S.selection.type !== 'build' || S.pickMode) {
            S.pickMode = null;
            store.focusBuild();
            renderBuildsCanvas();
            renderInspector();
            syncShopPickHighlights();
          }
        }
      }
    });

    // Drag & drop for mod cards and categories (with live-preview rearranging & remove SFX)
    const syncCatWrapEmptyState = (wrapEl) => {
      if (!wrapEl) return;
      wrapEl.classList.toggle('is-empty', !wrapEl.querySelector('.build-mod-entry'));
    };

    const restoreDraggedModToOrigin = () => {
      if (!dragModEl || !dragModOrigin || !dragModOrigin.parent) return;
      const oldParent = dragModEl.parentElement;
      const { parent, nextSibling } = dragModOrigin;
      if (dragModEl.parentElement !== parent || dragModEl.nextSibling !== nextSibling) {
        parent.insertBefore(dragModEl, (nextSibling && nextSibling.parentElement === parent) ? nextSibling : null);
        syncCatWrapEmptyState(oldParent);
        syncCatWrapEmptyState(parent);
      }
      dragModPreview = null;
    };

    const computeCatInsertIdx = (targetCat, targetModsWrap, targetMod, clientX, clientY) => {
      if (!targetModsWrap) return 0;
      if (targetMod && targetMod === dragModEl) return null;
      const others = Array.from(targetModsWrap.querySelectorAll('.build-mod-entry')).filter((el) => el !== dragModEl);
      if (!others.length) return 0;
      if (targetMod) {
        const rect = targetMod.getBoundingClientRect();
        const idx = others.indexOf(targetMod);
        if (idx >= 0) {
          return clientX >= (rect.left + rect.width * 0.5) ? idx + 1 : idx;
        }
      }
      for (let i = 0; i < others.length; i++) {
        const r = others[i].getBoundingClientRect();
        if (clientY < r.top || (clientY <= r.bottom && clientX < (r.left + r.width * 0.5))) {
          return i;
        }
      }
      void targetCat;
      return others.length;
    };

    const resetModDragState = () => {
      dragModPayload = null;
      dragModEl = null;
      dragModOrigin = null;
      dragModPreview = null;
      dragModDropped = false;
    };

    els.viewBuilds?.addEventListener('dragstart', (ev) => {
      if (!S.editMode) { ev.preventDefault(); return; }
      const catDrag = ev.target.closest('[data-cat-drag]');
      if (catDrag) {
        dragCatIndex = Number(catDrag.dataset.catDrag);
        resetModDragState();
        tooltip.hide();
        clearRelationHighlight();
        ev.dataTransfer.effectAllowed = 'move';
        ev.dataTransfer.setData('text/plain', 'cat:' + dragCatIndex);
        return;
      }
      const modEl = ev.target.closest('.build-mod-entry');
      if (modEl) {
        dragModPayload = { ci: Number(modEl.dataset.ci), mi: Number(modEl.dataset.mi) };
        dragModEl = modEl;
        dragModOrigin = { parent: modEl.parentElement, nextSibling: modEl.nextSibling };
        dragModPreview = { toCi: dragModPayload.ci, insertIdx: dragModPayload.mi };
        dragModDropped = false;
        dragCatIndex = -1;
        tooltip.hide();
        clearRelationHighlight();
        ev.dataTransfer.effectAllowed = 'move';
        ev.dataTransfer.setData('text/plain', `mod:${dragModPayload.ci}:${dragModPayload.mi}`);
        modEl.classList.add('dragging');
      }
    });

    els.viewBuilds?.addEventListener('dragend', () => {
      const needRestore = !!(dragModPayload && !dragModDropped);
      resetModDragState();
      dragCatIndex = -1;
      for (const el of els.viewBuilds.querySelectorAll('.drag-over, .dragging, .dragging-remove')) {
        el.classList.remove('drag-over', 'dragging', 'dragging-remove');
      }
      if (needRestore) renderBuildsCanvas();
    });

    els.viewBuilds?.addEventListener('dragover', (ev) => {
      if (dragCatIndex >= 0) {
        const catTarget = ev.target.closest('.build-cat');
        const containerTarget = ev.target.closest('#buildCatContainer');
        if (!catTarget && !containerTarget) return;
        ev.preventDefault();
        for (const el of els.viewBuilds.querySelectorAll('.build-cat.drag-over')) el.classList.remove('drag-over');
        if (catTarget) catTarget.classList.add('drag-over');
        return;
      }
      if (dragModPayload && dragModEl) {
        const targetMod = ev.target.closest('.build-mod-entry');
        const targetCat = ev.target.closest('.build-cat');
        if (!targetCat) return;
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
        dragModEl.classList.remove('dragging-remove');
        for (const el of els.viewBuilds.querySelectorAll('.drag-over')) el.classList.remove('drag-over');
        targetCat.classList.add('drag-over');

        const toCi = Number(targetCat.dataset.ci);
        const targetModsWrap = targetCat.querySelector('.build-cat-mods');
        const insertIdx = computeCatInsertIdx(targetCat, targetModsWrap, targetMod, ev.clientX, ev.clientY);
        if (insertIdx == null) return;
        if (dragModPreview && dragModPreview.toCi === toCi && dragModPreview.insertIdx === insertIdx) return;

        const oldParent = dragModEl.parentElement;
        const others = Array.from(targetModsWrap.querySelectorAll('.build-mod-entry')).filter((el) => el !== dragModEl);
        targetModsWrap.insertBefore(dragModEl, others[insertIdx] || null);
        syncCatWrapEmptyState(oldParent);
        syncCatWrapEmptyState(targetModsWrap);
        dragModPreview = { toCi, insertIdx };
      }
    });

    els.viewBuilds?.addEventListener('drop', (ev) => {
      if (!S.editMode) return;
      const e = store.currentEntry();
      if (!e || !e.parsed) return;
      const clearDragClasses = () => {
        for (const el of els.viewBuilds.querySelectorAll('.drag-over, .dragging, .dragging-remove')) {
          el.classList.remove('drag-over', 'dragging', 'dragging-remove');
        }
      };
      if (dragCatIndex >= 0) {
        const fromCi = dragCatIndex;
        const catTarget = ev.target.closest('.build-cat');
        const containerTarget = ev.target.closest('#buildCatContainer');
        if (catTarget || containerTarget) {
          ev.preventDefault();
          dragCatIndex = -1;
          clearDragClasses();
          const moved = catTarget
            ? store.moveCategory(e, fromCi, Number(catTarget.dataset.ci), { beforeTarget: true })
            : store.moveCategory(e, fromCi, null);
          if (moved) renderAll();
        }
        return;
      }
      if (dragModPayload) {
        const targetCat = ev.target.closest('.build-cat');
        if (targetCat) {
          ev.preventDefault();
          ev.stopPropagation();
          const payload = dragModPayload;
          const preview = dragModPreview || { toCi: Number(targetCat.dataset.ci), insertIdx: null };
          dragModDropped = true;
          clearDragClasses();
          const moved = store.moveMod(
            e,
            payload.ci,
            payload.mi,
            preview.toCi,
            preview.insertIdx,
            preview.insertIdx != null ? { exactIndex: true } : {},
          );
          resetModDragState();
          if (moved) {
            expandInspectorIfCollapsed();
            renderAll();
          } else {
            renderBuildsCanvas();
          }
        }
      }
    });

    document.addEventListener('dragover', (ev) => {
      if (!dragModPayload || !S.editMode) return;
      if (ev.target && ev.target.closest && ev.target.closest('.build-cat')) {
        if (dragModEl) dragModEl.classList.remove('dragging-remove');
        return;
      }
      ev.preventDefault();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
      if (els.viewBuilds) {
        for (const el of els.viewBuilds.querySelectorAll('.drag-over')) el.classList.remove('drag-over');
      }
      restoreDraggedModToOrigin();
      if (dragModEl) dragModEl.classList.add('dragging-remove');
    });

    document.addEventListener('drop', (ev) => {
      if (!dragModPayload || !S.editMode) return;
      if (ev.target && ev.target.closest && ev.target.closest('.build-cat')) return;
      ev.preventDefault();
      const payload = dragModPayload;
      dragModDropped = true;
      resetModDragState();
      if (els.viewBuilds) {
        for (const el of els.viewBuilds.querySelectorAll('.drag-over, .dragging, .dragging-remove')) {
          el.classList.remove('drag-over', 'dragging', 'dragging-remove');
        }
      }
      const e = store.currentEntry();
      if (!e || !e.parsed || !e.build) return;
      const cat = store.catsOf(e.build)[payload.ci];
      const mod = cat && store.modsOf(cat)[payload.mi];
      if (!mod) return;
      const shopItem = itemById.get(String(mod.ability_id));
      const isCacheCat = isCacheCategory(cat);
      if (!isCacheCat) {
        const onPlan = advancedCtrl.getAllPlanItemIds(e).has(Number(mod.ability_id));
        const modCopy = onPlan ? JSON.parse(JSON.stringify(mod)) : null;
        const liveCi = store.catsOf(e.build).indexOf(cat);
        if (liveCi >= 0) {
          store.removeModFromCategory(e, liveCi, payload.mi);
        }
        if (modCopy) {
          migrateModsToCache(e.build, [modCopy]);
          store.markDirty();
        }
        audio?.playQuickbuyRemove();
        renderAll();
        showToast(
          modCopy
            ? `已移出「${shopItem ? shopItem.name : ('#' + mod.ability_id)}」，因高级路线仍在使用已转存至 Cache 类别`
            : `已移出「${shopItem ? shopItem.name : ('#' + mod.ability_id)}」`,
          modCopy ? 'info' : undefined,
          modCopy ? 3200 : undefined,
        );
        return;
      }
      const syncRes = advancedCtrl.removeAidFromBuildSync(e, mod.ability_id);
      if (!syncRes.ok) {
        showToast(syncRes.message, 'err', 3600);
        renderBuildsCanvas();
        return;
      }
      const liveCi = store.catsOf(e.build).indexOf(cat);
      if (liveCi >= 0) {
        store.removeModFromCategory(e, liveCi, payload.mi);
      }
      cleanupEmptyCacheCategory(e, cat);
      audio?.playQuickbuyRemove();
      renderAll();
      showToast(`已移出「${shopItem ? shopItem.name : ('#' + mod.ability_id)}」`);
    });

    // Pointer resize handle on categories (divided by CSS transform stageScale)
    els.viewBuilds?.addEventListener('mousedown', (ev) => {
      if (!S.editMode) return;
      if ((ev.ctrlKey || ev.metaKey || ev.shiftKey) && isAdvReplaceSelectActive() && ev.target.closest('.build-mod-entry')) {
        ev.preventDefault();
        return;
      }
      const handle = ev.target.closest('[data-resize-ci]');
      if (!handle) return;
      const e = store.currentEntry();
      if (!e || !e.parsed) return;
      const ci = Number(handle.dataset.resizeCi);
      const cat = store.catsOf(e.build)[ci];
      const catEl = handle.closest('.build-cat');
      if (!cat || !catEl) return;
      ev.preventDefault();
      ev.stopPropagation();

      const startX = ev.clientX;
      const startY = ev.clientY;
      const startW = catEl.offsetWidth || Number(cat.width) || 328;
      const startH = (Number.isFinite(Number(cat.height)) && Number(cat.height) >= 40)
        ? Math.max(60, Number(cat.height))
        : (catEl.offsetHeight || 164.25);
      const scale = Math.max(0.25, (getStageScale && getStageScale()) || 1);

      const onMove = (mv) => {
        const dx = (mv.clientX - startX) / scale;
        const dy = (mv.clientY - startY) / scale;
        const nextW = Math.max(100, Math.min(1090, Math.round(startW + dx)));
        const nextH = Math.max(60, Math.min(1200, Math.round(startH + dy)));
        cat.width = nextW;
        cat.height = nextH;
        applyCategoryBoxMetrics(catEl, cat);
        const widthInput = els.inspectorBody?.querySelector(`[data-cat-bind="width"][data-ci="${ci}"]`);
        if (widthInput) widthInput.value = String(nextW);
        const heightInput = els.inspectorBody?.querySelector(`[data-cat-bind="height"][data-ci="${ci}"]`);
        if (heightInput) heightInput.value = String(nextH);
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        store.markDirty();
        renderStatus();
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });

    // Right inspector input, resize-detect & click handlers
    els.inspectorBody?.addEventListener('mousedown', (ev) => {
      const ta = ev.target.closest('.insp-textarea.auto-grow');
      if (!ta) return;
      const startH = ta.offsetHeight;
      const onUp = () => {
        window.removeEventListener('mouseup', onUp);
        if (Math.abs(ta.offsetHeight - startH) > 2) {
          ta.dataset.userResized = '1';
        }
      };
      window.addEventListener('mouseup', onUp);
    });

    els.inspectorBody?.addEventListener('keydown', (ev) => {
      const bind = ev.target.dataset && ev.target.dataset.catBind;
      if (ev.key === 'Enter' && (bind === 'name' || bind === 'description')) {
        ev.preventDefault();
        ev.target.blur();
      }
    });

    els.inspectorBody?.addEventListener('input', (ev) => {
      if (!S.editMode) return;
      const e = store.currentEntry();
      if (!e || !e.build) return;
      const t = ev.target;
      if ((t.dataset.catBind === 'name' || t.dataset.catBind === 'description') && /[\r\n]/.test(t.value)) {
        t.value = t.value.replace(/[\r\n]+/g, ' ');
      }
      if (t.classList && t.classList.contains('auto-grow')) {
        autoGrowTextarea(t);
      }

      const buildPath = t.dataset.bind;
      if (buildPath === 'build.name') {
        e.build.name = t.value;
        e.title = t.value;
        store.markDirty(true, { debounceMs: 600 });
        const hdrName = els.viewBuilds?.querySelector('.build-header-name');
        if (hdrName) hdrName.textContent = t.value || '(未命名)';
        renderSidebar();
        renderStatus();
        return;
      }
      if (buildPath === 'build.description') {
        e.build.description = t.value;
        store.markDirty(true, { debounceMs: 600 });
        renderStatus();
        return;
      }

      const catBind = t.dataset.catBind;
      if (catBind) {
        const ci = Number(t.dataset.ci);
        const cat = store.catsOf(e.build)[ci];
        if (!cat) return;
        if (catBind === 'name') {
          cat.name = store.encodeCategoryName(t.value);
          const dispName = store.displayCategoryName(cat.name);
          const catHdr = els.viewBuilds?.querySelector(`.build-cat[data-ci="${ci}"] .build-cat-name`);
          if (catHdr) {
            catHdr.textContent = dispName;
            catHdr.title = dispName;
          }
          syncShopPickHighlights();
        } else if (catBind === 'description') {
          cat.description = t.value;
          renderBuildsCanvas();
        } else if (catBind === 'width') {
          const w = Number(t.value);
          if (Number.isFinite(w) && w >= 80) {
            cat.width = Math.max(100, Math.min(1200, w));
            const catEl = els.viewBuilds?.querySelector(`.build-cat[data-ci="${ci}"]`);
            if (catEl) applyCategoryBoxMetrics(catEl, cat);
          }
        } else if (catBind === 'height') {
          const h = Number(t.value);
          if (Number.isFinite(h) && h >= 60) {
            cat.height = Math.max(60, Math.min(1200, h));
            const catEl = els.viewBuilds?.querySelector(`.build-cat[data-ci="${ci}"]`);
            if (catEl) applyCategoryBoxMetrics(catEl, cat);
          }
        }
        store.markDirty(true, { debounceMs: 600 });
        renderStatus();
        return;
      }

      const modBind = t.dataset.modBind;
      if (modBind) {
        const ci = Number(t.dataset.ci);
        const mi = Number(t.dataset.mi);
        const cat = store.catsOf(e.build)[ci];
        const mod = cat && store.modsOf(cat)[mi];
        if (!mod) return;
        if (modBind === 'annotation') {
          store.setAnnotation(mod, t.value, { debounceMs: 600 });
          renderBuildsCanvas();
          renderStatus();
        } else if (modBind === 'sell') {
          store.setSellPriority(mod, t.value, { debounceMs: 600 });
          renderBuildsCanvas();
          renderStatus();
        }
      }
    });

    els.inspectorBody?.addEventListener('focusout', (ev) => {
      if (!S.editMode) return;
      const t = ev.target;
      if (t && (t.dataset?.bind || t.dataset?.catBind || t.dataset?.modBind)) {
        store.flushHistory();
      }
    });

    els.inspectorBody?.addEventListener('change', (ev) => {
      if (!S.editMode) return;
      const e = store.currentEntry();
      if (!e || !e.build) return;
      const t = ev.target;
      if (t.dataset.catBind === 'optional') {
        const ci = Number(t.dataset.ci);
        const cat = store.catsOf(e.build)[ci];
        if (!cat) return;
        cat.optional = !!t.checked;
        store.markDirty();
        renderBuildsCanvas();
        renderStatus();
        return;
      }
      if (t.dataset.modBind === 'imbue') {
        const ci = Number(t.dataset.ci);
        const mi = Number(t.dataset.mi);
        const cat = store.catsOf(e.build)[ci];
        const mod = cat && store.modsOf(cat)[mi];
        if (!mod) return;
        store.setImbueTarget(mod, t.value);
        renderBuildsCanvas();
        renderInspector();
        renderStatus();
      }
    });

    els.inspectorBody?.addEventListener('click', async (ev) => {
      if (!S.editMode) return;
      const e = store.currentEntry();
      if (!e || !e.build) return;
      const btn = ev.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      const ci = Number(btn.dataset.ci);
      const mi = Number(btn.dataset.mi);

      if (act === 'tag-pick') openTagPicker(Number(btn.dataset.slot));
    });

    // Bottom upward-expanding Skill Upgrade Order Dock
    els.skillDockTab?.addEventListener('click', () => {
      setSkillDockOpen(!S.skillDockOpen);
    });

    els.skillDockPanel?.addEventListener('click', async (ev) => {
      if (advancedModeOn) return;
      const dockAct = ev.target.closest('[data-dock-act]');
      if (dockAct) {
        const act = dockAct.dataset.dockAct;
        const e = store.currentEntry();
        if (act === 'toggle-edit-mode') {
          toggleEditMode();
          return;
        }
        if (act === 'cancel-edit-mode') {
          if (store.cancelEditMode()) {
            advancedCtrl.syncPlanFromEntry(store.currentEntry());
            renderAll();
            showToast('已取消本次编辑改动', 'info');
          }
          return;
        }
        if (act === 'advanced') {
          advancedModeOn = !advancedModeOn;
          schedulePersistAdvancedUi(advancedCtrl.getPersistedConfig(), { immediate: true });
          if (advancedModeOn) audio?.playAdvancedOn();
          else audio?.playAdvancedOff();
          renderSkillDock();
          renderBuildsCanvas();
          syncShopPickHighlights();
          return;
        }
        if (act === 'clear' && e && e.build) {
          if (!S.editMode) return;
          const ok = await askConfirm(`清空「${e.build.name || ('#' + e.buildId)}」的所有技能点解锁与升级？`, '清空技能点');
          if (ok) {
            store.clearSkillOrder(e);
            advancedCtrl.clearSkillMarksForEntry(e);
            renderSkillDock();
            renderStatus();
          }
        }
        return;
      }

      if (justFinishedBasicSkillDrag) return;
      const skBtn = ev.target.closest('.skill-btn[data-skill]');
      if (!skBtn) return;
      const e = store.currentEntry();
      if (!e || !e.parsed) return;
      if (!S.editMode) {
        showToast('预览模式下不可修改技能点，请先点击「编辑出装」', 'info');
        return;
      }
      const aid = Number(skBtn.dataset.skill);
      const subEl = ev.target.closest('.sk-sub[data-sub-skill]');
      hoveredSkillState = { kind: 'btn', baseAid: aid, displayAid: subEl ? Number(subEl.dataset.subSkill) : aid };
      const res = store.addSkillTier(e, aid);
      if (!res.ok) {
        showToast(res.reason, 'err');
        return;
      }
      if (res.tier === '解锁') audio?.playAbilityTrain();
      else audio?.playAbilityUpgrade();
      renderSkillDock();
      renderStatus();
    });

    els.skillDockPanel?.addEventListener('contextmenu', (ev) => {
      if (advancedModeOn) return;
      const skBtn = ev.target.closest('.skill-btn[data-skill]');
      if (!skBtn) return;
      ev.preventDefault();
      const e = store.currentEntry();
      if (!e || !e.parsed) return;
      if (!S.editMode) {
        showToast('预览模式下不可修改技能点，请先点击「编辑出装」', 'info');
        return;
      }
      const aid = Number(skBtn.dataset.skill);
      const subEl = ev.target.closest('.sk-sub[data-sub-skill]');
      hoveredSkillState = { kind: 'btn', baseAid: aid, displayAid: subEl ? Number(subEl.dataset.subSkill) : aid };
      const res = store.removeSkillTier(e, aid);
      if (!res.ok) {
        showToast(res.reason, 'info');
        return;
      }
      advancedCtrl.syncSkillMarksAfterOrderChange(e);
      renderSkillDock();
      renderStatus();
    });

    // Basic skill table drag-and-drop reordering with live preview
    const setBasicSkillGhostState = (ghostEl, invalid, noteText = '') => {
      if (!ghostEl) return;
      ghostEl.classList.toggle('is-invalid', !!invalid);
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

    els.skillDockPanel?.addEventListener('mousedown', (ev) => {
      if (advancedModeOn || !S.editMode || ev.button !== 0) return;
      const cellEl = ev.target.closest('.pk-cell[data-skill-node-aid]');
      if (!cellEl) {
        const skBtnEl = ev.target.closest('.skill-btn[data-skill]');
        if (!skBtnEl) return;
        const e = store.currentEntry();
        if (!e || !e.parsed || !e.build) return;
        const sourceAid = Number(skBtnEl.dataset.skill);
        const isUltFn = (id) => store.isUltSkill(e, id);
        const detail = skillDetailsMap && skillDetailsMap[String(sourceAid)];
        const icoPath = store.getSkillIcon(sourceAid) || (detail && detail.icon) || null;
        const srcName = store.skillName(e, sourceAid) || (detail && detail.name) || (`技能 #${sourceAid}`);

        basicSkillRowDrag = {
          startX: ev.clientX,
          startY: ev.clientY,
          sourceAid,
          srcName,
          icoPath,
          isUltFn,
          active: false,
          ghostEl: null,
          origPlaces: null,
          previewKey: 'orig',
          dropState: { kind: 'noop' },
        };

        const setRowGhostLabel = (ghostEl, text) => {
          const lbl = ghostEl && ghostEl.querySelector('.adv-drag-ghost-label');
          if (lbl && lbl.textContent !== text) lbl.textContent = text;
        };

        const findBasicRowAidAtY = (clientY) => {
          const trs = els.skillDockPanel.querySelectorAll('.ao2 tbody tr');
          for (const tr of trs) {
            const r = tr.getBoundingClientRect();
            if (clientY >= r.top && clientY <= r.bottom) {
              const btn = tr.querySelector('.skill-btn[data-skill]');
              if (btn) return Number(btn.dataset.skill);
            }
          }
          return null;
        };

        const updateBasicRowTarget = (clientY) => {
          if (!basicSkillRowDrag) return;
          const { origPlaces, sourceAid: sAid, srcName: sName, isUltFn: sIsUlt } = basicSkillRowDrag;
          const targetAid = findBasicRowAidAtY(clientY);
          const key = `row:${targetAid}`;
          if (key === basicSkillRowDrag.previewKey) return;
          basicSkillRowDrag.previewKey = key;

          if (targetAid == null || targetAid === sAid) {
            basicSkillRowDrag.dropState = { kind: 'noop' };
            setRowGhostLabel(basicSkillRowDrag.ghostEl, `${sName} · 上下拖拽互换`);
            renderSkillDock({
              overridePlaces: origPlaces,
              draggingSkill: { aid: null, mode: 'row-swap', tiers: [], sourceRowAid: sAid, dropTargetAid: null },
            });
            return;
          }

          const res = swapSkillRows(origPlaces, sAid, targetAid, sIsUlt);
          if (!res.ok) {
            basicSkillRowDrag.dropState = { kind: 'noop' };
            setRowGhostLabel(basicSkillRowDrag.ghostEl, `${sName} · 上下拖拽互换`);
            renderSkillDock({
              overridePlaces: origPlaces,
              draggingSkill: { aid: null, mode: 'row-swap', tiers: [], sourceRowAid: sAid, dropTargetAid: null },
            });
            return;
          }

          const dstDetail = skillDetailsMap && skillDetailsMap[String(targetAid)];
          const dstName = store.skillName(e, targetAid) || (dstDetail && dstDetail.name) || (`技能 #${targetAid}`);
          const tipText = res.swapKind === 'upgrade_row'
            ? `${sName} ⇄ ${dstName}（互换全部升级，解锁不变）`
            : `${sName} ⇄ ${dstName}（整行互换）`;
          basicSkillRowDrag.dropState = { kind: 'reorder', places: res.places, currencyChanges: res.currencyChanges };
          setRowGhostLabel(basicSkillRowDrag.ghostEl, tipText);
          renderSkillDock({
            overridePlaces: res.places,
            draggingSkill: { aid: null, mode: 'row-swap', tiers: [], sourceRowAid: sAid, dropTargetAid: targetAid },
          });
        };

        const finishBasicRowDrag = (cancelled) => {
          window.removeEventListener('mousemove', onBrMove);
          window.removeEventListener('mouseup', onBrUp);
          window.removeEventListener('keydown', onBrKeyDown);
          els.skillDockPanel.classList.remove('is-dragging-skill');
          if (basicSkillRowDrag && basicSkillRowDrag.ghostEl) basicSkillRowDrag.ghostEl.remove();

          const finished = basicSkillRowDrag;
          basicSkillRowDrag = null;
          if (!finished || !finished.active) return;

          justFinishedBasicSkillDrag = true;
          requestAnimationFrame(() => { justFinishedBasicSkillDrag = false; });

          const curEntry = store.currentEntry();
          if (cancelled || !finished.dropState || finished.dropState.kind === 'noop') {
            renderSkillDock();
            return;
          }
          if (!curEntry || !curEntry.parsed || !S.editMode) {
            renderSkillDock();
            return;
          }
          if (finished.dropState.kind === 'reorder') {
            store.applySkillOrder(curEntry, finished.dropState.currencyChanges);
            audio?.playAbilityUpgrade();
            renderSkillDock();
            renderStatus();
          }
        };

        const onBrKeyDown = (ke) => {
          if (ke.key === 'Escape' && basicSkillRowDrag) {
            ke.preventDefault();
            finishBasicRowDrag(true);
          }
        };

        const onBrMove = (mv) => {
          if (!basicSkillRowDrag) return;
          if (!basicSkillRowDrag.active) {
            const dx = mv.clientX - basicSkillRowDrag.startX;
            const dy = mv.clientY - basicSkillRowDrag.startY;
            if (Math.hypot(dx, dy) <= 8) return;
            basicSkillRowDrag.active = true;
            hoveredSkillState = null;
            abilityTooltip?.hide();
            basicSkillRowDrag.origPlaces = lastBasicSkillPlaces.map((p) => ({ ...p }));
            els.skillDockPanel.classList.add('is-dragging-skill');

            const ghost = document.createElement('div');
            ghost.className = 'adv-drag-ghost';
            const icoHtml = basicSkillRowDrag.icoPath
              ? `<span class="adv-drag-ghost-skill-ico" style="-webkit-mask-image:url('${esc(basicSkillRowDrag.icoPath)}');mask-image:url('${esc(basicSkillRowDrag.icoPath)}')"></span>`
              : '';
            ghost.innerHTML = `${icoHtml}<span class="adv-drag-ghost-label">${esc(`${basicSkillRowDrag.srcName} · 上下拖拽互换`)}</span>`;
            document.body.appendChild(ghost);
            basicSkillRowDrag.ghostEl = ghost;

            renderSkillDock({
              overridePlaces: basicSkillRowDrag.origPlaces,
              draggingSkill: { aid: null, mode: 'row-swap', tiers: [], sourceRowAid: basicSkillRowDrag.sourceAid, dropTargetAid: null },
            });
          }

          if (basicSkillRowDrag.ghostEl) {
            basicSkillRowDrag.ghostEl.style.left = `${Math.round(mv.clientX + 14)}px`;
            basicSkillRowDrag.ghostEl.style.top = `${Math.round(mv.clientY + 14)}px`;
          }
          updateBasicRowTarget(mv.clientY);
        };

        const onBrUp = () => finishBasicRowDrag(false);

        window.addEventListener('mousemove', onBrMove);
        window.addEventListener('mouseup', onBrUp);
        window.addEventListener('keydown', onBrKeyDown);
        return;
      }
      const e = store.currentEntry();
      if (!e || !e.parsed || !e.build) return;
      const aid = Number(cellEl.dataset.skillNodeAid);
      const level = Number(cellEl.dataset.skillNodeLevel);
      const grouped = groupSkillPlacements(lastBasicSkillPlaces);
      const g = grouped.find((x) => Number(x.aid) === aid && Number(x.level) === level);
      if (!g) return;
      if (g.kind === 'unlock' && store.isUltSkill(e, aid)) return;

      ev.preventDefault();
      ev.stopPropagation();

      const isPureUnlock = g.kind === 'unlock';
      const isUnlockUp = g.kind === 'unlock-up';
      const isUlt = store.isUltSkill(e, aid);
      const allUpgradeTiers = g.upgradeTiers.slice();
      const initMode = isPureUnlock ? 'unlock' : 'upgrade';
      const initShift = !!ev.shiftKey;
      const initTiers = initMode === 'unlock'
        ? ['解锁']
        : ((initShift && allUpgradeTiers.length > 1)
          ? [allUpgradeTiers[allUpgradeTiers.length - 1]]
          : allUpgradeTiers.slice());
      const isUltFn = (id) => store.isUltSkill(e, id);
      const detail = skillDetailsMap && skillDetailsMap[String(aid)];
      const icoPath = store.getSkillIcon(aid) || (detail && detail.icon) || null;
      const skName = store.skillName(e, aid) || (detail && detail.name) || (`技能 #${aid}`);

      const formatBasicGhostLabel = (activeMode, activeTiers, shiftHeld) => {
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

      const setBasicGhostLabel = (ghostEl, text) => {
        const lbl = ghostEl && ghostEl.querySelector('.adv-drag-ghost-label');
        if (lbl && lbl.textContent !== text) lbl.textContent = text;
      };

      basicSkillDrag = {
        startX: ev.clientX,
        startY: ev.clientY,
        lastX: ev.clientX,
        lastY: ev.clientY,
        aid,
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
        curPlaces: null,
        previewKey: 'orig',
        dropState: { kind: 'noop' },
        edgeScrollRaf: 0,
      };

      const stopEdgeScroll = () => {
        if (basicSkillDrag && basicSkillDrag.edgeScrollRaf) {
          cancelAnimationFrame(basicSkillDrag.edgeScrollRaf);
          basicSkillDrag.edgeScrollRaf = 0;
        }
      };

      const getColCenterX = (lv) => {
        const ths = els.skillDockPanel.querySelectorAll('.ao2 thead tr.ref-boon th.ao-boon-num');
        const th = ths[lv];
        if (!th) return null;
        const r = th.getBoundingClientRect();
        return r.left + r.width * 0.5;
      };

      const findBasicRowAidAtY = (clientY) => {
        const trs = els.skillDockPanel.querySelectorAll('.ao2 tbody tr');
        for (const tr of trs) {
          const r = tr.getBoundingClientRect();
          if (clientY >= r.top && clientY <= r.bottom) {
            const btn = tr.querySelector('.skill-btn[data-skill]');
            if (btn) return Number(btn.dataset.skill);
          }
        }
        return null;
      };

      const updateBasicSkillDropTarget = (clientX, clientY) => {
        if (!basicSkillDrag) return;
        const {
          origPlaces, curPlaces,
          aid: sAid, isPureUnlock: sPureUnlock, isUnlockUp: sUnlockUp, isUlt: sIsUltFlag,
          allUpgradeTiers: sAllTiers, shiftKey: sShift, isUltFn: sIsUlt,
          lockAxis, origKind,
        } = basicSkillDrag;

        // 纵向锁轴：跨技能同阶互换 / 半成品自动改点与退高阶找零 / 纯解锁换位
        if (lockAxis === 'y') {
          const targetAid = findBasicRowAidAtY(clientY);
          const vTiers = sPureUnlock
            ? ['解锁']
            : (sAllTiers.length > 1 ? [sAllTiers[sAllTiers.length - 1]] : sAllTiers.slice());
          const vMode = sPureUnlock ? 'unlock' : 'upgrade';
          const key = `vert:${targetAid}:${origKind}:${vTiers.join(',')}`;
          if (key === basicSkillDrag.previewKey) return;
          basicSkillDrag.previewKey = key;

          basicSkillDrag.activeMode = vMode;
          basicSkillDrag.activeTiers = vTiers;

          if (targetAid == null || targetAid === sAid) {
            basicSkillDrag.curPlaces = origPlaces;
            basicSkillDrag.dropState = { kind: 'noop' };
            setBasicGhostLabel(basicSkillDrag.ghostEl, `${skName} · ${sPureUnlock ? '解锁' : vTiers[0]}`);
            setBasicSkillGhostState(basicSkillDrag.ghostEl, false, '');
            renderSkillDock({
              overridePlaces: origPlaces,
              draggingSkill: { aid: sAid, mode: vMode, tiers: vTiers, sourceRowAid: sAid, dropTargetAid: null },
            });
            return;
          }

          const res = transferSkillNodeToRow(origPlaces, sAid, targetAid, origKind, vTiers, sIsUlt);
          if (!res.ok) {
            basicSkillDrag.curPlaces = origPlaces;
            basicSkillDrag.dropState = { kind: 'noop' };
            setBasicGhostLabel(basicSkillDrag.ghostEl, `${skName} · ${sPureUnlock ? '解锁' : vTiers[0]}`);
            setBasicSkillGhostState(basicSkillDrag.ghostEl, false, '');
            renderSkillDock({
              overridePlaces: origPlaces,
              draggingSkill: { aid: sAid, mode: vMode, tiers: vTiers, sourceRowAid: sAid, dropTargetAid: null },
            });
            return;
          }

          const targetDetail = skillDetailsMap && skillDetailsMap[String(targetAid)];
          const targetName = store.skillName(e, targetAid) || (targetDetail && targetDetail.name) || (`技能 #${targetAid}`);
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

          basicSkillDrag.curPlaces = res.places;
          basicSkillDrag.dropState = { kind: 'reorder', places: res.places, currencyChanges: res.currencyChanges };
          setBasicGhostLabel(basicSkillDrag.ghostEl, ghostText);
          setBasicSkillGhostState(basicSkillDrag.ghostEl, false, '');
          renderSkillDock({
            overridePlaces: res.places,
            draggingSkill: {
              aid: targetAid,
              mode: res.actionKind === 'unlock_swap' ? 'unlock' : 'upgrade',
              tiers: res.actionKind === 'unlock_swap' ? ['解锁'] : [`T${res.tierNum}`],
              sourceRowAid: sAid,
              dropTargetAid: targetAid,
            },
          });
          return;
        }

        const normalUnlocks = origPlaces.filter((x) => x.tier === '解锁' && !sIsUlt(x.aid));
        const stack = document.elementsFromPoint(clientX, clientY);
        const hitCell = stack.find((el) => (
          el.classList
          && el.classList.contains('pk-cell')
          && el.dataset.skillNodeAid != null
        ));

        let activeMode = 'upgrade';
        let targetSlotIdx = -1;

        if (sPureUnlock) {
          activeMode = 'unlock';
          const slotXs = [];
          for (let i = 0; i < normalUnlocks.length; i++) {
            const lv = UNLOCK_SLOTS[i] !== undefined ? UNLOCK_SLOTS[i] : UNLOCK_SLOTS[UNLOCK_SLOTS.length - 1];
            const cx = getColCenterX(lv);
            if (cx != null) slotXs.push(cx);
          }
          targetSlotIdx = 0;
          for (let i = 0; i < slotXs.length - 1; i++) {
            if (clientX >= (slotXs[i] + slotXs[i + 1]) * 0.5) targetSlotIdx = i + 1;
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
            const ths = els.skillDockPanel.querySelectorAll('.ao2 thead tr.ref-boon th.ao-boon-num');
            for (let i = 0; i < Math.min(normalUnlocks.length, UNLOCK_SLOTS.length); i++) {
              const th = ths[UNLOCK_SLOTS[i]];
              if (!th) continue;
              const tr = th.getBoundingClientRect();
              if (clientX >= tr.left && clientX <= tr.right) {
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
          if (key === basicSkillDrag.previewKey) return;
          basicSkillDrag.previewKey = key;
          res = reorderSkillUnlock(origPlaces, sAid, targetSlotIdx, sIsUlt);
        } else {
          activeTiers = (sShift && sAllTiers.length > 1)
            ? [sAllTiers[sAllTiers.length - 1]]
            : sAllTiers.slice();
          const dragSet = new Set(activeTiers);
          const others = [];
          for (const x of (curPlaces || origPlaces)) {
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
              setBasicGhostLabel(basicSkillDrag.ghostEl, formatBasicGhostLabel(activeMode, activeTiers, sShift));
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
              const r = hitCell.getBoundingClientRect();
              insertIdx = clientX >= (r.left + r.width * 0.5) ? lastIdx + 1 : firstIdx;
            }
          }
          if (insertIdx == null) {
            insertIdx = others.length;
            for (let i = 0; i < others.length; i++) {
              const cx = getColCenterX(others[i].level);
              if (cx != null && cx > clientX) {
                insertIdx = i;
                break;
              }
            }
          }
          key = `upgrade:${activeTiers.join(',')}:${insertIdx}`;
          if (key === basicSkillDrag.previewKey) return;
          basicSkillDrag.previewKey = key;
          res = reorderSkillUpgrade(origPlaces, sAid, activeTiers, insertIdx, sIsUlt);
        }

        basicSkillDrag.activeMode = activeMode;
        basicSkillDrag.activeTiers = activeTiers;
        setBasicGhostLabel(basicSkillDrag.ghostEl, formatBasicGhostLabel(activeMode, activeTiers, sShift));

        const dragInfo = { aid: sAid, mode: activeMode, tiers: activeTiers };
        if (res.ok) {
          basicSkillDrag.curPlaces = res.places;
          basicSkillDrag.dropState = { kind: 'reorder', places: res.places, currencyChanges: res.currencyChanges };
          setBasicSkillGhostState(basicSkillDrag.ghostEl, false, '');
          renderSkillDock({ overridePlaces: res.places, draggingSkill: dragInfo });
        } else if (res.reason === 'noop' || res.reason === 'useless_delay') {
          basicSkillDrag.curPlaces = origPlaces;
          basicSkillDrag.dropState = { kind: 'noop' };
          setBasicSkillGhostState(basicSkillDrag.ghostEl, false, '');
          renderSkillDock({ overridePlaces: origPlaces, draggingSkill: dragInfo });
        } else {
          const msg = res.message || '无法移动到该位置';
          basicSkillDrag.curPlaces = origPlaces;
          basicSkillDrag.dropState = { kind: 'invalid', message: msg };
          setBasicSkillGhostState(basicSkillDrag.ghostEl, true, msg);
          renderSkillDock({ overridePlaces: origPlaces, draggingSkill: dragInfo });
        }
      };

      const runEdgeScroll = () => {
        if (!basicSkillDrag || !basicSkillDrag.active || basicSkillDrag.lockAxis !== 'x') {
          stopEdgeScroll();
          return;
        }
        const wrap = els.skillDockPanel.querySelector('.ao-wrap');
        if (!wrap) { stopEdgeScroll(); return; }
        const r = wrap.getBoundingClientRect();
        const inVert = basicSkillDrag.lastY >= r.top && basicSkillDrag.lastY <= r.bottom;
        let step = 0;
        if (inVert) {
          if (basicSkillDrag.lastX < r.left + 180) step = -10;
          else if (basicSkillDrag.lastX > r.right - 44) step = 10;
        }
        if (step !== 0 && wrap.scrollWidth > wrap.clientWidth) {
          const prev = wrap.scrollLeft;
          wrap.scrollLeft += step;
          if (wrap.scrollLeft !== prev) {
            updateBasicSkillDropTarget(basicSkillDrag.lastX, basicSkillDrag.lastY);
            basicSkillDrag.edgeScrollRaf = requestAnimationFrame(runEdgeScroll);
            return;
          }
        }
        basicSkillDrag.edgeScrollRaf = 0;
      };

      const finishBasicSkillDrag = (cancelled) => {
        window.removeEventListener('mousemove', onBsMove);
        window.removeEventListener('mouseup', onBsUp);
        window.removeEventListener('keydown', onBsKeyDown);
        window.removeEventListener('keyup', onBsKeyUp);
        stopEdgeScroll();
        els.skillDockPanel.classList.remove('is-dragging-skill');
        if (basicSkillDrag && basicSkillDrag.ghostEl) basicSkillDrag.ghostEl.remove();

        const finished = basicSkillDrag;
        basicSkillDrag = null;
        if (!finished || !finished.active) return;

        justFinishedBasicSkillDrag = true;
        requestAnimationFrame(() => { justFinishedBasicSkillDrag = false; });

        const curEntry = store.currentEntry();
        if (cancelled || !finished.dropState || finished.dropState.kind === 'noop') {
          renderSkillDock();
          return;
        }
        if (!curEntry || !curEntry.parsed || !S.editMode) {
          renderSkillDock();
          return;
        }

        const ds = finished.dropState;
        if (ds.kind === 'reorder') {
          store.applySkillOrder(curEntry, ds.currencyChanges);
          if (finished.activeMode === 'unlock') audio?.playAbilityTrain();
          else audio?.playAbilityUpgrade();
          renderSkillDock();
          renderStatus();
          return;
        }
        if (ds.kind === 'invalid') {
          showToast(ds.message || '无法移动到该位置', 'err', 3200);
          renderSkillDock();
        }
      };

      const onBsKeyDown = (ke) => {
        if (!basicSkillDrag) return;
        if (ke.key === 'Escape') {
          ke.preventDefault();
          finishBasicSkillDrag(true);
          return;
        }
        if (ke.key === 'Shift' && basicSkillDrag.active && basicSkillDrag.lockAxis === 'x' && !basicSkillDrag.shiftKey) {
          basicSkillDrag.shiftKey = true;
          updateBasicSkillDropTarget(basicSkillDrag.lastX, basicSkillDrag.lastY);
        }
      };

      const onBsKeyUp = (ke) => {
        if (!basicSkillDrag) return;
        if (ke.key === 'Shift' && basicSkillDrag.active && basicSkillDrag.lockAxis === 'x' && basicSkillDrag.shiftKey) {
          basicSkillDrag.shiftKey = false;
          updateBasicSkillDropTarget(basicSkillDrag.lastX, basicSkillDrag.lastY);
        }
      };

      const onBsMove = (mv) => {
        if (!basicSkillDrag) return;
        basicSkillDrag.lastX = mv.clientX;
        basicSkillDrag.lastY = mv.clientY;
        basicSkillDrag.shiftKey = !!mv.shiftKey;
        if (!basicSkillDrag.active) {
          const dx = mv.clientX - basicSkillDrag.startX;
          const dy = mv.clientY - basicSkillDrag.startY;
          if (Math.hypot(dx, dy) <= 8) return;
          basicSkillDrag.active = true;
          basicSkillDrag.lockAxis = Math.abs(dy) > Math.abs(dx) * 1.15 ? 'y' : 'x';
          hoveredSkillState = null;
          abilityTooltip?.hide();
          basicSkillDrag.origPlaces = lastBasicSkillPlaces.map((p) => ({ ...p }));
          basicSkillDrag.curPlaces = basicSkillDrag.origPlaces;
          basicSkillDrag.activeMode = basicSkillDrag.isPureUnlock ? 'unlock' : 'upgrade';
          basicSkillDrag.activeTiers = basicSkillDrag.activeMode === 'unlock'
            ? ['解锁']
            : (((basicSkillDrag.lockAxis === 'y' || basicSkillDrag.shiftKey) && basicSkillDrag.allUpgradeTiers.length > 1)
              ? [basicSkillDrag.allUpgradeTiers[basicSkillDrag.allUpgradeTiers.length - 1]]
              : basicSkillDrag.allUpgradeTiers.slice());
          els.skillDockPanel.classList.add('is-dragging-skill');

          const ghost = document.createElement('div');
          ghost.className = 'adv-drag-ghost';
          const icoHtml = basicSkillDrag.icoPath
            ? `<span class="adv-drag-ghost-skill-ico" style="-webkit-mask-image:url('${esc(basicSkillDrag.icoPath)}');mask-image:url('${esc(basicSkillDrag.icoPath)}')"></span>`
            : '';
          const labelText = basicSkillDrag.lockAxis === 'y'
            ? `${basicSkillDrag.skName} · ${basicSkillDrag.isPureUnlock ? '解锁' : basicSkillDrag.activeTiers[0]}`
            : formatBasicGhostLabel(basicSkillDrag.activeMode, basicSkillDrag.activeTiers, basicSkillDrag.shiftKey);
          ghost.innerHTML = `${icoHtml}<span class="adv-drag-ghost-label">${esc(labelText)}</span>`;
          document.body.appendChild(ghost);
          basicSkillDrag.ghostEl = ghost;

          renderSkillDock({
            overridePlaces: basicSkillDrag.origPlaces,
            draggingSkill: {
              aid: basicSkillDrag.aid,
              mode: basicSkillDrag.activeMode,
              tiers: basicSkillDrag.activeTiers,
              sourceRowAid: basicSkillDrag.lockAxis === 'y' ? basicSkillDrag.aid : null,
              dropTargetAid: null,
            },
          });
        }

        if (basicSkillDrag.ghostEl) {
          basicSkillDrag.ghostEl.style.left = `${Math.round(mv.clientX + 14)}px`;
          basicSkillDrag.ghostEl.style.top = `${Math.round(mv.clientY + 14)}px`;
        }
        updateBasicSkillDropTarget(mv.clientX, mv.clientY);

        if (basicSkillDrag.lockAxis === 'x') {
          const wrap = els.skillDockPanel.querySelector('.ao-wrap');
          if (wrap && !basicSkillDrag.edgeScrollRaf) {
            const r = wrap.getBoundingClientRect();
            if (mv.clientY >= r.top && mv.clientY <= r.bottom && (mv.clientX < r.left + 180 || mv.clientX > r.right - 44)) {
              basicSkillDrag.edgeScrollRaf = requestAnimationFrame(runEdgeScroll);
            }
          }
        }
      };

      const onBsUp = () => finishBasicSkillDrag(false);

      window.addEventListener('mousemove', onBsMove);
      window.addEventListener('mouseup', onBsUp);
      window.addEventListener('keydown', onBsKeyDown);
      window.addEventListener('keyup', onBsKeyUp);
    });

    els.skillDockPanel?.addEventListener('mouseover', (ev) => {
      if (advancedModeOn || (basicSkillDrag && basicSkillDrag.active) || (basicSkillRowDrag && basicSkillRowDrag.active)) return;
      const cellEl = ev.target.closest('.pk-cell[data-skill-node-aid]');
      if (cellEl) {
        const baseAid = Number(cellEl.dataset.skillNodeAid);
        const level = Number(cellEl.dataset.skillNodeLevel);
        if (hoveredSkillState && hoveredSkillState.kind === 'cell' && hoveredSkillState.baseAid === baseAid && hoveredSkillState.level === level) return;
        hoveredSkillState = { kind: 'cell', baseAid, displayAid: baseAid, level };
        const e = store.currentEntry();
        const detail = skillDetailsMap && skillDetailsMap[String(baseAid)];
        if (!e || !detail || !abilityTooltip) return;
        const snapState = getSkillStateAtLevel(lastBasicSkillPlaces, baseAid, level);
        abilityTooltip.show(detail, cellEl, els.skillDockPanel.getBoundingClientRect(), snapState, { centerAnchor: true });
        return;
      }
      const skBtn = ev.target.closest('.skill-btn[data-skill]');
      if (!skBtn) return;
      const baseAid = Number(skBtn.dataset.skill);
      const subEl = ev.target.closest('.sk-sub[data-sub-skill]');
      const displayAid = subEl ? Number(subEl.dataset.subSkill) : baseAid;
      if (hoveredSkillState && hoveredSkillState.kind === 'btn' && hoveredSkillState.baseAid === baseAid && hoveredSkillState.displayAid === displayAid) return;
      hoveredSkillState = { kind: 'btn', baseAid, displayAid };
      const e = store.currentEntry();
      const detail = skillDetailsMap && skillDetailsMap[String(displayAid)];
      if (!e || !detail || !abilityTooltip) return;
      const st = store.getSkillAllocatedState(e, baseAid);
      abilityTooltip.show(detail, skBtn, els.skillDockPanel.getBoundingClientRect(), st);
    });

    els.skillDockPanel?.addEventListener('mouseout', (ev) => {
      if (advancedModeOn) return;
      const fromEl = ev.target.closest('.skill-btn[data-skill], .pk-cell[data-skill-node-aid]');
      if (!fromEl) return;
      const toEl = ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('.skill-btn[data-skill], .pk-cell[data-skill-node-aid]');
      if (toEl) return;
      hoveredSkillState = null;
      if (abilityTooltip) abilityTooltip.hide();
    });

    if (els.skillDockPanel && typeof ResizeObserver === 'function') {
      new ResizeObserver(() => syncDockSpacer()).observe(els.skillDockPanel);
    }
    window.addEventListener('resize', () => {
      syncDockSpacer();
      if (hoveredSkillState) refreshHoveredAbilityTooltip(store.currentEntry());
    });
  }

  wireEvents();

  async function init() {
    applyPanelsState();
    renderStatus();
    await reloadFrom('');
  }

  return {
    init,
    renderAll,
    applyPanelsState,
    syncShopPickHighlights,
    handleShopCardClick,
    handleSourceItemClick,
    handleSourceItemContextMenu,
    isAdvReplaceSelectActive,
    isPickingMode: () => !!getActivePickState(),
    getCurrentHeroId: () => {
      const e = store.currentEntry();
      return e && Number.isFinite(Number(e.heroId)) ? Number(e.heroId) : null;
    },
    getHeroIconById: (heroId) => {
      if (heroId == null) return null;
      const m = store.heroMeta(heroId);
      return (m && (m.smallIcon || m.minimapIcon)) || null;
    },
    getCurrentHeroIcon: () => {
      const e = store.currentEntry();
      if (!e || e.heroId == null) return null;
      const m = store.heroMeta(e.heroId);
      return (m && (m.smallIcon || m.minimapIcon)) || null;
    },
    getState: () => S,
  };
}
