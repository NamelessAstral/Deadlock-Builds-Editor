#!/usr/bin/env node
// 生成复刻商店所需的全量中文装备与 6 大类 46 项官方过滤数据
//
// 输入（全部支持离线本地读取）：
//   - .local/api-cache/api-items-schinese.json  (简体中文 tooltip_sections / properties / cost / shop_filters)
//   - .local/api-cache/api-items.json           (英文回退，防新版本 API 简体中文滞后缺条目)
//   - scripts/data/items.json                   (标准装备核心字段与官方译名)
//   - scripts/data/shop-assets.json             (propertyUrlMap 映射到本地 assets/properties/...)
//   - [可选] 通过 --vdata <abilities.vdata> 指定解包后的 vdata（补充 MODIFIER_STATE_* 状态枚举）
//
// 输出：
//   - scripts/data/shop-items.json

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
let vdataPath = '';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--vdata') vdataPath = path.resolve(args[++i]);
}

const API_ZH_FILE = path.join(REPO_ROOT, '.local', 'api-cache', 'api-items-schinese.json');
const API_EN_FILE = path.join(REPO_ROOT, '.local', 'api-cache', 'api-items.json');
const API_HEROES_FILE = path.join(REPO_ROOT, '.local', 'api-cache', 'api-heroes.json');
const ITEMS_DATA_FILE = path.join(__dirname, 'data', 'items.json');
const SHOP_ASSETS_FILE = path.join(__dirname, 'data', 'shop-assets.json');
const EDITOR_PUBLIC = path.join(REPO_ROOT, 'editor', 'public');
const OUT_FILE = path.join(__dirname, 'data', 'shop-items.json');

// ---------------- 官方 6 大类 46 项过滤体系（44 项属性/状态 + 2 项杂项；citadel_ui_shop_filters.xml） ----------------
const FILTER_GROUPS = [
  {
    id: 'Physical',
    label: '物理',
    color: '#C0673B',
    sigil: 'assets/shop/ui/sigil_physical.png',
    entries: [
      {
        kind: 'subgroup',
        id: 'FilterGroupGun',
        label: '武器强化',
        filters: [
          { id: 'weapon_damage', label: '武器伤害', icon: 'assets/properties/gun.svg' },
          { id: 'weapon_ammo', label: '弹药', icon: 'assets/properties/ammo.svg' },
          { id: 'weapon_fire_rate', label: '射速', icon: 'assets/properties/fire_rate.svg' },
          { id: 'weapon_bullet_velocity', label: '子弹速度', icon: 'assets/properties/bullet_velocity.svg' },
          { id: 'weapon_range', label: '范围', icon: 'assets/properties/range.svg' },
        ],
      },
      { kind: 'filter', id: 'melee', label: '近战', icon: 'assets/properties/melee.svg' },
      { kind: 'filter', id: 'physical_additional_damage', label: '额外物理伤害', icon: 'assets/properties/damage_bullet.svg' },
    ],
  },
  {
    id: 'Spirit',
    label: '元灵',
    color: '#B377E3',
    sigil: 'assets/shop/ui/sigil_magic.png',
    entries: [
      {
        kind: 'subgroup',
        id: 'FilterGroupAbilityImprovements',
        label: '技能强化',
        filters: [
          { id: 'spirit_damage', label: '元灵力量', icon: 'assets/properties/spirit.svg' },
          { id: 'spirit_cooldown_and_charges', label: '冷却时间与充能', icon: 'assets/properties/cooldown.svg' },
          { id: 'spirit_duration', label: '持续时间', icon: 'assets/properties/duration.svg' },
          { id: 'spirit_range', label: '范围', icon: 'assets/properties/range.svg' },
        ],
      },
      {
        kind: 'subgroup',
        id: 'FilterGroupAdditionalDamage',
        label: '额外伤害',
        filters: [
          { id: 'spirit_additional_damage', label: '元灵伤害', icon: 'assets/properties/damage_magic_color.svg', preColored: true },
          { id: 'spirit_additional_damage_pct', label: '生命值百分比伤害', icon: 'assets/properties/damage_over_time_color.svg', preColored: true },
        ],
      },
    ],
  },
  {
    id: 'Defense',
    label: '防御',
    color: '#28AE4E',
    sigil: 'assets/shop/ui/sigil_defense.png',
    entries: [
      {
        kind: 'subgroup',
        id: 'FilterGroupHealth',
        label: '生命值',
        filters: [
          { id: 'hp', label: '生命值', icon: 'assets/properties/health.svg' },
          { id: 'regen', label: '恢复', icon: 'assets/properties/health_regen.svg' },
          { id: 'out_of_combat_regen', label: '脱离战斗后恢复', icon: 'assets/properties/health_regen.svg' },
          { id: 'barrier', label: '屏障', icon: 'assets/properties/armor_alt.svg' },
          { id: 'healing', label: '治疗', icon: 'assets/properties/heal.svg' },
          { id: 'lifesteal', label: '生命吸取', icon: 'assets/properties/health_steal.svg' },
        ],
      },
      {
        kind: 'subgroup',
        id: 'FilterGroupResistances',
        label: '抗性',
        filters: [
          { id: 'physical_resist', label: '物理抗性', icon: 'assets/properties/armor_bullet.svg' },
          { id: 'spirit_resist', label: '元灵抗性', icon: 'assets/properties/armor_spirit.svg' },
          { id: 'melee_resist', label: '近战抗性', icon: 'assets/properties/armor_melee.svg' },
          { id: 'debuff_resist', label: '减益抗性', icon: 'assets/properties/debuff_remove.svg' },
          { id: 'slow_resist', label: '减速抗性', icon: 'assets/properties/condition_slow.svg' },
        ],
      },
      { kind: 'filter', id: 'anti_cc', label: '防连控', icon: 'assets/properties/debuff.svg' },
      { kind: 'filter', id: 'invulnerability', label: '无敌', icon: 'assets/properties/armor_alt.svg' },
    ],
  },
  {
    id: 'Mobility',
    label: '灵动',
    color: '#30ACE6',
    sigil: 'assets/shop/ui/sigil_mobility.png',
    entries: [
      {
        kind: 'subgroup',
        id: 'FilterGroupMovement',
        label: '移动能力',
        filters: [
          { id: 'move_speed', label: '移动速度', icon: 'assets/properties/move_speed.svg' },
          { id: 'sprint', label: '疾跑', icon: 'assets/properties/move_sprint.svg' },
          { id: 'stamina', label: '耐力', icon: 'assets/properties/move_stamina.svg' },
          { id: 'jump_and_dash', label: '跳跃/冲刺/滑行', icon: 'assets/properties/move_slide.svg' },
        ],
      },
      { kind: 'filter', id: 'teleport', label: '传送', icon: 'assets/properties/condition_immobilize.svg' },
      { kind: 'filter', id: 'stealth', label: '潜行', icon: 'assets/properties/visibility.svg' },
    ],
  },
  {
    id: 'Disruption',
    label: '干扰',
    color: '#E3B018',
    sigil: 'assets/shop/ui/sigil_disruption.png',
    entries: [
      { kind: 'filter', id: 'anti_heal', label: '反治疗', icon: 'assets/properties/debuff_healing.svg' },
      { kind: 'filter', id: 'bullet_vuln', label: '物理易伤', icon: 'assets/properties/debuff_bullet_armor.svg' },
      { kind: 'filter', id: 'spirit_vuln', label: '元灵易伤', icon: 'assets/properties/debuff_spirit_armor.svg' },
      {
        kind: 'subgroup',
        id: 'FilterGroupEffectiveness',
        label: '减免',
        filters: [
          { id: 'bullet_damage_reduction', label: '子弹伤害降低', icon: 'assets/properties/debuff_gun.svg' },
          { id: 'fire_rate_reduction', label: '射速降低', icon: 'assets/properties/debuff_fire_rate.svg' },
          { id: 'spirit_damage_reduction', label: '元灵伤害降低', icon: 'assets/properties/debuff_spirit.svg' },
          { id: 'mobility_reduction', label: '减速', icon: 'assets/properties/debuff_move_speed.svg' },
        ],
      },
      {
        kind: 'subgroup',
        id: 'FilterGroupStatusEffects',
        label: '状态效果',
        filters: [
          { id: 'status_stun', label: '眩晕', icon: 'assets/properties/condition_stun.svg' },
          { id: 'status_disarm', label: '缴械', icon: 'assets/properties/condition_disarm.svg' },
          { id: 'status_silence', label: '沉默', icon: 'assets/properties/condition_silence.svg' },
          { id: 'status_curse', label: '扰动', icon: 'assets/properties/condition_curse.svg' },
          { id: 'status_immobilize', label: '定身', icon: 'assets/properties/condition_immobilize.svg' },
        ],
      },
    ],
  },
  {
    id: 'Misc',
    label: '杂项',
    color: '#B38763',
    sigil: 'assets/shop/ui/sigil_misc.png',
    entries: [
      { kind: 'filter', id: 'active', label: '主动物品', icon: null },
      { kind: 'filter', id: 'imbue', label: '加强物品', icon: null },
    ],
  },
];

