// 技能悬浮详情卡控制器（CitadelTooltipAbilityDetails, 560px；基础模式位于加点表上方，高级模式浮现于锚点元素旁）

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeInlineHtml(html) {
  if (!html) return '';
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html);
  const walk = (node) => {
    for (let i = node.childNodes.length - 1; i >= 0; i--) {
      const ch = node.childNodes[i];
      if (ch.nodeType === Node.TEXT_NODE) continue;
      if (ch.nodeType !== Node.ELEMENT_NODE) {
        ch.remove();
        continue;
      }
      const tag = ch.tagName.toLowerCase();
      if (tag === 'script' || tag === 'iframe' || tag === 'style' || tag === 'object') {
        ch.remove();
        continue;
      }
      for (const attr of Array.from(ch.attributes)) {
        const an = attr.name.toLowerCase();
        if (an.startsWith('on')) ch.removeAttribute(attr.name);
        if (tag === 'img' && an === 'src' && /^https?:/i.test(attr.value)) {
          ch.setAttribute('src', 'assets/properties/debuff.svg');
        }
      }
      walk(ch);
    }
  };
  walk(tpl.content);
  return tpl.innerHTML;
}

function renderPropIcon(stat, sizeCls = 'sm') {
  if (!stat || !stat.icon) return '';
  if (stat.preColored) {
    return `<img class="ab-prop-ico-img ${sizeCls}" src="${esc(stat.icon)}" alt="">`;
  }
  const wash = stat.wash || '#FFEFD7';
  const maskCss = `background-color:${esc(wash)};-webkit-mask-image:url('${esc(stat.icon)}');mask-image:url('${esc(stat.icon)}');`;
  return `<span class="ab-prop-ico-mask ${sizeCls}" style="${maskCss}"></span>`;
}

function parseNumericWithUnit(raw) {
  const s = String(raw == null ? '' : raw).trim();
  const m = s.match(/^([+-]?\d+(?:\.\d+)?)\s*(.*)$/);
  if (!m) return null;
  const num = Number.parseFloat(m[1]);
  if (!Number.isFinite(num)) return null;
  return { num, unit: m[2] || '', hasSign: /^[+-]/.test(m[1]) };
}

function formatCleanNum(n) {
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 100) / 100;
  const clean = Object.is(rounded, -0) ? 0 : rounded;
  return String(clean);
}

function scalingMetaFromFilter(filter, existing) {
  if (existing) return { ...existing };
  const f = String(filter || '');
  let kind = 'spirit';
  let arrow = 'assets/shop/ui/keystat_spirit_arrow.png';
  let color = '#E7C8FF';
  if (f === 'ELevelUpBoons') {
    kind = 'boon';
    arrow = 'assets/shop/ui/keystat_boon_arrow.png';
    color = '#53E1C4';
  } else if (f === 'EWeaponPower' || f === 'EBaseWeaponDamageIncrease') {
    kind = 'courage';
    arrow = 'assets/shop/ui/keystat_courage_arrow.png';
    color = '#FFD18D';
  } else if (f === 'ELightMeleeDamage' || f === 'EHeavyMeleeDamage') {
    kind = 'melee';
    arrow = 'assets/shop/ui/keystat_melee_arrow.png';
    color = '#FFD18D';
  } else if (f === 'EArmorPower' || f === 'EHealingOutput') {
    kind = 'fortitude';
    arrow = 'assets/shop/ui/keystat_fortitude_arrow.png';
    color = '#D3FC96';
  }
  return { type: f, kind, multiplier: 0, arrow, color };
}

