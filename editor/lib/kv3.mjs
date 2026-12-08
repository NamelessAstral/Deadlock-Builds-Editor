// kv3.mjs - KeyValues3 文本读写 + 二进制(KV3 v4/v5, LZ4)读取
// 文本写出格式与 Source2Viewer 一致（已实测被 Deadlock 引擎接受）
import fs from 'node:fs';

export const TEXT_HEADER =
  '<!-- kv3 encoding:text:version{e21c7f3c-8a33-41c5-9977-a76d3a32aa0d} format:generic:version{7412167c-06e9-4698-aff2-e63eb59037e7} -->';

const MAGICS = new Set([0x03564b56, 0x4b563301, 0x4b563302, 0x4b563303, 0x4b563304, 0x4b563305]);

export function isBinaryKV3(buf) {
  return buf.length >= 4 && MAGICS.has(buf.readUInt32LE(0));
}

// ---------------- 节点类型 ----------------
const T = {
  NULL: 1, BOOL: 2, INT64: 3, UINT64: 4, DOUBLE: 5, STRING: 6, BLOB: 7,
  ARRAY: 8, OBJECT: 9, ARRAY_TYPED: 10, INT32: 11, UINT32: 12,
  TRUE: 13, FALSE: 14, INT64_ZERO: 15, INT64_ONE: 16, DOUBLE_ZERO: 17, DOUBLE_ONE: 18,
  FLOAT: 19, INT16: 20, UINT16: 21, INT8: 22, UINT8: 23,
  ARRAY_BYTE_LEN: 24, ARRAY_AUX: 25, UINT32_ZERO: 26, UINT32_ONE: 27,
};

function lz4FrameInto(src, dst, dstStart) {
  // 解一个 LZ4 块到 dst（从 dstStart 开始写）。允许回引用到 dstStart 之前（帧链）
  let s = 0, d = dstStart;
  const n = src.length;
  while (s < n) {
    const token = src[s++];
    let lit = token >>> 4;
    if (lit === 15) { let b; do { b = src[s++]; lit += b; } while (b === 255); }
    for (let i = 0; i < lit; i++) dst[d++] = src[s++];
    if (s >= n) break;
    const off = src[s] | (src[s + 1] << 8); s += 2;
    if (off === 0) throw new Error('LZ4 非法偏移');
    let ml = token & 0x0f;
    if (ml === 15) { let b; do { b = src[s++]; ml += b; } while (b === 255); }
    ml += 4;
    let m = d - off;
    for (let i = 0; i < ml; i++) dst[d++] = dst[m++];
  }
  return d - dstStart;
}

function lz4Decode(src, outLen) {
  const dst = Buffer.alloc(outLen);
  const written = lz4FrameInto(src, dst, 0);
  if (written !== outLen) throw new Error('LZ4 解压长度不符：' + written + '/' + outLen);
  return dst;
}

