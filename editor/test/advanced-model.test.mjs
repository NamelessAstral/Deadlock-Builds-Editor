// 离线单元测试：验证高级模式纯数据引擎的全部规则与真实 shop-items.json 兼容
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import {
  readKV3File,
  encodeTextKV3,
  parseTextKV3,
} from '../lib/kv3.mjs';
import {
  decode as protoDecode,
  encode as protoEncode,
  BUILD_ENTRY,
} from '../lib/proto.mjs';
import {
  CACHE_CAT_NAME,
  CACHE_DESC_MAX_BYTES,
  CACHE_HEADER,
  MAX_SOULS_AXIS,
  PROG_SOULS_NUM,
  computeRemainingSkillPoints,
  createEmptyPlan,
  decodePlanFromDesc,
  encodePlanToDesc,
  findAllCacheCategoryIndices,
  findCacheCategoryIndex,
  findItemOnBranchPath,
  formatSouls,
  getCacheDescMaxBytes,
  getSkillStateAtLevel,
  planAddItem,
  planClearItems,
  planDeleteBranch,
  planForkBranch,
  planMoveNode,
  planRemoveAidEverywhere,
  planRemoveNode,
  planRenameBranch,
  planSetNodeSell,
  pruneUnusedCacheMods,
  readPlanFromBuild,
  simulatePlan,
  stripAbeMarkersFromDesc,
  writePlanToBuild,
} from '../public/js/advanced-model.js';
import {
  computeSkillPlacements,
  createBuildStore,
  groupSkillPlacements,
  placementsToSkillOrder,
  reorderSkillUnlock,
  reorderSkillUpgrade,
  swapSkillRows,
  transferSkillNodeToRow,
  PROG_POINTS,
} from '../public/js/build-store.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const shopJson = JSON.parse(fs.readFileSync(path.join(dir, '../lib/shop-items.json'), 'utf8'));
const itemById = new Map();
const itemByName = new Map();
for (const it of shopJson.items) {
  itemById.set(String(it.id), it);
  itemById.set(Number(it.id), it);
  itemByName.set(it.name, it);
}
const must = (name) => {
  const it = itemByName.get(name);
  assert.ok(it, `缺少装备：${name}`);
  return it;
};

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ok  ', name);
  } catch (err) {
    console.error('  FAIL', name);
    throw err;
  }
}

test('formatSouls 数值格式准确', () => {
  assert.equal(formatSouls(0), '0');
  assert.equal(formatSouls(800), '800');
  assert.equal(formatSouls(2800), '2.8k');
  assert.equal(formatSouls(2000), '2k');
  assert.equal(formatSouls(12800), '12.8k');
  assert.equal(formatSouls(76800), '76.8k');
  assert.equal(MAX_SOULS_AXIS, 76800);
  assert.equal(PROG_SOULS_NUM[0], 0);
  assert.equal(PROG_SOULS_NUM[1], 800);
  assert.equal(PROG_SOULS_NUM.length, 36);
});

test('复合前置弹无虚发按序补全且坐标落在 800 / 2.4k / 3.2k', () => {
  const p = createEmptyPlan();
  const r = planAddItem(p, 1, must('弹无虚发').id, itemById);
  assert.equal(r.ok, true);
  assert.deepEqual(
    r.addedAids.map((id) => itemById.get(id).name),
    ['高速弹', '远击威力', '弹无虚发'],
  );
  const sim = simulatePlan(p, itemById);
  const nodes = sim.branches[0].nodes;
  assert.deepEqual(nodes.map((n) => n.xSouls), [800, 2400, 3200]);
  assert.equal(nodes[2].discount, 2400);
  assert.equal(nodes[2].netUpgradeCost, 800);
  assert.equal(nodes[2].slotCount, 1);
});

test('依次添加高速弹、远击威力、弹无虚发准确落在 800 / 2.4k / 3.2k', () => {
  const p = createEmptyPlan();
  planAddItem(p, 1, must('高速弹').id, itemById);
  planAddItem(p, 1, must('远击威力').id, itemById);
  planAddItem(p, 1, must('弹无虚发').id, itemById);
  const sim = simulatePlan(p, itemById);
  assert.deepEqual(sim.branches[0].nodes.map((n) => n.xSouls), [800, 2400, 3200]);
});

test('三阶合成链神圣屏障自动补全刚毅与护卫结界', () => {
  const p = createEmptyPlan();
  const r = planAddItem(p, 1, must('神圣屏障').id, itemById);
  assert.equal(r.ok, true);
  assert.deepEqual(
    r.addedAids.map((id) => itemById.get(id).name),
    ['刚毅', '护卫结界', '神圣屏障'],
  );
  const sim = simulatePlan(p, itemById);
  assert.deepEqual(sim.branches[0].nodes.map((n) => n.xSouls), [800, 1600, 6400]);
});

test('禁止同一路径重复买前置（先出应急屏障再出护卫结界全价且不补第二件刚毅），平行分支互不影响', () => {
  const p = createEmptyPlan();
  planAddItem(p, 1, must('应急屏障').id, itemById);
  const r2 = planAddItem(p, 1, must('护卫结界').id, itemById);
  assert.deepEqual(r2.addedAids.map((id) => itemById.get(id).name), ['护卫结界']);

  const sim1 = simulatePlan(p, itemById);
  const nodes = sim1.branches[0].nodes;
  assert.equal(nodes.length, 3);
  assert.equal(nodes[2].discount, 0);
  assert.equal(nodes[2].netUpgradeCost, 1600);
  assert.equal(nodes[2].xSouls, 3200);

  // 从 0 分叉的新分支可独立重新走刚毅 -> 护卫结界
  const fk = planForkBranch(p, 1, null, '分支B');
  assert.equal(fk.ok, true);
  const r3 = planAddItem(p, fk.branch.id, must('护卫结界').id, itemById);
  assert.deepEqual(r3.addedAids.map((id) => itemById.get(id).name), ['刚毅', '护卫结界']);
});

test('删除被占用前置会被严格拦截并返回「此物品已被「」占用」（含子分支跨线占用）', () => {
  const p = createEmptyPlan();
  planAddItem(p, 1, must('刚毅').id, itemById);
  const fk = planForkBranch(p, 1, p.branches[0].items[0].id, '后继分支');
  planAddItem(p, fk.branch.id, must('护卫结界').id, itemById);

  const fortNodeId = p.branches[0].items[0].id;
  const rBlock = planRemoveNode(p, 1, fortNodeId, itemById);
  assert.equal(rBlock.ok, false);
  assert.equal(rBlock.blocked, true);
  assert.equal(rBlock.message, '此物品已被「护卫结界」占用');

  const rGlobal = planRemoveAidEverywhere(p, must('刚毅').id, itemById);
  assert.equal(rGlobal.ok, false);
  assert.equal(rGlobal.blocked, true);
  assert.equal(rGlobal.message, '此物品已被「护卫结界」占用');

  // 先删大件再删前置即可通过
  const wardNodeId = fk.branch.items[0].id;
  assert.equal(planRemoveNode(p, fk.branch.id, wardNodeId, itemById).ok, true);
  assert.equal(planRemoveNode(p, 1, fortNodeId, itemById).ok, true);
});

test('跨系升级耐力补给(活800) -> 动能冲刺(武1600)触发活力4.8k失效斜杠星与武器4.8k达标星并存', () => {
  const p = createEmptyPlan();
  const vitItems = shopJson.items
    .filter((i) => i.category === 'Vitality' && !(i.components && i.components.length))
    .slice(0, 2);
  // 凑够 4800 活力：选 2 个 1600 + 800耐力补给 + 800 另1件 = 4800
  const vit1600 = shopJson.items.filter((i) => i.category === 'Vitality' && i.cost === 1600 && !(i.components && i.components.length));
  const vit800Other = shopJson.items.find((i) => i.category === 'Vitality' && i.cost === 800 && i.name !== '耐力补给');
  const wp3200 = shopJson.items.find((i) => i.category === 'Weapon' && i.cost === 3200 && !(i.components && i.components.length));

  planAddItem(p, 1, wp3200.id, itemById);         // 武 3200
  planAddItem(p, 1, vit1600[0].id, itemById);      // 活 1600
  planAddItem(p, 1, vit1600[1].id, itemById);      // 活 3200
  planAddItem(p, 1, vit800Other.id, itemById);     // 活 4000
  planAddItem(p, 1, must('耐力补给').id, itemById); // 活 4800 -> 达标活力 4.8k！
  planAddItem(p, 1, must('动能冲刺').id, itemById); // 活 -800=4000(失效!)，武 +1600=4800(达标!)

  const sim = simulatePlan(p, itemById);
  const nodes = sim.branches[0].nodes;
  assert.deepEqual(nodes[4].starEvents, [{ cat: 'Vitality', kind: 'gain' }]);
  assert.deepEqual(nodes[5].starEvents, [
    { cat: 'Weapon', kind: 'gain' },
    { cat: 'Vitality', kind: 'loss' },
  ]);
  void vitItems;
});

