// 官方全部物品过滤器状态机（citadel_ui_shop_filters.xml/.css）
// 状态设计：tracked（底部保留标签）与 disabled（原位暂取消勾选集合）分离，默认「或」模式
// 来自 top_level_filter_fill.svg：必须声明 preserveAspectRatio="none" 才不会被 285:64 原比锁死高度
const TOP_FILTER_BG_SVG = `<svg class="filter-cat-bg" viewBox="0 0 285 64" preserveAspectRatio="none" aria-hidden="true"><path d="M212.592 62.3836C209.633 65.078 206.066 63.2818 203.067 63.1464C196.286 62.845 189.572 63.6324 182.825 63.5217C170.154 63.3125 157.477 63.4786 144.8 63.4848C138.541 63.4848 132.271 63.7493 126.029 63.411C119.531 63.0603 113.051 63.3617 106.57 63.5586C104.088 63.6324 101.322 63.7185 99.2719 63.0603C96.9717 62.316 95.4609 62.9496 93.5241 63.3864C92.3712 63.6509 90.8718 64.1061 89.7983 62.3037C89.4973 61.8054 87.2311 62.1683 86.2429 62.8143C85.2319 63.4786 84.3175 63.4725 83.3235 63.4725C57.7766 63.4848 32.2296 63.4848 6.68829 63.4786C2.04236 63.4786 0.0147305 61.2702 0.0147305 56.232C0.0147305 43.3505 0.0147305 30.469 0.0147305 17.5814C0.0147305 14.3702 -0.0250269 11.1652 0.0260898 7.95409C0.0828861 4.19544 3.24076 1.29188 6.64286 1.50103C11.4365 1.79631 16.2357 1.88859 21.035 1.99316C21.8302 2.01162 22.7446 2.21462 23.057 0.701323C23.2671 -0.313695 24.7098 -0.0614784 25.2607 0.4245C26.6068 1.61791 26.6976 1.68558 28.2084 1.51949C29.3216 1.39646 30.6279 0.442955 31.6105 1.98086C31.6446 2.03007 33.5359 2.66984 32.3432 1.0089C32.1955 0.8059 32.133 0.529077 32.0308 0.283013C32.3829 0.246103 32.8487 0.0369476 33.0758 0.203041C36.9834 3.14352 41.4135 1.82092 45.6335 1.96856C50.819 2.15311 56.0102 1.98701 61.2014 1.98701C93.8649 1.99932 126.534 2.03622 159.198 1.99932C163.827 1.99932 168.529 1.0089 173.067 1.61791C177.071 2.15311 181.172 2.42378 184.915 1.74095C188.436 1.09503 191.833 3.20503 195.371 1.28573C196.683 0.572139 199.018 2.23923 200.971 2.01777C207.901 1.24882 214.841 2.07313 221.793 1.77171C227.677 1.51334 233.68 1.93165 239.627 1.99932C246.073 2.07313 252.599 2.48529 258.938 1.53794C262.044 1.07042 265.168 3.69101 268.042 1.11963C271.791 3.00203 275.789 1.34724 279.612 2.09774C281.895 2.54066 283.849 5.13049 283.831 7.90487C283.792 16.2219 283.644 24.5573 283.741 32.8559C283.792 37.2727 282.94 41.7388 283.843 46.1434C283.866 46.2418 283.9 46.3894 283.86 46.4448C281.662 49.133 283.905 51.8459 284.042 54.4727C284.212 57.8499 281.963 59.72 281.037 62.3467C280.889 62.7712 279.089 64.832 277.959 62.4452C277.862 62.2483 277.186 62.1437 276.936 62.2914C274.329 63.8416 271.478 62.7589 268.792 63.2387C265.571 63.817 262.578 62.7404 259.523 62.0391C258.517 61.8054 259.029 63.534 257.677 63.3617C255.098 63.0419 252.429 63.6201 249.833 63.3679C247.425 63.1341 245.096 63.2387 242.694 63.3679C236.622 63.6816 230.522 63.3925 224.434 63.4356C223.537 63.4356 223.531 61.8608 223.071 62.3713C222.548 62.9496 220.742 59.8307 221.498 63.0419C221.52 63.1341 221.231 63.4233 221.185 63.3987C218.408 61.9407 215.131 65.2195 212.518 62.3221L212.688 62.1683L212.603 62.3898L212.592 62.3836Z" fill="currentColor"/></svg>`;