const VALID_FILTERS = new Set();
const FILTER_META = {};
for (const grp of FILTER_GROUPS) {
  for (const ent of grp.entries) {
    if (ent.kind === 'filter') {
      VALID_FILTERS.add(ent.id);
      FILTER_META[ent.id] = { ...ent, groupId: grp.id, groupColor: grp.color };
    } else if (ent.kind === 'subgroup') {
      for (const f of ent.filters) {
        VALID_FILTERS.add(f.id);
        FILTER_META[f.id] = { ...f, groupId: grp.id, groupColor: grp.color };
      }
    }
  }
}

// ---------------- 属性图标染色与映射（ability_property_icons.css） ----------------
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
  MODIFIER_VALUE_TECH_POWER: { file: 'assets/properties/spirit.svg', wash: '#CE90FF' },
  MODIFIER_VALUE_TECH_POWER_PERCENT: { file: 'assets/properties/spirit.svg', wash: '#CE90FF' },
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

function sanitizeDescHtml(html) {
  if (!html) return '';
  let s = String(html).replace(/https?:\/\/assets-bucket\.deadlock-api\.com[^"'\s)]+/g, (u) => {
    if (EMBED_URL_MAP[u]) return EMBED_URL_MAP[u];
    if (propertyUrlMap[u]) return propertyUrlMap[u].replace(/^\/+/, '');
    return 'assets/properties/debuff.svg';
  });
  s = s.replace(/<svg\b[\s\S]*?<\/svg>/gi, (svg) => {
    if (svg.includes('M32.0027 9C40.8042 9')) {
      return '<img src="assets/properties/damage_bullet_color.svg" class="inline-attribute WeaponDamage" alt="">';
    }
    if (svg.includes('M53.7875 20.0238C48.6533')) {
      return '<img src="assets/properties/damage_magic_color.svg" class="inline-attribute SpiritDamage" alt="">';
    }
    if (svg.includes('M24.0093 49.1694')) {
      return svg.replace(/fill="white"/g, 'fill="#FFFF00"');
    }
    return svg;
  });
  s = s.replace(
    /<img[^>]*src="assets\/properties\/condition_slow\.svg"[^>]*>/gi,
    '<span class="inline-attribute-ico-mask Slow" style="background-color:#CE90FF;-webkit-mask-image:url(\'assets/properties/condition_slow.svg\');mask-image:url(\'assets/properties/condition_slow.svg\');"></span>'
  );
  s = s.replace(
    /(<span class="inline-attribute-label BonusMoveSpeed"[^>]*>)\s*bonus move speed\s*(<\/span>)/gi,
    '$1额外移动速度$2'
  );
  s = s.replace(/(<\/svg>|<img\b[^>]*>|<span class="inline-attribute-ico-mask[^"]*"[^>]*><\/span>)\s+/gi, '$1');
  return s;
}

// ---------------- 读取 vdata 中每件装备的状态标记与英雄禁用/充能需求 ----------------
function parseVdataMeta(file) {
  const states = new Map();
  const disabledOnHeroes = new Map();
  const requiresChargedAbility = new Set();
  if (!file || !fs.existsSync(file)) return { states, disabledOnHeroes, requiresChargedAbility };
  const txt = fs.readFileSync(file, 'utf8');
  const lines = txt.split(/\r?\n/);
  let currentItem = null;
  let braceDepth = 0;
  let itemStartDepth = -1;
  let inDisabledHeroes = false;
  let disabledList = [];
  for (const line of lines) {
    const mItem = !currentItem && /^\t(upgrade_[a-z0-9_]+)\s*=\s*$/.exec(line);
    if (mItem) {
      currentItem = mItem[1];
      itemStartDepth = braceDepth;
      inDisabledHeroes = false;
      disabledList = [];
      if (!states.has(currentItem)) states.set(currentItem, new Set());
      continue;
    }
    const opens = (line.match(/\{/g) || []).length;
    const closes = (line.match(/\}/g) || []).length;
    braceDepth += opens - closes;
    if (currentItem) {
      for (const sm of line.matchAll(/MODIFIER_STATE_[A-Z0-9_]+/g)) {
        states.get(currentItem).add(sm[0]);
      }
      if (/m_eAbilityRequirements\s*=\s*"ERequirementChargedAbility"/.test(line)) {
        requiresChargedAbility.add(currentItem);
      }
      if (inDisabledHeroes) {
        for (const hm of line.matchAll(/"(hero_[a-z0-9_]+)"/g)) {
          disabledList.push(hm[1]);
        }
        if (line.includes(']')) {
          inDisabledHeroes = false;
          if (disabledList.length) disabledOnHeroes.set(currentItem, disabledList.slice());
        }
      } else if (/m_vecDisabledOnHeroes\s*=/.test(line)) {
        const inlineMatch = line.match(/m_vecDisabledOnHeroes\s*=\s*\[(.*?)\]/);
        if (inlineMatch) {
          for (const hm of inlineMatch[1].matchAll(/"(hero_[a-z0-9_]+)"/g)) {
            disabledList.push(hm[1]);
          }
          if (disabledList.length) disabledOnHeroes.set(currentItem, disabledList.slice());
        } else {
          inDisabledHeroes = true;
          disabledList = [];
        }
      }
      if (braceDepth <= itemStartDepth && closes > 0) {
        currentItem = null;
        inDisabledHeroes = false;
      }
    }
  }
  return { states, disabledOnHeroes, requiresChargedAbility };
}

// ---------------- 读取本地数据 ----------------
const apiZhRaw = JSON.parse(fs.readFileSync(API_ZH_FILE, 'utf8'));
const apiEnRaw = fs.existsSync(API_EN_FILE) ? JSON.parse(fs.readFileSync(API_EN_FILE, 'utf8')) : [];
const apiEnByClass = new Map(apiEnRaw.map((x) => [x.class_name, x]));
const apiEnById = new Map(apiEnRaw.map((x) => [Number(x.id), x]));
if (!fs.existsSync(API_HEROES_FILE)) {
  throw new Error('缺少本地英雄缓存文件: ' + API_HEROES_FILE);
}
const apiHeroesRaw = JSON.parse(fs.readFileSync(API_HEROES_FILE, 'utf8'));
const itemsData = JSON.parse(fs.readFileSync(ITEMS_DATA_FILE, 'utf8'));
const shopAssets = JSON.parse(fs.readFileSync(SHOP_ASSETS_FILE, 'utf8'));
const propertyUrlMap = shopAssets.propertyUrlMap || {};
const vdataMeta = parseVdataMeta(vdataPath);
const vdataStates = vdataMeta.states;
const VDATA_STATE_FILTERS = new Set([
  'status_stun',
  'status_disarm',
  'status_silence',
  'status_curse',
  'status_immobilize',
  'stealth',
  'invulnerability',
]);
const existingStateFilters = new Map();
const existingDisabledHeroes = new Map();
const existingRequiresCharged = new Set();
if (vdataStates.size === 0 && fs.existsSync(OUT_FILE)) {
  try {
    const prev = JSON.parse(fs.readFileSync(OUT_FILE, 'utf8'));
    for (const it of (prev.items || [])) {
      const kept = (it.filters || []).filter((f) => VDATA_STATE_FILTERS.has(f));
      if (kept.length) existingStateFilters.set(it.devName, kept);
      if (Array.isArray(it.disabledOnHeroes) && it.disabledOnHeroes.length) {
        existingDisabledHeroes.set(it.devName, it.disabledOnHeroes);
      }
      if (it.requiresChargedAbility) existingRequiresCharged.add(it.devName);
    }
  } catch {}
}

const apiByClass = new Map();
const apiById = new Map();
for (const entry of apiZhRaw) {
  if (entry.class_name) apiByClass.set(entry.class_name, entry);
  if (entry.id != null) apiById.set(Number(entry.id), entry);
}

// 计算每个英雄的「每次射击的累积量」缩放系数（EBuildUpRate）与基础成长表
// 拟合自游戏实测 6 个典型英雄（单发/连发/多弹丸霰弹）：
//   rate = (100 / (1.65 * shots_per_second + 1.60)) * proc_build_up_rate_scale
const heroBuildupRates = {};
const heroStatGrowth = {};
let costBonuses = null;
for (const h of apiHeroesRaw) {
  if (!h || h.id == null) continue;
  const wClass = h.items && h.items.weapon_primary;
  const w = wClass ? apiByClass.get(wClass) : null;
  const wi = w && w.weapon_info;
  if (wi && Number.isFinite(wi.shots_per_second) && wi.shots_per_second > 0) {
    const procScale = Number(h.starting_stats?.proc_build_up_rate_scale?.value) || 1;
    const rate = (100 / (1.65 * wi.shots_per_second + 1.60)) * procScale;
    heroBuildupRates[String(h.id)] = Math.round(rate * 10000) / 10000;
  }
  const lu = h.standard_level_up_upgrades || {};
  const ss = h.starting_stats || {};
  const lightMeleeBase = Number(ss.light_melee_damage?.value ?? ss.melee?.value ?? 50);
  const heavyMeleeBase = Number(ss.heavy_melee_damage?.value ?? Math.round(lightMeleeBase * 2.32));
  heroStatGrowth[String(h.id)] = {
    spiritPerBoon: Number(lu.MODIFIER_VALUE_TECH_POWER) || 0,
    lightMeleeBase: Number.isFinite(lightMeleeBase) ? lightMeleeBase : 50,
    heavyMeleeBase: Number.isFinite(heavyMeleeBase) ? heavyMeleeBase : 116,
    meleePerBoon: Number(lu.MODIFIER_VALUE_BASE_MELEE_DAMAGE_FROM_LEVEL) || 0,
  };
  if (!costBonuses && h.development_state === 'release' && h.cost_bonuses) {
    const normList = (arr) => (Array.isArray(arr) ? arr.map((x) => ({
      goldThreshold: Number(x.gold_threshold) || 0,
      bonus: Number(x.bonus) || 0,
    })) : []);
    costBonuses = {
      weapon: normList(h.cost_bonuses.weapon),
      vitality: normList(h.cost_bonuses.vitality),
      spirit: normList(h.cost_bonuses.spirit),
    };
  }
}

const STAT_MOD_SKIP_KEY_RE = /(?:Reduction|Penalty)$/i;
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

function extractItemStatMods(raw, meta) {
  const props = raw.properties || {};
  const nonInnateKeys = new Set();
  for (const sec of (raw.tooltip_sections || [])) {
    if (sec.section_type === 'innate') continue;
    for (const attr of (sec.section_attributes || [])) {
      for (const k of [
        ...(attr.important_properties || []),
        ...(attr.elevated_properties || []),
        ...(attr.properties || []),
      ]) {
        if (k) nonInnateKeys.add(k);
      }
    }
  }
  const global = {};
  const imbue = {};
  const addMod = (bucket, field, val) => {
    if (!Number.isFinite(val) || val === 0) return;
    bucket[field] = (bucket[field] || 0) + val;
  };
  for (const [k, pv] of Object.entries(props)) {
    if (!pv || !pv.provided_property_type) continue;
    const flags = Array.isArray(pv.usage_flags) ? pv.usage_flags : [];
    if (flags.includes('ConditionallyApplied') || flags.includes('IntrinsicallyProvidedInAbility')) continue;
    const numVal = Number.parseFloat(String(pv.value == null ? '' : pv.value));
    if (!Number.isFinite(numVal) || numVal === 0) continue;
    const t = pv.provided_property_type;
    if (t === 'MODIFIER_VALUE_TECH_POWER' && /Reduction|Penalty/i.test(k)) continue;
    if (t === 'MODIFIER_VALUE_HEAL_AMP_CAST_PERCENT' && STAT_MOD_SKIP_KEY_RE.test(k)) continue;

    const isImbueScope = !!(
      meta.imbue
      && (nonInnateKeys.has(k) || t === 'MODIFIER_VALUE_TECH_RADIUS_PERCENT')
    );
    const bucket = isImbueScope ? imbue : global;
    switch (t) {
      case 'MODIFIER_VALUE_TECH_POWER':
        if (k === 'BonusSpiritForChargedAbilities') {
          if (numVal > 0) addMod(bucket, 'chargedSpiritPower', numVal);
        } else if (numVal > 0) {
          addMod(bucket, 'spiritPower', numVal);
        }
        break;
      case 'MODIFIER_VALUE_TECH_POWER_PERCENT':
        addMod(bucket, 'spiritPowerPct', numVal);
        break;
      case 'MODIFIER_VALUE_COOLDOWN_REDUCTION_PERCENTAGE':
        if (k === 'CooldownReductionOnChargedAbilities') {
          if (numVal > 0) addMod(bucket, 'chargedCdr', numVal);
        } else if (numVal > 0) {
          addMod(bucket, 'cdr', numVal);
        }
        break;
      case 'MODIFIER_VALUE_ULTIMATE_COOLDOWN_REDUCTION_PERCENTAGE':
        if (numVal > 0) addMod(bucket, 'ultCdr', numVal);
        break;
      case 'MODIFIER_VALUE_ITEM_COOLDOWN_REDUCTION_PERCENTAGE':
        if (numVal > 0) addMod(bucket, 'itemCdr', numVal);
        break;
      case 'MODIFIER_VALUE_COOLDOWN_BETWEEN_CHARGE_REDUCTION_PERCENTAGE':
        if (numVal > 0) addMod(bucket, 'chargeCdReduction', numVal);
        break;
      case 'MODIFIER_VALUE_BONUS_ABILITY_CHARGES':
        if (numVal > 0) addMod(bucket, 'bonusCharges', numVal);
        break;
      case 'MODIFIER_VALUE_TECH_RANGE_PERCENT':
        addMod(bucket, 'rangePct', numVal);
        break;
      case 'MODIFIER_VALUE_TECH_RADIUS_PERCENT':
        addMod(bucket, 'radiusPct', numVal);
        break;
      case 'MODIFIER_VALUE_BONUS_ABILITY_DURATION_PERCENTAGE':
        addMod(bucket, 'durationPct', numVal);
        break;
      case 'MODIFIER_VALUE_HEAL_AMP_CAST_PERCENT':
        addMod(bucket, 'healAmpCastPct', numVal);
        break;
      case 'MODIFIER_VALUE_MELEE_DAMAGE_INCREASE':
        addMod(bucket, 'meleeDamagePct', numVal);
        break;
      case 'MODIFIER_VALUE_WEAPON_POWER':
        if (numVal > 0 && !/CloseRange|LongRange|Stack|Bonus/i.test(k)) {
          addMod(bucket, 'weaponPowerPct', numVal);
        }
        break;
      default:
        break;
    }
  }
  const hasGlobal = Object.keys(global).length > 0;
  const hasImbue = Object.keys(imbue).length > 0;
  if (!hasGlobal && !hasImbue) return null;
  const res = {};
  if (hasGlobal) res.global = global;
  if (hasImbue) res.imbue = imbue;
  return res;
}

// ---------------- 解析单条属性图标 ----------------
function resolvePropIcon(propKey, prop) {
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
  if (Number(sf.stat_scale) === 0) return null;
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
  let valueColor = '';
  if (rawSt === 'ELevelUpBoons' || cls === 'scale_function_healing_boon_scale' || (!rawSt && statsArr.includes('ELevelUpBoons'))) {
    st = 'ELevelUpBoons';
    kind = 'boon';
    arrow = 'assets/shop/ui/keystat_boon_arrow.png';
    color = '#53E1C4';
    valueColor = '#99FFD6';
  } else if (rawSt === 'EWeaponPower' || rawSt === 'EBaseWeaponDamageIncrease') {
    kind = 'courage';
    arrow = 'assets/shop/ui/keystat_courage_arrow.png';
    color = '#FFD18D';
    valueColor = '#EC9719';
  } else if (rawSt === 'ELightMeleeDamage' || rawSt === 'EHeavyMeleeDamage') {
    kind = 'melee';
    arrow = 'assets/shop/ui/keystat_melee_arrow.png';
    color = '#FFD18D';
    valueColor = '#EC9719';
  } else if (rawSt === 'EArmorPower') {
    kind = 'fortitude';
    arrow = 'assets/shop/ui/keystat_fortitude_arrow.png';
    color = '#D3FC96';
    valueColor = '#D3FC96';
  } else if (rawSt === 'ETechPower' || cls === 'scale_function_healing_spirit_scale' || cls === 'scale_function_tech_damage' || (!rawSt && !cls)) {
    st = 'ETechPower';
    kind = 'spirit';
    arrow = 'assets/shop/ui/keystat_spirit_arrow.png';
    color = '#E7C8FF';
    valueColor = '#CE90FF';
  } else {
    return null;
  }
  return {
    type: st,
    kind,
    multiplier: sf.stat_scale,
    arrow,
    color,
    valueColor,
  };
}

// ---------------- 推导官方 44 项过滤标签 ----------------
function deriveFilters(raw, meta, stateSet, fallbackStateFilters) {
  const out = new Set();
  if (raw.is_active_item || meta.isActive) out.add('active');
  if (raw.imbue || meta.imbue) out.add('imbue');

  const props = raw.properties || {};
  for (const [pk, pv] of Object.entries(props)) {
    if (!pv) continue;
    const valStr = pv.value != null ? String(pv.value).trim() : '';
    const disStr = pv.disable_value != null ? String(pv.disable_value).trim() : '';
    if (disStr && valStr === disStr) continue;
    const numVal = Number.parseFloat(valStr);
    const isZero = valStr === '' || (Number.isFinite(numVal) && numVal === 0 && !pv.scale_function);
    if (isZero && !/Duration|Cooldown|Range|Radius/i.test(pk)) continue;

    const pt = pv.provided_property_type || '';
    const flags = pv.usage_flags || [];
    const enemyApplied = flags.includes('ConditionallyEnemyApplied') || !!pv.negative_attribute || (Number.isFinite(numVal) && numVal < 0);

    switch (pt) {
      case 'MODIFIER_VALUE_WEAPON_DAMAGE_INCREASE':
      case 'MODIFIER_VALUE_WEAPON_POWER':
      case 'MODIFIER_VALUE_CLOSE_RANGE_WEAPON_DAMAGE_INCREASE':
      case 'MODIFIER_VALUE_LONG_RANGE_BULLET_DAMAGE_INCREASE':
      case 'MODIFIER_VALUE_ALL_DAMAGE_MULTIPLIER':
      case 'MODIFIER_VALUE_WEAPON_DAMAGE_TO_NPC_INCREASE':
        out.add(enemyApplied ? 'bullet_damage_reduction' : 'weapon_damage');
        break;
      case 'MODIFIER_VALUE_AMMO_CLIP_SIZE':
      case 'MODIFIER_VALUE_AMMO_CLIP_SIZE_PERCENT':
      case 'MODIFIER_VALUE_RELOAD_SPEED':
        out.add('weapon_ammo');
        break;
      case 'MODIFIER_VALUE_FIRE_RATE':
        out.add(enemyApplied ? 'fire_rate_reduction' : 'weapon_fire_rate');
        break;
      case 'MODIFIER_VALUE_FIRE_RATE_SLOW':
        out.add('fire_rate_reduction');
        break;
      case 'MODIFIER_VALUE_BONUS_BULLET_SPEED_PERCENT':
        out.add('weapon_bullet_velocity');
        break;
      case 'MODIFIER_VALUE_BONUS_ATTACK_RANGE_PERCENT':
      case 'MODIFIER_VALUE_ZOOM_INCREASE_PERCENT':
      case 'MODIFIER_VALUE_BONUS_WEAPON_DAMAGE_CLOSE_RANGE_MAX_RANGE':
      case 'MODIFIER_VALUE_BONUS_BULLET_DAMAGE_LONG_RANGE_MIN_RANGE':
        out.add('weapon_range');
        break;
      case 'MODIFIER_VALUE_MELEE_DAMAGE_INCREASE':
      case 'MODIFIER_VALUE_MELEE_TRAVEL_DISTANCE_PERCENTAGE':
      case 'MODIFIER_VALUE_PARRY_COOLDOWN_REDUCTION_FIXED':
        out.add('melee');
        break;
      case 'MODIFIER_VALUE_TECH_POWER':
      case 'MODIFIER_VALUE_TECH_POWER_PERCENT':
      case 'MODIFIER_VALUE_TECH_DAMAGE_MULTIPLIER':
        out.add(enemyApplied ? 'spirit_damage_reduction' : 'spirit_damage');
        break;
      case 'MODIFIER_VALUE_COOLDOWN_REDUCTION_PERCENTAGE':
      case 'MODIFIER_VALUE_COOLDOWN_BETWEEN_CHARGE_REDUCTION_PERCENTAGE':
      case 'MODIFIER_VALUE_BONUS_ABILITY_CHARGES':
      case 'MODIFIER_VALUE_ITEM_COOLDOWN_REDUCTION_PERCENTAGE':
      case 'MODIFIER_VALUE_ULTIMATE_COOLDOWN_REDUCTION_PERCENTAGE':
        out.add('spirit_cooldown_and_charges');
        break;
      case 'MODIFIER_VALUE_BONUS_ABILITY_DURATION_PERCENTAGE':
        out.add('spirit_duration');
        break;
      case 'MODIFIER_VALUE_TECH_RANGE_PERCENT':
      case 'MODIFIER_VALUE_TECH_RADIUS_PERCENT':
        out.add('spirit_range');
        break;
      case 'MODIFIER_VALUE_HEALTH_MAX':
      case 'MODIFIER_VALUE_HEALTH_MAX_PERCENT':
      case 'MODIFIER_VALUE_BASE_HEALTH_PERCENT':
        out.add('hp');
        break;
      case 'MODIFIER_VALUE_HEALTH_REGEN_PER_SECOND':
      case 'MODIFIER_VALUE_HEAL_AMP_REGEN_PERCENT':
        out.add('regen');
        break;
      case 'MODIFIER_VALUE_OUT_OF_COMBAT_HEALTH_REGEN':
        out.add('out_of_combat_regen');
        break;
      case 'MODIFIER_VALUE_BARRIER_HEALTH':
        out.add('barrier');
        break;
      case 'MODIFIER_VALUE_HEAL_AMP_CAST_PERCENT':
      case 'MODIFIER_VALUE_HEAL_AMP_RECEIVE_PERCENT':
        out.add(enemyApplied ? 'anti_heal' : 'healing');
        break;
      case 'MODIFIER_VALUE_BULLET_LIFESTEAL':
      case 'MODIFIER_VALUE_TECH_LIFESTEAL':
      case 'MODIFIER_VALUE_TECH_DAMAGE_TAKEN_HEALS_ATTACKER':
        out.add('lifesteal');
        break;
      case 'MODIFIER_VALUE_BULLET_ARMOR_DAMAGE_RESIST':
      case 'MODIFIER_VALUE_BULLET_RESIST_NON_HERO':
        out.add(enemyApplied ? 'bullet_vuln' : 'physical_resist');
        break;
      case 'MODIFIER_VALUE_BULLET_AND_MELEE_RESIST_REDUCTION':
        out.add('bullet_vuln');
        break;
      case 'MODIFIER_VALUE_TECH_RESIST':
        out.add(enemyApplied ? 'spirit_vuln' : 'spirit_resist');
        break;
      case 'MODIFIER_VALUE_TECH_RESIST_REDUCTION':
        out.add('spirit_vuln');
        break;
      case 'MODIFIER_VALUE_MELEE_RESIST':
        out.add('melee_resist');
        break;
      case 'MODIFIER_VALUE_STATUS_RESISTANCE':
        out.add('debuff_resist');
        break;
      case 'MODIFIER_VALUE_MOVEMENT_SLOW_RESISTANCE':
        out.add('slow_resist');
        break;
      case 'MODIFIER_VALUE_MOVEMENT_SPEED_MAX':
      case 'MODIFIER_VALUE_MOVEMENT_SPEED_WHILE_SHOOTING_PENALTY_REDUCTION_PERCENT':
      case 'MODIFIER_VALUE_MOVEMENT_SPEED_WHILE_ZOOMED_PENALTY_REDUCTION_PERCENT':
        out.add('move_speed');
        break;
      case 'MODIFIER_VALUE_SPRINT_SPEED_BONUS':
        out.add('sprint');
        break;
      case 'MODIFIER_VALUE_STAMINA':
      case 'MODIFIER_VALUE_STAMINA_REGEN_PER_SECOND_PERCENTAGE':
        out.add('stamina');
        break;
      case 'MODIFIER_VALUE_MOVEMENT_SLIDE_DISTANCE_SCALE':
      case 'MODIFIER_VALUE_MOVEMENT_GROUND_DASH_REDUCTION_PERCENT':
      case 'MODIFIER_VALUE_AIR_CONTROL_PERCENT':
      case 'MODIFIER_VALUE_AIR_CONTROL_ACCEL_PERCENT':
      case 'MODIFIER_VALUE_AIR_MOVE_DISTANCE_INCREASE_PERCENT':
      case 'MODIFIER_VALUE_GRAVITY_SCALE':
        out.add('jump_and_dash');
        break;
      case 'MODIFIER_VALUE_MOVEMENT_SPEED_SLOW_PERCENT':
      case 'MODIFIER_VALUE_MOVE_SPEED_LIMIT':
        out.add('mobility_reduction');
        break;
      default:
        break;
    }

    // 非 MODIFIER_VALUE 或靠 css_class / 属性名判定的专项字段
    const cc = pv.css_class || '';
    if (cc === 'bullet_damage' || /^ProcDamage$|^ExtraDamage$|^BonusBulletDamage$/i.test(pk)) {
      if (meta.category === 'Weapon' || cc === 'bullet_damage') out.add('physical_additional_damage');
    }
    if (cc === 'tech_damage' || /SpiritDamage|MagicDamage|ShockDamage|DotDamage|DamagePerChain|ExplosionDamage|PulseDamage/i.test(pk)) {
      if (!/HealthPercent|CurrentHealth/i.test(pk)) out.add('spirit_additional_damage');
    }
    if (/CurrentHealthDamage|MaxHealthDamage|DotHealthPercent|MissingHealthDamage|HealthPercentDamage/i.test(pk)) {
      out.add('spirit_additional_damage_pct');
    }
    if (cc === 'healing' || /^HealAmount$|^HealPerSecond$|^BonusHeal$|^HealPercent$/i.test(pk)) {
      if (!enemyApplied) out.add('healing');
    }
    if (/HealAmpReceivePenalty|HealingReduction|AntiHeal/i.test(pk)) out.add('anti_heal');
    if (cc === 'bullet_armor_down' || /BulletArmorReduction/i.test(pk)) out.add('bullet_vuln');
    if (cc === 'tech_armor_down' || /TechResistReduction|SpiritResistReduction/i.test(pk)) out.add('spirit_vuln');
    if (cc === 'slow' || /SlowPercent|MovementSlow/i.test(pk)) {
      if (!/Resist/i.test(pk)) out.add('mobility_reduction');
    }
    if (/StunDuration|DelayBeforeStun/i.test(pk)) out.add('status_stun');
    if (/DisarmDuration/i.test(pk)) out.add('status_disarm');
    if (/SilenceDuration/i.test(pk)) out.add('status_silence');
    if (/CurseDuration/i.test(pk)) out.add('status_curse');
    if (/ImmobilizeDuration|RootDuration|TetherDuration/i.test(pk)) out.add('status_immobilize');
    if (/Stamina|Dash/i.test(pk) && /BonusStamina|StaminaRestore/i.test(pk)) out.add('stamina');
    if (/BonusHeavyMeleeDamage|MeleeDamage/i.test(pk)) out.add('melee');
    if (/BonusClipPerKill|BonusClipSize|AmmoReloadPercent|ActiveReloadPercent/i.test(pk)) out.add('weapon_ammo');
  }

  // 来自 vdata 的 MODIFIER_STATE_* 状态检测
  if (stateSet) {
    if (stateSet.has('MODIFIER_STATE_STUNNED')) out.add('status_stun');
    if (stateSet.has('MODIFIER_STATE_DISARMED')) out.add('status_disarm');
    if (stateSet.has('MODIFIER_STATE_SILENCED')) out.add('status_silence');
    if (stateSet.has('MODIFIER_STATE_CURSED')) out.add('status_curse');
    if (stateSet.has('MODIFIER_STATE_IMMOBILIZED') || stateSet.has('MODIFIER_STATE_ROOTED') || stateSet.has('MODIFIER_STATE_TETHERED')) {
      out.add('status_immobilize');
    }
    if (stateSet.has('MODIFIER_STATE_INVISIBLE')) out.add('stealth');
    if (stateSet.has('MODIFIER_STATE_INVULNERABLE') || stateSet.has('MODIFIER_STATE_OUT_OF_GAME')) {
      out.add('invulnerability');
    }
  } else if (fallbackStateFilters) {
    for (const f of fallbackStateFilters) out.add(f);
  }

  // 合并官方手工增删名单
  for (const f of (raw.shop_filters || [])) {
    if (VALID_FILTERS.has(f)) out.add(f);
  }
  for (const f of (raw.disabled_shop_filters || [])) {
    out.delete(f);
  }

  return [...out];
}

// ---------------- 构建 156 件规范化商店装备 ----------------
const metaByClass = new Map(itemsData.map((m) => [m.devName, m]));
const builtItems = [];
const builtByClass = new Map();

const hasCjk = (s) => /[\u4e00-\u9fff]/.test(String(s || ''));
const untranslatedItems = [];
for (const meta of itemsData) {
  let raw = apiByClass.get(meta.devName) || apiById.get(Number(meta.abilityId));
  let fellBackToEn = false;
  if (!raw) {
    raw = apiEnByClass.get(meta.devName) || apiEnById.get(Number(meta.abilityId));
    if (raw) {
      fellBackToEn = true;
      console.warn('[警告] api-items-schinese.json 缺少装备，已回退英文 API: ' + meta.devName);
    } else {
      throw new Error('中英文 API 缓存均缺少装备: ' + meta.devName);
    }
  }

  const iconFile = `assets/items/${meta.devName}.png`;
  if (!fs.existsSync(path.join(EDITOR_PUBLIC, iconFile))) {
    throw new Error('本地缺少装备图标: ' + iconFile);
  }

  const props = raw.properties || {};
  const sections = [];
  for (const sec of (raw.tooltip_sections || [])) {
    const blocks = [];
    let cooldown = null;
    let chargeUp = null;
    for (const attr of (sec.section_attributes || [])) {
      const elevatedKeys = attr.elevated_properties || [];
      const elevatedSet = new Set(elevatedKeys);
      const importantKeys = attr.important_properties || [];
      const normalKeys = attr.properties || [];

      const importantStats = [];
      const stats = [];
      const seenKeys = new Set();

      const buildStat = (k, forceImportant) => {
        if (seenKeys.has(k)) return null;
        seenKeys.add(k);
        const pv = props[k];
        if (!pv) return null;
        const val = pv.value != null ? String(pv.value) : '';
        if (val.trim() === '' && !pv.scale_function) return null;
        if (pv.disable_value != null && val === String(pv.disable_value) && !forceImportant) return null;

        // 提取冷却/充能栏头（非 innate 区块中的 AbilityCooldown / AbilityChargeUpTime）
        if (sec.section_type !== 'innate' && k === 'AbilityCooldown' && !cooldown && val && val !== '0') {
          const cdMeta = resolveScaleMeta(pv);
          cooldown = {
            value: val,
            postfix: pv.postfix || 's',
            label: pv.label || '冷却',
            ...(cdMeta ? { scaleMeta: cdMeta } : {}),
          };
          return null;
        }
        if (sec.section_type !== 'innate' && k === 'AbilityChargeUpTime' && !chargeUp && val && val !== '0') {
          chargeUp = { value: val, postfix: pv.postfix || 's', label: pv.label || '蓄力时间' };
          return null;
        }

        const iconInfo = resolvePropIcon(k, pv);
        let label = pv.label || pv.postvalue_label || k;
        let postfix = pv.postfix || '';
        if (k === 'HealthThreshold' && !pv.label && !pv.postvalue_label) {
          label = '生命值阈值';
          postfix = postfix || '%';
        }
        const isBuildupScale = !!(pv.scale_function && pv.scale_function.specific_stat_scale_type === 'EBuildUpRate');
        const scaleMeta = resolveScaleMeta(pv);
        return {
          key: k,
          value: val,
          prefix: pv.prefix || '',
          postfix,
          label,
          postvalueLabel: pv.postvalue_label || '',
          cssClass: pv.css_class || '',
          icon: iconInfo ? iconInfo.file : null,
          wash: iconInfo ? iconInfo.wash : null,
          preColored: iconInfo ? !!iconInfo.preColored : false,
          elevated: elevatedSet.has(k) || !!pv.tooltip_is_elevated,
          important: !!forceImportant || !!pv.tooltip_is_important,
          negative: !!pv.negative_attribute,
          conditional: !!pv.conditional || (pv.usage_flags || []).includes('ConditionallyApplied'),
          scaling: resolveScaling(pv),
          ...(scaleMeta ? { scaleMeta } : {}),
          ...(isBuildupScale ? { buildupScale: true } : {}),
        };
      };

      for (const k of importantKeys) {
        const s = buildStat(k, true);
        if (s) importantStats.push(s);
      }
      for (const k of elevatedKeys) {
        const s = buildStat(k, false);
        if (s) stats.push(s);
      }
      for (const k of normalKeys) {
        const s = buildStat(k, false);
        if (s) stats.push(s);
      }

      blocks.push({
        descHtml: sanitizeDescHtml(attr.loc_string || ''),
        importantStats,
        stats,
      });
    }
    const hasDescOrCd = !!(cooldown || chargeUp || blocks.some((b) => b.descHtml));
    sections.push({
      type: sec.section_type || (hasDescOrCd ? 'passive' : 'innate'),
      cooldown,
      chargeUp,
      blocks,
    });
  }

  // 兜底描述（当 tooltip_sections 无文本但 description.desc 有内容时）
  const fallbackDesc = sanitizeDescHtml((raw.description && (raw.description.desc || raw.description.active || raw.description.passive)) || '');

  const filters = deriveFilters(raw, meta, vdataStates.get(meta.devName), existingStateFilters.get(meta.devName));
  const statMods = extractItemStatMods(raw, meta);
  const itemObj = {
    id: meta.abilityId,
    devName: meta.devName,
    englishName: meta.englishName,
    zhName: meta.zhName || raw.name || meta.englishName,
    name: meta.zhName || raw.name || meta.englishName,
    category: meta.category,
    categoryZh: meta.categoryZh,
    tier: meta.tier,
    cost: raw.cost || meta.cost || ({ 1: 800, 2: 1600, 3: 3200, 4: 6400 }[meta.tier] || 800),
    isActive: !!meta.isActive,
    activation: meta.activation || raw.activation || 'passive',
    imbue: meta.imbue || null,
    imbueZh: meta.imbueZh || null,
    imbueTargetRule: meta.imbueTargetRule || null,
    icon: iconFile,
    disabledOnHeroes: vdataMeta.disabledOnHeroes.get(meta.devName) || existingDisabledHeroes.get(meta.devName) || [],
    requiresChargedAbility: vdataMeta.requiresChargedAbility.has(meta.devName) || existingRequiresCharged.has(meta.devName),
    componentKeys: (raw.component_items || []).slice(),
    upgradesInto: [],
    filters,
    ...(statMods ? { statMods } : {}),
    sections,
    fallbackDesc,
  };
  builtItems.push(itemObj);
  builtByClass.set(itemObj.devName, itemObj);
  if (fellBackToEn || !hasCjk(itemObj.name)) {
    untranslatedItems.push({ devName: itemObj.devName, name: itemObj.name, reason: fellBackToEn ? 'missing-in-schinese-api' : 'no-cjk-name' });
  }
}

// 解析 componentItems 与反向 upgradesInto
for (const it of builtItems) {
  it.components = [];
  for (const ck of it.componentKeys) {
    const comp = builtByClass.get(ck);
    if (!comp) continue;
    it.components.push({
      id: comp.id,
      devName: comp.devName,
      name: comp.name,
      category: comp.category,
      tier: comp.tier,
      cost: comp.cost,
      icon: comp.icon,
    });
    comp.upgradesInto.push({
      id: it.id,
      devName: it.devName,
      name: it.name,
      category: it.category,
      tier: it.tier,
      cost: it.cost,
      icon: it.icon,
    });
  }
  delete it.componentKeys;
}

// 排序：同类别同档位内按本地化名称 UTF-8/Unicode 码点字典序（与游戏 C++ strcmp 一致，不区分主被动）
builtItems.sort((a, b) => {
  const catOrd = { Weapon: 0, Spirit: 1, Vitality: 2 };
  const nameCmp = a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  return (catOrd[a.category] - catOrd[b.category]) || (a.tier - b.tier) || nameCmp;
});

const outJson = {
  generatedAt: new Date().toISOString(),
  itemCount: builtItems.length,
  heroBuildupRates,
  heroStatGrowth,
  costBonuses,
  filterGroups: FILTER_GROUPS,
  filterMeta: FILTER_META,
  items: builtItems,
};

// 安全检查：零外部资产 URL（允许 SVG 标准 xmlns="http://www.w3.org/2000/svg"）
const serialized = JSON.stringify(outJson, null, 2) + '\n';
const badUrls = (serialized.match(/https?:\/\/(?!www\.w3\.org\/)[^"\s\\]+/gi) || []);
if (badUrls.length) {
  throw new Error('shop-items.json 中存在未转换的外部 URL: ' + badUrls[0]);
}
fs.writeFileSync(OUT_FILE, serialized, 'utf8');

// 统计与验证汇报
console.log(`已生成 ${OUT_FILE}: ${builtItems.length} 件装备`);
const byCatTier = {};
for (const it of builtItems) {
  const k = `${it.category}-T${it.tier}`;
  byCatTier[k] = (byCatTier[k] || 0) + 1;
}
console.log('分类档位分布:', JSON.stringify(byCatTier));

const zeroFilters = [];
for (const fid of VALID_FILTERS) {
  const n = builtItems.filter((it) => it.filters.includes(fid)).length;
  if (n === 0) zeroFilters.push(fid);
}
console.log('46 项过滤命中情况: 总计', VALID_FILTERS.size, '项，0 命中项:', zeroFilters.length ? zeroFilters.join(', ') : '无');
if (untranslatedItems.length) {
  console.warn(`待本地化/英文生肉装备: ${untranslatedItems.length} 件`, untranslatedItems.map((x) => `${x.devName}(${x.reason})`).join(', '));
}
for (const fid of VALID_FILTERS) {
  const n = builtItems.filter((it) => it.filters.includes(fid)).length;
  console.log(`  ${fid.padEnd(32)} (${FILTER_META[fid].label}): ${n}`);
}