test('满 12 格自动汰换、极简文案格式与 12x6.4k 精准封顶 76.8k', () => {
  const p = createEmptyPlan();
  const base800 = shopJson.items.filter((i) => i.cost === 800 && !(i.components && i.components.length));
  const pure6400 = shopJson.items.filter((i) => i.cost === 6400 && !(i.components && i.components.length));
  assert.ok(base800.length >= 12 && pure6400.length >= 12);

  for (let i = 0; i < 12; i++) {
    planAddItem(p, 1, base800[i].id, itemById);
  }
  const sim12 = simulatePlan(p, itemById);
  assert.equal(sim12.branches[0].endSlots, 12);
  assert.equal(sim12.branches[0].endNetWorth, 9600);

  // 加入第 13 件 3200 纯装备 -> 强制汰换第 1 件 800 装备：需现钱 3200 - 400 = 2800 -> 进店峰值 9600 + 2800 = 12400 -> 净值 9600 - 800 + 3200 = 12000
  const pure3200 = shopJson.items.find((i) => i.cost === 3200 && !(i.components && i.components.length));
  planAddItem(p, 1, pure3200.id, itemById);
  const sim13 = simulatePlan(p, itemById);
  const n13 = sim13.branches[0].nodes[12];
  assert.equal(n13.mandatorySell, true);
  assert.equal(n13.soldNode.aid, base800[0].id);
  assert.equal(n13.cashNeeded, 2800);
  assert.equal(n13.shopPeakSouls, 12400);
  assert.equal(n13.netWorth, 12000);
  assert.equal(
    n13.replaceLabel,
    `汰换「${base800[0].name} Ⅰ」后还需 2.8k · 在 12.4k 进店`,
  );

  // 强制满 12 格不可清空汰换，可切换为另一件
  const altNodeId = p.branches[0].items[1].id;
  assert.equal(planSetNodeSell(p, 1, n13.nodeId, null, itemById).ok, false);
  assert.equal(planSetNodeSell(p, 1, n13.nodeId, altNodeId, itemById).ok, true);

  // 另测一条 12 x 6400 极限上限恰好落在 76800
  const pMax = createEmptyPlan();
  for (let i = 0; i < 12; i++) {
    planAddItem(pMax, 1, pure6400[i].id, itemById);
  }
  const simMax = simulatePlan(pMax, itemById);
  assert.equal(simMax.branches[0].endSlots, 12);
  assert.equal(simMax.branches[0].endXSouls, 76800);
});

test('Advance Build Editor Cache 编解码往返（中文分支名 + [高级编辑器数据] 头）与清理暂存保护', () => {
  const p = createEmptyPlan();
  planRenameBranch(p, 1, '主线出装');
  planAddItem(p, 1, must('高速弹').id, itemById);
  const fk = planForkBranch(p, 1, p.branches[0].items[0].id, '打肉分支');
  planAddItem(p, fk.branch.id, must('弹无虚发').id, itemById);

  const build = {
    name: '测试配装',
    details: { mod_categories: [] },
  };
  writePlanToBuild(build, p);
  const idx = findCacheCategoryIndex(build.details.mod_categories);
  assert.equal(idx, 0);
  const cat = build.details.mod_categories[0];
  assert.equal(cat.name, CACHE_CAT_NAME);
  assert.equal(cat.optional, true);
  assert.ok(cat.description.startsWith('<<ABE2:'));
  assert.ok(cat.description.endsWith('>>'));
  assert.ok(!/[\r\n]/.test(cat.description));

  // 加入一个已下线的暂存品 + 一个轴上的暂存品
  cat.mods.push({ ability_id: must('高速弹').id });
  cat.mods.push({ ability_id: must('刚毅').id });

  const decoded = readPlanFromBuild(build);
  assert.equal(decoded.branches.length, 2);
  assert.equal(decoded.branches[0].name, '主线出装');
  assert.equal(decoded.branches[1].name, '打肉分支');
  assert.equal(decoded.branches[1].items.length, 2);

  // 清理暂存：只移除不在轴上的刚毅，保留高速弹；再移除高速弹后尽管 mods 为空但只要轴非空仍保留类别载体
  const r1 = pruneUnusedCacheMods(build, decoded);
  assert.equal(r1.removedCount, 1);
  assert.equal(r1.removedCategory, false);
  assert.deepEqual(cat.mods.map((m) => m.ability_id), [must('高速弹').id]);

  // 清空分支只留空轴后再清理 -> 类别同步干净清除
  planDeleteBranch(decoded, fk.branch.id);
  planClearItems(decoded);
  writePlanToBuild(build, decoded);
  const r2 = pruneUnusedCacheMods(build, decoded);
  assert.equal(r2.removedCount, 1);
  assert.equal(r2.removedCategory, true);
  assert.equal(build.details.mod_categories.length, 0);
  void decodePlanFromDesc;
  void encodePlanToDesc;
});

test('ABE2 单行紧凑二进制压缩率（3 分支 44 节点含中文名与手动汰换）及损坏/非 ABE2 安全回退', () => {
  // 1) 构造 3 分支 44 节点复杂方案并检验 ABE2 单行压缩与往返语义
  const allItems = [...itemById.values()].filter((it) => it && it.id && it.cost > 0);
  const rootItems = allItems.slice(0, 18).map((it, i) => ({
    id: i + 1,
    aid: it.id,
    sellNodeId: i === 8 ? 2 : null,
    sellManual: i === 8,
  }));
  const br2Items = allItems.slice(18, 31).map((it, i) => ({
    id: i + 19,
    aid: it.id,
    sellNodeId: i === 3 ? 2 : null,
    sellManual: i === 3,
  }));
  const br3Items = allItems.slice(31, 44).map((it, i) => ({
    id: i + 32,
    aid: it.id,
    sellNodeId: i === 3 ? 2 : null,
    sellManual: i === 3,
  }));
  const bigPlan = {
    v: 1,
    nextBranchId: 4,
    nextNodeId: 45,
    branches: [
      { id: 1, parentId: null, forkAfterNodeId: null, name: '主线路线', items: rootItems },
      { id: 2, parentId: 1, forkAfterNodeId: 5, name: '前排肉坦', items: br2Items },
      { id: 3, parentId: 1, forkAfterNodeId: 5, name: '爆发秒人', items: br3Items },
    ],
  };
  const encoded = encodePlanToDesc(bigPlan, '玩家备注\n第二行');
  assert.ok(!/[\r\n]/.test(encoded), 'ABE2 描述必须单行无回车换行');
  assert.ok(encoded.startsWith('玩家备注 第二行 <<ABE2:'));
  const byteLen = Buffer.byteLength(encoded, 'utf8');
  assert.ok(byteLen < 350, `ABE2 长度应远小于 1024 字节，实际 ${byteLen}`);

  const decoded = decodePlanFromDesc(encoded);
  assert.equal(decoded.branches.length, 3);
  assert.equal(decoded.branches[0].name, '主线路线');
  assert.equal(decoded.branches[1].name, '前排肉坦');
  assert.equal(decoded.branches[2].name, '爆发秒人');
  assert.equal(decoded.branches[1].forkAfterNodeId, decoded.branches[0].items[4].id);
  assert.equal(decoded.branches[2].forkAfterNodeId, decoded.branches[0].items[4].id);
  assert.equal(decoded.branches[0].items[8].sellManual, true);
  assert.equal(decoded.branches[0].items[8].sellNodeId, decoded.branches[0].items[1].id);
  assert.equal(decoded.branches[1].items[3].sellManual, true);
  assert.equal(decoded.branches[2].items[3].sellManual, true);
  assert.deepEqual(decoded.branches[0].items.map((x) => x.aid), rootItems.map((x) => x.aid));
  assert.deepEqual(decoded.branches[1].items.map((x) => x.aid), br2Items.map((x) => x.aid));
  assert.deepEqual(decoded.branches[2].items.map((x) => x.aid), br3Items.map((x) => x.aid));

  // 2) 非 ABE2 串与损坏的 ABE2 串均安全返回空方案
  const nonAbe2 = `${CACHE_HEADER}\n<<OTHER:eyJ2IjoxfQ>>`;
  const decLegacy = decodePlanFromDesc(nonAbe2);
  assert.equal(decLegacy.branches.length, 1);
  assert.equal(decLegacy.branches[0].items.length, 0);

  const decCorrupt = decodePlanFromDesc('<<ABE2:invalid_bytes>>');
  assert.equal(decCorrupt.branches.length, 1);
  assert.equal(decCorrupt.branches[0].items.length, 0);
});

test('getSkillStateAtLevel 时间快照状态准确反映当时已解锁与升级阶数', () => {
  const places = [
    { aid: 101, tier: '解锁', level: 0 },
    { aid: 101, tier: 'T1', level: 5 },
    { aid: 101, tier: 'T2', level: 12 },
    { aid: 101, tier: 'T3', level: 22 },
  ];
  const atL4 = getSkillStateAtLevel(places, 101, 4);
  assert.equal(atL4.unlocked, true);
  assert.deepEqual([...atL4.upgradedTiers], []);

  const atL12 = getSkillStateAtLevel(places, 101, 12);
  assert.equal(atL12.unlocked, true);
  assert.deepEqual([...atL12.upgradedTiers], [1, 2]);
});

test('KV3 + Protobuf 完整往返保留 Advance Build Editor Cache 与中文分支数据', () => {
  const sample = readKV3File(path.join(dir, 'binary.kv3'));
  const entryMsg = protoDecode(sample.root.Unpublished[0], BUILD_ENTRY);
  const p = createEmptyPlan();
  planRenameBranch(p, 1, '主轴');
  planAddItem(p, 1, must('神圣屏障').id, itemById);
  const fk = planForkBranch(p, 1, p.branches[0].items[0].id, '副线：对策');
  planAddItem(p, fk.branch.id, must('动能冲刺').id, itemById);
  writePlanToBuild(entryMsg.hero_build, p);

  const reBlob = protoEncode(entryMsg, BUILD_ENTRY);
  const textKv3 = encodeTextKV3({ ...sample.root, Unpublished: [reBlob] });
  const backRoot = parseTextKV3(textKv3);
  const backEntry = protoDecode(backRoot.Unpublished[0], BUILD_ENTRY);
  const backPlan = readPlanFromBuild(backEntry.hero_build);
  assert.equal(backPlan.branches.length, 2);
  assert.equal(backPlan.branches[0].name, '主轴');
  assert.equal(backPlan.branches[1].name, '副线：对策');
  assert.deepEqual(
    backPlan.branches[0].items.map((x) => itemById.get(x.aid).name),
    ['刚毅', '护卫结界', '神圣屏障'],
  );
});

