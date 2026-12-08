// smoke.mjs - 离线自检：二进制KV3 -> 模型 -> 文本 -> 再解析，逐项比对
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readKV3File, encodeTextKV3, parseTextKV3 } from '../lib/kv3.mjs';
import { decode, encode, BUILD_ENTRY } from '../lib/proto.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra ? '  -> ' + extra : '')); }
}
function norm(v) {
  if (Buffer.isBuffer(v)) return 'blob:' + v.toString('hex');
  if (Array.isArray(v)) return v.map(norm);
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v)) o[k] = norm(v[k]);
    return o;
  }
  return v;
}
const same = (a, b) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));

console.log('1) 二进制 KV3 解码 + 文本写出');
const bin = path.join(dir, 'binary.kv3');
const r = readKV3File(bin);
check('格式识别为 binary', r.format === 'binary');
check('顶层键 4 个', Object.keys(r.root).length === 4, Object.keys(r.root).join(','));
const text = encodeTextKV3(r.root);
const expected = fs.readFileSync(path.join(dir, 'expected-text.kv3'), 'utf8');
check('写出的文本与已知可用文本逐字节一致', text === expected, text.length + ' vs ' + expected.length);

console.log('2) 文本再解析回结构');
const back = parseTextKV3(text);
check('结构与解码结果一致', same(back, r.root));

console.log('3) 每条配装的 protobuf 往返');
let i = 0;
for (const blob of r.root.Unpublished) {
  const entry = decode(blob, BUILD_ENTRY);
  const re = encode(entry, BUILD_ENTRY);
  check('blob#' + i + ' 重编码字节一致 (' + blob.length + 'B)', re.equals(blob));
  check('blob#' + i + ' 有 hero_build 且名字非空', !!(entry.hero_build && entry.hero_build.name), JSON.stringify(entry.hero_build && entry.hero_build.name));
  i++;
}

console.log('4) 多配装文件读入');
const multi = fs.readdirSync(dir).filter((f) => f.endsWith('.kv3') && f !== 'binary.kv3' && f !== 'expected-text.kv3');
for (const f of multi) {
  const rr = readKV3File(path.join(dir, f));
  const t2 = encodeTextKV3(rr.root);
  const b2 = parseTextKV3(t2);
  check(f + ' 往返一致（' + rr.root.Unpublished.length + ' 条配装）', same(b2, rr.root));
}

console.log('');
console.log(fail ? ('失败 ' + fail + ' 项') : ('全部通过（' + pass + ' 项）'));
process.exit(fail ? 1 : 0);