// ---------------- 二进制读取 ----------------
export function decodeBinaryKV3(buf) {
  const version = buf.readUInt32LE(0) & 0xff;
  if (version !== 5) {
    throw new Error('暂只支持 KV3 二进制 v5（本文件是 v' + version + '）。请把文件发我，我补上这个版本。');
  }
  let o = 20; // magic(4) + format guid(16)
  const compression = buf.readUInt32LE(o); o += 4;
  const dictId = buf.readUInt16LE(o); o += 2;
  const frameSize = buf.readUInt16LE(o); o += 2;
  if (dictId !== 0) throw new Error('不支持压缩字典 id=' + dictId);
  const h = { version };
  h.countBytes1 = buf.readInt32LE(o); o += 4;
  h.countBytes4 = buf.readInt32LE(o); o += 4;
  h.countBytes8 = buf.readInt32LE(o); o += 4;
  h.countTypes = buf.readInt32LE(o); o += 4;
  h.countObjects = buf.readUInt16LE(o); o += 2;
  h.countArrays = buf.readUInt16LE(o); o += 2;
  h.sizeUncompressedTotal = buf.readInt32LE(o); o += 4;
  h.sizeCompressedTotal = buf.readInt32LE(o); o += 4;
  h.countBlocks = buf.readInt32LE(o); o += 4;
  h.sizeBinaryBlobs = buf.readInt32LE(o); o += 4;
  if (version >= 4) {
    h.countBytes2 = buf.readInt32LE(o); o += 4;
    h.sizeBlockCompressedSizes = buf.readInt32LE(o); o += 4;
  } else {
    h.countBytes2 = 0;
    h.sizeBlockCompressedSizes = 0;
  }
  if (version >= 5) {
    h.sizeBuffer1 = buf.readInt32LE(o); o += 4;
    h.sizeCompressedBuffer1 = buf.readInt32LE(o); o += 4;
    h.sizeBuffer2 = buf.readInt32LE(o); o += 4;
    h.sizeCompressedBuffer2 = buf.readInt32LE(o); o += 4;
    h.cnt1b2 = buf.readInt32LE(o); o += 4;
    h.cnt2b2 = buf.readInt32LE(o); o += 4;
    h.cnt4b2 = buf.readInt32LE(o); o += 4;
    h.cnt8b2 = buf.readInt32LE(o); o += 4;
    h.countNodes = buf.readInt32LE(o); o += 4;
    h.countObjects2 = buf.readInt32LE(o); o += 4;
    h.countArrays2 = buf.readInt32LE(o); o += 4;
    h.countArrayElements = buf.readInt32LE(o); o += 4;
  } else {
    h.sizeBuffer1 = h.sizeUncompressedTotal;
    h.sizeCompressedBuffer1 = h.sizeCompressedTotal;
    h.sizeBuffer2 = 0;
    h.sizeCompressedBuffer2 = 0;
    h.cnt1b2 = h.cnt2b2 = h.cnt4b2 = h.cnt8b2 = 0;
  }

  function readChunk(compSize, rawSize) {
    const chunk = buf.subarray(o, o + compSize);
    o += compSize;
    if (compression === 0) return Buffer.from(chunk);
    if (compression === 1) return lz4Decode(chunk, rawSize);
    throw new Error('不支持的压缩方式 ' + compression + '（仅 0=无压缩 / 1=LZ4）');
  }

  const b1 = readChunk(h.sizeCompressedBuffer1, h.sizeBuffer1);
  const b2 = version >= 5 ? readChunk(h.sizeCompressedBuffer2, h.sizeBuffer2) : Buffer.alloc(0);

  // ---- 拆 lane ----
  let off = 0;
  const align = (v, a) => (v + a - 1) & ~(a - 1);
  const laneFail = (msg) => { throw new Error(msg); };
  const mk = (b, start, len) => ({ b, p: start, e: start + len });

  const auxB1 = mk(b1, 0, h.countBytes1);
  off = h.countBytes1;
  if (h.countBytes2 > 0) { off = align(off, 2); }
  const auxB2 = mk(b1, off, h.countBytes2 * 2); off += h.countBytes2 * 2;
  if (h.countBytes4 > 0) off = align(off, 4);
  const auxB4 = mk(b1, off, h.countBytes4 * 4); off += h.countBytes4 * 4;
  if (h.countBytes8 > 0) off = align(off, 8);
  const auxB8 = mk(b1, off, h.countBytes8 * 8); off += h.countBytes8 * 8;

  if (auxB4.e - auxB4.p < 4) laneFail('字符串数量 lane 缺失');
  const countStrings = auxB4.b.readInt32LE(auxB4.p); auxB4.p += 4;
  const strings = [];
  let sp = 0;
  for (let i = 0; i < countStrings; i++) {
    const z = auxB1.b.indexOf(0, sp);
    if (z < 0) laneFail('字符串表未终止');
    strings.push(auxB1.b.subarray(sp, z).toString('utf8'));
    sp = z + 1;
  }
  const getStr = (id) => (id >= 0 && id < strings.length ? strings[id] : '');

  let mainB1, mainB2, mainB4, mainB8, typesLane, objLens, trailerArea;
  if (version >= 5) {
    objLens = mk(b2, 0, h.countObjects2 * 4);
    let p2 = objLens.e;
    mainB1 = mk(b2, p2, h.cnt1b2); p2 += h.cnt1b2;
    if (h.cnt2b2 > 0) p2 = align(p2, 2);
    mainB2 = mk(b2, p2, h.cnt2b2 * 2); p2 += h.cnt2b2 * 2;
    if (h.cnt4b2 > 0) p2 = align(p2, 4);
    mainB4 = mk(b2, p2, h.cnt4b2 * 4); p2 += h.cnt4b2 * 4;
    if (h.cnt8b2 > 0) p2 = align(p2, 8);
    mainB8 = mk(b2, p2, h.cnt8b2 * 8); p2 += h.cnt8b2 * 8;
    typesLane = mk(b2, p2, h.countTypes); p2 += h.countTypes;
    trailerArea = b2.subarray(p2);
  } else {
    // v4 及更早：CountTypes 是偏移而不是长度，这里不猜测，直接报错
    throw new Error('暂只支持 KV3 二进制 v5');
  }

  // ---- blobs ----
  const blobs = [];
  if (h.countBlocks > 0) {
    if (trailerArea.length < h.countBlocks * 4 + 4) laneFail('blob 长度表缺失');
    const lens = [];
    let q = 0;
    let remain = h.sizeBinaryBlobs;
    for (let i = 0; i < h.countBlocks; i++) {
      const len = trailerArea.readInt32LE(q); q += 4;
      if (len < 0 || len > remain) laneFail('blob 长度非法');
      remain -= len;
      lens.push(len);
      blobs.push(Buffer.alloc(len));
    }
    const tr = trailerArea.readUInt32LE(q); q += 4;
    if (tr !== 0xffeedd00) laneFail('blob 长度表 trailer 错误');
    if (compression === 0) {
      for (const blob of blobs) { buf.copy(blob, 0, o, o + blob.length); o += blob.length; }
    } else if (compression === 1) {
      // 关键：blob 的 LZ4 帧是「链式」的 —— 后面的帧可以回引用前面 blob 已经解出的字节。
      // 所以必须把所有 blob 解到同一个连续缓冲区里，不能一条一条单独解。
      const totalLen = blobs.reduce((a, x) => a + x.length, 0);
      const all = Buffer.alloc(totalLen);
      let base = 0;
      for (let bi = 0; bi < blobs.length; bi++) {
        const len = blobs[bi].length;
        let done = 0;
        while (done < len) {
          if (q + 2 > trailerArea.length) laneFail('blob 压缩尺寸表不足');
          const compLen = trailerArea.readUInt16LE(q); q += 2;
          const frame = buf.subarray(o, o + compLen); o += compLen;
          const n = lz4FrameInto(frame, all, base + done);
          if (n <= 0) laneFail('blob 帧解压失败');
          done += n;
        }
        blobs[bi] = all.subarray(base, base + len);
        base += len;
      }
    }
  } else {
    const tr = trailerArea.readUInt32LE(0);
    if (tr !== 0xffeedd00) laneFail('trailer 错误');
  }
  if (o + 4 > buf.length) laneFail('文件尾部截断');
  if (buf.readUInt32LE(o) !== 0xffeedd00) laneFail('文件 trailer 错误');

  // ---- 读类型流 ----
  function readType() {
    let d = typesLane.b[typesLane.p++];
    if (d & 0x80) typesLane.p++;
    if (d & 0x40) typesLane.p++;
    d &= 0x3f;
    return d;
  }
  const lane = { B1: mainB1, B2: mainB2, B4: mainB4, B8: mainB8 };
  const aux = { B1: auxB1, B2: auxB2, B4: auxB4, B8: auxB8 };

  function readScalar(t, L) {
    switch (t) {
      case T.NULL: return null;
      case T.TRUE: return true;
      case T.FALSE: return false;
      case T.INT64_ZERO: return 0;
      case T.INT64_ONE: return 1;
      case T.DOUBLE_ZERO: return 0;
      case T.DOUBLE_ONE: return 1;
      case T.UINT32_ZERO: return 0;
      case T.UINT32_ONE: return 1;
      case T.BOOL: return L.B1.b[L.B1.p++] !== 0;
      case T.INT8: return L.B1.b.readInt8(L.B1.p++);
      case T.UINT8: return L.B1.b[L.B1.p++];
      case T.INT16: { const v = L.B2.b.readInt16LE(L.B2.p); L.B2.p += 2; return v; }
      case T.UINT16: { const v = L.B2.b.readUInt16LE(L.B2.p); L.B2.p += 2; return v; }
      case T.INT32: { const v = L.B4.b.readInt32LE(L.B4.p); L.B4.p += 4; return v; }
      case T.UINT32: { const v = L.B4.b.readUInt32LE(L.B4.p); L.B4.p += 4; return v; }
      case T.FLOAT: { const v = L.B4.b.readFloatLE(L.B4.p); L.B4.p += 4; return v; }
      case T.INT64: { const v = Number(L.B8.b.readBigInt64LE(L.B8.p)); L.B8.p += 8; return v; }
      case T.UINT64: { const v = Number(L.B8.b.readBigUInt64LE(L.B8.p)); L.B8.p += 8; return v; }
      case T.DOUBLE: { const v = L.B8.b.readDoubleLE(L.B8.p); L.B8.p += 8; return v; }
      case T.STRING: { const id = mainB4.b.readInt32LE(mainB4.p); mainB4.p += 4; return getStr(id); }
      default: throw new Error('未知类型 ' + t);
    }
  }

  function readPacked(t, L, n) {
    const sizeOf = { [T.BOOL]: 1, [T.INT8]: 1, [T.UINT8]: 1, [T.INT16]: 2, [T.UINT16]: 2, [T.INT32]: 4, [T.UINT32]: 4, [T.FLOAT]: 4, [T.INT64]: 8, [T.UINT64]: 8, [T.DOUBLE]: 8 };
    const sz = sizeOf[t];
    if (!sz) return null;
    const key = sz === 1 ? 'B1' : sz === 2 ? 'B2' : sz === 4 ? 'B4' : 'B8';
    const out = [];
    for (let i = 0; i < n; i++) out.push(readScalar(t, { B1: L.B1, B2: L.B2, B4: L.B4, B8: L.B8 }));
    return out;
  }

  function readValue(t) {
    switch (t) {
      case T.BLOB: {
        if (h.countBlocks === 0) throw new Error('无 blob 但出现 BLOB 类型');
        return blobs.shift();
      }
      case T.ARRAY: {
        const n = mainB4.b.readInt32LE(mainB4.p); mainB4.p += 4;
        const arr = [];
        for (let i = 0; i < n; i++) arr.push(readValue(readType()));
        return arr;
      }
      case T.ARRAY_TYPED:
      case T.ARRAY_BYTE_LEN:
      case T.ARRAY_AUX: {
        const n = t === T.ARRAY_TYPED ? (mainB4.b.readInt32LE(mainB4.p), mainB4.p += 4, mainB4.b.readInt32LE(mainB4.p - 4)) : mainB1.b[mainB1.p++];
        const sub = readType();
        const useLane = t === T.ARRAY_AUX ? aux : lane;
        const packed = readPacked(sub, useLane, n);
        if (packed) return packed;
        const arr = [];
        for (let i = 0; i < n; i++) arr.push(readScalarOrComposite(sub, useLane));
        return arr;
      }
      case T.OBJECT: {
        let n;
        if (objLens) { n = objLens.b.readInt32LE(objLens.p); objLens.p += 4; }
        else { n = mainB4.b.readInt32LE(mainB4.p); mainB4.p += 4; }
        const obj = {};
        for (let i = 0; i < n; i++) {
          const t2 = readType();
          const nameId = mainB4.b.readInt32LE(mainB4.p); mainB4.p += 4;
          obj[getStr(nameId)] = readValue(t2);
        }
        return obj;
      }
      default:
        return readScalar(t, lane);
    }
  }
  function readScalarOrComposite(t, L) {
    if (t === T.BLOB) {
      if (!blobs.length) throw new Error('blob 数量不足');
      return blobs.shift();
    }
    if (t === T.STRING) { const id = mainB4.b.readInt32LE(mainB4.p); mainB4.p += 4; return getStr(id); }
    return readScalar(t, L);
  }

  const rootType = readType();
  return readValue(rootType);
}