test('findItemOnBranchPath 精确识别当前与继承自父分支的物品', () => {
  const p = createEmptyPlan();
  planAddItem(p, 1, must('高速弹').id, itemById);
  const forkAnchor = p.branches[0].items[0].id;
  planAddItem(p, 1, must('远击威力').id, itemById); // 在分叉点之后，不被分支 B 继承
  const fk = planForkBranch(p, 1, forkAnchor, '分支B');
  planAddItem(p, fk.branch.id, must('刚毅').id, itemById);

  const hitInherited = findItemOnBranchPath(p, fk.branch.id, must('高速弹').id);
  assert.ok(hitInherited);
  assert.equal(hitInherited.branchId, 1);
  assert.equal(hitInherited.isInherited, true);

  const hitOwn = findItemOnBranchPath(p, fk.branch.id, must('刚毅').id);
  assert.ok(hitOwn);
  assert.equal(hitOwn.branchId, fk.branch.id);
  assert.equal(hitOwn.isInherited, false);

  const missAfterFork = findItemOnBranchPath(p, fk.branch.id, must('远击威力').id);
  assert.equal(missAfterFork, null);
});

test('planMoveNode 支持同轴重排、no-op、共享前置大件互换及前置/重复拦截', () => {
  const p = createEmptyPlan();
  planAddItem(p, 1, must('应急屏障').id, itemById); // [刚毅(1), 应急屏障(2)]
  planAddItem(p, 1, must('护卫结界').id, itemById); // [刚毅(1), 应急屏障(2), 护卫结界(3)]
  planAddItem(p, 1, must('高速弹').id, itemById);   // [..., 高速弹(4)]

  const nFort = p.branches[0].items[0].id;
  const nEmerg = p.branches[0].items[1].id;
  const nWard = p.branches[0].items[2].id;
  const nVel = p.branches[0].items[3].id;

  // noop（拖到紧邻位置无变化）
  assert.equal(planMoveNode(p, 1, nEmerg, 1, nFort, true, itemById).reason, 'noop');

  // 非法：试图把前置刚毅拖到应急屏障之后
  const rBad1 = planMoveNode(p, 1, nFort, 1, nEmerg, true, itemById);
  assert.equal(rBad1.ok, false);
  assert.equal(rBad1.reason, 'missing_prereq');

  // 非法：试图把应急屏障拖到前置刚毅之前
  const rBad2 = planMoveNode(p, 1, nEmerg, 1, nFort, false, itemById);
  assert.equal(rBad2.ok, false);
  assert.equal(rBad2.reason, 'missing_prereq');

  // 合法：已存在前置刚毅时，先买应急屏障还是先买护卫结界可自由对调
  const rSwap = planMoveNode(p, 1, nWard, 1, nEmerg, false, itemById);
  assert.equal(rSwap.ok, true);
  assert.deepEqual(
    p.branches[0].items.map((x) => itemById.get(x.aid).name),
    ['刚毅', '护卫结界', '应急屏障', '高速弹'],
  );

  // 合法：把高速弹移到最前面
  const rMoveFront = planMoveNode(p, 1, nVel, 1, nFort, false, itemById);
  assert.equal(rMoveFront.ok, true);
  assert.deepEqual(
    p.branches[0].items.map((x) => itemById.get(x.aid).name),
    ['高速弹', '刚毅', '护卫结界', '应急屏障'],
  );
});

test('planMoveNode 跨分支移动：拦截路径重复、拦截缺前置、支持合法移动与分叉点自动重锚', () => {
  const p = createEmptyPlan();
  planAddItem(p, 1, must('刚毅').id, itemById);
  const fortId = p.branches[0].items[0].id;
  planAddItem(p, 1, must('疾跑靴').id, itemById);
  const bootsId = p.branches[0].items[1].id;

  const fk = planForkBranch(p, 1, fortId, '分支B'); // 继承 [刚毅]
  planAddItem(p, fk.branch.id, must('疾跑靴').id, itemById); // 分支B 自己有疾跑靴
  planAddItem(p, fk.branch.id, must('护卫结界').id, itemById); // 分支B 有依赖刚毅的护卫结界
  const wardId = fk.branch.items[1].id;

  // 非法：把分支1上的疾跑靴移到分支B（分支B 已有疾跑靴 -> 禁止同路径重复）
  const rDup = planMoveNode(p, 1, bootsId, fk.branch.id, null, true, itemById);
  assert.equal(rDup.ok, false);
  assert.equal(rDup.reason, 'duplicate_on_path');

  // 非法：新建从 0 分叉的分支C（无刚毅），试图把护卫结界移入分支C
  const fkC = planForkBranch(p, 1, null, '分支C');
  const rMiss = planMoveNode(p, fk.branch.id, wardId, fkC.branch.id, null, true, itemById);
  assert.equal(rMiss.ok, false);
  assert.equal(rMiss.reason, 'missing_prereq');

  // 合法：把主干上的分叉锚点「刚毅」移入分支C（先自动把 fk 的 forkAfterNodeId 重锚为 null），前提是把 fk 里依赖刚毅的护卫结界先移走
  planRemoveNode(p, fk.branch.id, wardId, itemById);
  const rReanchor = planMoveNode(p, 1, fortId, fkC.branch.id, null, true, itemById);
  assert.equal(rReanchor.ok, true);
  assert.equal(p.branches.find((b) => b.id === fk.branch.id).forkAfterNodeId, null);
  assert.deepEqual(p.branches.find((b) => b.id === fkC.branch.id).items.map((x) => itemById.get(x.aid).name), ['刚毅']);

  // 非法再验：即使移过去了，若把另一个独立分支里的护卫结界放回未拥有刚毅的分支1也会被拦
  const fkD = planForkBranch(p, fkC.branch.id, fortId, '分支D');
  planAddItem(p, fkD.branch.id, must('护卫结界').id, itemById);
  const wardD = fkD.branch.items[0].id;
  assert.equal(planMoveNode(p, fkD.branch.id, wardD, 1, null, true, itemById).reason, 'missing_prereq');
});

test('planMoveNode 重排超过 12 格装备时自动重算强制汰换目标', () => {
  const p = createEmptyPlan();
  const base800 = shopJson.items.filter((i) => i.cost === 800 && !(i.components && i.components.length));
  const pure3200 = shopJson.items.find((i) => i.cost === 3200 && !(i.components && i.components.length));
  for (let i = 0; i < 12; i++) planAddItem(p, 1, base800[i].id, itemById);
  planAddItem(p, 1, pure3200.id, itemById);

  const firstId = p.branches[0].items[0].id; // 原本被第13件淘汰
  const last13Id = p.branches[0].items[12].id;
  // 把第13件(3200)移到倒数第2位置（索引11），原来的第12件(base800[11])变成最后第13件！
  const prev12Id = p.branches[0].items[11].id;
  const r = planMoveNode(p, 1, last13Id, 1, prev12Id, false, itemById);
  assert.equal(r.ok, true);
  const sim = simulatePlan(p, itemById);
  const nodes = sim.branches[0].nodes;
  assert.equal(nodes[11].mandatorySell, false);
  assert.equal(nodes[11].soldNode, null);
  assert.equal(nodes[12].mandatorySell, true);
  assert.equal(nodes[12].soldNode.nodeId, firstId);
});

test('手动提前绑定的 sellManual 汰换在重排与 ABE2 编解码往返后继续保留', () => {
  const p = createEmptyPlan();
  planAddItem(p, 1, must('高速弹').id, itemById);
  planAddItem(p, 1, must('刚毅').id, itemById);
  planAddItem(p, 1, must('疾跑靴').id, itemById);
  planAddItem(p, 1, must('远击威力').id, itemById);

  const velId = p.branches[0].items[0].id;
  const fortId = p.branches[0].items[1].id;
  const bootsId = p.branches[0].items[2].id;
  const farId = p.branches[0].items[3].id;

  // 在第4格（远击威力）主动手动绑定汰换第1格（高速弹）
  assert.equal(planSetNodeSell(p, 1, farId, velId, itemById).ok, true);
  // 重排第2、3格顺序，远击威力上的手动汰换应完整保留
  assert.equal(planMoveNode(p, 1, bootsId, 1, fortId, false, itemById).ok, true);
  const sim = simulatePlan(p, itemById);
  const farSim = sim.nodeMap.get(farId);
  assert.ok(farSim.soldNode);
  assert.equal(farSim.soldNode.nodeId, velId);

  // 经过 ABE2 描述编码与解码后仍然保留 sellManual=true
  const encoded = encodePlanToDesc(p);
  const decoded = decodePlanFromDesc(encoded);
  const decodedFar = decoded.branches[0].items.find((x) => x.id === farId);
  assert.equal(decodedFar.sellNodeId, velId);
  assert.equal(decodedFar.sellManual, true);
});

test('computeRemainingSkillPoints 精确计算各恩赐坐标的技能点余量与攒点过程', () => {
  const pts = [0, 1, 1, 2, 2, 3, 4, 4, 5, 6, 7, 8, 9, 10];
  // 未升级时余量等于总技能点（仅解锁消耗 0）
  assert.deepEqual(
    computeRemainingSkillPoints([{ aid: 101, tier: '解锁', level: 0 }], pts),
    pts,
  );
  // T1 (level 1, -1)、T2 (level 5, cum -3 => 3-3=0)、T3 (level 11, pts[11]=8, cum -8 => 0)
  // 在攒 T3 的过程中（level 6..10，pts = 4,4,5,6,7，cumSpent = 3）：余量依次为 1,1,2,3,4
  const places = [
    { aid: 101, tier: '解锁', level: 0 },
    { aid: 101, tier: 'T1', level: 1 },
    { aid: 101, tier: 'T2', level: 5 },
    { aid: 101, tier: 'T3', level: 11 },
  ];
  assert.deepEqual(
    computeRemainingSkillPoints(places, pts),
    [0, 0, 0, 1, 1, 0, 1, 1, 2, 3, 4, 0, 1, 2],
  );
});

