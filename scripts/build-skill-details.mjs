#!/usr/bin/env node
// 生成复刻技能详情悬浮卡所需的离线全量中文技能数据（44 可用英雄 × 4 技能 = 176 项）
//
// 输入（全部离线读取）：
//   - .local/api-cache/api-items-schinese.json
//   - .local/api-cache/api-items.json (英文回退)
//   - scripts/data/abilities.json
//   - scripts/data/shop-assets.json
//   - scripts/data/build-icon-map.json
//
// 输出：
//   - scripts/data/skill-details.json

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const API_ZH_FILE = path.join(REPO_ROOT, '.local', 'api-cache', 'api-items-schinese.json');
const API_EN_FILE = path.join(REPO_ROOT, '.local', 'api-cache', 'api-items.json');
const ABILITIES_FILE = path.join(__dirname, 'data', 'abilities.json');
const SHOP_ASSETS_FILE = path.join(__dirname, 'data', 'shop-assets.json');
const ICON_MAP_FILE = path.join(__dirname, 'data', 'build-icon-map.json');
const SKILL_ICONS_FILE = path.join(__dirname, 'data', 'skill-icons.json');
const EDITOR_PUBLIC = path.join(REPO_ROOT, 'editor', 'public');
const OUT_FILE = path.join(__dirname, 'data', 'skill-details.json');

// ---------------- 属性图标染色与映射（与 生成商店数据.mjs 一致） ----------------
const CSS_CLASS_ICON_MAP = {
  souls: { file: 'assets/properties/icon_soul.svg', wash: '#99FFD6' },
  cast: { file: 'assets/properties/property_cast.png', wash: null, preColored: true },
  distance: { file: 'assets/properties/range.svg', wash: '#FFEFD7' },
  range: { file: 'assets/properties/property_range.svg', wash: '#FFEFD7' },
  health: { file: 'assets/properties/health.svg', wash: '#00FF99' },
  healing: { file: 'assets/properties/heal.svg', wash: '#00FF99' },
  bullet_armor_up: { file: 'assets/properties/armor_bullet_color.svg', wash: null, preColored: true },
  bullet_armor_down: { file: 'assets/properties/armor_bullet_color.svg', wash: null, preColored: true },
  combat_barrier: { file: 'assets/properties/armor_alt.svg', wash: '#00FF99' },
  bullet_damage: { file: 'assets/properties/damage_bullet_color.svg', wash: null, preColored: true },
  melee_damage: { file: 'assets/properties/melee.svg', wash: '#EC9719' },
  tech_damage: { file: 'assets/properties/damage_magic_color.svg', wash: null, preColored: true },
  tech_power: { file: 'assets/properties/spirit.svg', wash: '#CE90FF' },
  spirit: { file: 'assets/properties/icon_spirit.svg', wash: '#CE90FF' },
  courage: { file: 'assets/properties/icon_courage.svg', wash: '#EC9719' },
  fortitude: { file: 'assets/properties/icon_fortitude.svg', wash: '#7BBA1D' },
  damage: { file: 'assets/properties/damage_crit.svg', wash: '#FF410D' },
  fire_rate: { file: 'assets/properties/fire_rate.svg', wash: '#EC9719' },
  tech_armor_up: { file: 'assets/properties/armor_spirit_color.svg', wash: null, preColored: true },
  tech_armor_down: { file: 'assets/properties/armor_spirit_color.svg', wash: null, preColored: true },
  duration: { file: 'assets/properties/duration.svg', wash: '#FFEFD7' },
  slow: { file: 'assets/properties/condition_slow.svg', wash: '#CE90FF' },
  move_speed: { file: 'assets/properties/move_speed.svg', wash: '#00FF99' },
  movement_speed: { file: 'assets/properties/move_speed.svg', wash: '#00FF99' },
  clipsize: { file: 'assets/properties/ammo_clip_size.svg', wash: '#EC9719' },
  reload_speed: { file: 'assets/properties/ammo_reload.svg', wash: '#EC9719' },
  cooldown: { file: 'assets/properties/cooldown.svg', wash: '#FFEFD7' },
  charge_cooldown: { file: 'assets/properties/recharge.svg', wash: '#FFEFD7' },
  stun: { file: 'assets/properties/condition_stun.svg', wash: '#FFFF00' },
  silence: { file: 'assets/properties/condition_silence.svg', wash: '#CE90FF' },
  curse: { file: 'assets/properties/condition_curse.svg', wash: '#FF410D' },
};