// ---------------- 文本解析 ----------------
export function parseTextKV3(text) {
  let s = text.replace(/^\uFEFF/, '');
  const hm = s.match(/^\s*<!--[\s\S]*?-->/);
  if (hm) s = s.slice(hm[0].length);
  let i = 0;
  const n = s.length;
  const ws = () => {
    for (;;) {
      while (i < n && /\s/.test(s[i])) i++;
      if (i + 1 < n && s[i] === '/' && s[i + 1] === '/') { while (i < n && s[i] !== '\n') i++; continue; }
      break;
    }
  };
  const IDENT = /[A-Za-z0-9_\-+.]/;

  function parseString() {
    i++; // opening quote
    let out = '';
    while (i < n) {
      const c = s[i++];
      if (c === '"') break;
      if (c === '\\') {
        const e = s[i++];
        if (e === 'n') out += '\n';
        else if (e === 't') out += '\t';
        else if (e === 'r') out += '\r';
        else if (e === 'u') { out += String.fromCharCode(parseInt(s.slice(i, i + 4), 16)); i += 4; }
        else out += e;
      } else out += c;
    }
    return out;
  }
  function parseBlob() {
    i += 2; // #[
    const bytes = [];
    while (i < n && s[i] !== ']') {
      const m = /[0-9A-Fa-f]{2}/y;
      m.lastIndex = i;
      const r = m.exec(s);
      if (r) { bytes.push(parseInt(r[0], 16)); i += 2; }
      else i++;
    }
    i++; // ]
    return Buffer.from(bytes);
  }
  function parseArray() {
    i++; // [
    const arr = [];
    for (;;) {
      ws();
      if (i >= n) break;
      if (s[i] === ']') { i++; break; }
      if (s[i] === ',') { i++; continue; }
      arr.push(parseValue());
    }
    return arr;
  }
  function parseObject() {
    i++; // {
    const obj = {};
    for (;;) {
      ws();
      if (i >= n) break;
      if (s[i] === '}') { i++; break; }
      if (s[i] === ',') { i++; continue; }
      let key;
      if (s[i] === '"') key = parseString();
      else {
        const st = i;
        while (i < n && IDENT.test(s[i])) i++;
        key = s.slice(st, i);
      }
      ws();
      if (s[i] !== '=') throw new Error('对象成员缺少 = ，位置 ' + i);
      i++;
      obj[key] = parseValue();
    }
    return obj;
  }
  function parseValue() {
    ws();
    const c = s[i];
    if (c === '{') return parseObject();
    if (c === '[') return parseArray();
    if (c === '#' && s[i + 1] === '[') return parseBlob();
    if (c === '"') return parseString();
    // 类型前缀 resource: / subclass: ...
    const pre = /^[A-Za-z_][A-Za-z0-9_]*:/.exec(s.slice(i, i + 40));
    if (pre) { i += pre[0].length; return parseValue(); }
    const st = i;
    while (i < n && !/[\s,\]}]/.test(s[i])) i++;
    const tok = s.slice(st, i);
    if (tok === 'true') return true;
    if (tok === 'false') return false;
    if (tok === 'null') return null;
    if (/^[-+]?(0x[0-9A-Fa-f]+|\d+\.?\d*([eE][-+]?\d+)?|\.\d+([eE][-+]?\d+)?)$/.test(tok)) return Number(tok);
    return tok;
  }

  ws();
  return parseValue();
}

