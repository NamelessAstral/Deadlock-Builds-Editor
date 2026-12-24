// Web Audio API 复刻 Deadlock 商店音效引擎（严格还原 Source 2 soundevents/ui.vsndevts 混音参数）
// 零第三方依赖，全部使用本地 assets/sounds/*.mp3

const STORAGE_KEY = 'dl_shop_audio_v1';
const SOUND_BASE = 'assets/sounds/';
const HOVER_PAN_RANGE = 0.85;

function clampPan(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-1, Math.min(1, n));
}

function panFromElement(el, containerEl) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return 0;
  const er = el.getBoundingClientRect();
  const cx = er.left + er.width * 0.5;
  let left = 0;
  let width = window.innerWidth || 1200;
  if (containerEl && typeof containerEl.getBoundingClientRect === 'function') {
    const cr = containerEl.getBoundingClientRect();
    if (cr.width > 1) {
      left = cr.left;
      width = cr.width;
    }
  }
  const norm = ((cx - left) / width) * 2 - 1;
  return clampPan(norm) * HOVER_PAN_RANGE;
}

function rangeKeys(prefix, count) {
  const out = [];
  for (let i = 1; i <= count; i++) {
    out.push(`${prefix}${String(i).padStart(2, '0')}`);
  }
  return out;
}

const POOLS = {
  hoverWeapon: rangeKeys('ui_shop_mod_hover_weapon_', 11),
  hoverVitality: rangeKeys('ui_shop_mod_hover_vitality_', 10),
  hoverSpirit: rangeKeys('ui_shop_mod_hover_spirit_', 11),
  panelPage: rangeKeys('ui_shop_panel_page_', 6),
  shopOpen: rangeKeys('ui_shop_open_', 6),
  shopClose: rangeKeys('ui_shop_close_', 6),
  abilityUpgrade: rangeKeys('ui_hud_upgrade_ability_', 4),
};

const ALL_SOUND_KEYS = [
  ...POOLS.hoverWeapon,
  ...POOLS.hoverVitality,
  ...POOLS.hoverSpirit,
  'ui_shop_panel_starred',
  'ui_shop_panel_weapon',
  'ui_shop_panel_magic',
  'ui_shop_panel_vitality',
  ...POOLS.panelPage,
  'ui_shop_autobuy_01',
  'ui_shop_mod_purchase_t4_weapon',
  'ui_shop_mod_purchase_t4_vitality',
  'ui_shop_mod_purchase_t4_spirit',
  ...POOLS.shopOpen,
  ...POOLS.shopClose,
  'shop_activate',
  'shop_deactivate',
  'shop_open',
  'shop_close',
  ...POOLS.abilityUpgrade,
];

const TAB_PANEL_KEY = {
  builds: 'ui_shop_panel_starred',
  popular: 'ui_shop_panel_starred',
  all: 'ui_shop_panel_starred',
  weapon: 'ui_shop_panel_weapon',
  spirit: 'ui_shop_panel_magic',
  vitality: 'ui_shop_panel_vitality',
};

function dbToGain(db) {
  return Math.pow(10, db / 20);
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.max(0, Math.min(1, n));
}

function loadSavedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { volume: 1, muted: false };
    const parsed = JSON.parse(raw);
    const volume = parsed && typeof parsed.volume === 'number' ? clamp01(parsed.volume) : 1;
    const muted = !!(parsed && parsed.muted);
    return { volume, muted };
  } catch {
    return { volume: 1, muted: false };
  }
}

function saveState(volume, muted) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ volume, muted }));
  } catch {
    /* 忽略隐私模式或配额限制 */
  }
}