const PROVIDED_TYPE_ICON_TINT = {
  MODIFIER_VALUE_HEALTH_MAX: { file: 'assets/properties/health.svg', wash: '#00FF99' },
  MODIFIER_VALUE_HEALTH_MAX_PERCENT: { file: 'assets/properties/health.svg', wash: '#00FF99' },
  MODIFIER_VALUE_HEALTH_REGEN_PER_SECOND: { file: 'assets/properties/health_regen.svg', wash: '#00FF99' },
  MODIFIER_VALUE_OUT_OF_COMBAT_HEALTH_REGEN: { file: 'assets/properties/health_regen.svg', wash: '#00FF99' },
  MODIFIER_VALUE_BARRIER_HEALTH: { file: 'assets/properties/armor_alt.svg', wash: '#00FF99' },
  MODIFIER_VALUE_HEAL_AMP_CAST_PERCENT: { file: 'assets/properties/healing_booster.svg', wash: '#00FF99' },
  MODIFIER_VALUE_HEAL_AMP_RECEIVE_PERCENT: { file: 'assets/properties/healing_booster.svg', wash: '#00FF99' },
  MODIFIER_VALUE_BULLET_LIFESTEAL: { file: 'assets/properties/health_stealing_bullets_color.svg', wash: null, preColored: true },
  MODIFIER_VALUE_TECH_LIFESTEAL: { file: 'assets/properties/health_stealing_spirit_color.svg', wash: null, preColored: true },
  MODIFIER_VALUE_MELEE_RESIST: { file: 'assets/properties/armor_melee_color.svg', wash: null, preColored: true },
  MODIFIER_VALUE_STATUS_RESISTANCE: { file: 'assets/properties/debuff_remove.svg', wash: '#00FF99' },
  MODIFIER_VALUE_SPRINT_SPEED_BONUS: { file: 'assets/properties/move_sprint.svg', wash: '#00FF99' },
  MODIFIER_VALUE_STAMINA: { file: 'assets/properties/move_stamina.svg', wash: '#00FF99' },
  MODIFIER_VALUE_STAMINA_REGEN_PER_SECOND_PERCENTAGE: { file: 'assets/properties/move_stamina_recharge.svg', wash: '#00FF99' },
  MODIFIER_VALUE_BONUS_BULLET_SPEED_PERCENT: { file: 'assets/properties/bullet_velocity.svg', wash: '#EC9719' },
  MODIFIER_VALUE_BONUS_ABILITY_CHARGES: { file: 'assets/properties/charge.svg', wash: '#CE90FF' },
};

const WASH_BY_FILENAME = {
  'icon_soul.svg': '#99FFD6',
  'health.svg': '#00FF99',
  'health_regen.svg': '#00FF99',
  'heal.svg': '#00FF99',
  'healing_booster.svg': '#00FF99',
  'armor_alt.svg': '#00FF99',
  'debuff_remove.svg': '#00FF99',
  'move_speed.svg': '#00FF99',
  'move_sprint.svg': '#00FF99',
  'move_stamina.svg': '#00FF99',
  'move_stamina_recharge.svg': '#00FF99',
  'melee.svg': '#EC9719',
  'melee_light.svg': '#EC9719',
  'fire_rate.svg': '#EC9719',
  'ammo_clip_size.svg': '#EC9719',
  'ammo_reload.svg': '#EC9719',
  'bullet_velocity.svg': '#EC9719',
  'icon_courage.svg': '#EC9719',
  'icon_fortitude.svg': '#7BBA1D',
  'spirit.svg': '#CE90FF',
  'icon_spirit.svg': '#CE90FF',
  'condition_slow.svg': '#CE90FF',
  'condition_silence.svg': '#CE90FF',
  'charge.svg': '#CE90FF',
  'damage_crit.svg': '#FF410D',
  'condition_curse.svg': '#FF410D',
  'condition_stun.svg': '#FFFF00',
  'cooldown.svg': '#FFEFD7',
  'recharge.svg': '#FFEFD7',
  'duration.svg': '#FFEFD7',
  'range.svg': '#FFEFD7',
  'property_range.svg': '#FFEFD7',
};