// ---------------- 文本写出 ----------------
const IDENT_KEY = /^[A-Za-z_][A-Za-z0-9_\-]*$/;

function fmtScalar(v) {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') {
    if (Number.isInteger(v)) return String(v);
    return String(Number(v));
  }
  return JSON.stringify(String(v));
}

function writeBlob(buf, indent, out) {
  const pad = '    '.repeat(indent);
  out.push(pad + '#[');
  const parts = [];
  for (let i = 0; i < buf.length; i += 32) {
    parts.push(pad + buf.subarray(i, i + 32).toString('hex').toUpperCase().replace(/(..)/g, '$1 ').trim());
  }
  out.push(...parts);
  out.push(pad + '],');
}

function writeArrayItem(v, level, out) {
  const pad = '    '.repeat(level);
  if (Buffer.isBuffer(v)) { writeBlob(v, level, out); return; }
  if (Array.isArray(v)) {
    if (v.length === 0) { out.push(pad + '[  ],'); return; }
    out.push(pad + '[');
    for (const it of v) writeArrayItem(it, level + 1, out);
    out.push(pad + '],');
    return;
  }
  if (v && typeof v === 'object') {
    out.push(pad + '{');
    writeEntries(v, level + 1, out);
    out.push(pad + '},');
    return;
  }
  out.push(pad + fmtScalar(v) + ',');
}