test('技能加点留点落位、首次出现去重、同级合并显示与稳定写回顺序', () => {
  const isUlt = (aid) => aid === 4;
  const ch = (aid, type, delta) => ({ ability_id: aid, currency_type: type, delta });

  // 1) 留点（解锁 + T1，模拟 8 号劳什）：3 级留 1 点不花，4 级解锁 S2 后立刻升 T1
  const lash8 = [
    ch(1, 2, -1), ch(1, 1, -1), ch(3, 2, -1), ch(2, 2, -1), ch(2, 1, -1),
    ch(1, 1, -2), ch(4, 2, -1), ch(1, 1, -5), ch(4, 1, -1), ch(3, 1, -1),
    ch(3, 1, -2), ch(3, 1, -5), ch(2, 1, -2), ch(4, 1, -2), ch(4, 1, -5),
    ch(2, 1, -5),
  ];
  const pl8 = computeSkillPlacements(lash8, isUlt);
  const s2t1 = pl8.find((x) => x.aid === 2 && x.tier === 'T1');
  assert.equal(s2t1.level, 4);
  const g8 = groupSkillPlacements(pl8);
  const g8L4 = g8.find((g) => g.aid === 2 && g.level === 4);
  assert.equal(g8L4.kind, 'unlock-up');
  assert.equal(g8L4.totalCost, 1);
  assert.equal(g8L4.highestTierNum, 1);
  assert.equal(g8L4.tooltipText, '4 级：解锁 + T1（1 点）');
  const rem8 = computeRemainingSkillPoints(pl8, PROG_POINTS);
  assert.equal(rem8[3], 1);
  assert.equal(rem8[4], 0);

  // 2) 留点连升（解锁 + T1 + T2，模拟维克多 7 级裸点大招）
  const victor = [
    ch(1, 2, -1), ch(2, 2, -1), ch(3, 2, -1), ch(4, 2, -1),
    ch(4, 1, -1), ch(4, 1, -2), ch(4, 1, -5),
  ];
  const plV = computeSkillPlacements(victor, isUlt);
  const gV7 = groupSkillPlacements(plV).find((g) => g.aid === 4 && g.level === 7);
  assert.equal(gV7.kind, 'unlock-up');
  assert.deepEqual(gV7.tiers, ['解锁', 'T1', 'T2']);
  assert.equal(gV7.totalCost, 3);
  assert.equal(gV7.highestTierNum, 2);
  assert.equal(gV7.tooltipText, '7 级：解锁 + T1 + T2（3 点）');

  // 3) 先全解锁后升级（模拟 10 号前半段）：S1 T1 不被大招 7 级解锁拖后，仍落在 1 级
  // 4) 重复尾巴去重（模拟 10 号 32 条双套拼接）：只认首次出现，共 16 条，无 35 级堆积
  const lash10Front = [
    ch(1, 2, -1), ch(3, 2, -1), ch(2, 2, -1), ch(4, 2, -1),
    ch(1, 1, -1), ch(3, 1, -1), ch(3, 1, -2), ch(1, 1, -2),
    ch(1, 1, -5), ch(3, 1, -5), ch(2, 1, -1), ch(4, 1, -1),
    ch(4, 1, -2), ch(4, 1, -5), ch(2, 1, -2), ch(2, 1, -5),
  ];
  const lash10Tail = [
    ch(3, 2, -1), ch(1, 2, -1), ch(1, 1, -1), ch(3, 1, -1),
    ch(2, 2, -1), ch(4, 2, -1), ch(3, 1, -2), ch(1, 1, -2),
  ];
  const pl10 = computeSkillPlacements([...lash10Front, ...lash10Tail], isUlt);
  assert.equal(pl10.length, 16);
  assert.equal(pl10.find((x) => x.level === 0 && x.tier === '解锁').aid, 1);
  assert.equal(pl10.find((x) => x.aid === 1 && x.tier === 'T1').level, 1);

  // 5) placementsToSkillOrder 同级内按 解锁 -> T1 -> T2 -> T3 稳定排序且往返一致
  const shuffled = plV.slice().reverse();
  const ordered = placementsToSkillOrder(shuffled);
  const atUlt = ordered.filter((c) => c.ability_id === 4).map((c) => `${c.currency_type}:${c.delta}`);
  assert.deepEqual(atUlt, ['2:-1', '1:-1', '1:-2', '1:-5']);
  const roundTrip = computeSkillPlacements(ordered, isUlt);
  assert.deepEqual(roundTrip, plV);
});

test('reorderSkillUpgrade 支持互换升级顺序、拦截逆序阶数、大招连升组拖拽及往返一致', () => {
  const isUlt = (aid) => aid === 4;
  const ch = (aid, type, delta) => ({ ability_id: aid, currency_type: type, delta });

  // 1) 构造 1技能T2 与 3技能T3 对比场景：先升 1T1、3T1、3T2、1T2、3T3
  const baseOrder = [
    ch(1, 2, -1), ch(2, 2, -1), ch(3, 2, -1), ch(4, 2, -1),
    ch(1, 1, -1), ch(3, 1, -1), ch(3, 1, -2), ch(1, 1, -2), ch(3, 1, -5),
  ];
  const basePlaces = computeSkillPlacements(baseOrder, isUlt);
  // upgrades 列表索引: [0]=1T1, [1]=3T1, [2]=3T2, [3]=1T2, [4]=3T3
  // others（排除 1T2）: [0]=1T1, [1]=3T1, [2]=3T2, [3]=3T3
  // 把 1T2 移到 3T3 之后（insertIdx = 4）
  const rAfter = reorderSkillUpgrade(basePlaces, 1, ['T2'], 4, isUlt);
  assert.equal(rAfter.ok, true);
  const upAfter = rAfter.places.filter((x) => x.tier !== '解锁').map((x) => `${x.aid}${x.tier}`);
  assert.deepEqual(upAfter, ['1T1', '3T1', '3T2', '3T3', '1T2']);
  assert.deepEqual(computeSkillPlacements(rAfter.currencyChanges, isUlt), rAfter.places);

  // 再把 1T2 移回 3T3 之前（从 rAfter 中移除 1T2 后 others=[1T1,3T1,3T2,3T3]，插到 index 3）
  const rBefore = reorderSkillUpgrade(rAfter.places, 1, ['T2'], 3, isUlt);
  assert.equal(rBefore.ok, true);
  const upBefore = rBefore.places.filter((x) => x.tier !== '解锁').map((x) => `${x.aid}${x.tier}`);
  assert.deepEqual(upBefore, ['1T1', '3T1', '3T2', '1T2', '3T3']);
  assert.deepEqual(computeSkillPlacements(rBefore.currencyChanges, isUlt), rBefore.places);

  // 2) 非法：试图把 1T2 移到 1T1 之前（insertIdx = 0）
  const rBadBeforeT1 = reorderSkillUpgrade(basePlaces, 1, ['T2'], 0, isUlt);
  assert.equal(rBadBeforeT1.ok, false);
  assert.equal(rBadBeforeT1.reason, 'tier_order');

  // 3) 非法：先有 3T1、3T2、3T3，试图把 3T2 移到 3T3 之后（others=[1T1,3T1,1T2,3T3]，insertIdx = 4）
  const rBadAfterT3 = reorderSkillUpgrade(basePlaces, 3, ['T2'], 4, isUlt);
  assert.equal(rBadAfterT3.ok, false);
  assert.equal(rBadAfterT3.reason, 'tier_order');

  // 4) 大招 unlock-up 组拖拽：1T1@1, 1T2@5, 4@7, 4T1@7, 4T2@9 -> 把大招 [4T1, 4T2] 组整体拖到 1T2 之前（insertIdx = 1）
  // 预期：4T1@7、4T2@7（由 9 级提前到 7 级），1T2@9（无无效延后）
  const ultCombo = [
    ch(1, 2, -1), ch(2, 2, -1), ch(3, 2, -1), ch(1, 1, -1),
    ch(1, 1, -2), ch(4, 2, -1), ch(4, 1, -1), ch(4, 1, -2),
  ];
  const ultPlaces = computeSkillPlacements(ultCombo, isUlt);
  const rUltFront = reorderSkillUpgrade(ultPlaces, 4, ['T1', 'T2'], 1, isUlt);
  assert.equal(rUltFront.ok, true);
  assert.equal(rUltFront.places.find((x) => x.aid === 4 && x.tier === 'T1').level, 7);
  assert.equal(rUltFront.places.find((x) => x.aid === 4 && x.tier === 'T2').level, 7);
  assert.equal(rUltFront.places.find((x) => x.aid === 1 && x.tier === 'T2').level, 9);
  assert.deepEqual(computeSkillPlacements(rUltFront.currencyChanges, isUlt), rUltFront.places);

  // 5) 攒点验证：把 1T1（1 点）提前到原本消耗较晚的序列之前时 level 准确前移
  const saveOrder = [
    ch(1, 2, -1), ch(2, 2, -1), ch(3, 2, -1), ch(4, 2, -1),
    ch(4, 1, -1), ch(1, 1, -1),
  ];
  const savePlaces = computeSkillPlacements(saveOrder, isUlt);
  assert.equal(savePlaces.find((x) => x.aid === 1 && x.tier === 'T1').level, 7);
  const rEarlier = reorderSkillUpgrade(savePlaces, 1, ['T1'], 0, isUlt);
  assert.equal(rEarlier.ok, true);
  assert.equal(rEarlier.places.find((x) => x.aid === 1 && x.tier === 'T1').level, 1);
  assert.equal(rEarlier.places.find((x) => x.aid === 4 && x.tier === 'T1').level, 7);
});