export function applyUpgradesToStat(stat, activePUs) {
  if (!stat) return null;
  const baseScaling = (stat.scaling && Number(stat.scaling.multiplier) > 0) ? stat.scaling : null;
  const hits = (activePUs || []).filter((pu) => pu.name === stat.key);
  if (!hits.length) {
    return { ...stat, scaling: baseScaling, valueChanged: false, scaleChanged: false };
  }

  const parsedBase = parseNumericWithUnit(stat.value);
  let curNum = parsedBase ? parsedBase.num : null;
  const baseNum = curNum;
  const baseUnit = parsedBase ? parsedBase.unit : '';

  let curMult = stat.scaling ? (Number(stat.scaling.multiplier) || 0) : 0;
  const baseMult = curMult;
  let scalingMeta = stat.scaling ? { ...stat.scaling } : null;

  for (const pu of hits) {
    const type = pu.type || 'EAddToBase';
    const bVal = Number.parseFloat(String(pu.bonus == null ? '' : pu.bonus));
    if (!Number.isFinite(bVal)) continue;

    if (type === 'EAddToBase') {
      if (curNum !== null) curNum += bVal;
    } else if (type === 'EMultiplyBase') {
      if (curNum !== null) curNum *= (1 + bVal / 100);
    } else if (type === 'EAddToScale') {
      curMult += bVal;
      scalingMeta = scalingMetaFromFilter(pu.scaleFilter, scalingMeta);
    } else if (type === 'EMultiplyScale') {
      curMult *= bVal;
    }
  }

  let nextVal = stat.value;
  let valueChanged = false;
  if (curNum !== null && baseNum !== null) {
    const cleanCur = Number(formatCleanNum(curNum));
    const cleanBase = Number(formatCleanNum(baseNum));
    if (cleanCur !== cleanBase) {
      nextVal = formatCleanNum(cleanCur) + baseUnit;
      valueChanged = true;
    }
  }

  let nextScaling = baseScaling;
  let scaleChanged = false;
  const cleanMult = Number(formatCleanNum(curMult));
  const cleanBaseMult = Number(formatCleanNum(baseMult));
  if (cleanMult > 0) {
    const meta = scalingMeta || scalingMetaFromFilter('', null);
    nextScaling = { ...meta, multiplier: cleanMult };
    if (cleanMult !== cleanBaseMult) scaleChanged = true;
  } else {
    nextScaling = null;
    if (cleanBaseMult > 0) scaleChanged = true;
  }

  return {
    ...stat,
    value: nextVal,
    scaling: nextScaling,
    valueChanged,
    scaleChanged,
  };
}

function collectActiveUpgrades(detail, upgradedSet) {
  const out = [];
  if (!detail || !Array.isArray(detail.upgrades) || !upgradedSet || !upgradedSet.size) return out;
  const sorted = detail.upgrades.slice().sort((a, b) => a.tier - b.tier);
  for (const u of sorted) {
    if (!upgradedSet.has(u.tier)) continue;
    for (const pu of u.propertyUpgrades || []) out.push(pu);
  }
  return out;
}

function formatStatVal(stat) {
  const valStr = stat.value == null ? '' : String(stat.value);
  let pre = stat.prefix || '';
  if (pre === '{s:sign}') {
    pre = valStr && !/^[+-]/.test(valStr) ? '+' : '';
  }
  const post = stat.postfix && !/(?:m|%|s|秒|米)$/i.test(valStr) ? stat.postfix : '';
  return `${pre ? `<span class="ab-stat-fix">${esc(pre)}</span>` : ''}${esc(valStr)}${post ? `<span class="ab-stat-fix">${esc(post)}</span>` : ''}`;
}