function writeEntries(obj, level, out) {
  const pad = '    '.repeat(level);
  for (const [k, v] of Object.entries(obj)) {
    const key = IDENT_KEY.test(k) ? k : JSON.stringify(k);
    if (Buffer.isBuffer(v)) {
      out.push(pad + key + ' = ');
      writeBlob(v, level, out);
      continue;
    }
    if (Array.isArray(v)) {
      if (v.length === 0) { out.push(pad + key + ' = [  ]'); continue; }
      out.push(pad + key + ' = [');
      for (const it of v) writeArrayItem(it, level + 1, out);
      out.push(pad + ']');
      continue;
    }
    if (v && typeof v === 'object') {
      out.push(pad + key + ' = {');
      writeEntries(v, level + 1, out);
      out.push(pad + '}');
      continue;
    }
    out.push(pad + key + ' = ' + fmtScalar(v));
  }
}

export function encodeTextKV3(root) {
  const out = [TEXT_HEADER, '{'];
  writeEntries(root, 1, out);
  out.push('}');
  return out.join('\n') + '\n';
}

// ---------------- 文件入口 ----------------
export function readKV3File(file) {
  const buf = fs.readFileSync(file);
  if (isBinaryKV3(buf)) return { format: 'binary', root: decodeBinaryKV3(buf), bytes: buf.length };
  return { format: 'text', root: parseTextKV3(buf.toString('utf8')), bytes: buf.length };
}