const EMBED_URL_MAP = {
  'https://assets-bucket.deadlock-api.com/assets-api-res/icons/icons/properties/condition_silence.svg': 'assets/properties/condition_silence.svg',
  'https://assets-bucket.deadlock-api.com/assets-api-res/images/upgrades/property_tech_armor.png': 'assets/properties/armor_spirit_color.svg',
  'https://assets-bucket.deadlock-api.com/assets-api-res/icons/icons/properties/condition_disarm.svg': 'assets/properties/condition_disarm.svg',
  'https://assets-bucket.deadlock-api.com/assets-api-res/icons/icons/properties/condition_stun.svg': 'assets/properties/condition_stun.svg',
  'https://assets-bucket.deadlock-api.com/assets-api-res/icons/icons/properties/condition_immobilize.svg': 'assets/properties/condition_immobilize.svg',
  'https://assets-bucket.deadlock-api.com/assets-api-res/icons/hud/modifiers/icon_invisible.svg': 'assets/properties/visibility.svg',
  'https://assets-bucket.deadlock-api.com/assets-api-res/images/upgrades/property_bullet_armor.png': 'assets/properties/armor_bullet_color.svg',
  'https://assets-bucket.deadlock-api.com/assets-api-res/images/hud/core/icon_damage_melee.png': 'assets/properties/damage_melee_color.svg',
  'https://assets-bucket.deadlock-api.com/assets-api-res/images/upgrades/property_slow_large.png': 'assets/properties/condition_slow.svg',
};

const HAS_ZH_RE = /[\u4e00-\u9fff]/;

// deadlock-api 简体中文响应中缺失 label / postfix 的属性键（含 loc_token_override）兜底
const PROP_FALLBACK_ZH = {
  LifeStealPercentOnHit: { label: '生命吸取', postfix: '%' },
  MaxBounces: { label: '最大弹跳数' },
  AuraFireRateBonus: { label: '光环射速加成', postfix: '%' },
  TetherDistance: { label: '连结距离', postfix: '米' },
};

// deadlock-api 内联属性标签漏译的英文短语修补
const INLINE_ATTR_ZH = {
  'bonus move speed': '额外移动速度',
  'bonus sprint speed': '额外疾跑速度',
  'slow resistance': '减速抗性',
};

// deadlock-api 未解析 token / 整段未汉化的技能主描述修补
const DESC_OVERRIDE_ZH = {
  '#ability_vampirebat_steallife_desc':
    '挥舞阳伞横扫前方锥形区域，造成元灵伤害，目标已损失生命值越多伤害越高。若挥伞击败目标，自身会获得治疗。',
  'While channeling, <span class="highlight">restore health over time</span> to you and any allies nearby.<br><span class="diminish">You can dash and melee without breaking the channel.</span>':
    '持续施法期间，为自身与附近友军<span class="highlight">持续恢复生命值</span>。<br><span class="diminish">你可以在不中断施法的情况下进行冲刺和近战攻击。</span>',
};

function resolvePropLabel(key, pv) {
  if (pv && HAS_ZH_RE.test(pv.label || '')) return pv.label;
  if (pv && HAS_ZH_RE.test(pv.postvalue_label || '')) return pv.postvalue_label;
  const tok = pv && pv.loc_token_override;
  if (tok && PROP_FALLBACK_ZH[tok] && PROP_FALLBACK_ZH[tok].label) {
    return PROP_FALLBACK_ZH[tok].label;
  }
  if (PROP_FALLBACK_ZH[key] && PROP_FALLBACK_ZH[key].label) {
    return PROP_FALLBACK_ZH[key].label;
  }
  return (pv && (pv.label || pv.postvalue_label)) || key;
}

