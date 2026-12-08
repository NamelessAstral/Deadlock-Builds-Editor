#!/usr/bin/env node
// 从 deadlock.coach 中文站抓取全部英雄的 4 个技能名称
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

const BASE = "https://deadlock.coach";
const LOCALE = "zh-CN";
const OUT_DIR = process.argv[2] ?? process.cwd();
const CONCURRENCY = 5;
const RETRIES = 2;
const TIMEOUT_MS = 30000;

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

async function getHtml(url) {
  let lastErr;
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.text();
    } catch (e) {
      lastErr = e;
      if (attempt < RETRIES) await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  throw lastErr;
}

// 技能区块：<div class="MuiGrid2-root ..." id="<id>" style="scroll-margin-top:44px">
//   ... <h2 class="... mui-7s558h">技能名</h2>
// 注意：技能 id 可能含逗号/感叹号（如 rat-king 的 "rule,-ratannia!"），故用 [^"]+ 宽松匹配。
const ABILITY_RE = /<div class="MuiGrid2-root[^"]*" id="([^"]+)" style="scroll-margin-top:44px">(?:(?!scroll-margin-top:44px)[\s\S]){0,3000}?<h2 class="MuiTypography-root MuiTypography-body1 mui-7s558h">([^<]+)<\/h2>/g;
const HERO_NAME_RE = /玩转Deadlock中的([^"<\\]+)/;

function decodeEntities(s) {
  return s
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ");
}

export function parseAbilities(html) {
  const out = [];
  const seen = new Set();
  for (const m of html.matchAll(ABILITY_RE)) {
    const id = m[1];
    const name = decodeEntities(m[2]).trim();
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name });
  }
  return out;
}

export function parseHeroName(html) {
  const m = html.match(HERO_NAME_RE);
  return m ? decodeEntities(m[1]).trim() : null;
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const idx = i++;
      if (idx >= items.length) return;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

async function main() {
  const listHtml = await getHtml(BASE + "/" + LOCALE + "/heroes");
  const slugs = [];
  for (const m of listHtml.matchAll(new RegExp('href="/' + LOCALE + '/heroes/([A-Za-z0-9_-]+)"', "g"))) {
    if (!slugs.includes(m[1])) slugs.push(m[1]);
  }
  console.error("英雄列表数量: " + slugs.length);

  const errors = [];
  const rows = await mapLimit(slugs, CONCURRENCY, async (slug) => {
    const url = BASE + "/" + LOCALE + "/heroes/" + slug + "/abilities";
    try {
      const html = await getHtml(url);
      const abilities = parseAbilities(html);
      const heroName = parseHeroName(html);
      return { slug, heroName, url, abilities, ok: abilities.length === 4 && !!heroName };
    } catch (e) {
      errors.push({ slug, url, error: String(e && e.message ? e.message : e) });
      return { slug, heroName: null, url, abilities: [], ok: false };
    }
  });

  mkdirSync(join(OUT_DIR, "data"), { recursive: true });
  const generatedAt = new Date().toISOString();
  writeFileSync(join(OUT_DIR, "data", "hero-abilities.json"), JSON.stringify({ source: BASE + "/" + LOCALE + "/heroes", generatedAt, errors, heroes: rows }, null, 2), "utf8");

  // ---- 校验 ----
  const problems = [];
  if (rows.length !== slugs.length) problems.push("英雄数量不一致");
  const nameSet = new Set();
  for (const r of rows) {
    if (!r.heroName) problems.push(r.slug + ": 缺少中文英雄名");
    if (r.abilities.length !== 4) problems.push(r.slug + ": 技能数 " + r.abilities.length + " (应为 4)");
    if (r.abilities.some((a) => !a.name)) problems.push(r.slug + ": 存在空技能名");
    const ab = r.abilities.map((a) => a.name);
    if (new Set(ab).size !== ab.length) problems.push(r.slug + ": 技能名重复 " + ab.join("/"));
    if (r.heroName) {
      if (nameSet.has(r.heroName)) problems.push(r.slug + ": 英雄中文名重复 " + r.heroName);
      nameSet.add(r.heroName);
    }
  }
  const abrams = rows.find((r) => r.slug === "abrams");
  const expected = "亚伯兰 | 生命汲取 | 冲锋陷阵 | 顽胄韧甲 | 撼天动地";
  const actual = abrams ? [abrams.heroName, ...abrams.abilities.map((a) => a.name)].join(" | ") : "(缺失)";
  if (actual !== expected) problems.push("亚伯兰样例不匹配: 实际 [" + actual + "]");

  // ---- 输出 Markdown / TSV ----
  const md = [];
  md.push("# Deadlock 英雄技能对照表");
  md.push("");
  md.push("- 数据来源: " + BASE + "/" + LOCALE + "/heroes（各英雄 /abilities 页）");
  md.push("- 抓取时间: " + generatedAt);
  md.push("- 英雄数: " + rows.length + "；每行 4 个技能，顺序为页面上 1/2/3/4，第 4 个即大招");
  md.push("");
  md.push("| # | 英雄 | 技能1 | 技能2 | 技能3 | 技能4 |");
  md.push("|---|---|---|---|---|---|");
  rows.forEach((r, i) => {
    const ab = r.abilities.map((a) => a.name);
    while (ab.length < 4) ab.push("");
    md.push("| " + (i + 1) + " | " + r.heroName + " | " + ab.join(" | ") + " |");
  });
  if (errors.length) {
    md.push("");
    md.push("## 抓取失败");
    for (const e of errors) md.push("- " + e.slug + ": " + e.error);
  }
  writeFileSync(join(OUT_DIR, "hero-abilities.md"), md.join("\n") + "\n", "utf8");

  const tsv = ["英雄\t技能1\t技能2\t技能3\t技能4"];
  for (const r of rows) {
    const ab = r.abilities.map((a) => a.name);
    while (ab.length < 4) ab.push("");
    tsv.push([r.heroName, ...ab].join("\t"));
  }
  writeFileSync(join(OUT_DIR, "hero-abilities.tsv"), tsv.join("\n") + "\n", "utf8");

  console.log(JSON.stringify({ heroes: rows.length, errors, problems, sample: actual }, null, 2));
  if (problems.length || errors.length) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exitCode = 2; });
