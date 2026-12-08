// 把 cached_hero_builds.kv3（二进制/文本）转成文本 KV3
// 用法: node dump-kv3.mjs <输入.kv3> [输出.txt]
import fs from 'node:fs';
import { readKV3File, encodeTextKV3 } from '../editor/lib/kv3.mjs';
const file = process.argv[2];
const out = process.argv[3];
const r = readKV3File(file);
const text = encodeTextKV3(r.root);
if (out) { fs.writeFileSync(out, text, 'utf8'); console.log('format=' + r.format + ' bytes=' + r.bytes + ' -> ' + out); }
else console.log(text);
