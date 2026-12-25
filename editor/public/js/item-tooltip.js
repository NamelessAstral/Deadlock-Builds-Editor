// 装备悬浮详情卡控制器（CitadelTooltipModDetails, 450px）

const SECTION_LABEL_ZH = {
  innate: '固有属性',
  passive: '被动',
  active: '主动',
};

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// 清洗官方 loc_string：保留官方 span/br/svg/img 本地图标，剔除脚本及外链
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

function renderPropIcon(stat) {
  if (!stat || !stat.icon) return '';
  if (stat.preColored) {
    return `<img class="tt-prop-ico-img" src="${esc(stat.icon)}" alt="">`;
  }
  const wash = stat.wash || '#FFEFD7';
  const maskCss = `background-color:${esc(wash)};-webkit-mask-image:url('${esc(stat.icon)}');mask-image:url('${esc(stat.icon)}');`;
  return `<span class="tt-prop-ico-mask" style="${maskCss}"></span>`;
}

function importantLabelCls(stat) {
  const cc = stat.cssClass || '';
  if (cc === 'bullet_damage' || cc === 'melee_damage' || cc === 'fire_rate' || cc === 'clipsize') return 'courage';
  if (cc === 'tech_damage' || cc === 'tech_power' || cc === 'spirit' || cc === 'slow' || stat.icon === 'assets/properties/spirit.svg') return 'spirit';
  if (cc === 'health' || cc === 'healing' || cc === 'move_speed' || cc === 'movement_speed' || cc === 'combat_barrier') return 'armor';
  return '';
}

function formatBuildupPercent(raw) {
  if (!Number.isFinite(raw)) return '';
  if (raw >= 20) return String(Math.round(raw));
  return String(Math.round(raw * 10) / 10);
}

function hasValidHeroRate(heroCtx) {
  return !!(heroCtx && Number.isFinite(heroCtx.rate) && heroCtx.rate > 0);
}

function parseItemNumericWithUnit(raw) {
  const s = String(raw == null ? '' : raw).trim();
  const m = s.match(/^([+-]?\d+(?:\.\d+)?)\s*(.*)$/);
  if (!m) return null;
  const num = Number.parseFloat(m[1]);
  if (!Number.isFinite(num)) return null;
  return { num, unit: m[2] || '' };
}

function formatItemCleanNum(n) {
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 100) / 100;
  const clean = Object.is(rounded, -0) ? 0 : rounded;
  return String(clean);
}