function resolvePropPostfix(key, pv) {
  if (pv && pv.postfix) return pv.postfix;
  const tok = pv && pv.loc_token_override;
  if (tok && PROP_FALLBACK_ZH[tok] && PROP_FALLBACK_ZH[tok].postfix) {
    return PROP_FALLBACK_ZH[tok].postfix;
  }
  if (PROP_FALLBACK_ZH[key] && PROP_FALLBACK_ZH[key].postfix) {
    return PROP_FALLBACK_ZH[key].postfix;
  }
  return '';
}

const apiZhRaw = JSON.parse(fs.readFileSync(API_ZH_FILE, 'utf8'));
const apiEnRaw = fs.existsSync(API_EN_FILE) ? JSON.parse(fs.readFileSync(API_EN_FILE, 'utf8')) : [];
const apiEnByClass = new Map(apiEnRaw.map((x) => [x.class_name, x]));
const apiEnById = new Map(apiEnRaw.map((x) => [Number(x.id), x]));
const abilitiesRaw = JSON.parse(fs.readFileSync(ABILITIES_FILE, 'utf8'));
const shopAssets = JSON.parse(fs.readFileSync(SHOP_ASSETS_FILE, 'utf8'));
const iconMap = JSON.parse(fs.readFileSync(ICON_MAP_FILE, 'utf8')).icons || {};
const skillIconsData = JSON.parse(fs.readFileSync(SKILL_ICONS_FILE, 'utf8'));
const propertyUrlMap = shopAssets.propertyUrlMap || {};

function sanitizeDescHtml(html) {
  if (!html) return '';
  let s = String(html);
  const trimmed = s.trim();
  if (DESC_OVERRIDE_ZH[trimmed]) s = DESC_OVERRIDE_ZH[trimmed];
  s = s.replace(/https?:\/\/assets-bucket\.deadlock-api\.com[^"'\s)]+/g, (u) => {
    if (EMBED_URL_MAP[u]) return EMBED_URL_MAP[u];
    if (propertyUrlMap[u]) return propertyUrlMap[u].replace(/^\/+/, '');
    return 'assets/properties/debuff.svg';
  });
  s = s.replace(/(<span\s+class="inline-attribute-label[^"]*"[^>]*>)([^<]+)(<\/span>)/gi, (m, open, text, close) => {
    const zh = INLINE_ATTR_ZH[text.trim().toLowerCase()];
    return zh ? `${open}${zh}${close}` : m;
  });
  return s;
}

function resolvePropIcon(prop) {
  if (!prop) return null;
  if (prop.provided_property_type && PROVIDED_TYPE_ICON_TINT[prop.provided_property_type]) {
    const hit = PROVIDED_TYPE_ICON_TINT[prop.provided_property_type];
    if (fs.existsSync(path.join(EDITOR_PUBLIC, hit.file))) return hit;
  }
  if (prop.icon && propertyUrlMap[prop.icon]) {
    const localRel = propertyUrlMap[prop.icon].replace(/^\/+/, '');
    const bn = path.basename(localRel);
    const preColored = /_color\.svg$/i.test(bn) || !localRel.endsWith('.svg');
    return {
      file: localRel,
      wash: preColored ? null : (WASH_BY_FILENAME[bn] || '#FFEFD7'),
      preColored,
    };
  }
  if (prop.css_class && CSS_CLASS_ICON_MAP[prop.css_class]) {
    return CSS_CLASS_ICON_MAP[prop.css_class];
  }
  return null;
}