test('reorderSkillUnlock 支持重排普通解锁位、自动重算依赖升级及拦截大招', () => {
  const isUlt = (aid) => aid === 4;
  const ch = (aid, type, delta) => ({ ability_id: aid, currency_type: type, delta });

  const places = computeSkillPlacements([
    ch(1, 2, -1), ch(2, 2, -1), ch(3, 2, -1), ch(4, 2, -1),
    ch(3, 1, -1),
  ], isUlt);
  // 初始：1@0, 2@2, 3@4, 4@7, 3T1@4
  // 把 3 移到解锁槽 0 -> 3@0, 1@2, 2@4, 4@7, 3T1 自动前移至 1 级！
  const rSwap = reorderSkillUnlock(places, 3, 0, isUlt);
  assert.equal(rSwap.ok, true);
  assert.equal(rSwap.places.find((x) => x.aid === 3 && x.tier === '解锁').level, 0);
  assert.equal(rSwap.places.find((x) => x.aid === 1 && x.tier === '解锁').level, 2);
  assert.equal(rSwap.places.find((x) => x.aid === 2 && x.tier === '解锁').level, 4);
  assert.equal(rSwap.places.find((x) => x.aid === 3 && x.tier === 'T1').level, 1);
  assert.deepEqual(computeSkillPlacements(rSwap.currencyChanges, isUlt), rSwap.places);

  // 非法：大招解锁固定在 7 级，不可拖拽重排
  const rUlt = reorderSkillUnlock(places, 4, 0, isUlt);
  assert.equal(rUlt.ok, false);
  assert.equal(rUlt.reason, 'not_movable');

  // no-op：拖回当前槽位
  const rNoop = reorderSkillUnlock(places, 1, 0, isUlt);
  assert.equal(rNoop.ok, false);
  assert.equal(rNoop.reason, 'noop');
});

test('planMoveNode 支持直接插入两张卡片之间 (nextNodeId, false) 与追加末尾 (null, true)', () => {
  const p = createEmptyPlan();
  planAddItem(p, 1, must('高速弹').id, itemById);
  planAddItem(p, 1, must('刚毅').id, itemById);
  planAddItem(p, 1, must('疾跑靴').id, itemById);
  const [nVel, nFort, nBoots] = p.branches[0].items.map((x) => x.id);

  // 把疾跑靴插入高速弹与刚毅之间 -> (nFort, false)
  const rBetween = planMoveNode(p, 1, nBoots, 1, nFort, false, itemById);
  assert.equal(rBetween.ok, true);
  assert.deepEqual(
    p.branches[0].items.map((x) => x.id),
    [nVel, nBoots, nFort],
  );

  // 把高速弹追加到末尾 -> (null, true)
  const rEnd = planMoveNode(p, 1, nVel, 1, null, true, itemById);
  assert.equal(rEnd.ok, true);
  assert.deepEqual(
    p.branches[0].items.map((x) => x.id),
    [nBoots, nFort, nVel],
  );
});

test('合并格双模式：Shift 仅拆最高阶 T2 与出装 8 风格 S2 解锁+T1 分拆/换解锁位', () => {
  const isUlt = (aid) => aid === 4;
  const ch = (aid, type, delta) => ({ ability_id: aid, currency_type: type, delta });

  // 1) 从大招 7 级「解锁 + T1 + T2」合并格仅拆出 T2 移到 1T1 之后（4T1 留在 7 级）
  const ultCombo = [
    ch(1, 2, -1), ch(2, 2, -1), ch(3, 2, -1), ch(1, 1, -1),
    ch(4, 2, -1), ch(4, 1, -1), ch(4, 1, -2),
  ];
  const ultPlaces = computeSkillPlacements(ultCombo, isUlt);
  // others（排除 4T2）: [0]=1T1, [1]=4T1 -> 移到 index 0 会因 T2 须在 T1 后被拦截
  const rBadSplit = reorderSkillUpgrade(ultPlaces, 4, ['T2'], 0, isUlt);
  assert.equal(rBadSplit.ok, false);
  assert.equal(rBadSplit.reason, 'tier_order');

  // 另造一个允许拆分移动的场景：验证从 7 级大招「解锁+T1+T2」单拆 T2 到 1T2 之后会被识别为无意义延后并拦截
  const ultFirst = [
    ch(1, 2, -1), ch(2, 2, -1), ch(3, 2, -1), ch(4, 2, -1),
    ch(4, 1, -1), ch(4, 1, -2), ch(1, 1, -1), ch(1, 1, -2),
  ];
  const ultFirstPlaces = computeSkillPlacements(ultFirst, isUlt);
  // others（排除 4T2）: [0]=4T1, [1]=1T1, [2]=1T2 -> 把 4T2 移到 index 3 会使 1T2@7 变成同级无意义延后（原本 1T1@7 已占了同级）
  // 再验证 6 号出装精确复现：3@0, 3T1@1, 1@2, 2@4, 3T2@5, 4@7, 4T1@7, 3T3@12, 2T1@13, 4T2@15
  const rSplitT2Useless = reorderSkillUpgrade(ultFirstPlaces, 4, ['T2'], 3, isUlt);
  assert.equal(rSplitT2Useless.ok, false);
  assert.equal(rSplitT2Useless.reason, 'useless_delay');

  const build6 = [
    ch(3, 2, -1), ch(3, 1, -1), ch(1, 2, -1), ch(2, 2, -1),
    ch(3, 1, -2), ch(4, 2, -1), ch(4, 1, -1), ch(3, 1, -5),
    ch(2, 1, -1), ch(4, 1, -2),
  ];
  const pl6 = computeSkillPlacements(build6, isUlt);
  assert.equal(pl6.find((x) => x.aid === 3 && x.tier === 'T2').level, 5);
  // 试图把 3T2 从 5 级拖到 4T1(7级) 之后 -> 必须被拦截（useless_delay，静默无 message）
  const rB6Delay = reorderSkillUpgrade(pl6, 3, ['T2'], 2, isUlt);
  assert.equal(rB6Delay.ok, false);
  assert.equal(rB6Delay.reason, 'useless_delay');
  assert.equal(rB6Delay.message, undefined);
  // 将 7 级大招 4T1 往左拖到 3T2(index 1) 或 3T1(index 0) 之前 -> 同样静默拦截（useless_delay，无 message）
  const rB6UltLeft1 = reorderSkillUpgrade(pl6, 4, ['T1'], 1, isUlt);
  assert.equal(rB6UltLeft1.ok, false);
  assert.equal(rB6UltLeft1.reason, 'useless_delay');
  assert.equal(rB6UltLeft1.message, undefined);
  const rB6UltLeft0 = reorderSkillUpgrade(pl6, 4, ['T1'], 0, isUlt);
  assert.equal(rB6UltLeft0.ok, false);
  assert.equal(rB6UltLeft0.reason, 'useless_delay');
  assert.equal(rB6UltLeft0.message, undefined);
  // 而把 4T2(15级) 前移到 3T3(12级) 之前（insertIdx = 3）是合法的顺序交换
  const rB6Swap = reorderSkillUpgrade(pl6, 4, ['T2'], 3, isUlt);
  assert.equal(rB6Swap.ok, true);
  assert.deepEqual(computeSkillPlacements(rB6Swap.currencyChanges, isUlt), rB6Swap.places);

  // 2) 出装 8 风格：L4 合并格「S2 解锁 + T1」
  const lash8 = [
    ch(1, 2, -1), ch(1, 1, -1), ch(3, 2, -1), ch(2, 2, -1), ch(2, 1, -1),
    ch(1, 1, -2), ch(4, 2, -1), ch(1, 1, -5),
  ];
  const pl8 = computeSkillPlacements(lash8, isUlt);
  // 2a) 拖到 2 级解锁位 -> S2 解锁移到 2 级、S3 移到 4 级
  const rUnlockSwap = reorderSkillUnlock(pl8, 2, 1, isUlt);
  assert.equal(rUnlockSwap.ok, true);
  assert.equal(rUnlockSwap.places.find((x) => x.aid === 2 && x.tier === '解锁').level, 2);
  assert.equal(rUnlockSwap.places.find((x) => x.aid === 3 && x.tier === '解锁').level, 4);
  assert.deepEqual(computeSkillPlacements(rUnlockSwap.currencyChanges, isUlt), rUnlockSwap.places);

  // 2b) 拖到升级区 -> 仅拆出 S2 T1 移到 S1 T2 之后（others=[1T1, 1T2, 1T3] -> index 2）
  const rDetachT1 = reorderSkillUpgrade(pl8, 2, ['T1'], 2, isUlt);
  assert.equal(rDetachT1.ok, true);
  assert.equal(rDetachT1.places.find((x) => x.aid === 2 && x.tier === '解锁').level, 4);
  assert.deepEqual(
    rDetachT1.places.filter((x) => x.tier !== '解锁').map((x) => `${x.aid}${x.tier}`),
    ['1T1', '1T2', '2T1', '1T3'],
  );
  assert.deepEqual(computeSkillPlacements(rDetachT1.currencyChanges, isUlt), rDetachT1.places);
});