// ---------------- 二进制写出（v5，未压缩） ----------------
// 保留原始 blob 字节，不重编码 protobuf；只重建 kv3 的容器结构。
export const KV3_FORMAT_GUID = Buffer.from('7c161274e9069846aff2e63eb59037e7', 'hex');

// 简易 LZ4 块压缩器（哈希表 + 贪心匹配），输出标准 LZ4 块
export function lz4Compress(src) {
  const n = src.length;
  if (n === 0) return Buffer.alloc(0);
  const out = [];
  const table = new Int32Array(65536).fill(-1);
  const hash = (p2) => {
    const v = (src[p2] | (src[p2 + 1] << 8) | (src[p2 + 2] << 16) | (src[p2 + 3] << 24));
    return ((v * 2654435761) >>> 16) & 0xffff;
  };
  const mflimit = n - 12;
  const lastMatchLimit = n - 5;
  let anchor = 0;
  let pos = 0;

  const emitSeq = (litStart, litLen, offset, matchLen) => {
    const tokenPos = out.length;
    out.push(0);
    let t = 0;
    if (litLen >= 15) {
      t |= 0xf0;
      let rem = litLen - 15;
      while (rem >= 255) { out.push(255); rem -= 255; }
      out.push(rem);
    } else t |= litLen << 4;
    for (let i = 0; i < litLen; i++) out.push(src[litStart + i]);
    if (offset !== undefined) {
      out.push(offset & 0xff, (offset >> 8) & 0xff);
      const ml = matchLen - 4;
      if (ml >= 15) {
        t |= 0x0f;
        let rem = ml - 15;
        while (rem >= 255) { out.push(255); rem -= 255; }
        out.push(rem);
      } else t |= ml;
    }
    out[tokenPos] = t;
  };

  while (pos < mflimit) {
    const h = hash(pos);
    const ref = table[h];
    table[h] = pos;
    if (ref >= 0 && pos - ref <= 65535 && src[ref] === src[pos] && src.readUInt32LE(ref) === src.readUInt32LE(pos)) {
      let len = 4;
      while (pos + len < lastMatchLimit && src[ref + len] === src[pos + len]) len++;
      emitSeq(anchor, pos - anchor, pos - ref, len);
      pos += len;
      anchor = pos;
    } else pos++;
  }
  emitSeq(anchor, n - anchor);
  return Buffer.from(out);
}

// 只含字面量的 LZ4 块（保留作兜底）
export function lz4LiteralBlock(src) {
  const n = src.length;
  const out = [];
  if (n < 15) out.push(n << 4);
  else {
    out.push(0xf0);
    let rem = n - 15;
    while (rem >= 255) { out.push(255); rem -= 255; }
    out.push(rem);
  }
  for (let i = 0; i < n; i++) out.push(src[i]);
  return Buffer.from(out);
}