function resolveScaling(prop) {
  const sf = prop && prop.scale_function;
  if (!sf || sf.stat_scale == null) return null;
  const cls = String(sf.class_name || '');
  const rawSt = String(sf.specific_stat_scale_type || '');
  const statsArr = Array.isArray(sf.scaling_stats) ? sf.scaling_stats : [];
  if (
    !rawSt
    && (
      cls === 'scale_function_tech_duration'
      || cls === 'scale_function_tech_range'
      || cls === 'scale_function_tech_range_rounded'
      || cls === 'scale_function_ability_charges'
      || cls === 'scale_function_ability_recharge_time'
    )
  ) {
    return null;
  }
  let st = rawSt;
  let kind = '';
  let arrow = '';
  let color = '';
  if (rawSt === 'ELevelUpBoons' || cls === 'scale_function_healing_boon_scale' || (!rawSt && statsArr.includes('ELevelUpBoons'))) {
    st = 'ELevelUpBoons';
    kind = 'boon';
    arrow = 'assets/shop/ui/keystat_boon_arrow.png';
    color = '#53E1C4';
  } else if (rawSt === 'EWeaponPower' || rawSt === 'EBaseWeaponDamageIncrease') {
    kind = 'courage';
    arrow = 'assets/shop/ui/keystat_courage_arrow.png';
    color = '#FFD18D';
  } else if (rawSt === 'ELightMeleeDamage' || rawSt === 'EHeavyMeleeDamage') {
    kind = 'melee';
    arrow = 'assets/shop/ui/keystat_melee_arrow.png';
    color = '#FFD18D';
  } else if (rawSt === 'EArmorPower') {
    kind = 'fortitude';
    arrow = 'assets/shop/ui/keystat_fortitude_arrow.png';
    color = '#D3FC96';
  } else if (
    rawSt === 'ETechPower'
    || cls === 'scale_function_healing_spirit_scale'
    || cls === 'scale_function_tech_damage'
    || (!rawSt && !cls)
  ) {
    st = 'ETechPower';
    kind = 'spirit';
    arrow = 'assets/shop/ui/keystat_spirit_arrow.png';
    color = '#E7C8FF';
  } else {
    return null;
  }
  return {
    type: st,
    kind,
    multiplier: sf.stat_scale,
    arrow,
    color,
  };
}

function resolveScaleMeta(prop) {
  const sf = prop && prop.scale_function;
  if (!sf) return null;
  const stats = new Set();
  if (Array.isArray(sf.scaling_stats)) {
    for (const s of sf.scaling_stats) {
      if (s) stats.add(String(s));
    }
  }
  if (sf.specific_stat_scale_type) {
    stats.add(String(sf.specific_stat_scale_type));
  }
  const cls = String(sf.class_name || '');
  let rounded = false;
  if (cls === 'scale_function_tech_duration') {
    stats.add('ETechDuration');
  } else if (cls === 'scale_function_tech_range') {
    stats.add('ETechRange');
  } else if (cls === 'scale_function_tech_range_rounded') {
    stats.add('ETechRange');
    rounded = true;
  } else if (cls === 'scale_function_ability_charges') {
    stats.add('EMaxChargesIncrease');
  } else if (cls === 'scale_function_ability_recharge_time') {
    stats.add('ETechCooldownBetweenChargeUses');
  } else if (cls === 'scale_function_healing_spirit_scale') {
    stats.add('ETechPower');
    stats.add('EHealingOutput');
  } else if (cls === 'scale_function_healing_boon_scale') {
    stats.add('ELevelUpBoons');
    stats.add('EHealingOutput');
  } else if (cls === 'scale_function_tech_damage' && !sf.specific_stat_scale_type) {
    stats.add('ETechPower');
  }
  const statList = Array.from(stats);
  const hasStatScale = sf.stat_scale != null && Number.isFinite(Number(sf.stat_scale));
  if (!statList.length && !hasStatScale && !rounded) return null;
  const meta = { stats: statList };
  if (hasStatScale) meta.statScale = Number(sf.stat_scale);
  if (rounded) meta.rounded = true;
  return meta;
}