function renderHeaderPills(headerStats, activePUs) {
  if (!headerStats) return { leftHtml: '', rightHtml: '' };
  const leftStats = (headerStats.left || [])
    .map((st) => applyUpgradesToStat(st, activePUs))
    .filter((st) => {
      if (!st) return false;
      const p = parseNumericWithUnit(st.value);
      if (st.key === 'AbilityChannelTime' && p && p.num >= 999) return false;
      return !(p && p.num === 0 && !st.valueChanged);
    });

  const leftHtml = leftStats.map((st) => `
    <span class="ab-hdr-pill" title="${esc(st.label)}">
      ${renderPropIcon(st, 'sm')}
      <span class="ab-hdr-val${st.valueChanged ? ' is-upgraded' : ''}">${formatStatVal(st)}</span>
      <span class="ab-hdr-lbl">${esc(st.label)}</span>
    </span>`).join('');

  const rightPills = [];
  const effCharges = applyUpgradesToStat(headerStats.charges, activePUs);
  const effChargeNum = effCharges ? parseNumericWithUnit(effCharges.value) : null;
  if (effCharges && effChargeNum && effChargeNum.num > 1) {
    rightPills.push(`
      <span class="ab-hdr-pill right" title="充能次数">
        ${renderPropIcon(effCharges, 'sm')}
        <span class="ab-hdr-val${effCharges.valueChanged ? ' is-upgraded' : ''}">${formatStatVal(effCharges)}</span>
        <span class="ab-hdr-lbl">充能</span>
      </span>`);
    const effChargeCd = applyUpgradesToStat(headerStats.chargeCooldown, activePUs);
    const effChargeCdNum = effChargeCd ? parseNumericWithUnit(effChargeCd.value) : null;
    if (effChargeCd && (!effChargeCdNum || effChargeCdNum.num > 0)) {
      rightPills.push(`
        <span class="ab-hdr-pill right" title="充能间隔">
          ${renderPropIcon(effChargeCd, 'sm')}
          <span class="ab-hdr-val${effChargeCd.valueChanged ? ' is-upgraded' : ''}">${formatStatVal(effChargeCd)}</span>
        </span>`);
    }
  }
  const effCd = applyUpgradesToStat(headerStats.cooldown, activePUs);
  const effCdNum = effCd ? parseNumericWithUnit(effCd.value) : null;
  if (effCd && (!effCdNum || effCdNum.num > 0)) {
    rightPills.push(`
      <span class="ab-hdr-pill right cd" title="冷却时间">
        ${renderPropIcon(effCd, 'sm')}
        <span class="ab-hdr-val${effCd.valueChanged ? ' is-upgraded' : ''}">${formatStatVal(effCd)}</span>
      </span>`);
  }
  return { leftHtml, rightHtml: rightPills.join('') };
}

function renderPromotedCard(rawStat, activePUs) {
  const st = applyUpgradesToStat(rawStat, activePUs);
  const scaling = st.scaling
    ? `<span class="ab-scale-badge${st.scaleChanged ? ' is-upgraded' : ''}" style="color:${esc(st.scaling.color)}"><img src="${esc(st.scaling.arrow)}" alt="">x${esc(st.scaling.multiplier)}</span>`
    : '';
  return `
    <div class="ab-promoted-card">
      ${scaling}
      <div class="ab-prom-val-row">${renderPropIcon(st, 'md')}<span class="ab-prom-val${st.valueChanged ? ' is-upgraded' : ''}">${formatStatVal(st)}</span></div>
      <div class="ab-prom-lbl">${esc(st.label)}</div>
    </div>`;
}

function renderBasicStat(rawStat, activePUs) {
  const st = applyUpgradesToStat(rawStat, activePUs);
  const scaling = st.scaling
    ? `<span class="ab-basic-scale${st.scaleChanged ? ' is-upgraded' : ''}" style="color:${esc(st.scaling.color)}"><img src="${esc(st.scaling.arrow)}" alt="">x${esc(st.scaling.multiplier)}</span>`
    : '';
  return `
    <div class="ab-basic-row">
      ${renderPropIcon(st, 'sm')}
      <span class="ab-basic-val${st.valueChanged ? ' is-upgraded' : ''}">${formatStatVal(st)}</span>
      <span class="ab-basic-lbl">${esc(st.label)}</span>
      ${scaling}
    </div>`;
}

