// proto.mjs - CMsgHeroBuild（Deadlock 英雄配装）protobuf 编解码
// 字段定义来自 SteamDatabase/GameTracking-Deadlock: Protobufs/citadel_gcmessages_common.proto
// 未识别字段按原始字节保留，编码时原样写回。

const s = (name, type, extra) => Object.assign({ name, type }, extra || {});

const MOD = {
  1: s('ability_id', 'uint32'),
  2: s('annotation', 'string'),
  3: s('required_flex_slots', 'uint32'),
  4: s('sell_priority', 'uint32'),
  5: s('imbue_target_ability_id', 'uint32'),
};
const CURRENCY = {
  1: s('ability_id', 'uint32'),
  2: s('currency_type', 'int32'),
  3: s('delta', 'int32'),
  4: s('annotation', 'string'),
};
const ABILITY_ORDER = {
  1: s('currency_changes', 'message', { repeated: true, schema: CURRENCY }),
};
const CATEGORY = {
  1: s('mods', 'message', { repeated: true, schema: MOD }),
  2: s('name', 'string'),
  3: s('description', 'string'),
  4: s('width', 'float'),
  5: s('height', 'float'),
  6: s('optional', 'bool'),
};
const DETAILS = {
  1: s('mod_categories', 'message', { repeated: true, schema: CATEGORY }),
  2: s('ability_order', 'message', { schema: ABILITY_ORDER }),
};

export const HERO_BUILD = {
  1: s('hero_build_id', 'uint32'),
  2: s('hero_id', 'uint32'),
  3: s('author_account_id', 'uint32'),
  4: s('last_updated_timestamp', 'uint32'),
  5: s('name', 'string'),
  6: s('description', 'string'),
  7: s('language', 'uint32'),
  8: s('version', 'uint32'),
  9: s('origin_build_id', 'uint32'),
  10: s('details', 'message', { schema: DETAILS }),
  11: s('tags', 'uint32', { repeated: true }),
  12: s('development_build', 'bool'),
  13: s('publish_timestamp', 'uint32'),
};

const WIRE = { uint32: 0, int32: 0, uint64: 0, int64: 0, bool: 0, enum: 0, string: 2, bytes: 2, message: 2, float: 5, double: 1 };

// 缓存文件里每条 Unpublished 不是裸的 CMsgHeroBuild，而是一个外壳：
//   field 1 = CMsgHeroBuild(614B)，field 2/3/8 是客户端加的附加字段（原样保留）
export const BUILD_ENTRY = {
  1: s('hero_build', 'message', { schema: HERO_BUILD }),
};

export function readVarint(buf, p) {
  let r = 0n, mul = 1n, count = 0;
  for (;;) {
    if (p >= buf.length) throw new Error('varint 越界');
    const b = buf[p++];
    r += BigInt(b & 0x7f) * mul;
    mul <<= 7n;
    if (!(b & 0x80)) break;
    if (++count > 9) throw new Error('varint 过长');
  }
  return [r, p];
}

function writeVarint(out, v) {
  let x = BigInt.asUintN(64, BigInt(v));
  const bytes = [];
  do {
    let b = Number(x & 0x7fn);
    x >>= 7n;
    if (x > 0n) b |= 0x80;
    bytes.push(b);
  } while (x > 0n);
  out.push(...bytes);
}

function tag(out, field, wire) { writeVarint(out, (BigInt(field) << 3n) | BigInt(wire)); }

function decodeScalar(buf, p, type) {
  if (type === 'float') {
    if (p + 4 > buf.length) throw new Error('float 越界');
    return [buf.readFloatLE(p), p + 4];
  }
  if (type === 'double') {
    if (p + 8 > buf.length) throw new Error('double 越界');
    return [buf.readDoubleLE(p), p + 8];
  }
  const [v, np] = readVarint(buf, p);
  if (type === 'uint32') return [Number(BigInt.asUintN(32, v)), np];
  if (type === 'int32') return [Number(BigInt.asIntN(32, v)), np];
  if (type === 'uint64') return [Number(BigInt.asUintN(64, v)), np];
  if (type === 'int64') return [Number(BigInt.asIntN(64, v)), np];
  if (type === 'bool') return [v !== 0n, np];
  return [Number(v), np];
}

export function decode(buf, schema) {
  const out = { __unknown: [] };
  let p = 0;
  while (p < buf.length) {
    const start = p;
    let key;
    [key, p] = readVarint(buf, p);
    const field = Number(key >> 3n);
    const wire = Number(key & 7n);
    const def = schema[field];
    if (!def || wire !== WIRE[def.type]) {
      // 未识别（或 wire 不符）：整段原样保留
      if (wire === 0) { let _; [_ , p] = readVarint(buf, p); }
      else if (wire === 2) { let len; [len, p] = readVarint(buf, p); p += Number(len); }
      else if (wire === 5) p += 4;
      else if (wire === 1) p += 8;
      else throw new Error('未知 wire type ' + wire);
      out.__unknown.push(buf.subarray(start, p).toString('hex'));
      continue;
    }
    if (wire === 2) {
      let len;
      [len, p] = readVarint(buf, p);
      const n = Number(len);
      const sub = buf.subarray(p, p + n);
      p += n;
      if (def.type === 'string') {
        const val = sub.toString('utf8');
        if (def.repeated) (out[def.name] ||= []).push(val); else out[def.name] = val;
      } else if (def.type === 'bytes') {
        if (def.repeated) (out[def.name] ||= []).push(Buffer.from(sub)); else out[def.name] = Buffer.from(sub);
      } else {
        let val;
        try { val = decode(sub, def.schema); } catch (e) { out.__unknown.push(buf.subarray(start, p).toString('hex')); continue; }
        if (def.repeated) (out[def.name] ||= []).push(val); else out[def.name] = val;
      }
    } else {
      const [v, np] = decodeScalar(buf, p, def.type);
      p = np;
      if (def.repeated) (out[def.name] ||= []).push(v); else out[def.name] = v;
    }
  }
  return out;
}

export function encode(obj, schema) {
  const out = [];
  const fields = Object.keys(schema).map(Number).sort((a, b) => a - b);
  for (const f of fields) {
    const def = schema[f];
    const val = obj[def.name];
    if (val === undefined || val === null) continue;
    const vals = def.repeated ? (Array.isArray(val) ? val : [val]) : [val];
    for (const v of vals) {
      if (def.type === 'message') {
        const body = encode(v, def.schema);
        tag(out, f, 2); writeVarint(out, body.length); out.push(...body);
      } else if (def.type === 'string') {
        const b = Buffer.from(String(v), 'utf8');
        tag(out, f, 2); writeVarint(out, b.length); out.push(...b);
      } else if (def.type === 'bytes') {
        const b = Buffer.from(v);
        tag(out, f, 2); writeVarint(out, b.length); out.push(...b);
      } else if (def.type === 'float') {
        tag(out, f, 5); const b = Buffer.alloc(4); b.writeFloatLE(Number(v)); out.push(...b);
      } else if (def.type === 'double') {
        tag(out, f, 1); const b = Buffer.alloc(8); b.writeDoubleLE(Number(v)); out.push(...b);
      } else if (def.type === 'bool') {
        tag(out, f, 0); writeVarint(out, v ? 1 : 0);
      } else {
        tag(out, f, 0); writeVarint(out, v);
      }
    }
  }
  const unk = obj.__unknown || [];
  for (const hex of unk) out.push(...Buffer.from(hex, 'hex'));
  return Buffer.from(out);
}