function resolveStatEntry(key, props, options = {}) {
  const pv = props && props[key];
  if (!pv) return null;
  const rawVal = pv.value != null ? String(pv.value).trim() : '';
  const numVal = Number.parseFloat(rawVal);
  if (rawVal === '' && !pv.scale_function && !options.allowEmpty) return null;
  if (!options.keepDisabled && pv.disable_value != null && rawVal === String(pv.disable_value).trim()) {
    return null;
  }
  if (key === 'AbilityChannelTime' && Number.isFinite(numVal) && numVal >= 999) {
    return null;
  }
  if (key === 'AbilityCooldownBetweenCharge' && !options.keepDisabled && Number.isFinite(numVal) && numVal <= 0) {
    return null;
  }
  const iconInfo = resolvePropIcon(pv);
  const scaleMeta = resolveScaleMeta(pv);
  const entry = {
    key,
    value: rawVal,
    prefix: pv.prefix || '',
    postfix: resolvePropPostfix(key, pv),
    label: resolvePropLabel(key, pv),
    cssClass: pv.css_class || '',
    icon: iconInfo ? iconInfo.file : null,
    wash: iconInfo ? iconInfo.wash : null,
    preColored: iconInfo ? !!iconInfo.preColored : false,
    scaling: resolveScaling(pv),
  };
  if (scaleMeta) entry.scaleMeta = scaleMeta;
  return entry;
}

function escHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatUpgradeHtml(up, props, descHtml) {
  if (descHtml && String(descHtml).trim()) {
    return sanitizeDescHtml(descHtml);
  }
  const list = (up && up.property_upgrades) || [];
  if (!list.length) return '';
  const lines = [];
  for (const pu of list) {
    const pv = (props && props[pu.name]) || {};
    let bStr = String(pu.bonus == null ? '' : pu.bonus).trim();
    const num = Number.parseFloat(bStr);
    if (bStr && !/^[+-]/.test(bStr) && Number.isFinite(num) && num > 0) {
      bStr = '+' + bStr;
    }
    const post = resolvePropPostfix(pu.name, pv);
    const hasUnit = /(?:m|%|s|秒|米)$/i.test(bStr);
    const valWithUnit = hasUnit ? bStr : (bStr + post);
    const lbl = resolvePropLabel(pu.name, pv);
    lines.push(`<span class="highlight">${escHtml(valWithUnit)}</span> ${escHtml(lbl)}`);
  }
  return lines.join('<br>');
}

const apiByClass = new Map();
const apiById = new Map();
for (const entry of apiZhRaw) {
  if (entry.type !== 'ability') continue;
  if (entry.class_name) apiByClass.set(entry.class_name, entry);
  if (entry.id != null) apiById.set(Number(entry.id), entry);
}

const variantByHeroSlot = new Map();
for (const h of skillIconsData.heroes || []) {
  for (const ic of h.icons || []) {
    if (ic.role === 'variant' && ic.slot != null) {
      variantByHeroSlot.set(`${h.heroId}:${ic.slot}`, ic);
    }
  }
}