function renderSections(detail, activePUs) {
  const secs = detail.sections || [];
  let hasContent = false;
  const html = secs.map((sec) => {
    const desc = sec.descHtml ? `<div class="ab-desc">${sanitizeInlineHtml(sec.descHtml)}</div>` : '';
    if (sec.descHtml) hasContent = true;

    const blocks = (sec.blocks || []).map((blk) => {
      const hdr = blk.locHtml ? `<div class="ab-block-hdr">${sanitizeInlineHtml(blk.locHtml)}</div>` : '';
      const prom = (blk.promoted || []).length
        ? `<div class="ab-promoted-row">${blk.promoted.map((p) => renderPromotedCard(p, activePUs)).join('')}</div>`
        : '';
      if (blk.locHtml || (blk.promoted && blk.promoted.length)) hasContent = true;
      if (!hdr && !prom) return '';
      return `<div class="ab-prop-block">${hdr}${prom}</div>`;
    }).join('');

    const basic = (sec.basicStats || []).length
      ? `<div class="ab-basic-grid">${sec.basicStats.map((b) => renderBasicStat(b, activePUs)).join('')}</div>`
      : '';
    if (sec.basicStats && sec.basicStats.length) hasContent = true;

    if (!desc && !blocks && !basic) return '';
    return `<div class="ab-section">${desc}${blocks}${basic}</div>`;
  }).join('');

  if (!hasContent && detail.fallbackDesc) {
    return `<div class="ab-sections"><div class="ab-section"><div class="ab-desc">${sanitizeInlineHtml(detail.fallbackDesc)}</div></div></div>`;
  }
  return `<div class="ab-sections">${html}</div>`;
}

export function buildAbilityTooltipHtml(detail, stateMeta = null) {
  const upgraded = (stateMeta && stateMeta.upgradedTiers) || new Set();
  const unlocked = !!(stateMeta && stateMeta.unlocked);
  const activePUs = collectActiveUpgrades(detail, upgraded);
  const { leftHtml, rightHtml } = renderHeaderPills(detail.headerStats, activePUs);

  const isUnlocked = unlocked || upgraded.size > 0;
  const levelBadge = isUnlocked
    ? '<span class="ab-lvl-pill on">已解锁</span>'
    : '<span class="ab-lvl-pill un">未解锁</span>';

  const tags = [];
  if (detail.isUltimate) tags.push('<span class="ab-type-pill ult">终极技能</span>');
  if (detail.isPassive) tags.push('<span class="ab-type-pill pass">被动</span>');

  const nextTier = isUnlocked ? [1, 2, 3].find((t) => !upgraded.has(t)) : null;

  const upgradesHtml = (detail.upgrades || []).map((u) => {
    const has = upgraded.has(u.tier);
    const isNext = !has && nextTier === u.tier;
    const costHtml = has
      ? '<span class="ab-up-check-ico" aria-label="已升级"></span>'
      : `<span class="ab-ap-ico"></span><span class="ab-ap-num">${esc(u.cost)}</span>`;
    return `
      <div class="ab-up-col${has ? ' has-upgrade' : (isNext ? ' next-upgrade' : '')}">
        <div class="ab-up-cost">${costHtml}</div>
        <div class="ab-up-body">
          <div class="ab-up-desc">${u.descHtml ? sanitizeInlineHtml(u.descHtml) : '<span class="ab-up-empty">—</span>'}</div>
        </div>
      </div>`;
  }).join('');

  return `
    <div class="ab-tooltip-card">
      <div class="ab-tt-main">
        <div class="ab-tt-header">
          <img class="ab-tt-icon" src="${esc(detail.icon)}" alt="">
          <div class="ab-tt-hdr-mid">
            <div class="ab-tt-title-row">
              <span class="ab-tt-title">${esc(detail.name)}</span>
              ${tags.join('')}
              ${levelBadge}
            </div>
            <div class="ab-tt-sub">${esc(detail.englishName)}</div>
            ${leftHtml ? `<div class="ab-hdr-pills">${leftHtml}</div>` : ''}
          </div>
          ${rightHtml ? `<div class="ab-hdr-right">${rightHtml}</div>` : ''}
        </div>
        ${renderSections(detail, activePUs)}
      </div>
      <div class="ab-upgrades-row">${upgradesHtml}</div>
      <div class="ab-tt-footer">左键加点 · 右键退点</div>
    </div>`;
}