export function createShopAudio() {
  const saved = loadSavedState();
  const state = {
    volume: saved.volume,
    muted: saved.muted,
    lastNonZeroVolume: saved.volume > 0 ? saved.volume : 0.8,
  };

  let ctx = null;
  let masterGain = null;
  let unlocked = false;
  let preloadStarted = false;

  const bufferCache = new Map();
  const pendingBuffers = new Map();
  const lastPickedByPool = new Map();
  const activeGroups = new Map();
  const listeners = new Set();

  function effectiveMuted() {
    return state.muted || state.volume <= 0;
  }

  function masterGainValue() {
    if (effectiveMuted()) return 0;
    return Math.pow(state.volume, 1.5);
  }

  function applyMasterGain() {
    if (!ctx || !masterGain) return;
    masterGain.gain.setTargetAtTime(masterGainValue(), ctx.currentTime, 0.012);
  }

  function emitChange(meta = null) {
    const snap = {
      volume: state.volume,
      muted: effectiveMuted(),
      rawMuted: state.muted,
      fromHydrate: !!(meta && meta.fromHydrate),
    };
    for (const fn of listeners) {
      try {
        fn(snap);
      } catch {
        /* 避免单个回调异常影响其他订阅者 */
      }
    }
  }

  function ensureContext() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(masterGainValue(), ctx.currentTime);
      masterGain.connect(ctx.destination);
    }
    return ctx;
  }

  function fetchAndDecode(key) {
    if (bufferCache.has(key)) return Promise.resolve(bufferCache.get(key));
    if (pendingBuffers.has(key)) return pendingBuffers.get(key);

    const p = (async () => {
      try {
        const audioCtx = ensureContext();
        if (!audioCtx) return null;
        const res = await fetch(`${SOUND_BASE}${key}.mp3`);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const buf = await audioCtx.decodeAudioData(arr);
        bufferCache.set(key, buf);
        return buf;
      } catch {
        return null;
      } finally {
        pendingBuffers.delete(key);
      }
    })();

    pendingBuffers.set(key, p);
    return p;
  }

  function startBackgroundPreload() {
    if (preloadStarted) return;
    preloadStarted = true;
    const queue = ALL_SOUND_KEYS.slice();
    const concurrency = 6;

    async function worker() {
      while (queue.length > 0) {
        const key = queue.shift();
        if (key) await fetchAndDecode(key);
      }
    }

    for (let i = 0; i < concurrency; i++) {
      worker();
    }
  }

  function unlock() {
    const audioCtx = ensureContext();
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().then(() => {
        unlocked = true;
        startBackgroundPreload();
      }).catch(() => {});
    } else {
      unlocked = true;
      startBackgroundPreload();
    }
  }

  function handleFirstGesture() {
    unlock();
    if (unlocked) {
      window.removeEventListener('pointerdown', handleFirstGesture, true);
      window.removeEventListener('keydown', handleFirstGesture, true);
    }
  }

  window.addEventListener('pointerdown', handleFirstGesture, { capture: true, passive: true });
  window.addEventListener('keydown', handleFirstGesture, { capture: true, passive: true });

  function pickRandom(poolId, keys) {
    if (!keys || keys.length === 0) return null;
    if (keys.length === 1) return keys[0];
    const prev = lastPickedByPool.get(poolId);
    let idx = Math.floor(Math.random() * keys.length);
    if (keys[idx] === prev) {
      idx = (idx + 1 + Math.floor(Math.random() * (keys.length - 1))) % keys.length;
    }
    const chosen = keys[idx];
    lastPickedByPool.set(poolId, chosen);
    return chosen;
  }

  function stopVoice(voice, fadeOutSec) {
    if (!voice || voice.stopped) return;
    voice.stopped = true;
    const audioCtx = ctx;
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const fade = Math.max(0.015, fadeOutSec || 0.05);

    for (const track of voice.tracks) {
      try {
        const g = track.gainNode.gain;
        const cur = g.value;
        g.cancelScheduledValues(now);
        g.setValueAtTime(Math.max(0.0001, cur), now);
        g.exponentialRampToValueAtTime(0.0001, now + fade);
        track.source.stop(now + fade + 0.015);
      } catch {
        /* 音轨可能已自然结束 */
      }
    }
  }

  function enforceGroupLimit(groupName, limiterMax, fadeOutSec) {
    if (!groupName) return;
    const list = activeGroups.get(groupName);
    if (!list || !list.length) return;

    if (limiterMax === 0) {
      while (list.length > 0) {
        stopVoice(list.shift(), fadeOutSec);
      }
      return;
    }

    if (limiterMax > 0) {
      while (list.length >= limiterMax) {
        stopVoice(list.shift(), fadeOutSec);
      }
    }
  }

  async function playTracks(specs, opts = {}) {
    if (effectiveMuted()) return;
    const audioCtx = ensureContext();
    if (!audioCtx) return;

    if (audioCtx.state === 'suspended') {
      if (opts.skipIfSuspended) return;
      try {
        await audioCtx.resume();
        unlocked = audioCtx.state === 'running';
      } catch {
        return;
      }
    }
    if (audioCtx.state !== 'running') return;
    startBackgroundPreload();

    const requestedAt = performance.now();
    const buffers = await Promise.all(specs.map((s) => fetchAndDecode(s.key)));
    if (effectiveMuted()) return;
    if (opts.maxDelayMs && (performance.now() - requestedAt) > opts.maxDelayMs) return;
    if (buffers.some((b) => !b)) return;

    const groupName = opts.group || '';
    const fadeOutSec = opts.fadeOut || 0.08;
    enforceGroupLimit(groupName, opts.limiterMax, fadeOutSec);

    const startTime = audioCtx.currentTime;
    const voice = { tracks: [], stopped: false };
    let remaining = specs.length;

    if (groupName) {
      if (!activeGroups.has(groupName)) activeGroups.set(groupName, []);
      activeGroups.get(groupName).push(voice);
    }

    const cleanupVoice = () => {
      if (!groupName) return;
      const list = activeGroups.get(groupName);
      if (!list) return;
      const idx = list.indexOf(voice);
      if (idx >= 0) list.splice(idx, 1);
    };

    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      const source = audioCtx.createBufferSource();
      source.buffer = buffers[i];

      const basePitch = s.pitch != null ? s.pitch : 1.0;
      const rand = s.pitchRand ? ((Math.random() * 2 - 1) * s.pitchRand) : 0;
      source.playbackRate.setValueAtTime(Math.max(0.25, basePitch + rand), startTime);

      const gainNode = audioCtx.createGain();
      gainNode.gain.setValueAtTime(dbToGain(s.volumeDb != null ? s.volumeDb : 0), startTime);

      source.connect(gainNode);
      if (typeof s.pan === 'number' && Math.abs(s.pan) > 0.001 && typeof audioCtx.createStereoPanner === 'function') {
        const panner = audioCtx.createStereoPanner();
        panner.pan.setValueAtTime(clampPan(s.pan), startTime);
        gainNode.connect(panner);
        panner.connect(masterGain);
      } else {
        gainNode.connect(masterGain);
      }

      source.onended = () => {
        remaining--;
        if (remaining <= 0) cleanupVoice();
      };

      voice.tracks.push({ source, gainNode });
      source.start(startTime);
    }
  }

  function normCategory(category) {
    const c = String(category || '').toLowerCase();
    if (c === 'weapon') return 'weapon';
    if (c === 'vitality' || c === 'armor') return 'vitality';
    if (c === 'spirit' || c === 'tech' || c === 'magic') return 'spirit';
    return '';
  }

  function playCardHover(category, pan = 0) {
    const cat = normCategory(category);
    if (!cat) return;

    let key = null;
    let volumeDb = -14;
    let pitch = 1.0;

    if (cat === 'weapon') {
      key = pickRandom('hoverWeapon', POOLS.hoverWeapon);
      volumeDb = -14;
      pitch = 1.2;
    } else if (cat === 'vitality') {
      key = pickRandom('hoverVitality', POOLS.hoverVitality);
      volumeDb = -15;
      pitch = 1.0;
    } else {
      key = pickRandom('hoverSpirit', POOLS.hoverSpirit);
      volumeDb = -12;
      pitch = 1.0;
    }
    if (!key) return;

    playTracks(
      [{ key, volumeDb, pitch, pitchRand: 0.01, pan: clampPan(pan) }],
      { group: 'hover', limiterMax: 5, fadeOut: 0.05, maxDelayMs: 120, skipIfSuspended: !unlocked },
    );
  }

  function playTabClick(tab) {
    const panelKey = TAB_PANEL_KEY[tab];
    const pageKey = pickRandom('panelPage', POOLS.panelPage);
    if (!panelKey || !pageKey) return;

    playTracks(
      [
        { key: panelKey, volumeDb: -6, pitch: 1.0 },
        { key: pageKey, volumeDb: -9, pitch: 1.0 },
      ],
      { group: 'tab', limiterMax: 0, fadeOut: 0.10 },
    );
  }

  function playSearchClick() {
    const pageKey = pickRandom('panelPage', POOLS.panelPage);
    if (!pageKey) return;

    playTracks(
      [{ key: pageKey, volumeDb: -9, pitch: 1.25 }],
      { group: 'tab', limiterMax: 0, fadeOut: 0.10 },
    );
  }

  function playModActivate(item) {
    const isT4 = Number(item && item.tier) === 4 || Number(item && item.cost) >= 6000;
    const cat = normCategory(item && item.category);

    if (!isT4 || !cat) {
      playTracks(
        [{ key: 'ui_shop_autobuy_01', volumeDb: -8, pitch: 1.0 }],
        { group: 'activate', limiterMax: 0, fadeOut: 0.25 },
      );
      return;
    }

    const t4Key = `ui_shop_mod_purchase_t4_${cat}`;
    const t4VolDb = cat === 'weapon' ? -1 : -4; // -4 dB base + (+3 / 0 dB offset)
    playTracks(
      [
        { key: 'ui_shop_autobuy_01', volumeDb: -4, pitch: 1.0 },
        { key: t4Key, volumeDb: t4VolDb, pitch: 1.0 },
      ],
      { group: 'activate', limiterMax: 0, fadeOut: 0.25 },
    );
  }

  function playAbilityTrain() {
    const key = pickRandom('abilityUpgrade', POOLS.abilityUpgrade);
    if (!key) return;
    playTracks(
      [{ key, volumeDb: -4, pitch: 1.0 }],
      { group: 'ability', limiterMax: 2, fadeOut: 0.15 },
    );
  }

  function playAbilityUpgrade() {
    const key = pickRandom('abilityUpgrade', POOLS.abilityUpgrade);
    if (!key) return;
    playTracks(
      [{ key, volumeDb: -4, pitch: 1.5 }],
      { group: 'ability', limiterMax: 2, fadeOut: 0.15 },
    );
  }

  function playFileOpen() {
    const key = pickRandom('shopOpen', POOLS.shopOpen);
    if (!key) return;
    playTracks(
      [{ key, volumeDb: -3, pitch: 1.0 }],
      { group: 'file', limiterMax: 0, fadeOut: 0.25 },
    );
  }

  function playFileSave() {
    const key = pickRandom('shopClose', POOLS.shopClose);
    if (!key) return;
    playTracks(
      [{ key, volumeDb: -4, pitch: 1.0 }],
      { group: 'file', limiterMax: 0, fadeOut: 0.25 },
    );
  }

  function playAdvancedOn() {
    playTracks(
      [{ key: 'shop_activate', volumeDb: -6, pitch: 1.0 }],
      { group: 'advanced', limiterMax: 0, fadeOut: 0.15 },
    );
  }

  function playAdvancedOff() {
    playTracks(
      [{ key: 'shop_deactivate', volumeDb: -6, pitch: 1.0 }],
      { group: 'advanced', limiterMax: 0, fadeOut: 0.15 },
    );
  }

  function playQuickbuyAdd() {
    playTracks(
      [{ key: 'shop_open', volumeDb: -4, pitch: 1.0 }],
      { group: 'quickbuy', limiterMax: 0, fadeOut: 0.12 },
    );
  }

  function playQuickbuyRemove() {
    playTracks(
      [{ key: 'shop_close', volumeDb: -4, pitch: 1.0 }],
      { group: 'quickbuy', limiterMax: 0, fadeOut: 0.12 },
    );
  }

  function setVolume(v) {
    const next = clamp01(v);
    state.volume = next;
    if (next > 0) {
      state.lastNonZeroVolume = next;
      state.muted = false;
    }
    saveState(state.volume, state.muted);
    applyMasterGain();
    emitChange();
  }

  function setMuted(m) {
    const nextMuted = !!m;
    if (!nextMuted && state.volume <= 0) {
      state.volume = state.lastNonZeroVolume > 0 ? state.lastNonZeroVolume : 0.8;
    }
    state.muted = nextMuted;
    saveState(state.volume, state.muted);
    applyMasterGain();
    emitChange();
  }

  function toggleMute() {
    setMuted(!effectiveMuted());
  }

  function hydrate(saved) {
    if (!saved || typeof saved !== 'object') return;
    if (typeof saved.volume === 'number' && Number.isFinite(saved.volume)) {
      state.volume = clamp01(saved.volume);
      if (state.volume > 0) state.lastNonZeroVolume = state.volume;
    }
    if (typeof saved.muted === 'boolean') {
      state.muted = saved.muted;
    }
    saveState(state.volume, state.muted);
    applyMasterGain();
    emitChange({ fromHydrate: true });
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  return {
    unlock,
    panFromElement,
    playCardHover,
    playTabClick,
    playSearchClick,
    playModActivate,
    playAbilityTrain,
    playAbilityUpgrade,
    playFileOpen,
    playFileSave,
    playAdvancedOn,
    playAdvancedOff,
    playQuickbuyAdd,
    playQuickbuyRemove,
    getVolume: () => state.volume,
    setVolume,
    isMuted: effectiveMuted,
    setMuted,
    toggleMute,
    hydrate,
    onChange,
  };
}