export function encodeBinaryKV5(root, options) {
  const opts = options || {};
  const compress = opts.compress !== false;
  const FRAME = 16384;
  const strings = [];
  const strIndex = new Map();
  function intern(s) {
    if (strIndex.has(s)) return strIndex.get(s);
    const id = strings.length;
    strIndex.set(s, id);
    strings.push(s);
    return id;
  }

  const types = [];
  const lane1 = [];
  const lane2 = [];
  const lane4 = [];
  const lane8 = [];
  const objLens = [];
  const blobLens = [];
  const blobs = [];
  let arrayCount = 0, arrayElems = 0, nodeCount = 0;

  function walk(v) {
    nodeCount++;
    if (Buffer.isBuffer(v)) { types.push(T.BLOB); blobLens.push(v.length); blobs.push(v); return; }
    if (Array.isArray(v)) {
      const allBlob = v.length > 0 && v.length <= 255 && v.every((x) => Buffer.isBuffer(x));
      if (allBlob) {
        types.push(T.ARRAY_BYTE_LEN);
        lane1.push(v.length);
        types.push(T.BLOB);
        arrayCount++; arrayElems += v.length;
        for (const it of v) { blobLens.push(it.length); blobs.push(it); }
        return;
      }
      types.push(T.ARRAY); arrayCount++; arrayElems += v.length;
      lane4.push(v.length);
      for (const it of v) walk(it);
      return;
    }
    if (v && typeof v === 'object') {
      types.push(T.OBJECT);
      const keys = Object.keys(v);
      objLens.push(keys.length);
      for (const k of keys) { lane4.push(intern(k)); walk(v[k]); }
      return;
    }
    if (typeof v === 'string') { types.push(T.STRING); lane4.push(intern(v)); return; }
    if (typeof v === 'boolean') { types.push(v ? T.TRUE : T.FALSE); return; }
    if (v === null) { types.push(T.NULL); return; }
    if (typeof v === 'number') {
      if (Number.isInteger(v)) {
        if (v === 0) { types.push(T.INT64_ZERO); return; }
        if (v >= -2147483648 && v <= 2147483647) { types.push(T.INT32); lane4.push(v); return; }
        types.push(T.INT64); lane8.push({ k: 'i64', v }); return;
      }
      types.push(T.DOUBLE); lane8.push({ k: 'f64', v }); return;
    }
    throw new Error('无法写出的值类型: ' + typeof v);
  }
  walk(root);

  // buffer1: 字符串表 + 计数
  const stringsBuf = Buffer.from(strings.map((x) => x + '\0').join(''), 'utf8');
  const b1Len = ((stringsBuf.length + 3) & ~3) + 4;   // 字符串区按 4 字节对齐后再放计数
  const b1 = Buffer.alloc(b1Len);
  stringsBuf.copy(b1, 0);
  b1.writeInt32LE(strings.length, b1Len - 4);

  // buffer2: 对象长度表 + 各 lane + 类型流 + blob 长度表 + trailer
  const align = (n, a) => (n + a - 1) & ~(a - 1);
  const parts = [];
  let off = objLens.length * 4;
  const head = Buffer.alloc(off);
  objLens.forEach((n, i) => head.writeInt32LE(n, i * 4));
  parts.push(head);

  const pushLane = (buf, alignTo, count) => {
    if (count === 0) return;
    const cur = parts.reduce((a, b) => a + b.length, 0);
    const pad = align(cur, alignTo) - cur;
    if (pad) parts.push(Buffer.alloc(pad));
    parts.push(buf);
  };

  const buf1Lane = Buffer.from(lane1);
  const buf2Lane = Buffer.alloc(lane2.length * 2); lane2.forEach((v, i) => buf2Lane.writeInt16LE(v, i * 2));
  const buf4Lane = Buffer.alloc(lane4.length * 4); lane4.forEach((v, i) => buf4Lane.writeInt32LE(v, i * 4));
  const buf8Lane = Buffer.alloc(lane8.length * 8);
  lane8.forEach((e, i) => {
    if (e.k === 'i64') buf8Lane.writeBigInt64LE(BigInt(e.v), i * 8);
    else buf8Lane.writeDoubleLE(e.v, i * 8);
  });

  if (lane1.length) parts.push(buf1Lane);
  if (lane2.length) { const cur = parts.reduce((a, b) => a + b.length, 0); const pad = align(cur, 2) - cur; if (pad) parts.push(Buffer.alloc(pad)); parts.push(buf2Lane); }
  if (lane4.length) { const cur = parts.reduce((a, b) => a + b.length, 0); const pad = align(cur, 4) - cur; if (pad) parts.push(Buffer.alloc(pad)); parts.push(buf4Lane); }
  if (lane8.length) { const cur = parts.reduce((a, b) => a + b.length, 0); const pad = align(cur, 8) - cur; if (pad) parts.push(Buffer.alloc(pad)); parts.push(buf8Lane); }

  parts.push(Buffer.from(types));
  const lenTable = Buffer.alloc(blobLens.length * 4 + 4);
  blobLens.forEach((n, i) => lenTable.writeInt32LE(n, i * 4));
  lenTable.writeUInt32LE(0xffeedd00, blobLens.length * 4);
  parts.push(lenTable);

  // 每个 blob 按 16KB 分帧；压缩后的帧长度（u16）放在 buffer2 末尾
  const frames = [];
  for (const blob of blobs) {
    let o = 0;
    do {
      const chunk = blob.subarray(o, Math.min(o + FRAME, blob.length));
      frames.push({ blob, chunk });
      o += FRAME;
    } while (o < blob.length);
  }
  const sizesTable = Buffer.alloc(frames.length * 2);
  const frameOut = [];
  frames.forEach((f, i) => {
    const c = compress ? lz4Compress(f.chunk) : Buffer.from(f.chunk);
    if (c.length > 0xffff) throw new Error('单帧压缩后超过 65535 字节');
    sizesTable.writeUInt16LE(c.length, i * 2);
    frameOut.push(c);
  });
  if (frames.length || blobLens.length === 0) parts.push(sizesTable);
  const b2 = Buffer.concat(parts);
  const c1 = compress ? lz4Compress(b1) : b1;
  const c2 = compress ? lz4Compress(b2) : b2;

  const blobTotal = blobs.reduce((a, b) => a + b.length, 0);
  const header = Buffer.alloc(120);
  header.writeUInt32LE(0x4b563305, 0);          // magic
  KV3_FORMAT_GUID.copy(header, 4);              // format guid
  header.writeUInt32LE(compress ? 1 : 0, 20);   // 1 = LZ4
  header.writeUInt16LE(0, 24);                  // dictionary id
  header.writeUInt16LE(compress ? FRAME : 0, 26); // frame size
  header.writeInt32LE(stringsBuf.length, 28);   // countBytes1
  header.writeInt32LE(1, 32);                   // countBytes4（只有字符串计数）
  header.writeInt32LE(0, 36);                   // countBytes8
  header.writeInt32LE(types.length, 40);        // countTypes
  header.writeUInt16LE(objLens.length, 44);     // countObjects
  header.writeUInt16LE(arrayCount, 46);         // countArrays
  header.writeInt32LE(b1.length + b2.length, 48);      // sizeUncompressedTotal
  header.writeInt32LE(c1.length + c2.length, 52);      // sizeCompressedTotal
  header.writeInt32LE(blobLens.length, 56);       // countBlocks
  header.writeInt32LE(blobTotal, 60);             // sizeBinaryBlobs
  header.writeInt32LE(0, 64);                     // countBytes2
  header.writeInt32LE(frames.length * 2, 68);     // sizeBlockCompressedSizesBytes
  header.writeInt32LE(b1.length, 72);             // sizeBuffer1
  header.writeInt32LE(c1.length, 76);             // sizeCompressedBuffer1
  header.writeInt32LE(b2.length, 80);             // sizeBuffer2
  header.writeInt32LE(c2.length, 84);             // sizeCompressedBuffer2
  header.writeInt32LE(lane1.length, 88);
  header.writeInt32LE(lane2.length, 92);
  header.writeInt32LE(lane4.length, 96);
  header.writeInt32LE(lane8.length, 100);
  header.writeInt32LE(nodeCount, 104);
  header.writeInt32LE(objLens.length, 108);
  header.writeInt32LE(arrayCount, 112);
  header.writeInt32LE(arrayElems, 116);

  return Buffer.concat([header, c1, c2, ...frameOut, Buffer.from([0x00, 0xdd, 0xee, 0xff])]);
}