export function applyItemModifiersToStat(stat, modifierCtx = null, heroCtx = null) {
  if (!stat) return null;
  let valStr = stat.value == null ? '' : String(stat.value);
  if (stat.buildupScale && hasValidHeroRate(heroCtx)) {
    const base = Number.parseFloat(valStr);
    if (Number.isFinite(base)) {
      valStr = formatBuildupPercent(base * heroCtx.rate);
    }
  }
  if (!modifierCtx) {
    return { ...stat, value: valStr, valueChanged: false };
  }
  const parsed = parseItemNumericWithUnit(valStr);
  if (!parsed) {
    return { ...stat, value: valStr, valueChanged: false };
  }
  const baseNum = parsed.num;
  let curNum = baseNum;

  if (stat.scaling && Number(stat.scaling.multiplier) > 0) {
    const mult = Number(stat.scaling.multiplier);
    const kind = stat.scaling.kind || '';
    const sType = stat.scaling.type || '';
    if (kind === 'spirit' || sType === 'ETechPower') {
      curNum += (Number(modifierCtx.spiritPower) || 0) * mult;
    } else if (kind === 'boon' || sType === 'ELevelUpBoons') {
      curNum += (Number(modifierCtx.boonLevel) || 0) * mult;
    } else if (kind === 'melee') {
      const meleeVal = sType === 'EHeavyMeleeDamage'
        ? (Number(modifierCtx.heavyMelee) || 0)
        : (Number(modifierCtx.lightMelee) || 0);
      curNum += meleeVal * mult;
    } else if (sType === 'EBaseWeaponDamageIncrease') {
      curNum += (Number(modifierCtx.weaponPowerPct) || 0) * mult;
    }
  }

  const sm = stat.scaleMeta;
  const smStats = sm && Array.isArray(sm.stats) ? sm.stats : null;
  const immune = !!(sm && sm.statScale === 0);
  if (smStats && !immune) {
    if (smStats.includes('EItemCooldown')) {
      const cdMult = Number(modifierCtx.itemCdMult);
      if (Number.isFinite(cdMult) && cdMult >= 0) curNum *= cdMult;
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
    if (smStats.includes('EHealingOutput')) {
      const hMult = Number(modifierCtx.healAmpMult);
      if (Number.isFinite(hMult) && hMult >= 0) curNum *= hMult;
    }
  }

  const cleanCur = Number(formatItemCleanNum(curNum));
  const cleanBase = Number(formatItemCleanNum(baseNum));
  if (cleanCur !== cleanBase) {
    return { ...stat, value: formatItemCleanNum(cleanCur) + parsed.unit, valueChanged: true };
  }
  return { ...stat, value: valStr, valueChanged: false };
}

function formatStatValue(stat, heroCtx = null) {
  let valStr = stat.value == null ? '' : String(stat.value);
  if (stat && stat.buildupScale && !stat.valueChanged && hasValidHeroRate(heroCtx)) {
    const base = Number.parseFloat(stat.value);
    if (Number.isFinite(base)) {
      valStr = formatBuildupPercent(base * heroCtx.rate);
    }
  }
  let prefixStr = stat.prefix || '';
  if (prefixStr === '{s:sign}') {
    prefixStr = valStr && !/^[+-]/.test(valStr) ? '+' : '';
  }
  const pre = prefixStr ? `<span class="tt-stat-fix">${esc(prefixStr)}</span>` : '';
  const val = esc(valStr);
  const post = stat.postfix ? `<span class="tt-stat-fix">${esc(stat.postfix)}</span>` : '';
  return `${pre}${val}${post}`;
}

function renderScalingIcon(scaling, heroCtx = null, inline = false) {
  if (!scaling || !scaling.arrow) return '';
  const cls = ['tt-scaling-ico'];
  if (inline) cls.push('is-inline');
  const heroIcon = scaling.kind === 'boon' && heroCtx && heroCtx.heroIcon ? heroCtx.heroIcon : null;
  if (scaling.kind === 'boon') cls.push('is-boon');
  if (heroIcon) cls.push('has-hero');
  const heroImg = heroIcon ? `<img class="tt-scaling-hero" src="${esc(heroIcon)}" alt="">` : '';
  return `<span class="${cls.join(' ')}"><img class="tt-scaling-arrow" src="${esc(scaling.arrow)}" alt="">${heroImg}</span>`;
}

function renderImportantCard(stat, heroCtx = null, modifierCtx = null) {
  const effStat = applyItemModifiersToStat(stat, modifierCtx, heroCtx);
  const scaling = effStat.scaling && Number(effStat.scaling.multiplier) !== 0
    ? `<div class="tt-scaling-badge">${renderScalingIcon(effStat.scaling, heroCtx, false)}<span style="color:${esc(effStat.scaling.color)}">x${esc(effStat.scaling.multiplier)}</span></div>`
    : '';
  const ico = renderPropIcon(effStat);
  const lblCls = importantLabelCls(effStat);
  return `
    <div class="tt-important-card">
      ${scaling}
      <div class="tt-imp-val-row">${ico}<span class="tt-imp-val${effStat.valueChanged ? ' is-buffed' : ''}">${formatStatValue(effStat, heroCtx)}</span></div>
      <div class="tt-imp-label ${lblCls}">${esc(effStat.label)}</div>
    </div>`;
}

function renderStatRow(stat, heroCtx = null, modifierCtx = null) {
  const effStat = applyItemModifiersToStat(stat, modifierCtx, heroCtx);
  const rowCls = 'tt-stat-row' + (effStat.elevated ? ' elevated' : '') + (effStat.negative ? ' negative' : '');
  const ico = renderPropIcon(effStat);
  const scaleInline = effStat.scaling && Number(effStat.scaling.multiplier) !== 0
    ? `<span class="tt-stat-scale-inline" style="color:${esc(effStat.scaling.color)}">${renderScalingIcon(effStat.scaling, heroCtx, true)}x${esc(effStat.scaling.multiplier)}</span>`
    : '';
  const heroNote = (effStat.buildupScale && !hasValidHeroRate(heroCtx)) ? '（随英雄变化）' : '';
  return `
    <div class="${rowCls}">
      ${ico}
      <span class="tt-stat-val${effStat.valueChanged ? ' is-buffed' : ''}">${formatStatValue(effStat, heroCtx)}</span>
      <span class="tt-stat-name">${esc(effStat.label)}${heroNote}</span>
      ${scaleInline}
    </div>`;
}

function renderSections(item, heroCtx = null, modifierCtx = null) {
  const secs = item.sections && item.sections.length ? item.sections : [];
  if (!secs.length && item.fallbackDesc) {
    return `<div class="tt-sections"><div class="tt-section innate"><div class="tt-block"><div class="tt-desc">${sanitizeInlineHtml(item.fallbackDesc)}</div></div></div></div>`;
  }
  const html = secs.map((sec) => {
    const type = sec.type || 'innate';
    let bar = '';
    if (type !== 'innate' || sec.cooldown || sec.chargeUp) {
      const pills = [];
      if (sec.cooldown) {
        let cdVal = sec.cooldown.value;
        let cdBuffed = false;
        if (modifierCtx && !(sec.cooldown.scaleMeta && sec.cooldown.scaleMeta.statScale === 0)) {
          const parsedCd = parseItemNumericWithUnit(sec.cooldown.value);
          const cdMult = Number(modifierCtx.itemCdMult);
          if (parsedCd && Number.isFinite(cdMult) && cdMult >= 0) {
            const nextCd = Number(formatItemCleanNum(parsedCd.num * cdMult));
            const baseCd = Number(formatItemCleanNum(parsedCd.num));
            if (nextCd !== baseCd) {
              cdVal = formatItemCleanNum(nextCd) + parsedCd.unit;
              cdBuffed = true;
            }
          }
        }
        pills.push(`<span class="tt-cd-pill${cdBuffed ? ' is-buffed' : ''}"><span class="tt-cd-ico"></span>${esc(cdVal)}${esc(sec.cooldown.postfix || 's')}</span>`);
      }
      if (sec.chargeUp) {
        pills.push(`<span class="tt-cd-pill"><span class="tt-charge-ico"></span>${esc(sec.chargeUp.value)}${esc(sec.chargeUp.postfix || 's')}</span>`);
      }
      const barLabel = type !== 'innate' ? (SECTION_LABEL_ZH[type] || type) : '被动';
      bar = `
        <div class="tt-sec-bar">
          <span class="tt-sec-label">${esc(barLabel)}</span>
          <div class="tt-sec-pills">${pills.join('')}</div>
        </div>`;
    }

    const blocks = (sec.blocks || []).map((blk) => {
      const desc = blk.descHtml ? `<div class="tt-desc">${sanitizeInlineHtml(blk.descHtml)}</div>` : '';
      const imp = blk.importantStats || [];
      const rows = blk.stats || [];
      if (!imp.length && !rows.length) {
        return `<div class="tt-block">${desc}</div>`;
      }
      const stackCol = imp.length >= 2 ? ' stack-col' : '';
      const impHtml = imp.length
        ? `<div class="tt-important-wrap">${imp.map((s) => renderImportantCard(s, heroCtx, modifierCtx)).join('')}</div>`
        : '';
      const rowsHtml = rows.length
        ? `<div class="tt-rows-wrap">${rows.map((s) => renderStatRow(s, heroCtx, modifierCtx)).join('')}</div>`
        : '';
      return `
        <div class="tt-block">
          ${desc}
          <div class="tt-stats-box${stackCol}">
            ${impHtml}
            ${rowsHtml}
          </div>
        </div>`;
    }).join('');

    return `<div class="tt-section ${esc(type)}">${bar}${blocks}</div>`;
  }).join('');

  return `<div class="tt-sections">${html}</div>`;
}

function renderComponentGroup(title, list) {
  if (!list || !list.length) return '';
  const chips = list.map((c) => `
    <div class="tt-comp-chip">
      <img src="${esc(c.icon)}" alt="">
      <span>${esc(c.name)}</span>
      <span class="tt-comp-cost">${esc(c.cost)}</span>
    </div>`).join('');
  return `
    <div class="tt-comp-group">
      <div class="tt-comp-hdr">${esc(title)}</div>
      <div class="tt-comp-list">${chips}</div>
    </div>`;
}

function renderBuildInfo(buildMeta) {
  if (!buildMeta) return '';
  const hasNote = !!(buildMeta.annotation && String(buildMeta.annotation).trim());
  const hasImbue = !!(buildMeta.imbueSkill && buildMeta.imbueSkill.name);
  const hasSell = Number(buildMeta.sellPriority) > 0;
  const hasReplace = !!(buildMeta.advReplaceLine && String(buildMeta.advReplaceLine).trim());
  if (!hasNote && !hasImbue && !hasSell && !hasReplace) return '';

  const rows = [];
  if (hasReplace) {
    rows.push(`<div class="tt-build-replace">${esc(buildMeta.advReplaceLine)}</div>`);
  }
  if (hasNote) {
    rows.push(`<div class="tt-build-note">${esc(buildMeta.annotation)}</div>`);
  }
  if (hasImbue) {
    const ico = buildMeta.imbueSkill.icon
      ? `<span class="tt-build-imbue-ico"><img src="${esc(buildMeta.imbueSkill.icon)}" alt=""></span>`
      : '';
    rows.push(`
      <div class="tt-build-imbue-row">
        <span class="tt-build-lbl">加强建议：</span>
        ${ico}
        <span class="tt-build-imbue-name">${esc(buildMeta.imbueSkill.name)}</span>
      </div>`);
  }
  if (hasSell) {
    rows.push(`<div class="tt-build-sell"><span class="tt-build-lbl">出售优先级：</span><span>#${esc(Number(buildMeta.sellPriority))}</span></div>`);
  }

  return `<div class="tt-build-info">${rows.join('')}</div>`;
}

export function buildItemTooltipHtml(item, buildMeta = null, heroCtx = null, modifierCtx = null) {
  const imbueBadge = item.imbueZh
    ? `<span class="tt-imbue-chip" title="${esc(item.imbueZh)}">强化技能</span>`
    : '';
  const compHtml = (item.components && item.components.length) || (item.upgradesInto && item.upgradesInto.length)
    ? `<div class="tt-components">
        ${renderComponentGroup('所需前置组件', item.components)}
        ${renderComponentGroup('可合成升级为', item.upgradesInto)}
      </div>`
    : '';
  const buildInfoHtml = renderBuildInfo(buildMeta);

  return `
    <div class="mod-tooltip-card ${esc(item.category)}">
      <div class="tt-header">
        <div class="tt-header-left">
          <div class="tt-title">${esc(item.name)}</div>
          <div class="tt-sub-en">${esc(item.englishName)}</div>
          <div class="tt-cost-row">
            <span class="tt-soul-icon"></span>
            <span class="tt-cost">${esc(item.cost)}</span>
            ${imbueBadge}
          </div>
        </div>
        <img class="tt-header-icon${item.isActive ? ' active' : ''}" src="${esc(item.icon)}" alt="">
      </div>
      ${renderSections(item, heroCtx, modifierCtx)}
      ${compHtml}
    </div>
    ${buildInfoHtml}`;
}

export function createTooltipController(rootEl, { getHeroBuildupRate } = {}) {
  let currentKey = null;

  function positionNear(anchorRect, opts = null) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const gap = 14;
    const ttW = 450;
    const ttH = rootEl.offsetHeight || 360;
    const alignTop = !!(opts && opts.alignTop);
    const avoidRect = opts && opts.avoidRect;

    let top = alignTop ? anchorRect.top : (anchorRect.top - 12);
    if (top + ttH + margin > vh) {
      top = vh - ttH - margin;
    }
    if (top < 8) top = 8;

    const overlapsAvoidVertically = !!(avoidRect && top < avoidRect.bottom + 4);

    // 优先放在卡片右侧；空间不足放左侧（若上移可能碰到三系胶囊则顺便外扩避开）
    let left = anchorRect.right + gap;
    if (overlapsAvoidVertically) {
      left = Math.max(left, avoidRect.right + 10);
    }
    if (left + ttW + margin > vw) {
      left = anchorRect.left - ttW - gap;
      if (overlapsAvoidVertically) {
        left = Math.min(left, avoidRect.left - ttW - 10);
      }
    }
    if (left < margin) {
      left = Math.max(margin, Math.min(vw - ttW - margin, anchorRect.left));
    }

    rootEl.style.left = `${Math.round(left)}px`;
    rootEl.style.top = `${Math.round(top)}px`;
  }

  function show(item, anchorEl, buildMeta = null, opts = null) {
    if (!item || !anchorEl) return;
    const heroCtx = typeof getHeroBuildupRate === 'function' ? (getHeroBuildupRate() || null) : null;
    const heroKey = heroCtx && heroCtx.heroId != null ? String(heroCtx.heroId) : '';
    const heroIconKey = heroCtx && heroCtx.heroIcon ? String(heroCtx.heroIcon) : '';
    const modifierCtx = (opts && opts.modifierCtx) || null;
    const modKey = opts && opts.modifierKey ? String(opts.modifierKey) : '';
    const cacheKey = `${item.id}|${heroKey}|${heroIconKey}|${modKey}|${JSON.stringify(buildMeta || null)}`;
    if (currentKey !== cacheKey) {
      rootEl.innerHTML = buildItemTooltipHtml(item, buildMeta, heroCtx, modifierCtx);
      currentKey = cacheKey;
    }
    rootEl.hidden = false;
    positionNear(anchorEl.getBoundingClientRect(), opts);
  }

  function hide() {
    rootEl.hidden = true;
    currentKey = null;
  }

  return { show, hide };
}
