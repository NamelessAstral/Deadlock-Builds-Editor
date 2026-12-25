// 技能悬浮详情卡控制器（CitadelTooltipAbilityDetails, 560px；基础模式位于加点表上方，高级模式位于技能轨道/魂魄轴上方）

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

export function applyUpgradesToStat(stat, activePUs, modifierCtx = null) {
  if (!stat) return null;
  const baseScaling = (stat.scaling && Number(stat.scaling.multiplier) > 0) ? stat.scaling : null;
  const hits = (activePUs || []).filter((pu) => pu.name === stat.key);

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

  if (modifierCtx && curNum !== null) {
    if (nextScaling && cleanMult > 0) {
      const kind = nextScaling.kind || '';
      const sType = nextScaling.type || '';
      if (kind === 'spirit' || sType === 'ETechPower') {
        curNum += (Number(modifierCtx.spiritPower) || 0) * cleanMult;
      } else if (kind === 'boon' || sType === 'ELevelUpBoons') {
        curNum += (Number(modifierCtx.boonLevel) || 0) * cleanMult;
      } else if (kind === 'melee') {
        const meleeVal = sType === 'EHeavyMeleeDamage'
          ? (Number(modifierCtx.heavyMelee) || 0)
          : (Number(modifierCtx.lightMelee) || 0);
        curNum += meleeVal * cleanMult;
      } else if (sType === 'EBaseWeaponDamageIncrease') {
        curNum += (Number(modifierCtx.weaponPowerPct) || 0) * cleanMult;
      }
    }

    const sm = stat.scaleMeta;
    const smStats = sm && Array.isArray(sm.stats) ? sm.stats : null;
    const immune = !!(sm && sm.statScale === 0);
    if (smStats && !immune) {
      if (smStats.includes('ETechCooldown')) {
        const cdMult = Number(modifierCtx.cdMult);
        if (Number.isFinite(cdMult) && cdMult > 0) {
          curNum = sm.statScale === -1 ? (curNum / cdMult) : (curNum * cdMult);
        }
      }
      if (smStats.includes('ETechDuration')) {
        const dMult = Number(modifierCtx.durationMult);
        if (Number.isFinite(dMult) && dMult >= 0) curNum *= dMult;
      }
      if (smStats.includes('ETechRange')) {
        const rMult = Number(modifierCtx.rangeMult);
        if (Number.isFinite(rMult) && rMult >= 0) {
          curNum *= rMult;
          if (sm.rounded) curNum = Math.round(curNum);
        }
      }
      if (smStats.includes('ETechRadius')) {
        const radMult = Number(modifierCtx.radiusMult);
        if (Number.isFinite(radMult) && radMult >= 0) curNum *= radMult;
      }
      if (smStats.includes('EMaxChargesIncrease') && curNum >= 1) {
        curNum += (Number(modifierCtx.bonusCharges) || 0);
      }
      if (smStats.includes('ETechCooldownBetweenChargeUses')) {
        const ccdMult = Number(modifierCtx.chargeCdMult);
        if (Number.isFinite(ccdMult) && ccdMult >= 0) curNum *= ccdMult;
      }
      if (smStats.includes('EHealingOutput')) {
        const hMult = Number(modifierCtx.healAmpMult);
        if (Number.isFinite(hMult) && hMult >= 0) curNum *= hMult;
      }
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

function renderHeaderPills(headerStats, activePUs, modifierCtx = null) {
  if (!headerStats) return { leftHtml: '', rightHtml: '' };
  const leftStats = (headerStats.left || [])
    .map((st) => applyUpgradesToStat(st, activePUs, modifierCtx))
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
  const effCharges = applyUpgradesToStat(headerStats.charges, activePUs, modifierCtx);
  const effChargeNum = effCharges ? parseNumericWithUnit(effCharges.value) : null;
  if (effCharges && effChargeNum && effChargeNum.num > 1) {
    rightPills.push(`
      <span class="ab-hdr-pill right" title="充能次数">
        ${renderPropIcon(effCharges, 'sm')}
        <span class="ab-hdr-val${effCharges.valueChanged ? ' is-upgraded' : ''}">${formatStatVal(effCharges)}</span>
        <span class="ab-hdr-lbl">充能</span>
      </span>`);
    const effChargeCd = applyUpgradesToStat(headerStats.chargeCooldown, activePUs, modifierCtx);
    const effChargeCdNum = effChargeCd ? parseNumericWithUnit(effChargeCd.value) : null;
    if (effChargeCd && (!effChargeCdNum || effChargeCdNum.num > 0)) {
      rightPills.push(`
        <span class="ab-hdr-pill right" title="充能间隔">
          ${renderPropIcon(effChargeCd, 'sm')}
          <span class="ab-hdr-val${effChargeCd.valueChanged ? ' is-upgraded' : ''}">${formatStatVal(effChargeCd)}</span>
        </span>`);
    }
  }
  const effCd = applyUpgradesToStat(headerStats.cooldown, activePUs, modifierCtx);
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

function renderScalingIcon(scaling, heroIcon = null, inline = false) {
  if (!scaling || !scaling.arrow) return '';
  const cls = ['ab-scaling-ico'];
  if (inline) cls.push('is-inline');
  const effHeroIcon = scaling.kind === 'boon' && heroIcon ? heroIcon : null;
  if (scaling.kind === 'boon') cls.push('is-boon');
  if (effHeroIcon) cls.push('has-hero');
  const heroImg = effHeroIcon ? `<img class="ab-scaling-hero" src="${esc(effHeroIcon)}" alt="">` : '';
  return `<span class="${cls.join(' ')}"><img class="ab-scaling-arrow" src="${esc(scaling.arrow)}" alt="">${heroImg}</span>`;
}

function renderPromotedCard(rawStat, activePUs, modifierCtx = null, heroIcon = null) {
  const st = applyUpgradesToStat(rawStat, activePUs, modifierCtx);
  const scaling = st.scaling
    ? `<span class="ab-scale-badge${st.scaleChanged ? ' is-upgraded' : ''}" style="color:${esc(st.scaling.color)}">${renderScalingIcon(st.scaling, heroIcon, false)}x${esc(st.scaling.multiplier)}</span>`
    : '';
  return `
    <div class="ab-promoted-card">
      ${scaling}
      <div class="ab-prom-val-row">${renderPropIcon(st, 'md')}<span class="ab-prom-val${st.valueChanged ? ' is-upgraded' : ''}">${formatStatVal(st)}</span></div>
      <div class="ab-prom-lbl">${esc(st.label)}</div>
    </div>`;
}

function renderBasicStat(rawStat, activePUs, modifierCtx = null, heroIcon = null) {
  const st = applyUpgradesToStat(rawStat, activePUs, modifierCtx);
  const scaling = st.scaling
    ? `<span class="ab-basic-scale${st.scaleChanged ? ' is-upgraded' : ''}" style="color:${esc(st.scaling.color)}">${renderScalingIcon(st.scaling, heroIcon, true)}x${esc(st.scaling.multiplier)}</span>`
    : '';
  return `
    <div class="ab-basic-row">
      ${renderPropIcon(st, 'sm')}
      <span class="ab-basic-val${st.valueChanged ? ' is-upgraded' : ''}">${formatStatVal(st)}</span>
      <span class="ab-basic-lbl">${esc(st.label)}</span>
      ${scaling}
    </div>`;
}

function renderSections(detail, activePUs, modifierCtx = null, heroIcon = null) {
  const secs = detail.sections || [];
  let hasContent = false;
  const html = secs.map((sec) => {
    const desc = sec.descHtml ? `<div class="ab-desc">${sanitizeInlineHtml(sec.descHtml)}</div>` : '';
    if (sec.descHtml) hasContent = true;

    const blocks = (sec.blocks || []).map((blk) => {
      const hdr = blk.locHtml ? `<div class="ab-block-hdr">${sanitizeInlineHtml(blk.locHtml)}</div>` : '';
      const prom = (blk.promoted || []).length
        ? `<div class="ab-promoted-row">${blk.promoted.map((p) => renderPromotedCard(p, activePUs, modifierCtx, heroIcon)).join('')}</div>`
        : '';
      if (blk.locHtml || (blk.promoted && blk.promoted.length)) hasContent = true;
      if (!hdr && !prom) return '';
      return `<div class="ab-prop-block">${hdr}${prom}</div>`;
    }).join('');

    const basic = (sec.basicStats || []).length
      ? `<div class="ab-basic-grid">${sec.basicStats.map((b) => renderBasicStat(b, activePUs, modifierCtx, heroIcon)).join('')}</div>`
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
  const heroIcon = (stateMeta && stateMeta.heroIcon) || null;
  const activePUs = collectActiveUpgrades(detail, upgraded);
  let modifierCtx = (stateMeta && stateMeta.modifierCtx) || null;
  if (!modifierCtx && stateMeta && typeof stateMeta.computeModifiers === 'function') {
    const baseEffCharges = applyUpgradesToStat(detail.headerStats && detail.headerStats.charges, activePUs, null);
    const baseChNum = baseEffCharges ? parseNumericWithUnit(baseEffCharges.value) : null;
    const isCharged = !!(baseEffCharges && baseChNum && baseChNum.num > 1);
    modifierCtx = stateMeta.computeModifiers({ isCharged }) || null;
  }
  const { leftHtml, rightHtml } = renderHeaderPills(detail.headerStats, activePUs, modifierCtx);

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
        ${renderSections(detail, activePUs, modifierCtx, heroIcon)}
      </div>
      <div class="ab-upgrades-row">${upgradesHtml}</div>
    </div>`;
}

export function createAbilityTooltipController(rootEl, { getHeroIcon } = {}) {
  let currentKey = null;

  function positionAboveY(anchorRect, ceilingY, { centerAnchor = true } = {}) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const ttW = 560;

    const bottomPx = Math.max(margin, Math.round(vh - ceilingY));
    const availAbove = Math.max(160, Math.floor(vh - bottomPx - margin));
    rootEl.style.maxHeight = `${availAbove}px`;
    rootEl.style.top = 'auto';
    rootEl.style.bottom = `${bottomPx}px`;

    let left = centerAnchor
      ? (anchorRect.left + anchorRect.width * 0.5 - ttW * 0.5)
      : anchorRect.left;
    if (left + ttW + margin > vw) {
      left = vw - ttW - margin;
    }
    if (left < margin) left = margin;
    rootEl.style.left = `${Math.round(left)}px`;
  }

  function positionAboveDock(anchorRect, dockRect, opts = null) {
    const dockTop = dockRect ? dockRect.top : anchorRect.top;
    const ceilingY = dockTop - 10;
    positionAboveY(anchorRect, ceilingY, { centerAnchor: !!(opts && opts.centerAnchor) });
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
    const heroIcon = (stateMeta && stateMeta.heroIcon)
      || (typeof getHeroIcon === 'function' ? (getHeroIcon(detail.heroId) || null) : null);
    const effMeta = (stateMeta && stateMeta.heroIcon === heroIcon)
      ? stateMeta
      : { ...(stateMeta || {}), heroIcon };
    const tierKey = effMeta.upgradedTiers ? [...effMeta.upgradedTiers].sort().join(',') : '';
    const modKey = effMeta.modifierKey ? String(effMeta.modifierKey) : '';
    const heroIconKey = heroIcon ? String(heroIcon) : '';
    const cacheKey = `${detail.id}|${effMeta.unlocked ? 1 : 0}|${tierKey}|${modKey}|${heroIconKey}`;
    if (currentKey !== cacheKey) {
      rootEl.innerHTML = buildAbilityTooltipHtml(detail, effMeta);
      currentKey = cacheKey;
    }
    rootEl.hidden = false;
    const anchorRect = anchorEl.getBoundingClientRect();
    if (opts && opts.placement === 'above' && Number.isFinite(opts.ceilingY)) {
      positionAboveY(anchorRect, opts.ceilingY, { centerAnchor: opts.centerAnchor !== false });
    } else if (opts && opts.placement === 'side') {
      positionNear(anchorRect);
    } else {
      positionAboveDock(anchorRect, dockRect, opts);
    }
  }

  function hide() {
    if (!rootEl) return;
    rootEl.hidden = true;
    currentKey = null;
  }

  return { show, hide };
}