test('transferSkillNodeToRow：10 号出装同阶互换双向对称与自动拉前置', () => {
  const isUlt = (aid) => aid === 4;
  const ch = (aid, type, delta) => ({ ability_id: aid, currency_type: type, delta });
  // 10 号出装（劳什）：S1 解锁@0, T1@1, T2@9, T3@15; S2 解锁@2, T1@10, T2@17, T3@22; S3 解锁@4, T1@23, T2@25, T3@30; S4 解锁+T1+T2@7, T3@35
  const build10 = [
    ch(1, 2, -1), ch(1, 1, -1), ch(2, 2, -1), ch(3, 2, -1),
    ch(4, 2, -1), ch(4, 1, -1), ch(4, 1, -2),
    ch(1, 1, -2), ch(2, 1, -1), ch(1, 1, -5),
    ch(2, 1, -2), ch(2, 1, -5),
    ch(3, 1, -1), ch(3, 1, -2), ch(3, 1, -5), ch(4, 1, -5),
  ];
  const pl10 = computeSkillPlacements(build10, isUlt);
  const upSeq = (pl) => pl.filter((x) => x.tier !== '解锁').map((x) => `${x.aid}${x.tier}`);

  // 1) S1 T3 -> S2 与 S2 T3 -> S1 完全对称，自动拉前置 S2 T2
  const rDown = transferSkillNodeToRow(pl10, 1, 2, 'up', ['T3'], isUlt);
  const rUp = transferSkillNodeToRow(pl10, 2, 1, 'up', ['T3'], isUlt);
  assert.equal(rDown.ok, true);
  assert.equal(rDown.actionKind, 'tier_swap');
  assert.equal(rUp.ok, true);
  assert.deepEqual(rDown.places, rUp.places);
  assert.deepEqual(upSeq(rDown.places), [
    '1T1', '4T1', '4T2', '1T2', '2T1', '2T2', '2T3', '1T3', '3T1', '3T2', '3T3', '4T3',
  ]);
  assert.deepEqual(computeSkillPlacements(rDown.currencyChanges, isUlt), rDown.places);

  // 2) S1 T2 -> S2 自动拉前置 S2 T1 并顺延依赖它的 S1 T3
  const rT2 = transferSkillNodeToRow(pl10, 1, 2, 'up', ['T2'], isUlt);
  assert.equal(rT2.ok, true);
  assert.equal(rT2.actionKind, 'tier_swap');
  assert.deepEqual(upSeq(rT2.places), [
    '1T1', '4T1', '4T2', '2T1', '2T2', '1T2', '1T3', '2T3', '3T1', '3T2', '3T3', '4T3',
  ]);
  assert.deepEqual(computeSkillPlacements(rT2.currencyChanges, isUlt), rT2.places);
});

test('transferSkillNodeToRow：半成品最高阶转移（点数守恒 + 自动补解锁 + 乱序重排）', () => {
  const isUlt = (aid) => aid === 4;
  const ch = (aid, type, delta) => ({ ability_id: aid, currency_type: type, delta });
  const upSeq = (pl) => pl.filter((x) => x.tier !== '解锁').map((x) => `${x.aid}${x.tier}`);

  // 1) 仅 S1 解锁并满 T3，拖 S1 T3 到未解锁 S2 -> 自动补解锁 + 移走 8 点给 S2
  const onlyS1 = computeSkillPlacements([
    ch(1, 2, -1), ch(1, 1, -1), ch(1, 1, -2), ch(1, 1, -5),
  ], isUlt);
  const rAll = transferSkillNodeToRow(onlyS1, 1, 2, 'up', ['T3'], isUlt);
  assert.equal(rAll.ok, true);
  assert.equal(rAll.actionKind, 'tier_transfer');
  assert.equal(rAll.places.find((x) => x.aid === 2 && x.tier === '解锁').level, 2);
  assert.deepEqual(upSeq(rAll.places), ['2T1', '2T2', '2T3']);
  assert.deepEqual(computeSkillPlacements(rAll.currencyChanges, isUlt), rAll.places);

  // 2) 拖给未解锁大招 S4 -> 自动补 7 级大招解锁
  const rToUlt = transferSkillNodeToRow(onlyS1, 1, 4, 'up', ['T3'], isUlt);
  assert.equal(rToUlt.ok, true);
  assert.equal(rToUlt.places.find((x) => x.aid === 4 && x.tier === '解锁').level, 7);
  assert.deepEqual(upSeq(rToUlt.places), ['4T1', '4T2', '4T3']);
  assert.deepEqual(computeSkillPlacements(rToUlt.currencyChanges, isUlt), rToUlt.places);

  // 3) 目标 S2 已有 T1 且排在 S1 T2 之后（乱序）-> 移走 T2+T3（7点），S1 留 T1，S2 严格 T1->T2->T3
  const mixed = computeSkillPlacements([
    ch(1, 2, -1), ch(2, 2, -1), ch(1, 1, -1), ch(1, 1, -2), ch(2, 1, -1), ch(1, 1, -5),
  ], isUlt);
  const r7 = transferSkillNodeToRow(mixed, 1, 2, 'up', ['T3'], isUlt);
  assert.equal(r7.ok, true);
  assert.equal(r7.actionKind, 'tier_transfer');
  assert.deepEqual(upSeq(r7.places), ['1T1', '2T1', '2T2', '2T3']);
  assert.deepEqual(computeSkillPlacements(r7.currencyChanges, isUlt), r7.places);

  // 4) 目标 S2 已有 T2 -> 只移走 T3（5点），S1 留 T1+T2
  const s2t2 = computeSkillPlacements([
    ch(1, 2, -1), ch(2, 2, -1), ch(1, 1, -1), ch(1, 1, -2), ch(2, 1, -1), ch(2, 1, -2), ch(1, 1, -5),
  ], isUlt);
  const r5 = transferSkillNodeToRow(s2t2, 1, 2, 'up', ['T3'], isUlt);
  assert.equal(r5.ok, true);
  assert.deepEqual(upSeq(r5.places), ['1T1', '1T2', '2T1', '2T2', '2T3']);
  assert.deepEqual(computeSkillPlacements(r5.currencyChanges, isUlt), r5.places);
});

test('transferSkillNodeToRow：半成品中间阶退高阶找零（方案 α 全 4 种三元组 + 纯解锁纵拖）', () => {
  const isUlt = (aid) => aid === 4;
  const ch = (aid, type, delta) => ({ ability_id: aid, currency_type: type, delta });
  const upSeq = (pl) => pl.filter((x) => x.tier !== '解锁').map((x) => `${x.aid}${x.tier}`);

  // (maxA=3, k=2, maxB=1): 退 S1 T3(5点)，在原 T3 位给 S2 加 T2(2点)
  const p31 = computeSkillPlacements([
    ch(1, 2, -1), ch(2, 2, -1), ch(1, 1, -1), ch(1, 1, -2), ch(2, 1, -1), ch(1, 1, -5),
  ], isUlt);
  const r321 = transferSkillNodeToRow(p31, 1, 2, 'up', ['T2'], isUlt);
  assert.equal(r321.ok, true);
  assert.equal(r321.actionKind, 'tier_refund_transfer');
  assert.equal(r321.refundedTier, 3);
  assert.deepEqual(upSeq(r321.places), ['1T1', '1T2', '2T1', '2T2']);
  assert.deepEqual(computeSkillPlacements(r321.currencyChanges, isUlt), r321.places);

  // (maxA=3, k=2, maxB=0): 退 S1 T3(5点)，在原 T3 位给 S2 加 T1+T2(3点) + 自动补解锁
  const p30 = computeSkillPlacements([
    ch(1, 2, -1), ch(1, 1, -1), ch(1, 1, -2), ch(1, 1, -5),
  ], isUlt);
  const r320 = transferSkillNodeToRow(p30, 1, 2, 'up', ['T2'], isUlt);
  assert.equal(r320.ok, true);
  assert.equal(r320.places.find((x) => x.aid === 2 && x.tier === '解锁').level, 2);
  assert.deepEqual(upSeq(r320.places), ['1T1', '1T2', '2T1', '2T2']);
  assert.deepEqual(computeSkillPlacements(r320.currencyChanges, isUlt), r320.places);

  // (maxA=3, k=1, maxB=0): 退 S1 T3(5点)，在原 T3 位给 S2 加 T1(1点)
  const r310 = transferSkillNodeToRow(p30, 1, 2, 'up', ['T1'], isUlt);
  assert.equal(r310.ok, true);
  assert.deepEqual(upSeq(r310.places), ['1T1', '1T2', '2T1']);
  assert.deepEqual(computeSkillPlacements(r310.currencyChanges, isUlt), r310.places);

  // (maxA=2, k=1, maxB=0): 退 S1 T2(2点)，在原 T2 位给 S2 加 T1(1点)
  const p20 = computeSkillPlacements([
    ch(1, 2, -1), ch(1, 1, -1), ch(1, 1, -2),
  ], isUlt);
  const r210 = transferSkillNodeToRow(p20, 1, 2, 'up', ['T1'], isUlt);
  assert.equal(r210.ok, true);
  assert.equal(r210.refundedTier, 2);
  assert.deepEqual(upSeq(r210.places), ['1T1', '2T1']);
  assert.deepEqual(computeSkillPlacements(r210.currencyChanges, isUlt), r210.places);

  // 乱序槽位重排：S2 T1 原本排在 S1 T3 之后，(maxA=3, k=2, maxB=1) 替换后仍需保证 S2 T1 -> S2 T2
  const pLateB1 = computeSkillPlacements([
    ch(1, 2, -1), ch(2, 2, -1), ch(1, 1, -1), ch(1, 1, -2), ch(1, 1, -5), ch(2, 1, -1),
  ], isUlt);
  const rLateB1 = transferSkillNodeToRow(pLateB1, 1, 2, 'up', ['T2'], isUlt);
  assert.equal(rLateB1.ok, true);
  assert.deepEqual(upSeq(rLateB1.places), ['1T1', '1T2', '2T1', '2T2']);
  assert.deepEqual(computeSkillPlacements(rLateB1.currencyChanges, isUlt), rLateB1.places);

  // 纯解锁格纵拖：普通↔普通互换解锁位；普通↔大招拒绝
  const ulk = computeSkillPlacements([
    ch(1, 2, -1), ch(2, 2, -1), ch(3, 2, -1), ch(4, 2, -1),
  ], isUlt);
  const rUlkSwap = transferSkillNodeToRow(ulk, 1, 3, 'unlock', ['解锁'], isUlt);
  assert.equal(rUlkSwap.ok, true);
  assert.equal(rUlkSwap.actionKind, 'unlock_swap');
  assert.equal(rUlkSwap.places.find((x) => x.aid === 3 && x.tier === '解锁').level, 0);
  assert.equal(rUlkSwap.places.find((x) => x.aid === 1 && x.tier === '解锁').level, 4);
  assert.equal(transferSkillNodeToRow(ulk, 1, 4, 'unlock', ['解锁'], isUlt).ok, false);
});

