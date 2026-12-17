import { createItemCard } from './item-card.js';
import { createAdvancedController } from './advanced-view.js';
import { findCacheCategoryIndex } from './advanced-model.js';
import {
  createBuildStore,
  PROG_SOULS,
  PROG_POINTS,
  ULT_SLOT,
  MAX_LEVEL,
  HERO_SORT_LABELS,
  BUILD_SORT_LABELS,
} from './build-store.js';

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
  let dragCatIndex = -1;
  let toastTimer = null;
  let hoveredSkillState = null; // null | { baseAid: number, displayAid: number }
  let advancedModeOn = false;

  const advancedCtrl = createAdvancedController({
    store,
    itemById,
    skillDetailsMap,
    tooltip,
    abilityTooltip,
    audio,
    showToast,
    askConfirm,
    syncDockSpacer,
    onToggleEditMode: () => toggleEditMode(),
    onExitAdvanced: () => {
      advancedModeOn = false;
      audio?.playAdvancedOff();
      renderSkillDock();
      renderBuildsCanvas();
      syncShopPickHighlights();
    },
    onClearSkillOrder: async () => {
      const e = store.currentEntry();
      if (!e || !e.build || !S.editMode) return;
      const ok = await askConfirm(`清空「${e.build.name || ('#' + e.buildId)}」的所有技能点解锁与升级？`, '清空技能点');
      if (ok) {
        store.clearSkillOrder(e);
        renderSkillDock();
        renderStatus();
      }
    },
    onPlanCommitted: (entry, { rerenderCanvas = true } = {}) => {
      renderStatus();
      if (rerenderCanvas) {
        renderBuildsCanvas();
        renderInspector();
      } else {
        syncBuildAxisHighlights();
      }
      syncShopPickHighlights();
    },
    onSourceHighlightPulse: (aid) => {
      applySourceAxisPulse(aid);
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

  function syncBuildAxisHighlights() {
    if (!els.viewBuilds) return;
    const e = store.currentEntry();
    const axisIds = (advancedModeOn && e) ? advancedCtrl.getActiveBranchItemIds(e) : null;
    for (const el of els.viewBuilds.querySelectorAll('.mod-card-outer')) {
      const id = Number(el.dataset.id);
      el.classList.toggle('on-adv-axis', !!(axisIds && axisIds.has(id)));
    }
  }

  function handleSourceItemContextMenu(item, ev) {
    if (!advancedModeOn || !item) return false;
    const e = store.currentEntry();
    return advancedCtrl.handleSourceItemContextMenu(e, item, ev);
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
    if (els.modalBackdrop) els.modalBackdrop.hidden = true;
    const st = modalState;
    modalState = null;
    if (st && st.resolve) st.resolve(val);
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
    }
    renderSkillDock();
    if (!S.skillDockOpen && window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function renderSkillDock() {
    const e = store.currentEntry();
    const ch = (e && e.parsed && e.build) ? store.changesOf(e.build) : [];
    const hasValidBuild = !!(e && e.parsed && e.build);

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
      abilityTooltip?.hide();
      tooltip?.hide();
      advancedCtrl.render(e);
      syncDockSpacer();
      return;
    }
    advancedCtrl.clearAdvancedPanelStyle(els.skillDockPanel);

    if (!hasValidBuild) {
      els.skillDockPanel.innerHTML = `<div class="bm-empty">${e ? '当前配装为只读损坏条目，无法编辑技能加点。' : '尚未选择配装。'}</div>`;
      syncDockSpacer();
      return;
    }

    const places = store.computePlacements(e, ch);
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
      out.push(`<tr class="ref ref-souls"><th class="rowh"><div class="ao-rowh-inner"><button type="button" class="b-btn sm sd-tool-btn ${S.editMode ? 'active' : 'primary'}" data-dock-act="toggle-edit-mode" title="切换编辑模式与预览模式">${S.editMode ? '退出编辑' : '编辑出装'}</button><span class="ao-soul-label"><span class="ao-soul-ico-wrap" aria-hidden="true"><span class="ao-soul-ico"></span></span><span>魂魄</span></span></div></th>`);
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
      const COST = { T1: 1, T2: 2, T3: 5 };

      rows.forEach((s, rowIdx) => {
        const aid = Number(s.abilityId);
        const detail = skillDetailsMap && skillDetailsMap[String(aid)];
        const icoPath = store.getSkillIcon(aid) || (detail && detail.icon);
        const alloc = store.getSkillAllocatedState(e, aid);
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
        out.push(`<tr><td class="rowh"><button type="button" class="skill-btn${alloc.unlocked ? ' unlocked' : ''}" data-skill="${esc(aid)}" data-slot="${rowIdx}">`);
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

        const cells = {};
        for (const x of places) {
          if (Number(x.aid) === aid) cells[x.level] = x.tier;
        }
        for (let L = 0; L <= maxL; L++) {
          const t = cells[L];
          if (!t) {
            out.push('<td></td>');
            continue;
          }
          const cls = clsOf[t] || '';
          const inner = t === '解锁'
            ? '<span class="pk-cell unlock"><i class="pt-ico"></i></span>'
            : `<span class="pk-cell up"><i class="pt-ico"></i><b>${COST[t] || ''}</b></span>`;
          out.push(`<td class="${cls}">${inner}</td>`);
        }
        out.push('</tr>');
      });
      out.push('</tbody></table></div>');
      tableHtml = out.join('');
    }

    els.skillDockPanel.innerHTML = tableHtml;

    syncDockSpacer();
    refreshHoveredAbilityTooltip(e);
  }

  function renderBuildsCanvas() {
    const viewEl = els.viewBuilds;
    if (!viewEl) return;

    const e = store.currentEntry();
    viewEl.classList.toggle('editing-builds', !!(e && e.parsed && S.editMode));

    if (!S.model) {
      viewEl.innerHTML = '<div class="build-empty-state">正在读取 cached_hero_builds.kv3…</div>';
      return;
    }

    if (!e) {
      viewEl.innerHTML = `
        <div class="build-header">
          <div class="build-header-left">
            <span class="build-header-name">尚未选择配装</span>
          </div>
          <div class="build-header-actions">
            <button type="button" class="b-btn primary" data-act="new-build">+ 新建配装</button>
          </div>
        </div>
        <div class="build-empty-state">请在左侧选择一条英雄配装，或点击右上角「+ 新建配装」开始创建。</div>`;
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
        <button type="button" class="b-btn b-btn-edit-toggle ${S.editMode ? 'active' : 'primary'}" data-act="toggle-edit-mode" title="切换编辑模式与预览模式">${S.editMode ? '退出编辑' : '编辑出装'}</button>`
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
    const axisIds = advancedModeOn ? advancedCtrl.getActiveBranchItemIds(e) : null;
    cats.forEach((cat, ci) => {
      const mods = store.modsOf(cat);
      const isFocusedCat = S.editMode && S.selection.type === 'category' && S.selection.ci === ci;
      const catEl = document.createElement('div');
      catEl.className = 'build-cat' + (cat.optional ? ' optional' : '') + (isFocusedCat ? ' focused' : '');
      catEl.dataset.ci = String(ci);

      const rawW = Number(cat.width);
      const colW = Number.isFinite(rawW) && rawW >= 80
        ? Math.max(100, rawW)
        : Math.max(100, Math.min(12, Math.max(1, mods.length)) * 82 + 12);
      catEl.style.width = `${colW}px`;
      const rawH = Number(cat.height);
      const colH = Number.isFinite(rawH) && rawH >= 40
        ? Math.max(60, rawH)
        : 164.25;
      catEl.style.minHeight = `${colH}px`;

      const hdr = document.createElement('div');
      const dispCatDesc = String(cat.description || '').replace(/\r?\n?<<ABE1:[A-Za-z0-9_-]+>>/g, '').trim();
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
      modsWrap.className = 'build-cat-mods';
      mods.forEach((mod, mi) => {
        const shopItem = itemById.get(String(mod.ability_id));
        const isFocusedMod = S.editMode && S.selection.type === 'mod' && S.selection.ci === ci && S.selection.mi === mi;
        const entryWrap = document.createElement('div');
        entryWrap.className = 'build-mod-entry' + (isFocusedMod ? ' focused' : '');
        entryWrap.dataset.ci = String(ci);
        entryWrap.dataset.mi = String(mi);
        entryWrap.draggable = S.editMode;

        const cardEl = shopItem ? createItemCard(shopItem, cardSeq++, { showTier: true }) : renderUnknownCard(mod);
        if (shopItem && axisIds && axisIds.has(Number(shopItem.id))) {
          cardEl.classList.add('on-adv-axis');
        }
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
    const axisIds = (advancedModeOn && e) ? advancedCtrl.getActiveBranchItemIds(e) : null;
    for (const scopeSelector of ['#viewAll .mod-card-outer', '#viewCategory .mod-card-outer']) {
      for (const el of els.shopCanvas.querySelectorAll(scopeSelector)) {
        const id = Number(el.dataset.id);
        const shopItem = itemById.get(String(id));
        const heroDisabled = hasHero && isItemDisabledForHero(e, shopItem);
        el.classList.toggle('hero-disabled', heroDisabled);
        el.classList.toggle('on-adv-axis', !!(axisIds && axisIds.has(id)));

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
        const syncRes = advancedCtrl.removeAidFromBuildSync(e, item.id);
        if (!syncRes.ok) {
          showToast(syncRes.message, 'err', 3600);
          return true;
        }
        store.removeModFromCategory(e, where.ci, where.mi);
        audio?.playModActivate(item);
        if (where.ci === pm.ci) {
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
    const res = store.replaceModInCategory(e, pm.ci, pm.mi, item.id, item);
    if (!res.ok) {
      if (res.existing) {
        showToast(`「${item.name}」已存在于「${res.existing.catName}」，不可重复替换`, 'err');
      } else {
        showToast(res.reason, 'err');
      }
      return true;
    }
    audio?.playModActivate(item);
    S.pickMode = null;
    showToast(`已替换为「${item.name}」`, 'ok');
    renderAll();
    return true;
  }

  // ---- Context Menu (Sidebar build item) ----
  let ctxCloseHook = null;

  function closeContextMenu() {
    if (els.ctxMenu) els.ctxMenu.hidden = true;
    ctxCloseHook = null;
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
    const cur = (S.model && S.model.backupDir) ? S.model.backupDir : '(默认 editor\\backups)';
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
    const ok = await askConfirm(
      `即将写入：\n${S.model.file}\n\n${summary}（共 ${S.model.entries.length} 条）\n原文件会先备份至 backups\\ 文件夹，请确认 Deadlock 游戏已关闭。\n\n确定保存？`,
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

  async function reloadFrom(file = '', { playSound = false } = {}) {
    try {
      await store.loadFile(file);
      if (playSound) audio?.playFileOpen();
      favDropdownOpen = false;
      advancedCtrl.syncPlanFromEntry(store.currentEntry());
      renderAll();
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
    document.addEventListener('keydown', (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
        ev.preventDefault();
        handleSave();
        return;
      }
      if (ev.key === 'Escape') {
        if (els.modalBackdrop && !els.modalBackdrop.hidden) { closeModal(false); return; }
        if (els.tagPickerModal && !els.tagPickerModal.hidden) { els.tagPickerModal.hidden = true; return; }
        if (els.ctxMenu && !els.ctxMenu.hidden) { closeContextMenu(); return; }
        if (favDropdownOpen) { favDropdownOpen = false; renderBuildsCanvas(); return; }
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
      if (favDropdownOpen && !ev.target.closest('.build-fav-dropdown') && !ev.target.closest('[data-act="toggle-fav-dropdown"]')) {
        favDropdownOpen = false;
        renderBuildsCanvas();
      }
    });
    window.addEventListener('blur', closeContextMenu);
    window.addEventListener('beforeunload', (ev) => {
      if (S.dirty) {
        ev.preventDefault();
        ev.returnValue = '';
      }
    });

    // Top bar actions
    els.pickFileBtn?.addEventListener('click', handleOpenFileDialog);
    els.reloadBtn?.addEventListener('click', async () => {
      if (S.dirty && !(await askConfirm('确定重新加载并丢弃所有未保存的修改？', '重新加载'))) return;
      reloadFrom((S.model && S.model.file) || '', { playSound: true });
    });
    els.saveBtn?.addEventListener('click', handleSave);
    els.backupDirBtn?.addEventListener('click', handlePickBackupDir);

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
          const isCacheCat = ci === findCacheCategoryIndex(cats);
          const ok = await askConfirm(`确定删除类别「${store.displayCategoryName(cat && cat.name) || '未命名'}」（含 ${(cat && store.modsOf(cat).length) || 0} 件装备）？`, '删除类别');
          if (!ok) return;
          if (!isCacheCat && cat) {
            for (const m of store.modsOf(cat)) {
              const syncRes = advancedCtrl.removeAidFromBuildSync(e, m.ability_id);
              if (!syncRes.ok) {
                showToast(syncRes.message, 'err', 3600);
                return;
              }
            }
          }
          store.deleteCategory(e, ci);
          if (isCacheCat) advancedCtrl.syncPlanFromEntry(e);
          renderAll();
          return;
        }
      }

      // Focus mod card or category
      if (e && e.parsed && S.editMode) {
        const modEntry = ev.target.closest('.build-mod-entry');
        if (modEntry) {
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

    // Drag & drop for mod cards and categories
    els.viewBuilds?.addEventListener('dragstart', (ev) => {
      if (!S.editMode) { ev.preventDefault(); return; }
      const catDrag = ev.target.closest('[data-cat-drag]');
      if (catDrag) {
        dragCatIndex = Number(catDrag.dataset.catDrag);
        dragModPayload = null;
        dragModEl = null;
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
        dragCatIndex = -1;
        tooltip.hide();
        clearRelationHighlight();
        ev.dataTransfer.effectAllowed = 'move';
        ev.dataTransfer.setData('text/plain', `mod:${dragModPayload.ci}:${dragModPayload.mi}`);
        modEl.classList.add('dragging');
      }
    });

    els.viewBuilds?.addEventListener('dragend', () => {
      dragModPayload = null;
      dragModEl = null;
      dragCatIndex = -1;
      for (const el of els.viewBuilds.querySelectorAll('.drag-over, .dragging, .dragging-remove')) {
        el.classList.remove('drag-over', 'dragging', 'dragging-remove');
      }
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
      if (dragModPayload) {
        const targetMod = ev.target.closest('.build-mod-entry');
        const targetCat = ev.target.closest('.build-cat');
        if (!targetMod && !targetCat) return;
        ev.preventDefault();
        if (dragModEl) dragModEl.classList.remove('dragging-remove');
        for (const el of els.viewBuilds.querySelectorAll('.drag-over')) el.classList.remove('drag-over');
        (targetMod || targetCat).classList.add('drag-over');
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
        const payload = dragModPayload;
        const targetMod = ev.target.closest('.build-mod-entry');
        const targetCat = ev.target.closest('.build-cat');
        if (targetMod || targetCat) {
          ev.preventDefault();
          dragModPayload = null;
          dragModEl = null;
          clearDragClasses();
          const moved = targetMod
            ? store.moveMod(e, payload.ci, payload.mi, Number(targetMod.dataset.ci), Number(targetMod.dataset.mi), { beforeTarget: true })
            : store.moveMod(e, payload.ci, payload.mi, Number(targetCat.dataset.ci), null);
          if (moved) {
            expandInspectorIfCollapsed();
            renderAll();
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
      if (dragModEl) dragModEl.classList.add('dragging-remove');
    });

    document.addEventListener('drop', (ev) => {
      if (!dragModPayload || !S.editMode) return;
      if (ev.target && ev.target.closest && ev.target.closest('.build-cat')) return;
      ev.preventDefault();
      const payload = dragModPayload;
      dragModPayload = null;
      dragModEl = null;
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
      const syncRes = advancedCtrl.removeAidFromBuildSync(e, mod.ability_id);
      if (!syncRes.ok) {
        showToast(syncRes.message, 'err', 3600);
        return;
      }
      const shopItem = itemById.get(String(mod.ability_id));
      store.removeModFromCategory(e, payload.ci, payload.mi);
      renderAll();
      showToast(`已移出「${shopItem ? shopItem.name : ('#' + mod.ability_id)}」`);
    });

    // Pointer resize handle on categories (divided by CSS transform stageScale)
    els.viewBuilds?.addEventListener('mousedown', (ev) => {
      if (!S.editMode) return;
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
      const startH = catEl.offsetHeight || Number(cat.height) || 164;
      const scale = Math.max(0.25, (getStageScale && getStageScale()) || 1);

      const onMove = (mv) => {
        const dx = (mv.clientX - startX) / scale;
        const dy = (mv.clientY - startY) / scale;
        const nextW = Math.max(100, Math.min(1090, Math.round(startW + dx)));
        const nextH = Math.max(60, Math.min(1200, Math.round(startH + dy)));
        cat.width = nextW;
        cat.height = nextH;
        catEl.style.width = `${nextW}px`;
        catEl.style.minHeight = `${nextH}px`;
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
      if (ev.key === 'Enter' && ev.target.dataset && ev.target.dataset.catBind === 'name') {
        ev.preventDefault();
        ev.target.blur();
      }
    });

    els.inspectorBody?.addEventListener('input', (ev) => {
      if (!S.editMode) return;
      const e = store.currentEntry();
      if (!e || !e.build) return;
      const t = ev.target;
      if (t.dataset.catBind === 'name' && /[\r\n]/.test(t.value)) {
        t.value = t.value.replace(/[\r\n]+/g, ' ');
      }
      if (t.classList && t.classList.contains('auto-grow')) {
        autoGrowTextarea(t);
      }

      const buildPath = t.dataset.bind;
      if (buildPath === 'build.name') {
        e.build.name = t.value;
        e.title = t.value;
        store.markDirty();
        const hdrName = els.viewBuilds?.querySelector('.build-header-name');
        if (hdrName) hdrName.textContent = t.value || '(未命名)';
        renderSidebar();
        renderStatus();
        return;
      }
      if (buildPath === 'build.description') {
        e.build.description = t.value;
        store.markDirty();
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
            if (catEl) catEl.style.width = `${cat.width}px`;
          }
        } else if (catBind === 'height') {
          const h = Number(t.value);
          if (Number.isFinite(h) && h >= 60) {
            cat.height = Math.max(60, Math.min(1200, h));
            const catEl = els.viewBuilds?.querySelector(`.build-cat[data-ci="${ci}"]`);
            if (catEl) catEl.style.minHeight = `${cat.height}px`;
          }
        }
        store.markDirty();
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
          store.setAnnotation(mod, t.value);
          renderBuildsCanvas();
          renderStatus();
        } else if (modBind === 'sell') {
          store.setSellPriority(mod, t.value);
          renderBuildsCanvas();
          renderStatus();
        }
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
          if (ok) { store.clearSkillOrder(e); renderSkillDock(); renderStatus(); }
        }
        return;
      }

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
      hoveredSkillState = { baseAid: aid, displayAid: subEl ? Number(subEl.dataset.subSkill) : aid };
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
      hoveredSkillState = { baseAid: aid, displayAid: subEl ? Number(subEl.dataset.subSkill) : aid };
      const res = store.removeSkillTier(e, aid);
      if (!res.ok) {
        showToast(res.reason, 'info');
        return;
      }
      renderSkillDock();
      renderStatus();
    });

    els.skillDockPanel?.addEventListener('mouseover', (ev) => {
      if (advancedModeOn) return;
      const skBtn = ev.target.closest('.skill-btn[data-skill]');
      if (!skBtn) return;
      const baseAid = Number(skBtn.dataset.skill);
      const subEl = ev.target.closest('.sk-sub[data-sub-skill]');
      const displayAid = subEl ? Number(subEl.dataset.subSkill) : baseAid;
      if (hoveredSkillState && hoveredSkillState.baseAid === baseAid && hoveredSkillState.displayAid === displayAid) return;
      hoveredSkillState = { baseAid, displayAid };
      const e = store.currentEntry();
      const detail = skillDetailsMap && skillDetailsMap[String(displayAid)];
      if (!e || !detail || !abilityTooltip) return;
      const st = store.getSkillAllocatedState(e, baseAid);
      abilityTooltip.show(detail, skBtn, els.skillDockPanel.getBoundingClientRect(), st);
    });

    els.skillDockPanel?.addEventListener('mouseout', (ev) => {
      if (advancedModeOn) return;
      const skBtn = ev.target.closest('.skill-btn[data-skill]');
      if (!skBtn) return;
      const nextBtn = ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('.skill-btn[data-skill]');
      if (nextBtn) return;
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
    handleSourceItemContextMenu,
    isPickingMode: () => !!getActivePickState(),
    getState: () => S,
  };
}
