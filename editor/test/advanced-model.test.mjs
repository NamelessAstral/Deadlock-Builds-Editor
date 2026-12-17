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
  CACHE_HEADER,
  MAX_SOULS_AXIS,
  createEmptyPlan,
  decodePlanFromDesc,
  encodePlanToDesc,
  findCacheCategoryIndex,
  findItemOnBranchPath,
  formatSouls,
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
  writePlanToBuild,
} from '../public/js/advanced-model.js';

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
  assert.ok(cat.description.startsWith(CACHE_HEADER + '\n<<ABE1:'));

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

test('手动提前绑定的 sellManual 汰换在重排与 ABE1 编解码往返后继续保留', () => {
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

  // 经过 ABE1 描述编码与解码后仍然保留 sellManual=true
  const encoded = encodePlanToDesc(p);
  const decoded = decodePlanFromDesc(encoded);
  const decodedFar = decoded.branches[0].items.find((x) => x.id === farId);
  assert.equal(decodedFar.sellNodeId, velId);
  assert.equal(decodedFar.sellManual, true);
});

console.log(`\n全部通过（${passed} 项）`);