test('swapSkillRows：普通整行互换与涉及大招仅换升级（含 7 级留点放行与自动补解锁）', () => {
  const isUlt = (aid) => aid === 4;
  const ch = (aid, type, delta) => ({ ability_id: aid, currency_type: type, delta });
  const upSeq = (pl) => pl.filter((x) => x.tier !== '解锁').map((x) => `${x.aid}${x.tier}`);

  // 1) 10 号出装 S1 ↔ S2 整行互换（含解锁）
  const build10 = computeSkillPlacements([
    ch(1, 2, -1), ch(1, 1, -1), ch(2, 2, -1), ch(3, 2, -1),
    ch(4, 2, -1), ch(4, 1, -1), ch(4, 1, -2),
    ch(1, 1, -2), ch(2, 1, -1), ch(1, 1, -5),
    ch(2, 1, -2), ch(2, 1, -5),
    ch(3, 1, -1), ch(3, 1, -2), ch(3, 1, -5), ch(4, 1, -5),
  ], isUlt);
  const r12 = swapSkillRows(build10, 1, 2, isUlt);
  assert.equal(r12.ok, true);
  assert.equal(r12.swapKind, 'full_row');
  assert.equal(r12.places.find((x) => x.aid === 2 && x.tier === '解锁').level, 0);
  assert.equal(r12.places.find((x) => x.aid === 1 && x.tier === '解锁').level, 2);
  assert.equal(r12.places.find((x) => x.aid === 2 && x.tier === 'T3').level, 15);
  assert.equal(r12.places.find((x) => x.aid === 1 && x.tier === 'T3').level, 22);
  assert.deepEqual(computeSkillPlacements(r12.currencyChanges, isUlt), r12.places);

  // 2) 10 号出装 S1 ↔ S4（涉及大招）：锁定解锁不变，仅换全部升级且放行 7 级自然留点
  const r14 = swapSkillRows(build10, 1, 4, isUlt);
  assert.equal(r14.ok, true);
  assert.equal(r14.swapKind, 'upgrade_row');
  assert.equal(r14.places.find((x) => x.aid === 1 && x.tier === '解锁').level, 0);
  assert.equal(r14.places.find((x) => x.aid === 4 && x.tier === '解锁').level, 7);
  assert.deepEqual(upSeq(r14.places), [
    '4T1', '1T1', '1T2', '4T2', '2T1', '4T3', '2T2', '2T3', '3T1', '3T2', '3T3', '1T3',
  ]);
  assert.deepEqual(computeSkillPlacements(r14.currencyChanges, isUlt), r14.places);

  // 3) 半成品：仅 S1 解锁并升级，与未解锁 S2 整行互换
  const semi = computeSkillPlacements([ch(1, 2, -1), ch(1, 1, -1), ch(1, 1, -2)], isUlt);
  const rSemi = swapSkillRows(semi, 1, 2, isUlt);
  assert.equal(rSemi.ok, true);
  assert.equal(rSemi.places.find((x) => x.aid === 2 && x.tier === '解锁').level, 0);
  assert.equal(rSemi.places.find((x) => x.aid === 1 && x.tier === '解锁'), undefined);
  assert.deepEqual(upSeq(rSemi.places), ['2T1', '2T2']);
  assert.deepEqual(computeSkillPlacements(rSemi.currencyChanges, isUlt), rSemi.places);

  // 4) 半成品：仅 S1 解锁并升级，与未解锁大招 S4 互换 -> S4 自动补 7 级解锁，S1 保留 0 级解锁
  const rSemiUlt = swapSkillRows(semi, 1, 4, isUlt);
  assert.equal(rSemiUlt.ok, true);
  assert.equal(rSemiUlt.swapKind, 'upgrade_row');
  assert.equal(rSemiUlt.places.find((x) => x.aid === 1 && x.tier === '解锁').level, 0);
  assert.equal(rSemiUlt.places.find((x) => x.aid === 4 && x.tier === '解锁').level, 7);
  assert.deepEqual(upSeq(rSemiUlt.places), ['4T1', '4T2']);
  assert.deepEqual(computeSkillPlacements(rSemiUlt.currencyChanges, isUlt), rSemiUlt.places);
});

test('ABE2 超出单类字节上限时自动多类别分片、乱序读取与 KV3+Protobuf 往返一致', () => {
  const allItems = shopJson.items.filter((it) => it && it.id && it.cost > 0);
  const branches = [];
  let nextId = 1;
  for (let b = 0; b < 16; b++) {
    const items = [];
    for (let i = 0; i < 20; i++) {
      const it = allItems[(b * 7 + i) % allItems.length];
      items.push({
        id: nextId++,
        aid: it.id,
        sellNodeId: (i === 14 && b > 0) ? 1 : (i === 14 ? 2 : null),
        sellManual: i === 14,
      });
    }
    branches.push({
      id: b + 1,
      parentId: b === 0 ? null : 1,
      forkAfterNodeId: b === 0 ? null : 3,
      name: b === 0 ? '主线标准出装' : `分歧策略${b}号对策`,
      items,
    });
  }
  const bigPlan = { v: 1, nextBranchId: 17, nextNodeId: nextId, branches };
  const singleDesc = encodePlanToDesc(bigPlan);
  assert.ok(Buffer.byteLength(singleDesc, 'utf8') > CACHE_DESC_MAX_BYTES, '测试样本必须超过单类上限');

  const build = { name: '超大分片测试', details: { mod_categories: [] } };
  writePlanToBuild(build, bigPlan);
  const cats = build.details.mod_categories;
  const cacheIndices = findAllCacheCategoryIndices(cats);
  assert.ok(cacheIndices.length >= 2, `应自动分片为至少 2 个类别，实际 ${cacheIndices.length}`);
  assert.equal(cats[0].name, CACHE_CAT_NAME);
  assert.equal(cats[1].name, `${CACHE_CAT_NAME} 2`);

  for (const ci of cacheIndices) {
    const c = cats[ci];
    assert.equal(c.optional, true);
    const bytes = Buffer.byteLength(c.description, 'utf8');
    assert.ok(bytes <= CACHE_DESC_MAX_BYTES, `分片 ${c.name} 超出安全上限：${bytes}`);
    assert.equal(stripAbeMarkersFromDesc(c.description), '', '展示时应隐藏所有 ABE2 分片标记');
  }
  const stats = getCacheDescMaxBytes(build);
  assert.equal(stats.abeCount, cacheIndices.length);
  assert.ok(stats.maxBytes <= CACHE_DESC_MAX_BYTES);

  // 乱序排列类别后仍应正确拼回
  cats.reverse();
  const decodedShuffled = readPlanFromBuild(build);
  assert.equal(decodedShuffled.branches.length, 16);
  assert.equal(decodedShuffled.branches[0].name, '主线标准出装');
  assert.equal(decodedShuffled.branches[15].name, '分歧策略15号对策');
  assert.equal(decodedShuffled.branches[15].forkAfterNodeId, decodedShuffled.branches[0].items[2].id);
  assert.equal(decodedShuffled.branches[15].items[14].sellManual, true);
  assert.deepEqual(
    decodedShuffled.branches[15].items.map((x) => x.aid),
    bigPlan.branches[15].items.map((x) => x.aid),
  );

  // 完整 KV3 + Protobuf 往返后仍一致
  const kv = readKV3File(path.join(dir, 'binary.kv3'));
  const entryMsg = protoDecode(kv.root.Unpublished[0], BUILD_ENTRY);
  entryMsg.hero_build.details.mod_categories = cats;
  const encodedBlob = protoEncode(entryMsg, BUILD_ENTRY);
  const textKv3 = encodeTextKV3({ ...kv.root, Unpublished: [encodedBlob] });
  const backRoot = parseTextKV3(textKv3);
  const backEntry = protoDecode(backRoot.Unpublished[0], BUILD_ENTRY);
  const backPlan = readPlanFromBuild(backEntry.hero_build);
  assert.equal(backPlan.branches.length, 16);
  assert.equal(backPlan.branches[7].name, '分歧策略7号对策');
});