function buildSkillDetail(raw, meta) {
  const props = raw.properties || {};
  const extraHeaderKeys = (raw.tooltip_details && raw.tooltip_details.additional_header_properties) || [];
  const leftKeys = Array.from(new Set(['AbilityChannelTime', 'AbilityCastRange', 'Radius', 'AbilityRadius', 'AbilityDuration', ...extraHeaderKeys]));
  const headerLeft = [];
  for (const lk of leftKeys) {
    const pv = props[lk];
    if (!pv) continue;
    const v = pv.value != null ? String(pv.value).trim() : '';
    const n = Number.parseFloat(v);
    const isUpgraded = (raw.upgrades || []).some((u) => (u.property_upgrades || []).some((pu) => pu.name === lk));
    if (!isUpgraded && (!v || (Number.isFinite(n) && n === 0))) continue;
    if (!isUpgraded && pv.disable_value != null && v === String(pv.disable_value).trim()) continue;
    const st = resolveStatEntry(lk, props, { keepDisabled: isUpgraded, allowEmpty: isUpgraded });
    if (st) headerLeft.push(st);
  }

  const chPv = props.AbilityCharges;
  const chNum = chPv ? Number.parseFloat(String(chPv.value || '0')) : 0;
  const chargesUpgraded = (raw.upgrades || []).some((u) => (u.property_upgrades || []).some((pu) => pu.name === 'AbilityCharges'));
  const hasCharges = (Number.isFinite(chNum) && chNum >= 1) || chargesUpgraded;
  let charges = null;
  let chargeCooldown = null;
  if (chPv) {
    if ((Number.isFinite(chNum) && chNum > 1) || chargesUpgraded) {
      const chCdUpgraded = (raw.upgrades || []).some((u) => (u.property_upgrades || []).some((pu) => pu.name === 'AbilityCooldownBetweenCharge'));
      charges = resolveStatEntry('AbilityCharges', props, { keepDisabled: chargesUpgraded, allowEmpty: chargesUpgraded });
      chargeCooldown = resolveStatEntry('AbilityCooldownBetweenCharge', props, { keepDisabled: chCdUpgraded, allowEmpty: chCdUpgraded });
    }
  }
  const cdPv = props.AbilityCooldown;
  let cooldown = null;
  if (cdPv) {
    const cdNum = Number.parseFloat(String(cdPv.value || '0'));
    if (Number.isFinite(cdNum) && cdNum > 0) {
      cooldown = resolveStatEntry('AbilityCooldown', props);
    }
  }

  const sections = [];
  for (const sec of (raw.tooltip_details && raw.tooltip_details.info_sections) || []) {
    const blocks = [];
    for (const blk of sec.properties_block || []) {
      const promoted = [];
      for (const p of blk.properties || []) {
        const propKey = p.important_property;
        if (!propKey) continue;
        const st = resolveStatEntry(propKey, props, { keepDisabled: true, allowEmpty: true });
        if (!st) continue;
        if (p.show_property_value === false && p.status_effect_value) {
          const sev = resolveStatEntry(p.status_effect_value, props, { keepDisabled: true });
          if (sev) {
            st.value = sev.value;
            st.postfix = sev.postfix;
            st.label = st.label || sev.label;
          }
        }
        promoted.push(st);
      }
      blocks.push({
        locHtml: sanitizeDescHtml(blk.loc_string || ''),
        promoted,
      });
    }

    const basicStats = [];
    for (const bk of sec.basic_properties || []) {
      const st = resolveStatEntry(bk, props);
      if (st) basicStats.push(st);
    }

    sections.push({
      descHtml: sanitizeDescHtml(sec.loc_string || ''),
      blocks,
      basicStats,
    });
  }

  const fallbackDesc = sanitizeDescHtml((raw.description && raw.description.desc) || '');
  const upgrades = [0, 1, 2].map((idx) => {
    const tier = idx + 1;
    const cost = [1, 2, 5][idx];
    const upRaw = (raw.upgrades && raw.upgrades[idx]) || null;
    const descField = raw.description && raw.description[`t${tier}_desc`];
    const propertyUpgrades = ((upRaw && upRaw.property_upgrades) || []).map((pu) => ({
      name: pu.name,
      bonus: pu.bonus,
      type: pu.upgrade_type || 'EAddToBase',
      scaleFilter: pu.scale_stat_filter || '',
    }));
    return {
      tier,
      cost,
      descHtml: formatUpgradeHtml(upRaw, props, descField),
      propertyUpgrades,
    };
  });

  const detailObj = {
    id: Number(meta.id),
    heroId: Number(meta.heroId),
    slot: Number(meta.slot),
    devName: meta.devName,
    name: meta.zhName || raw.name || meta.englishName,
    englishName: meta.englishName || meta.devName,
    isUltimate: !!meta.isUltimate,
    isPassive: (raw.behaviours || []).includes('CITADEL_ABILITY_BEHAVIOR_PASSIVE'),
    hasCharges,
    icon: meta.iconFile,
    headerStats: {
      left: headerLeft,
      charges,
      chargeCooldown,
      cooldown,
    },
    sections,
    fallbackDesc,
    upgrades,
  };
  if (meta.isSubAbility) {
    detailObj.isSubAbility = true;
    detailObj.parentAbilityId = Number(meta.parentAbilityId);
  }
  return detailObj;
}