export function createAbilityTooltipController(rootEl) {
  let currentKey = null;

  function positionAboveDock(anchorRect, dockRect) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const ttW = 560;

    // 优先位于技能抽屉上方；若高级画布拉高导致上方空间不足，则自动改为视口侧上方兜底避免压扁
    const dockTop = dockRect ? dockRect.top : anchorRect.top;
    const gap = 10;
    const availAbove = Math.floor(dockTop - 16);
    if (availAbove >= 320) {
      rootEl.style.maxHeight = `${availAbove}px`;
      rootEl.style.top = 'auto';
      rootEl.style.bottom = `${Math.max(12, Math.round(vh - dockTop + gap))}px`;

      let left = anchorRect.left;
      if (left + ttW + margin > vw) {
        left = vw - ttW - margin;
      }
      if (left < margin) left = margin;
      rootEl.style.left = `${Math.round(left)}px`;
      return;
    }

    rootEl.style.maxHeight = `${Math.max(240, vh - margin * 2)}px`;
    rootEl.style.bottom = 'auto';
    rootEl.style.top = `${margin}px`;
    let left = anchorRect.right + 14;
    if (left + ttW + margin > vw) {
      left = anchorRect.left - ttW - 14;
    }
    if (left < margin) {
      left = Math.max(margin, Math.min(vw - ttW - margin, anchorRect.left));
    }
    rootEl.style.left = `${Math.round(left)}px`;
  }

  function positionNear(anchorRect) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const gap = 14;

    // 测量前先清理基础模式可能遗留的 bottom/maxHeight
    rootEl.style.maxHeight = `${Math.max(240, vh - margin * 2)}px`;
    rootEl.style.bottom = 'auto';

    const ttW = rootEl.offsetWidth || 560;
    const ttH = rootEl.offsetHeight || 420;

    let top = anchorRect.top - 12;
    if (top + ttH + margin > vh) {
      top = vh - ttH - margin;
    }
    if (top < 8) top = 8;

    let left = anchorRect.right + gap;
    if (left + ttW + margin > vw) {
      left = anchorRect.left - ttW - gap;
    }
    if (left < margin) {
      left = (vw - anchorRect.right) >= anchorRect.left
        ? Math.max(margin, vw - ttW - margin)
        : margin;
    }

    rootEl.style.left = `${Math.round(left)}px`;
    rootEl.style.top = `${Math.round(top)}px`;
  }

  function show(detail, anchorEl, dockRect, stateMeta = null, opts = null) {
    if (!detail || !anchorEl || !rootEl) return;
    const tierKey = stateMeta && stateMeta.upgradedTiers ? [...stateMeta.upgradedTiers].sort().join(',') : '';
    const cacheKey = `${detail.id}|${stateMeta && stateMeta.unlocked ? 1 : 0}|${tierKey}`;
    if (currentKey !== cacheKey) {
      rootEl.innerHTML = buildAbilityTooltipHtml(detail, stateMeta);
      currentKey = cacheKey;
    }
    rootEl.hidden = false;
    const anchorRect = anchorEl.getBoundingClientRect();
    if ((opts && opts.placement === 'side') || !dockRect) {
      positionNear(anchorRect);
    } else {
      positionAboveDock(anchorRect, dockRect);
    }
  }

  function hide() {
    if (!rootEl) return;
    rootEl.hidden = true;
    currentKey = null;
  }

  return { show, hide };
}