test('ABE2 自动回收多余分片、保留用户装备/备注与清空回收', () => {
  const allItems = shopJson.items.filter((it) => it && it.id && it.cost > 0);
  const makeBigPlan = (branchCount) => {
    const branches = [];
    let nextId = 1;
    for (let b = 0; b < branchCount; b++) {
      const items = [];
      for (let i = 0; i < 20; i++) {
        items.push({ id: nextId++, aid: allItems[(b * 7 + i) % allItems.length].id, sellNodeId: null, sellManual: false });
      }
      branches.push({
        id: b + 1,
        parentId: b === 0 ? null : 1,
        forkAfterNodeId: b === 0 ? null : 2,
        name: `路线${b}`,
        items,
      });
    }
    return { v: 1, nextBranchId: branchCount + 1, nextNodeId: nextId, branches };
  };

  // 1) 缩回单类别后自动删除空溢出类别
  const build = { name: '回收测试', details: { mod_categories: [] } };
  writePlanToBuild(build, makeBigPlan(16));
  assert.ok(build.details.mod_categories.length >= 2);

  const smallPlan = createEmptyPlan();
  planAddItem(smallPlan, 1, allItems[0].id, itemById);
  writePlanToBuild(build, smallPlan);
  assert.equal(build.details.mod_categories.length, 1);
  assert.equal(build.details.mod_categories[0].name, CACHE_CAT_NAME);
  assert.match(build.details.mod_categories[0].description, /^<<ABE2:[A-Za-z0-9_-]+>>$/);

  // 2) 再次扩到多分片，在分片 2 中加入用户装备与用户备注 -> 缩回后必须保留分片 2 并剥离标记
  writePlanToBuild(build, makeBigPlan(16));
  assert.ok(build.details.mod_categories.length >= 2);
  const shard2 = build.details.mod_categories[1];
  shard2.mods.push({ ability_id: allItems[1].id });
  shard2.description = `玩家自定义备注 ${shard2.description}`;

  writePlanToBuild(build, smallPlan);
  assert.equal(build.details.mod_categories.length, 2);
  assert.equal(build.details.mod_categories[1].mods.length, 1);
  assert.equal(build.details.mod_categories[1].description, '玩家自定义备注');
  assert.equal(readPlanFromBuild(build).branches[0].items.length, 1);

  // 3) 清空方案：主类别无内容则移除，含装备/备注的分片 2 继续保留
  planClearItems(smallPlan);
  writePlanToBuild(build, smallPlan);
  assert.equal(build.details.mod_categories.length, 1);
  assert.equal(build.details.mod_categories[0].description, '玩家自定义备注');
  assert.equal(build.details.mod_categories[0].mods.length, 1);

  // 4) 纯空多分片清空：全部干净移除
  const buildClean = { name: '清空测试', details: { mod_categories: [] } };
  writePlanToBuild(buildClean, makeBigPlan(16));
  assert.ok(buildClean.details.mod_categories.length >= 2);
  writePlanToBuild(buildClean, createEmptyPlan());
  assert.equal(buildClean.details.mod_categories.length, 0);
});

test('ABE2 缺片损坏安全回退与主类别超长备注自动溢出到分片类别', () => {
  const allItems = shopJson.items.filter((it) => it && it.id && it.cost > 0);
  // 1) 缺片安全返回空方案不抛错
  const branches = [];
  let nextId = 1;
  for (let b = 0; b < 16; b++) {
    const items = [];
    for (let i = 0; i < 20; i++) {
      items.push({ id: nextId++, aid: allItems[(b * 7 + i) % allItems.length].id, sellNodeId: null, sellManual: false });
    }
    branches.push({
      id: b + 1,
      parentId: b === 0 ? null : 1,
      forkAfterNodeId: b === 0 ? null : 2,
      name: `分支${b}`,
      items,
    });
  }
  const bigPlan = { v: 1, nextBranchId: 17, nextNodeId: nextId, branches };
  const buildBroken = { name: '缺片测试', details: { mod_categories: [] } };
  writePlanToBuild(buildBroken, bigPlan);
  assert.ok(buildBroken.details.mod_categories.length >= 2);
  buildBroken.details.mod_categories.pop(); // 移除最后一片
  const brokenDecoded = readPlanFromBuild(buildBroken);
  assert.equal(brokenDecoded.branches.length, 1);
  assert.equal(brokenDecoded.branches[0].items.length, 0);

  // 2) 主 Cache 类别已有 960 字节备注 -> 保留备注，数据溢出存入 Advance Build Editor Cache 2
  const longNote = 'A'.repeat(960);
  const buildFullNote = {
    name: '超长备注测试',
    details: {
      mod_categories: [{
        mods: [],
        name: CACHE_CAT_NAME,
        description: longNote,
        width: 196,
        height: 112,
        optional: true,
      }],
    },
  };
  const smallPlan = createEmptyPlan();
  planAddItem(smallPlan, 1, allItems[0].id, itemById);
  planAddItem(smallPlan, 1, allItems[1].id, itemById);
  writePlanToBuild(buildFullNote, smallPlan);
  assert.equal(buildFullNote.details.mod_categories.length, 2);
  assert.equal(buildFullNote.details.mod_categories[0].description, longNote);
  assert.ok(Buffer.byteLength(buildFullNote.details.mod_categories[0].description, 'utf8') <= CACHE_DESC_MAX_BYTES);
  assert.ok(Buffer.byteLength(buildFullNote.details.mod_categories[1].description, 'utf8') <= CACHE_DESC_MAX_BYTES);
  const recovered = readPlanFromBuild(buildFullNote);
  assert.deepEqual(recovered.branches[0].items.map((x) => x.aid), [allItems[0].id, allItems[1].id]);
});

function makeUndoStoreFixture() {
  const store = createBuildStore();
  const entry = {
    key: 'Unpublished:0',
    section: 'Unpublished',
    extras: [{ field: 2, wire: 2, hex: '1200', bytes: [], text: '(空)' }],
    buildId: 2,
    heroId: 1,
    heroName: '测试英雄',
    title: '初始标题',
    parsed: true,
    build: {
      hero_build_id: 2,
      hero_id: 1,
      name: '初始标题',
      description: '',
      tags: [],
      details: {
        mod_categories: [
          { name: '前期装备', description: '', width: 328.5, height: 176.25, mods: [] },
        ],
        ability_order: {},
      },
    },
  };
  store.state.model = {
    entries: [entry],
    heroes: [{ heroField: 1, heroKey: 'hero_test', zhName: '测试英雄', playable: true }],
    skills: {
      1: [
        { abilityId: 101, name: '技能1', isUltimate: false },
        { abilityId: 102, name: '技能2', isUltimate: false },
        { abilityId: 103, name: '技能3', isUltimate: false },
        { abilityId: 104, name: '大招', isUltimate: true },
      ],
    },
    tagIcons: {},
  };
  store.selectEntry(entry.key);
  return { store, entry };
}

test('撤回与重做：同步多步合并、编辑态限制与完成编辑后保留记录', () => {
  const allItems = shopJson.items.filter((it) => it && it.id && it.cost > 0);
  const { store } = makeUndoStoreFixture();

  assert.equal(store.canUndo(), false);
  assert.equal(store.canRedo(), false);
  assert.equal(store.undo(), false);
  assert.equal(store.redo(), false);

  store.enterEditMode();
  const e = store.currentEntry();
  // 同一轮同步执行的新建类别 + 加装应合并为一个撤回步骤
  const ci = store.addCategory(e);
  store.addModToCategory(e, ci, allItems[0].id);
  store.flushHistory();

  // 第二步：加点
  store.addSkillTier(e, 101);
  store.flushHistory();

  assert.equal(store.catsOf(e.build).length, 2);
  assert.equal(store.changesOf(e.build).length, 1);
  assert.equal(store.canUndo(), true);
  assert.equal(store.canRedo(), false);

  // 第一次撤回：仅退回加点
  assert.equal(store.undo(), true);
  assert.equal(store.catsOf(e.build).length, 2);
  assert.equal(store.changesOf(e.build).length, 0);
  assert.equal(store.canRedo(), true);

  // 第二次撤回：整步退回新建类别与加装
  assert.equal(store.undo(), true);
  assert.equal(store.catsOf(e.build).length, 1);
  assert.equal(store.modsOf(store.catsOf(e.build)[0]).length, 0);
  assert.equal(store.canUndo(), false);

  // 重做恢复第一步
  assert.equal(store.redo(), true);
  assert.equal(store.catsOf(e.build).length, 2);
  assert.equal(store.modsOf(store.catsOf(e.build)[1]).length, 1);

  // 完成编辑后保留记录（但预览模式下 undo/redo 不直接生效）
  store.exitEditMode();
  assert.equal(store.canUndo(), true);
  assert.equal(store.canRedo(), true);
  assert.equal(store.undo(), false);
  assert.equal(store.redo(), false);

  // 重新进入编辑模式可继续撤回
  store.enterEditMode();
  assert.equal(store.undo(), true);
  assert.equal(store.catsOf(store.currentEntry().build).length, 1);
});

test('取消编辑抛弃本次会话撤回重做记录，且收藏切换不影响撤回快照', () => {
  const allItems = shopJson.items.filter((it) => it && it.id && it.cost > 0);
  const { store } = makeUndoStoreFixture();

  // 1) 单次编辑会话内改两步后取消编辑 -> 恢复初态且记录清空
  store.enterEditMode();
  store.addModToCategory(store.currentEntry(), 0, allItems[0].id);
  store.flushHistory();
  store.addModToCategory(store.currentEntry(), 0, allItems[1].id);
  store.flushHistory();
  assert.equal(store.canUndo(), true);

  assert.equal(store.cancelEditMode(), true);
  assert.equal(store.modsOf(store.catsOf(store.currentEntry().build)[0]).length, 0);
  assert.equal(store.canUndo(), false);
  assert.equal(store.canRedo(), false);

  // 2) 两轮编辑会话：第一轮完成编辑，第二轮改两步后取消 -> 抛弃第二轮记录，仅保留第一轮
  store.enterEditMode();
  store.addModToCategory(store.currentEntry(), 0, allItems[0].id); // 改动 A
  store.flushHistory();
  store.exitEditMode();

  store.enterEditMode();
  store.addModToCategory(store.currentEntry(), 0, allItems[1].id); // 改动 B
  store.flushHistory();
  store.addModToCategory(store.currentEntry(), 0, allItems[2].id); // 改动 C
  store.flushHistory();
  assert.equal(store.cancelEditMode(), true);

  // 应回到 A，且没有 B/C 的撤回/重做分支
  assert.deepEqual(
    store.modsOf(store.catsOf(store.currentEntry().build)[0]).map((m) => m.ability_id),
    [allItems[0].id],
  );
  assert.equal(store.canRedo(), false);
  assert.equal(store.canUndo(), true);

  // 3) 切换收藏不应被配装撤回覆盖
  store.toggleFav(store.currentEntry());
  assert.equal(store.currentEntry().section, 'Favorites');

  store.enterEditMode();
  assert.equal(store.undo(), true);
  assert.equal(store.modsOf(store.catsOf(store.currentEntry().build)[0]).length, 0);
  assert.equal(store.currentEntry().section, 'Favorites');
});

console.log(`\n全部通过（${passed} 项）`);