const skillsOut = {};
let baseCount = 0;
let variantCount = 0;

const hasCjk = (s) => /[\u4e00-\u9fff]/.test(String(s || ''));
const untranslatedSkills = [];

for (const hero of abilitiesRaw) {
  if (!hero.playable) continue;
  for (const ab of hero.abilities || []) {
    let raw = apiByClass.get(ab.devName) || apiById.get(Number(ab.abilityId));
    let fellBackToEn = false;
    if (!raw) {
      raw = apiEnByClass.get(ab.devName) || apiEnById.get(Number(ab.abilityId));
      if (raw) {
        fellBackToEn = true;
        console.warn(`[警告] api-items-schinese.json 缺少技能，已回退英文 API: ${ab.devName}`);
      } else {
        throw new Error(`中英文 API 缓存均缺少技能: ${ab.devName} (#${ab.abilityId})`);
      }
    }

    const mapInfo = iconMap[String(ab.abilityId)];
    const iconFile = mapInfo && mapInfo.file;
    if (!iconFile || !fs.existsSync(path.join(EDITOR_PUBLIC, iconFile))) {
      throw new Error(`本地缺少技能图标: ${ab.devName} -> ${iconFile}`);
    }

    const baseDetail = buildSkillDetail(raw, {
      id: ab.abilityId,
      heroId: hero.heroId,
      slot: ab.slot,
      devName: ab.devName,
      zhName: ab.zhName,
      englishName: ab.englishName,
      isUltimate: ab.isUltimate,
      iconFile,
    });

    const variant = variantByHeroSlot.get(`${hero.heroId}:${ab.slot}`);
    if (variant) {
      let subRaw = apiByClass.get(variant.devName) || apiEnByClass.get(variant.devName);
      if (!subRaw) throw new Error(`中英文 API 缓存均缺少变体技能: ${variant.devName}`);
      if (!variant.file || !fs.existsSync(path.join(EDITOR_PUBLIC, variant.file))) {
        throw new Error(`本地缺少变体技能图标: ${variant.devName} -> ${variant.file}`);
      }
      const subDetail = buildSkillDetail(subRaw, {
        id: subRaw.id,
        heroId: hero.heroId,
        slot: ab.slot,
        devName: variant.devName,
        zhName: variant.zhName || subRaw.name,
        englishName: variant.englishName || variant.devName,
        isUltimate: false,
        iconFile: variant.file,
        isSubAbility: true,
        parentAbilityId: ab.abilityId,
      });
      skillsOut[String(subRaw.id)] = subDetail;
      baseDetail.subAbility = {
        id: Number(subRaw.id),
        devName: variant.devName,
        name: variant.zhName || subRaw.name || variant.englishName,
        englishName: variant.englishName || variant.devName,
        icon: variant.file,
      };
      variantCount++;
    }

    skillsOut[String(ab.abilityId)] = baseDetail;
    baseCount++;
    if (fellBackToEn || !hasCjk(baseDetail.name)) {
      untranslatedSkills.push(`${ab.devName}(${fellBackToEn ? 'missing-in-schinese-api' : 'no-cjk-name'})`);
    }
  }
}

const outObj = {
  generatedAt: new Date().toISOString(),
  count: baseCount + variantCount,
  baseCount,
  variantCount,
  skills: skillsOut,
};

const serialized = JSON.stringify(outObj, null, 2) + '\n';
const badUrls = serialized.match(/https?:\/\/(?!www\.w3\.org\/)[^"\s\\]+/gi) || [];
if (badUrls.length) {
  throw new Error('skill-details.json 中存在未替换的外部 URL: ' + badUrls[0]);
}

fs.writeFileSync(OUT_FILE, serialized, 'utf8');
console.log(`已生成 ${OUT_FILE}: 共 ${outObj.count} 个英雄技能详情（基础 ${baseCount} + 变体 ${variantCount}，零外链）`);
if (untranslatedSkills.length) {
  console.warn(`待本地化/英文生肉技能: ${untranslatedSkills.length} 个`, untranslatedSkills.join(', '));
}