function textMatchesItem(item, q) {
  if (!q) return true;
  if ((item.name || '').toLowerCase().includes(q)) return true;
  if ((item.englishName || '').toLowerCase().includes(q)) return true;
  if ((item.devName || '').toLowerCase().includes(q)) return true;
  if ((item.fallbackDesc || '').toLowerCase().includes(q)) return true;
  for (const sec of (item.sections || [])) {
    for (const blk of (sec.blocks || [])) {
      if ((blk.descHtml || '').replace(/<[^>]+>/g, ' ').toLowerCase().includes(q)) return true;
      for (const st of [...(blk.importantStats || []), ...(blk.stats || [])]) {
        if ((st.label || '').toLowerCase().includes(q)) return true;
      }
    }
  }
  return false;
}

export function createShopFilters(opts) {
  const {
    filtersRoot,
    activeBar,
    breadcrumbsList,
    andOrSwitch,
    clearBtn,
    filterGroups,
    filterMeta,
    items,
    onChange,
    audio,
  } = opts;

  const tracked = new Set();
  const disabled = new Set();
  let andMode = false;
  let searchText = '';
  let openGroupId = null;

  const isEnabled = (fid) => tracked.has(fid) && !disabled.has(fid);
  const getActiveIds = () => [...tracked].filter((fid) => !disabled.has(fid));

  // 预计算每个过滤条件的命中件数
  const filterCounts = {};
  for (const fid of Object.keys(filterMeta)) {
    filterCounts[fid] = items.filter((it) => (it.filters || []).includes(fid)).length;
  }

  function groupFilterIds(grp) {
    const out = [];
    for (const ent of grp.entries) {
      if (ent.kind === 'filter') out.push(ent.id);
      else if (ent.kind === 'subgroup') out.push(...ent.filters.map((f) => f.id));
    }
    return out;
  }

  function itemMatches(item) {
    if (!textMatchesItem(item, searchText)) return false;
    const activeIds = getActiveIds();
    if (activeIds.length === 0) return true;
    const itemFilters = item.filters || [];
    if (andMode) {
      for (const fid of activeIds) {
        if (!itemFilters.includes(fid)) return false;
      }
      return true;
    }
    for (const fid of activeIds) {
      if (itemFilters.includes(fid)) return true;
    }
    return false;
  }

  function renderFilterIcon(f) {
    if (!f.icon) return '';
    return `<span class="filter-ico-mask" style="-webkit-mask-image:url('${f.icon}');mask-image:url('${f.icon}')"></span>`;
  }

  function renderFilterRow(f, inSubgroup) {
    const isSel = isEnabled(f.id);
    const cnt = filterCounts[f.id] || 0;
    return `
      <button type="button" class="filter-row${inSubgroup ? ' in-subgroup' : ''}${isSel ? ' selected' : ''}" data-fid="${f.id}">
        <span class="filter-chk">${isSel ? '✓' : ''}</span>
        ${renderFilterIcon(f)}
        <span class="filter-row-label">${f.label}</span>
        <span class="filter-row-cnt">${cnt}</span>
      </button>`;
  }

  function buildMenusDom() {
    filtersRoot.innerHTML = '';

    const listEl = document.createElement('div');
    listEl.className = 'filter-list';

    for (const grp of filterGroups) {
      const wrap = document.createElement('div');
      wrap.className = 'filter-cat-wrap';
      wrap.dataset.group = grp.id;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'filter-cat-btn';
      btn.innerHTML = `
        ${TOP_FILTER_BG_SVG}
        <span class="filter-cat-sigil" style="background-image:url('${grp.sigil}')"></span>
        <span class="filter-cat-label">${grp.label}</span>`;
      wrap.appendChild(btn);

      const menu = document.createElement('div');
      menu.className = 'filter-menu';
      menu.dataset.group = grp.id;
      menu.hidden = true;

      let menuBody = '';
      for (const ent of grp.entries) {
        if (ent.kind === 'filter') {
          menuBody += renderFilterRow(ent, false);
        } else if (ent.kind === 'subgroup') {
          const ids = ent.filters.map((f) => f.id).join(',');
          menuBody += `
            <button type="button" class="filter-subgroup-hdr" data-subids="${ids}">
              <span class="filter-chk"></span>
              <span class="filter-row-label">${ent.label}</span>
            </button>`;
          for (const f of ent.filters) {
            menuBody += renderFilterRow(f, true);
          }
        }
      }
      menuBody += `<div class="filter-menu-foot">左键单选 ｜ 右键或 Ctrl+左键多选</div>`;
      menu.innerHTML = menuBody;
      wrap.appendChild(menu);

      // 悬浮打开分组菜单
      wrap.addEventListener('mouseenter', () => setOpenGroup(grp.id));
      wrap.addEventListener('mouseleave', () => setOpenGroup(null));

      // 点击 / 右键大类按钮：左键单选，右键或 Ctrl+左键多选
      btn.addEventListener('click', (ev) => {
        const multi = ev.ctrlKey || ev.metaKey || ev.shiftKey;
        applyGroupToggle(groupFilterIds(grp), multi);
      });
      btn.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        applyGroupToggle(groupFilterIds(grp), true);
      });

      // 右键点击菜单内的中类别或单项：均走多选且禁用浏览器右键菜单
      menu.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        const subHdr = ev.target.closest('.filter-subgroup-hdr');
        if (subHdr) {
          const ids = (subHdr.dataset.subids || '').split(',').filter(Boolean);
          applyGroupToggle(ids, true);
          return;
        }
        const row = ev.target.closest('.filter-row');
        if (row) toggleFilter(row.dataset.fid, true);
      });

      menu.addEventListener('click', (ev) => {
        const multi = ev.ctrlKey || ev.metaKey || ev.shiftKey;
        const subHdr = ev.target.closest('.filter-subgroup-hdr');
        if (subHdr) {
          const ids = (subHdr.dataset.subids || '').split(',').filter(Boolean);
          applyGroupToggle(ids, multi);
          return;
        }
        const row = ev.target.closest('.filter-row');
        if (!row) return;
        toggleFilter(row.dataset.fid, multi);
      });

      listEl.appendChild(wrap);
    }

    // 搜索框（原版无左侧放大镜图标）
    const searchBox = document.createElement('div');
    searchBox.className = 'shop-search-box';
    searchBox.innerHTML = `
      <input type="text" class="shop-search-input" id="shopSearchInput" placeholder="搜索装备名 / 英文 / 属性…" spellcheck="false">
      <button type="button" class="shop-search-clear" id="shopSearchClear" hidden title="清空搜索">✕</button>`;

    const inputEl = searchBox.querySelector('#shopSearchInput');
    const clearSearchEl = searchBox.querySelector('#shopSearchClear');

    inputEl.addEventListener('mousedown', () => audio?.playSearchClick());
    inputEl.addEventListener('input', () => {
      searchText = inputEl.value.trim().toLowerCase();
      clearSearchEl.hidden = !searchText;
      onChange();
    });
    clearSearchEl.addEventListener('click', () => {
      inputEl.value = '';
      searchText = '';
      clearSearchEl.hidden = true;
      onChange();
    });

    filtersRoot.appendChild(listEl);
    filtersRoot.appendChild(searchBox);
  }

  function setOpenGroup(gid) {
    openGroupId = gid;
    for (const wrap of filtersRoot.querySelectorAll('.filter-cat-wrap')) {
      const open = wrap.dataset.group === openGroupId;
      wrap.classList.toggle('menu-open', open);
      const menu = wrap.querySelector('.filter-menu');
      if (menu) menu.hidden = !open;
    }
  }

  function applyGroupToggle(ids, multi) {
    if (!ids || ids.length === 0) return;
    if (multi) {
      const allSel = ids.every(isEnabled);
      if (allSel) {
        ids.forEach((id) => {
          tracked.delete(id);
          disabled.delete(id);
        });
      } else {
        ids.forEach((id) => {
          tracked.add(id);
          disabled.delete(id);
        });
      }
    } else {
      const active = getActiveIds();
      const exactSame = active.length === ids.length && ids.every(isEnabled);
      tracked.clear();
      disabled.clear();
      if (!exactSame) ids.forEach((id) => tracked.add(id));
    }
    syncUi();
  }

  function toggleFilter(fid, multi) {
    if (!fid) return;
    if (multi) {
      if (isEnabled(fid)) {
        tracked.delete(fid);
        disabled.delete(fid);
      } else {
        tracked.add(fid);
        disabled.delete(fid);
      }
    } else {
      const active = getActiveIds();
      const exactSame = active.length === 1 && isEnabled(fid);
      tracked.clear();
      disabled.clear();
      if (!exactSame) tracked.add(fid);
    }
    syncUi();
  }

  function syncUi() {
    // 1. 同步大类激活态、小类勾选状态与中类别全选/半选状态
    for (const grp of filterGroups) {
      const wrap = filtersRoot.querySelector(`.filter-cat-wrap[data-group="${grp.id}"]`);
      if (!wrap) continue;
      const ids = groupFilterIds(grp);
      const cnt = ids.filter(isEnabled).length;
      wrap.classList.toggle('has-active', cnt > 0);
      for (const subHdr of wrap.querySelectorAll('.filter-subgroup-hdr')) {
        const subIds = (subHdr.dataset.subids || '').split(',').filter(Boolean);
        const selCnt = subIds.filter(isEnabled).length;
        const allSel = subIds.length > 0 && selCnt === subIds.length;
        const partial = selCnt > 0 && selCnt < subIds.length;
        subHdr.classList.toggle('selected', allSel);
        subHdr.classList.toggle('partial', partial);
        const chk = subHdr.querySelector('.filter-chk');
        if (chk) chk.textContent = allSel ? '✓' : '';
      }
      for (const row of wrap.querySelectorAll('.filter-row')) {
        const isSel = isEnabled(row.dataset.fid);
        row.classList.toggle('selected', isSel);
        const chk = row.querySelector('.filter-chk');
        if (chk) chk.textContent = isSel ? '✓' : '';
      }
    }

    // 2. 同步生效条件面包屑条（保留暂时取消勾选的标签便于对比）
    activeBar.hidden = tracked.size === 0;
    breadcrumbsList.innerHTML = '';
    const trackedList = [...tracked];
    trackedList.forEach((fid, idx) => {
      const meta = filterMeta[fid];
      if (!meta) return;
      if (idx > 0) {
        const sep = document.createElement('span');
        sep.className = 'breadcrumb-sep';
        sep.textContent = andMode ? '且' : '或';
        breadcrumbsList.appendChild(sep);
      }
      const enabled = !disabled.has(fid);
      const chip = document.createElement('span');
      chip.className = `breadcrumb-chip${enabled ? '' : ' toggle-disabled'}`;
      chip.style.setProperty('--chip-bg', meta.groupColor);

      const bgEl = document.createElement('span');
      bgEl.className = 'breadcrumb-chip-bg';
      chip.appendChild(bgEl);

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'breadcrumb-toggle';
      toggleBtn.title = enabled ? '点击暂时取消勾选（保留标签便于对比）' : '点击重新启用该筛选条件';
      toggleBtn.innerHTML = `<span class="filter-chk">${enabled ? '✓' : ''}</span>${renderFilterIcon(meta)}<span class="breadcrumb-label">${meta.label}</span>`;
      toggleBtn.addEventListener('click', () => {
        if (disabled.has(fid)) disabled.delete(fid);
        else disabled.add(fid);
        syncUi();
      });
      chip.appendChild(toggleBtn);

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'breadcrumb-close';
      closeBtn.title = '移除该筛选条件';
      closeBtn.setAttribute('aria-label', '移除');
      closeBtn.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 2L10 10M10 2L2 10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
      closeBtn.addEventListener('click', () => {
        tracked.delete(fid);
        disabled.delete(fid);
        syncUi();
      });
      chip.appendChild(closeBtn);

      breadcrumbsList.appendChild(chip);
    });

    for (const b of andOrSwitch.querySelectorAll('.switch-btn')) {
      b.classList.toggle('active', (b.dataset.mode === 'and') === andMode);
    }
    andOrSwitch.setAttribute('aria-checked', String(andMode));

    onChange();
  }

  andOrSwitch.addEventListener('click', () => {
    andMode = !andMode;
    syncUi();
  });
  andOrSwitch.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      andMode = !andMode;
      syncUi();
    }
  });

  clearBtn.addEventListener('click', () => {
    tracked.clear();
    disabled.clear();
    syncUi();
  });

  buildMenusDom();
  syncUi();

  return {
    itemMatches,
    hasActiveFilter: () => getActiveIds().length > 0 || !!searchText,
  };
}
