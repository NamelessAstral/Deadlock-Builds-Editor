// entries.mjs - 从 cached_hero_builds.kv3 的 blob 里尽最大可能读出信息
// 参考 Deadlock Hero Build Cleaner 的做法：不强求 protobuf 解析成功，
// 先按前缀读出 buildId / heroId，再从字节里扫出可读标题。
import { decode as decodeProto, encode as encodeProto, BUILD_ENTRY } from './proto.mjs';

export function varint(b, p, end) {
  let r = 0, mul = 1, n = 0;
  const lim = end === undefined ? b.length : end;
  for (;;) {
    if (p >= lim) return null;
    const x = b[p++];
    r += (x & 0x7f) * mul;
    mul *= 128;
    if (!(x & 0x80)) break;
    if (++n > 9) return null;
  }
  return [r, p];
}

// blob = { 0a <len> <payload> }；payload 以 08 <buildId> 开头，通常紧跟 10 <heroId>
export function payloadOf(blob) {
  if (!Buffer.isBuffer(blob) || blob.length < 4 || blob[0] !== 0x0a) return null;
  const lv = varint(blob, 1);
  if (!lv) return null;
  const [len, start] = lv;
  if (start + len > blob.length) return { payload: blob.subarray(start), truncated: true };
  return { payload: blob.subarray(start, start + len), truncated: false };
}

export function headerOf(blob) {
  const p = payloadOf(blob);
  if (!p) return { buildId: null, heroId: null };
  const pl = p.payload;
  if (pl[0] !== 0x08) return { buildId: null, heroId: null };
  const a = varint(pl, 1);
  if (!a) return { buildId: null, heroId: null };
  let heroId = null;
  if (pl[a[1]] === 0x10) {
    const h = varint(pl, a[1] + 1);
    if (h) heroId = h[0];
  }
  return { buildId: a[0], heroId };
}

const TD = new TextDecoder('utf-8', { fatal: true });

// hero_fencer -> Fencer
export function prettyHeroKey(k) {
  if (!k) return null;
  return k.replace(/^hero_/, '').split('_').map((w) => w ? w[0].toUpperCase() + w.slice(1) : w).join(' ');
}

// 从 payload 里找最像标题的 UTF-8 片段（容忍尾部补 0）
export function guessTitle(blob) {
  const p = payloadOf(blob);
  if (!p) return null;
  const pl = p.payload;
  const limit = Math.min(pl.length - 2, 400);
  for (let o = 0; o < limit; o++) {
    const len = pl[o];
    if (len < 2 || len > 80 || o + 1 + len > pl.length) continue;
    const raw = pl.subarray(o + 1, o + 1 + len);
    const z = raw.indexOf(0);
    const trimmed = raw.subarray(0, z >= 0 ? z : raw.length);
    if (trimmed.length < 2) continue;
    let s;
    try { s = TD.decode(trimmed); } catch { continue; }
    if (!/^[\p{L}\p{N}\p{P}\p{Zs}]+$/u.test(s)) continue;
    if (!/\p{L}/u.test(s)) continue;
    if (s.length < 2) continue;
    return s;
  }
  return null;
}

function sane(entry, blob) {
  if (!entry || typeof entry !== 'object') return false;
  const b = entry.hero_build;
  if (!b || typeof b !== 'object') return false;
  if (typeof b.hero_build_id !== 'number' || b.hero_build_id < 1) return false;
  if (typeof b.hero_id !== 'number' || b.hero_id < 1 || b.hero_id > 400) return false;
  // 名字允许为空（游戏里可以建一条完全空的配装）
  if (typeof b.name === 'string' && /[\u0000-\u0008]/.test(b.name)) return false;
  // 关键判据：整条外壳能原样编码回去，说明解析可信
  if (Buffer.isBuffer(blob)) {
    try {
      if (!encodeProto(entry, BUILD_ENTRY).equals(blob)) return false;
    } catch (e) { return false; }
  }
  return true;
}

// 全文件扫描候选英雄号：只在英雄表里出现过的才算，used to fix blobs whose hero byte is misplaced
export function heroCandidates(pl, heroMap, limit) {
  const out = [];
  const lim = Math.min(pl.length - 1, limit || 400);
  for (let o = 0; o + 1 < lim; o++) {
    if (pl[o] !== 0x10) continue;
    const v = varint(pl, o + 1);
    if (!v) continue;
    if (heroMap[v[0]]) out.push({ id: v[0], at: o });
  }
  return out;
}

export function parseExtras(unknownHexList) {
  const out = [];
  for (const hex of unknownHexList || []) {
    const b = Buffer.from(hex, 'hex');
    if (!b.length) continue;
    let p = 0;
    let key = 0n, mul = 1n;
    for (;;) { const x = b[p++]; key += BigInt(x & 0x7f) * mul; mul <<= 7n; if (!(x & 0x80)) break; }
    const field = Number(key >> 3n), wire = Number(key & 7n);
    if (wire === 0) {
      let v = 0n, m = 1n;
      for (;;) { const x = b[p++]; v += BigInt(x & 0x7f) * m; m <<= 7n; if (!(x & 0x80)) break; }
      out.push({ field, wire, hex, text: v.toString() });
    } else if (wire === 2) {
      let len = 0, m = 1;
      for (;;) { const x = b[p++]; len += (x & 0x7f) * m; m *= 128; if (!(x & 0x80)) break; }
      const raw = b.subarray(p, p + len);
      out.push({ field, wire, hex, bytes: Array.from(raw), text: raw.length ? Array.from(raw).join(' ') : '(空)' });
    } else if (wire === 5) {
      out.push({ field, wire, hex, text: String(b.readUInt32LE(p)) });
    } else {
      out.push({ field, wire, hex, text: '(未知)' });
    }
  }
  return out;
}

// 返回一条条目的完整信息
export function inspectEntry(blob, section, index, heroMap) {
  const h = headerOf(blob);
  const title = guessTitle(blob);
  let build = null;
  let parsed = false;
  let error = null;
  let entry0 = null;
  try {
    const e = decodeProto(blob, BUILD_ENTRY);
    entry0 = e;
    if (e.hero_build && sane(e, blob)) { build = e.hero_build; parsed = true; }
    else error = '内容不是合法 protobuf（引擎写入不完整）';
  } catch (err) { error = '解析失败：' + err.message; }
  let heroId = build ? build.hero_id : h.heroId;
  let meta = heroId != null ? heroMap[heroId] : null;
// 英雄号那一段被写坏时，在 payload 里找别的位置上的合法英雄号
  if (!meta) {
    const pl = payloadOf(blob);
    if (pl) {
      const cands = heroCandidates(pl.payload, heroMap, 400);
      const best = cands.find((c) => c.at === 2) || cands[0] || null;
      if (best) { heroId = best.id; meta = heroMap[heroId]; }
    }
  }
  return {
    key: section + ':' + index,
    extras: parseExtras(entry0 && entry0.__unknown),
    section, index,
    buildId: build ? build.hero_build_id : h.buildId,
    heroId,
    heroKey: meta ? meta.heroKey : null,
    heroZh: meta ? (meta.zhName || null) : null,
    heroEn: meta ? (meta.englishName || prettyHeroKey(meta.heroKey)) : null,
    heroName: meta ? (meta.zhName || meta.englishName || prettyHeroKey(meta.heroKey)) : null,
    title: build ? build.name : title,
    bytes: blob.length,
    parsed, error, build,
  };
}
