// 2026 装备卡片 DOM 构造器（CitadelShopMod, 76×114px）

const CAT_SLUG = { Weapon: 'weapon', Vitality: 'vitality', Spirit: 'spirit' };

export function createItemCard(item, idx, options = {}) {
  const showTier = !!options.showTier;
  const catSlug = CAT_SLUG[item.category] || 'weapon';
  const tier = Math.max(1, Math.min(4, Number(item.tier) || 1));
  const maskIdx = (idx % 3) + 1;
  const texIdx = (idx % 3) + 1;

  const outer = document.createElement('div');
  outer.className = 'mod-card-outer' + (item.isActive ? ' is-active' : '') + (showTier ? ' show-tier' : '');
  outer.dataset.id = String(item.id);
  outer.dataset.devName = item.devName;
  outer.dataset.cat = item.category;
  outer.dataset.tier = String(tier);

  const inner = document.createElement('div');
  inner.className = 'mod-card-inner';

  // Layer 1: Card Backer
  const backer = document.createElement('div');
  backer.className = 'mod-backer';
  backer.style.backgroundImage = `url("assets/shop/cards/card_backer_${catSlug}_t${tier}.png")`;
  inner.appendChild(backer);

  // Layer 2: Icon Container + Shadow Wrapper + Imbue Tag
  const iconWrap = document.createElement('div');
  iconWrap.className = 'mod-icon-wrap';

  const iconShadow = document.createElement('div');
  iconShadow.className = 'mod-icon-shadow';

  const img = document.createElement('img');
  img.className = 'mod-icon-img';
  img.src = item.icon;
  img.alt = item.name;
  img.draggable = false;
  img.loading = 'lazy';
  img.decoding = 'async';
  if (!item.isActive) img.dataset.mask = String(maskIdx);
  iconShadow.appendChild(img);
  iconWrap.appendChild(iconShadow);

  if (item.imbue) {
    const imb = document.createElement('span');
    imb.className = 'mod-imbue-badge';
    imb.textContent = '加强';
    iconWrap.appendChild(imb);
  }

  inner.appendChild(iconWrap);

  // Layer 3: Paper Texture (multiply)
  const tex = document.createElement('div');
  tex.className = 'mod-paper-texture';
  tex.style.backgroundImage = `url("assets/shop/cards/shopitem_papertexture0${texIdx}.png")`;
  inner.appendChild(tex);

  // Layer 4: Name Area
  const nameArea = document.createElement('div');
  nameArea.className = 'mod-name-area';
  const nameSpan = document.createElement('span');
  nameSpan.className = 'mod-name-text';
  nameSpan.textContent = item.name;
  nameArea.appendChild(nameSpan);
  inner.appendChild(nameArea);

  outer.appendChild(inner);

  // Layer 5: Corner Tier Cap（独立于 .mod-card-inner 遮罩之外，避免悬停触发像素重算位移）
  const tierLayer = document.createElement('div');
  tierLayer.className = 'mod-tier-layer';

  const cap = document.createElement('div');
  cap.className = 'mod-tier-cap';
  const capBg = document.createElement('div');
  capBg.className = 'mod-tier-cap-bg';
  const capNum = document.createElement('div');
  capNum.className = 'mod-tier-num';
  // Panorama #TierContainer ui-scale: 140% (5/7/9/11px * 1.4 = 7/9.8/12.6/15.4px)
  const wMap = { 1: 7, 2: 9.8, 3: 12.6, 4: 15.4 };
  const mrMap = { 1: '5.6px', 2: '4.2px', 3: '2.8px', 4: '1.4px' };
  capNum.style.width = `${wMap[tier] || 9.8}px`;
  capNum.style.marginRight = mrMap[tier] || '2.8px';
  const numUrl = `url("assets/shop/ui/tier_numbers_small_0${tier}.svg")`;
  capNum.style.webkitMaskImage = numUrl;
  capNum.style.maskImage = numUrl;
  cap.appendChild(capBg);
  cap.appendChild(capNum);
  tierLayer.appendChild(cap);
  outer.appendChild(tierLayer);

  // Layer 6: Outline
  const outline = document.createElement('div');
  outline.className = 'mod-outline';
  outer.appendChild(outline);

  // Layer 7: Straddling ACTIVE Pill
  if (item.isActive) {
    const activePill = document.createElement('div');
    activePill.className = 'mod-active-pill';
    activePill.textContent = '主动';
    outer.appendChild(activePill);
  }

  return outer;
}
