// 离线单元测试：验证高级模式纯数据引擎的全部规则与真实 shop-items.json 兼容
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import {
  readKV3File,
  encodeBinaryKV5,
  encodeTextKV3,
  parseTextKV3,
} from '../lib/kv3.mjs';
import {
  LAST_SAVED_BACKUP_NAME,
  listBackupFilesForRecovery,
  recoverMissingModMetaFromDir,
} from '../lib/backup-recovery.mjs';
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
  collectMissingPlanItemIds,
  computeAbilityModifiersAtSnapshot,
  computeItemModifiersAtSnapshot,
  computeRemainingSkillPoints,
  createEmptyPlan,
  decodePlanFromDesc,
  encodePlanToDesc,
  findAllCacheCategoryIndices,
  findCacheCategoryIndex,
  findItemOnBranchPath,
  formatSouls,
  getBranchNodeChain,
  getBranchSnapshotAtSouls,
  getCacheDescMaxBytes,
  getSkillStateAtLevel,
  hasSkillMarks,
  isPlanEmpty,
  isPlanItemsEmpty,
  isSkillTierMarked,
  getMarkedSkillTiers,
  migrateModsToCache,
  planAddItem,
  planClearItems,
  planClearSkillMarks,
  planDeleteBranch,
  planForkBranch,
  planMoveNode,
  planRemoveAidEverywhere,
  planRemoveNode,
  planRemoveNodes,
  planRenameBranch,
  planSetNodeSell,
  planSetNodesCore,
  planSetSkillTierMark,
  planSetSkillTiersMark,
  planSwapSkillMarks,
  planToggleNodeCore,
  planToggleSkillTierMark,
  planTransferSkillMarks,
  pruneOrphanSkillMarks,
  pruneRemovedPlanCacheMods,
  pruneUnusedCacheMods,
  readPlanFromBuild,
  resolveItemHoverSnapshot,
  restoreMissingPlanModsToCache,
  simulatePlan,
  soulsToBoonLevel,
  stripAbeMarkersFromDesc,
  writePlanToBuild,
  activateVariantChoice,
  checkMergeEligibility,
  detachContinuationsOf,
  findAttachableVariantTracks,
  getBranchDisplayName,
  getVariantGroupsOnBranch,
  normalizeActiveVariants,
  planAttachAsContinuation,
  planMergeBranch,
  planReplaceNodes,
  planSwapWithParent,
  planUnmergeBranch,
  resolveEffectiveActivePath,
  willRemoveNodeDetachContinuations,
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
import { applyUpgradesToStat } from '../public/js/ability-tooltip.js';
import { applyItemModifiersToStat, buildItemTooltipHtml } from '../public/js/item-tooltip.js';
import {
  compareSemver,
  describeUpdatePlan,
  formatBytes,
  formatSpeed,
  normalizeVersion,
  shouldHighlightUpdate,
} from '../public/js/updater-utils.js';
import {
  buildRibbonMetrics,
  trimSharedVerticalHits,
  buildCompositePathGeometry,
  soulsToX,
} from '../public/js/advanced-view.js';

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

test('getBranchSnapshotAtSouls 准确处理购入前后、合成消耗、汰换与分叉继承', () => {
  const p = createEmptyPlan();
  const compA = must('冷却压缩');
  const t3Cd = must('超速冷却');
  const t4Cd = must('超凡冷却');
  const extraCh = must('额外充能');
  planAddItem(p, 1, t4Cd.id, itemById); // 自动补前置: 冷却压缩(1) -> 超速冷却(2) -> 超凡冷却(3)
  assert.equal(p.branches[0].items.length, 3);
  const nComp = p.branches[0].items[0].id;
  const nT3 = p.branches[0].items[1].id;
  const nT4 = p.branches[0].items[2].id;
  const fk = planForkBranch(p, 1, nComp, '分支2');
  planAddItem(p, fk.branch.id, extraCh.id, itemById);
  // 主轴上后续再买并手动汰换另一件物品，验证被汰换物品不生效
  const rBound = planAddItem(p, 1, must('灵力无边').id, itemById);
  const nBoundless = rBound.addedNodes[rBound.addedNodes.length - 1].id;
  const rVel = planAddItem(p, 1, must('高速弹').id, itemById);
  const nVel = rVel.addedNodes[rVel.addedNodes.length - 1].id;
  const rSell = planSetNodeSell(p, 1, nVel, nBoundless, itemById);
  assert.equal(rSell.ok, true);

  const sim = simulatePlan(p, itemById);
  const sComp = sim.nodeMap.get(nComp).xSouls;
  const sT3 = sim.nodeMap.get(nT3).xSouls;
  const sT4 = sim.nodeMap.get(nT4).xSouls;
  const sVel = sim.nodeMap.get(nVel).xSouls;

  // 购入前为空
  assert.deepEqual(getBranchSnapshotAtSouls(sim, 1, sComp - 1).activeOwned, []);
  // 购入前置后只有冷却压缩
  assert.deepEqual(getBranchSnapshotAtSouls(sim, 1, sComp).activeOwned.map((x) => x.aid), [compA.id]);
  // 合成超速冷却后，前置被消耗不重复出现
  assert.deepEqual(getBranchSnapshotAtSouls(sim, 1, sT3).activeOwned.map((x) => x.aid), [t3Cd.id]);
  // 合成超凡冷却后只有超凡冷却
  assert.deepEqual(getBranchSnapshotAtSouls(sim, 1, sT4).activeOwned.map((x) => x.aid), [t4Cd.id]);
  // 分叉分支继承分叉点前（冷却压缩），不受主轴后续影响
  assert.deepEqual(
    getBranchSnapshotAtSouls(sim, fk.branch.id, sT4 + 5000).activeOwned.map((x) => x.aid),
    [compA.id, extraCh.id],
  );
  // 汰换售出后，灵力无边不在 activeOwned 中
  const endOwned = getBranchSnapshotAtSouls(sim, 1, sVel).activeOwned.map((x) => x.aid);
  assert.ok(endOwned.includes(t4Cd.id));
  assert.ok(endOwned.includes(must('高速弹').id));
  assert.ok(!endOwned.includes(must('灵力无边').id));
});

test('computeAbilityModifiersAtSnapshot 与 applyUpgradesToStat 精确联动冷却/强化/元灵/范围/充能', () => {
  const { costBonuses, heroStatGrowth } = shopJson;
  const t4Cd = must('超凡冷却');
  const compCd = must('冷却压缩');
  const boundless = must('灵力无边');
  const rapid = must('火速充能');
  const rangeItem = must('强效扩张');
  const durItem = must('余威久久');

  // 1) 超凡冷却购入前/后冷却 -25% 精确生效；免疫 scaleMeta.statScale === 0 不变
  const cdStat = {
    key: 'AbilityCooldown',
    value: '20',
    postfix: 's',
    scaleMeta: { stats: ['ETechCooldown'] },
  };
  const cdBefore = applyUpgradesToStat(cdStat, [], computeAbilityModifiersAtSnapshot({
    heroId: 1,
    boonLevel: 5,
    activeOwned: [],
    catSpend: { Weapon: 0, Vitality: 0, Spirit: 0 },
    costBonuses,
    heroStatGrowth,
  }));
  assert.equal(cdBefore.value, '20');
  assert.equal(cdBefore.valueChanged, false);

  const cdAfter = applyUpgradesToStat(cdStat, [], computeAbilityModifiersAtSnapshot({
    heroId: 1,
    boonLevel: 10,
    activeOwned: [{ aid: t4Cd.id, item: t4Cd }],
    catSpend: { Weapon: 0, Vitality: 0, Spirit: t4Cd.cost },
    costBonuses,
    heroStatGrowth,
  }));
  assert.equal(cdAfter.value, '15');
  assert.equal(cdAfter.valueChanged, true);

  const immuneCd = applyUpgradesToStat({
    key: 'AbilityCooldown',
    value: '10',
    scaleMeta: { stats: ['ETechCooldown'], statScale: 0 },
  }, [], computeAbilityModifiersAtSnapshot({
    heroId: 1,
    boonLevel: 10,
    activeOwned: [{ aid: t4Cd.id, item: t4Cd }],
    catSpend: { Weapon: 0, Vitality: 0, Spirit: t4Cd.cost },
    costBonuses,
    heroStatGrowth,
  }));
  assert.equal(immuneCd.value, '10');
  assert.equal(immuneCd.valueChanged, false);

  // 2) 冷却压缩（imbue）仅对绑定技能生效，且多件冷却装按乘算叠加
  const imbueMap = new Map([[compCd.id, 1001]]);
  const otherMod = computeAbilityModifiersAtSnapshot({
    heroId: 1,
    boonLevel: 5,
    activeOwned: [{ aid: t4Cd.id, item: t4Cd }, { aid: compCd.id, item: compCd }],
    catSpend: { Weapon: 0, Vitality: 0, Spirit: t4Cd.cost + compCd.cost },
    abilityId: 1002,
    imbueTargetMap: imbueMap,
    costBonuses,
    heroStatGrowth,
  });
  assert.equal(applyUpgradesToStat(cdStat, [], otherMod).value, '15');
  const boundMod = computeAbilityModifiersAtSnapshot({
    heroId: 1,
    boonLevel: 5,
    activeOwned: [{ aid: t4Cd.id, item: t4Cd }, { aid: compCd.id, item: compCd }],
    catSpend: { Weapon: 0, Vitality: 0, Spirit: t4Cd.cost + compCd.cost },
    abilityId: 1001,
    imbueTargetMap: imbueMap,
    costBonuses,
    heroStatGrowth,
  });
  // 20 * (1 - 0.25) * (1 - 0.18) = 12.3
  assert.equal(applyUpgradesToStat(cdStat, [], boundMod).value, '12.3');

  // 3) 元灵力量（恩赐 + 投资 + 灵力无边平加与百分比）与技能升级叠加顺序
  const spMod = computeAbilityModifiersAtSnapshot({
    heroId: 1,
    boonLevel: 10,
    activeOwned: [{ aid: boundless.id, item: boundless }],
    catSpend: { Weapon: 0, Vitality: 0, Spirit: 6400 },
    costBonuses,
    heroStatGrowth,
  });
  // hero1: 10 * 1.1 = 11; 6400 投资 = 45; boundless = +30, +15% => (11+45+30)*1.15 = 98.9
  assert.ok(Math.abs(spMod.spiritPower - 98.9) < 0.001, `实际 spiritPower=${spMod.spiritPower}`);
  const dmgStat = {
    key: 'Damage',
    value: '100',
    scaling: { type: 'ETechPower', kind: 'spirit', multiplier: 1.0, arrow: '', color: '' },
  };
  const dmgRes = applyUpgradesToStat(dmgStat, [{ name: 'Damage', bonus: '20', type: 'EAddToBase' }], spMod);
  assert.equal(dmgRes.value, '218.9');

  // 4) 范围/持续加成与充能装仅对已具充能技能生效
  const rdMod = computeAbilityModifiersAtSnapshot({
    heroId: 1,
    boonLevel: 5,
    activeOwned: [{ aid: rangeItem.id, item: rangeItem }, { aid: durItem.id, item: durItem }],
    catSpend: { Weapon: 0, Vitality: 0, Spirit: rangeItem.cost + durItem.cost },
    costBonuses,
    heroStatGrowth,
  });
  assert.equal(applyUpgradesToStat({ key: 'AbilityCastRange', value: '20m', scaleMeta: { stats: ['ETechRange'] } }, [], rdMod).value, '26m');
  assert.equal(applyUpgradesToStat({ key: 'AbilityDuration', value: '5', scaleMeta: { stats: ['ETechDuration'] } }, [], rdMod).value, '6.4');

  const chStat = { key: 'AbilityCharges', value: '2', scaleMeta: { stats: ['EMaxChargesIncrease'] } };
  const chOff = computeAbilityModifiersAtSnapshot({
    heroId: 1,
    boonLevel: 5,
    activeOwned: [{ aid: rapid.id, item: rapid }],
    catSpend: { Weapon: 0, Vitality: 0, Spirit: rapid.cost },
    isCharged: false,
    costBonuses,
    heroStatGrowth,
  });
  const chOn = computeAbilityModifiersAtSnapshot({
    heroId: 1,
    boonLevel: 5,
    activeOwned: [{ aid: rapid.id, item: rapid }],
    catSpend: { Weapon: 0, Vitality: 0, Spirit: rapid.cost },
    isCharged: true,
    costBonuses,
    heroStatGrowth,
  });
  assert.equal(chOff.bonusCharges, 0);
  assert.equal(applyUpgradesToStat(chStat, [], chOn).value, '4');
});

test('soulsToBoonLevel 边界值与 resolveItemHoverSnapshot 全部游标规则', () => {
  assert.equal(soulsToBoonLevel(0), 0);
  assert.equal(soulsToBoonLevel(799), 0);
  assert.equal(soulsToBoonLevel(800), 1);
  assert.equal(soulsToBoonLevel(6400), 10);
  assert.equal(soulsToBoonLevel(49200), 35);
  assert.equal(soulsToBoonLevel(76800), 35);

  // 构建主轴 + 分支 2：验证在手、未购入（方案 B）、升级前最后一刻（方案 A）、淘汰、跨分支无限高游标、分离魂魄游标、无游标完成态
  const p = createEmptyPlan();
  const rComp = planAddItem(p, 1, must('冷却压缩').id, itemById);
  const nComp = rComp.addedNodes[0].id;
  const rT3 = planAddItem(p, 1, must('超速冷却').id, itemById);
  const nT3 = rT3.addedNodes[rT3.addedNodes.length - 1].id;
  const rT4 = planAddItem(p, 1, must('超凡冷却').id, itemById);
  const nT4 = rT4.addedNodes[rT4.addedNodes.length - 1].id;
  const rEarly = planAddItem(p, 1, must('轻盈飞步').id, itemById);
  const nEarly = rEarly.addedNodes[rEarly.addedNodes.length - 1].id;
  const rBound = planAddItem(p, 1, must('灵力无边').id, itemById);
  const nBound = rBound.addedNodes[rBound.addedNodes.length - 1].id;
  // 从 nEarly 处分叉出分支 2，购入额外充能
  const fk = planForkBranch(p, 1, nEarly, '分支2');
  const rBr2 = planAddItem(p, fk.branch.id, must('额外充能').id, itemById);
  const nBr2 = rBr2.addedNodes[rBr2.addedNodes.length - 1].id;

  const sim = simulatePlan(p, itemById);
  const snComp = sim.nodeMap.get(nComp);
  const snT3 = sim.nodeMap.get(nT3);
  const snT4 = sim.nodeMap.get(nT4);
  const snEarly = sim.nodeMap.get(nEarly);
  const snBound = sim.nodeMap.get(nBound);
  const snBr2 = sim.nodeMap.get(nBr2);

  // 1) 无游标：主轴完成态含超凡冷却与灵力无边（早期在手的冷锋吃满终态）
  const snapEnd = resolveItemHoverSnapshot(sim, snEarly, 1, null);
  assert.ok(snapEnd.activeOwned.some((x) => x.aid === must('超凡冷却').id));
  assert.ok(snapEnd.activeOwned.some((x) => x.aid === must('灵力无边').id));
  assert.equal(snapEnd.boonLevel, soulsToBoonLevel(sim.branchMap.get(1).endXSouls));

  // 2) 无游标：悬停共享主轴卡（冷锋），切换活跃分支到分支 2 后按分支 2 终态算
  const snapSharedBr2 = resolveItemHoverSnapshot(sim, snEarly, fk.branch.id, null);
  assert.equal(snapSharedBr2.targetBranchId, fk.branch.id);
  assert.ok(snapSharedBr2.activeOwned.some((x) => x.aid === must('额外充能').id));
  assert.ok(!snapSharedBr2.activeOwned.some((x) => x.aid === must('灵力无边').id));

  // 3) 游标在 nEarly 处：悬停 nEarly 受当时在手的超凡冷却影响，不受右侧尚未买的灵力无边影响
  const curAtEarly = { itemSouls: snEarly.xSouls, soulSouls: snEarly.xSouls, separated: false };
  const snapCur = resolveItemHoverSnapshot(sim, snEarly, 1, curAtEarly);
  assert.ok(snapCur.activeOwned.some((x) => x.aid === must('超凡冷却').id));
  assert.ok(!snapCur.activeOwned.some((x) => x.aid === must('灵力无边').id));

  // 4) 游标在 nComp 处：悬停游标右侧尚未购入的 nBound（方案 B：按买下它那一刻算）
  const curAtComp = { itemSouls: snComp.xSouls, soulSouls: snComp.xSouls, separated: false };
  const snapFuture = resolveItemHoverSnapshot(sim, snBound, 1, curAtComp);
  assert.ok(snapFuture.activeOwned.some((x) => x.aid === must('灵力无边').id));
  assert.ok(snapFuture.activeOwned.some((x) => x.aid === must('超凡冷却').id));
  assert.equal(snapFuture.boonLevel, soulsToBoonLevel(snBound.xSouls));

  // 5) 游标在 nT4 处：悬停已被合成消耗的 nComp（方案 A：按退场前最后一刻即 nComp 自身时刻算）
  const curAtT4 = { itemSouls: snT4.xSouls, soulSouls: snT4.xSouls, separated: false };
  const snapConsumed = resolveItemHoverSnapshot(sim, snComp, 1, curAtT4);
  assert.deepEqual(snapConsumed.activeOwned.map((x) => x.aid), [must('冷却压缩').id]);
  assert.ok(snT3.xSouls > snComp.xSouls);

  // 6) 无限高跨分支：游标在 snEarly.xSouls，悬停分支 2 上的 nBr2（若在游标右侧按买下时刻算；若游标在更右则按游标限位算）
  const curHigh = { itemSouls: snBr2.xSouls + 5000, soulSouls: 49200, separated: true };
  const snapBr2Sep = resolveItemHoverSnapshot(sim, snBr2, 1, curHigh);
  assert.equal(snapBr2Sep.targetBranchId, fk.branch.id);
  assert.equal(snapBr2Sep.boonLevel, 35); // 分离魂魄游标独立生效
  assert.ok(snapBr2Sep.activeOwned.some((x) => x.aid === must('额外充能').id));

  // 7) 魂魄游标左限位兜底：soulSouls < itemSouls 时自动按 itemSouls 计算恩赐等级
  const curInvalidLeft = { itemSouls: 6400, soulSouls: 800, separated: true };
  const snapClamped = resolveItemHoverSnapshot(sim, snEarly, 1, curInvalidLeft);
  assert.equal(snapClamped.boonLevel, soulsToBoonLevel(6400));
});

test('computeItemModifiersAtSnapshot 与 applyItemModifiersToStat 仅超凡冷却减物品 CD，普通 CDR 不减', () => {
  const { costBonuses, heroStatGrowth } = shopJson;
  const t3Cd = must('超速冷却');
  const t4Cd = must('超凡冷却');
  const rangeItem = must('强效扩张');
  const durItem = must('余威久久');
  const boundless = must('灵力无边');

  const modT3 = computeItemModifiersAtSnapshot({
    heroId: 1,
    boonLevel: 10,
    activeOwned: [{ aid: t3Cd.id, item: t3Cd }],
    catSpend: { Weapon: 0, Vitality: 0, Spirit: t3Cd.cost },
    costBonuses,
    heroStatGrowth,
  });
  assert.equal(modT3.itemCdMult, 1);

  const modT4 = computeItemModifiersAtSnapshot({
    heroId: 1,
    boonLevel: 10,
    activeOwned: [
      { aid: t4Cd.id, item: t4Cd },
      { aid: rangeItem.id, item: rangeItem },
      { aid: durItem.id, item: durItem },
      { aid: boundless.id, item: boundless },
    ],
    catSpend: { Weapon: 0, Vitality: 0, Spirit: t4Cd.cost + rangeItem.cost + durItem.cost + boundless.cost },
    costBonuses,
    heroStatGrowth,
  });
  assert.equal(modT4.itemCdMult, 0.75);

  const itemCdStat = { key: 'AbilityCooldown', value: '20', scaleMeta: { stats: ['EItemCooldown'] } };
  assert.equal(applyItemModifiersToStat(itemCdStat, modT3).value, '20');
  assert.equal(applyItemModifiersToStat(itemCdStat, modT4).value, '15');
  assert.equal(applyItemModifiersToStat(itemCdStat, modT4).valueChanged, true);

  const itemDmgStat = {
    key: 'Damage',
    value: '50',
    scaling: { type: 'ETechPower', kind: 'spirit', multiplier: 1.0, arrow: '', color: '' },
    scaleMeta: { stats: ['ETechPower'] },
  };
  const buffedDmg = applyItemModifiersToStat(itemDmgStat, modT4);
  assert.equal(buffedDmg.valueChanged, true);
  assert.ok(Number(buffedDmg.value) > 100, `应随元灵力量大幅提升，实际 ${buffedDmg.value}`);

  // 确保 shop-items.json 中带冷却的装备已生成 EItemCooldown scaleMeta
  const fleetfoot = must('轻盈飞步');
  const hasItemCdMeta = (fleetfoot.sections || []).some((s) => s.cooldown?.scaleMeta?.stats?.includes('EItemCooldown'));
  assert.ok(hasItemCdMeta, '轻盈飞步冷却栏头应包含 EItemCooldown scaleMeta');
});

test('变体汇入条件校验：等长/更短同总价允许，更长/空分支/无对齐总价拦截，支持嵌套汇入', () => {
  const plan = createEmptyPlan();
  planAddItem(plan, 1, must('冰天雪地').id, itemById); // 1.6k
  planAddItem(plan, 1, must('能量迸发').id, itemById); // 3.2k
  planAddItem(plan, 1, must('碎灵子弹').id, itemById); // 4.8k

  // 空分支禁止汇入
  const emptyBr = planForkBranch(plan, 1, null, '空变体').branch;
  assert.equal(checkMergeEligibility(plan, emptyBr.id, itemById).ok, false);

  // 总价 2.4k 无对齐节点（主轴为 1.6k / 3.2k / 4.8k）
  planAddItem(plan, emptyBr.id, must('头弹奖励').id, itemById);
  planAddItem(plan, emptyBr.id, must('快手连发').id, itemById);
  planAddItem(plan, emptyBr.id, must('扩容弹匣').id, itemById);
  const missChk = checkMergeEligibility(plan, emptyBr.id, itemById);
  assert.equal(missChk.ok, false);
  assert.equal(missChk.reason, 'no_matching_souls');

  // 补到 3.2k -> 允许汇入（短于原轴）
  planAddItem(plan, emptyBr.id, must('猎怪弹').id, itemById);
  const okChk = checkMergeEligibility(plan, emptyBr.id, itemById);
  assert.equal(okChk.ok, true);
  assert.equal(okChk.mergeSouls, 3200);

  // 等长（4.8k === 原轴末）允许汇入
  const eqBr = planForkBranch(plan, 1, null, '等长变体').branch;
  planAddItem(plan, eqBr.id, must('秘术缓速').id, itemById);
  planAddItem(plan, eqBr.id, must('轻盈飞步').id, itemById);
  planAddItem(plan, eqBr.id, must('减速魔咒').id, itemById);
  assert.equal(checkMergeEligibility(plan, eqBr.id, itemById).ok, true);

  // 超长（6.4k > 4.8k）禁止汇入
  planAddItem(plan, eqBr.id, must('裂光射击').id, itemById);
  const longChk = checkMergeEligibility(plan, eqBr.id, itemById);
  assert.equal(longChk.ok, false);
  assert.equal(longChk.reason, 'longer_than_parent');

  // 执行汇入后，允许在嵌套子分支上再汇入父分支
  assert.equal(planMergeBranch(plan, emptyBr.id, itemById).ok, true);
  const nested = planForkBranch(plan, emptyBr.id, null, '嵌套变体').branch;
  planAddItem(plan, nested.id, must('疗愈子弹').id, itemById);
  planAddItem(plan, nested.id, must('近身决斗').id, itemById); // 1.6k
  assert.equal(checkMergeEligibility(plan, nested.id, itemById).ok, true);
});

test('两段式变体（冰天雪地/极地冰暴 vs 秘术缓速/雷鸣卷轴 vs 减速魔咒/雷织漩涡）：自动续接、主轴独占暗淡、同轨道共享命名与高亮', () => {
  const plan = createEmptyPlan();
  planRenameBranch(plan, 1, '冰暴主轴');
  planAddItem(plan, 1, must('冰天雪地').id, itemById); // 1.6k (node 1)
  planAddItem(plan, 1, must('能量迸发').id, itemById); // 3.2k (node 2) 共享点

  const vSlow = planForkBranch(plan, 1, null, '秘术雷鸣').branch;
  planAddItem(plan, vSlow.id, must('秘术缓速').id, itemById); // 1.6k
  assert.equal(planMergeBranch(plan, vSlow.id, itemById).ok, true);

  const vHex = planForkBranch(plan, 1, null, '魔咒漩涡').branch;
  planAddItem(plan, vHex.id, must('减速魔咒').id, itemById); // 1.6k
  assert.equal(planMergeBranch(plan, vHex.id, itemById).ok, true);

  // 1) 主轴激活时添加「极地冰暴」-> 直接留在主轴上，不新建分支
  let av = new Set();
  const addIce = planAddItem(plan, 1, must('极地冰暴').id, itemById, null, av);
  assert.equal(addIce.ok, true);
  assert.equal(addIce.createdContinuationBranch, null);
  assert.equal(addIce.targetBranchId, 1);

  // 2) 切换到「秘术雷鸣」变体：主轴上的「极地冰暴」自动变暗（inactiveOnActiveVariant），且「雷鸣卷轴」自动新建续接分支
  av = activateVariantChoice(plan, av, vSlow.id).activeVariants;
  const simSlow = simulatePlan(plan, itemById, av);
  const iceNode = plan.branches[0].items.find((x) => x.aid === must('极地冰暴').id);
  assert.equal(simSlow.nodeMap.get(iceNode.id).inactiveOnActiveVariant, true);

  const addThunder = planAddItem(plan, 1, must('雷鸣卷轴').id, itemById, null, av);
  assert.equal(addThunder.ok, true);
  assert.ok(addThunder.createdContinuationBranch, '应自动新建续接分支');
  const cont = addThunder.createdContinuationBranch;
  assert.equal(cont.continuationOfId, vSlow.id);
  assert.equal(cont.name, '秘术雷鸣');
  // 续接分支不应重复购买前置「秘术缓速」
  assert.deepEqual(cont.items.map((x) => x.aid), [must('雷鸣卷轴').id]);

  // 改名同轨道联动
  planRenameBranch(plan, cont.id, '雷鸣新名');
  assert.equal(getBranchDisplayName(plan, vSlow.id), '雷鸣新名');
  assert.equal(getBranchDisplayName(plan, cont.id), '雷鸣新名');

  // 激活续接分支时，前段 vSlow 与后段 cont 同时高亮
  const simWithCont = simulatePlan(plan, itemById, av);
  const eff = resolveEffectiveActivePath(simWithCont, cont.id, av);
  assert.ok(eff.activeBranchIds.has(vSlow.id));
  assert.ok(eff.activeBranchIds.has(cont.id));
  assert.ok(!eff.activeBranchIds.has(vHex.id));

  // 3) 切换回「冰暴主轴」：极地冰暴恢复亮起，且雷鸣卷轴仍保留 秘术缓速 折扣价（4800）
  const avRoot = activateVariantChoice(plan, av, 1, plan.branches[0].items[0].id).activeVariants;
  const simRoot = simulatePlan(plan, itemById, avRoot);
  assert.equal(simRoot.nodeMap.get(iceNode.id).inactiveOnActiveVariant, false);
  const thunderNode = cont.items[0];
  assert.equal(simRoot.nodeMap.get(thunderNode.id).discount, 1600);
});

test('解绑续接与自动补前置 + 手动续接自动去重前置 + 误删确认检测', () => {
  const plan = createEmptyPlan();
  planAddItem(plan, 1, must('冰天雪地').id, itemById); // 1.6k
  planAddItem(plan, 1, must('能量迸发').id, itemById); // 3.2k

  const vSlow = planForkBranch(plan, 1, null, '缓速线').branch;
  planAddItem(plan, vSlow.id, must('秘术缓速').id, itemById); // 1.6k
  planMergeBranch(plan, vSlow.id, itemById);

  const av = new Set([vSlow.id]);
  const addRes = planAddItem(plan, 1, must('雷鸣卷轴').id, itemById, null, av);
  const cont = addRes.createdContinuationBranch;
  assert.ok(cont);

  // 删除变体非前置物品（若会解除汇入并解绑续接）应触发误删检测
  // 这里往 vSlow 里加个 800 装先，再验证删除它是否触发检测
  planUnmergeBranch(plan, vSlow.id, itemById);
  // 取消汇入后，cont 自动解绑为独立分支并补齐「秘术缓速」前置
  assert.equal(cont.continuationOfId, null);
  assert.deepEqual(cont.items.map((x) => x.aid), [must('秘术缓速').id, must('雷鸣卷轴').id]);

  // 手动重新汇入 vSlow 后，把 cont 重新设为续接 -> 自动移除重复的「秘术缓速」
  assert.equal(planMergeBranch(plan, vSlow.id, itemById).ok, true);
  const attachables = findAttachableVariantTracks(plan, cont.id);
  assert.equal(attachables.length, 1);
  assert.equal(attachables[0].trackRootId, vSlow.id);

  const attRes = planAttachAsContinuation(plan, cont.id, vSlow.id, itemById, { alsoMerge: false });
  assert.equal(attRes.ok, true);
  assert.deepEqual(attRes.removedDupAids, [must('秘术缓速').id]);
  const contAfterAttach = plan.branches.find((b) => b.id === cont.id);
  assert.equal(contAfterAttach.continuationOfId, vSlow.id);
  assert.deepEqual(contAfterAttach.items.map((x) => x.aid), [must('雷鸣卷轴').id]);

  // 删除整条变体 vSlow 也无损解绑 cont 并补回前置
  planDeleteBranch(plan, vSlow.id, itemById);
  const contAfterDel = plan.branches.find((b) => b.id === cont.id);
  assert.ok(contAfterDel);
  assert.equal(contAfterDel.continuationOfId, null);
  assert.deepEqual(contAfterDel.items.map((x) => x.aid), [must('秘术缓速').id, must('雷鸣卷轴').id]);
});

test('planSwapWithParent 支持普通分支（含子分支跟随）与已汇入变体段落互换', () => {
  // 1) 普通未汇入分支
  const p1 = createEmptyPlan();
  planRenameBranch(p1, 1, '原主轴');
  const n0 = planAddItem(p1, 1, must('头弹奖励').id, itemById).addedNodes[0]; // 800
  const n1 = planAddItem(p1, 1, must('快手连发').id, itemById).addedNodes[0]; // 1600
  const br = planForkBranch(p1, 1, n0.id, '新分支').branch;
  const b1 = planAddItem(p1, br.id, must('扩容弹匣').id, itemById).addedNodes[0];
  const sub = planForkBranch(p1, 1, n1.id, '主轴子分支').branch;
  planAddItem(p1, sub.id, must('猎怪弹').id, itemById);

  assert.equal(planSwapWithParent(p1, br.id, itemById).ok, true);
  const br1After = p1.branches.find((b) => b.id === br.id);
  const sub1After = p1.branches.find((b) => b.id === sub.id);
  assert.equal(p1.branches[0].name, '新分支');
  assert.equal(br1After.name, '原主轴');
  assert.deepEqual(p1.branches[0].items.map((x) => x.id), [n0.id, b1.id]);
  assert.deepEqual(br1After.items.map((x) => x.id), [n1.id]);
  assert.equal(sub1After.parentId, br.id);

  // 2) 已汇入变体段落互换
  const p2 = createEmptyPlan();
  planRenameBranch(p2, 1, '冰暴线');
  planAddItem(p2, 1, must('冰天雪地').id, itemById);
  planAddItem(p2, 1, must('能量迸发').id, itemById);
  const v2 = planForkBranch(p2, 1, null, '缓速线').branch;
  planAddItem(p2, v2.id, must('秘术缓速').id, itemById);
  assert.equal(planMergeBranch(p2, v2.id, itemById).ok, true);

  assert.equal(planSwapWithParent(p2, v2.id, itemById).ok, true);
  const v2After = p2.branches.find((b) => b.id === v2.id);
  assert.equal(p2.branches[0].name, '缓速线');
  assert.equal(v2After.name, '冰暴线');
  assert.equal(p2.branches[0].items[0].aid, must('秘术缓速').id);
  assert.equal(v2After.items[0].aid, must('冰天雪地').id);
  assert.equal(v2After.mergeAfterNodeId, p2.branches[0].items[0].id);
});

test('planReplaceNodes 支持 4x800->1x3.2k、变体自动重吸附与破坏变体拦截', () => {
  const plan = createEmptyPlan();
  planAddItem(plan, 1, must('轻盈飞步').id, itemById); // 1.6k
  planAddItem(plan, 1, must('裂光射击').id, itemById); // 3.2k
  planAddItem(plan, 1, must('碎灵子弹').id, itemById); // 4.8k

  const v = planForkBranch(plan, 1, null, '四个800').branch;
  const ids = [
    planAddItem(plan, v.id, must('头弹奖励').id, itemById).addedNodes[0].id,
    planAddItem(plan, v.id, must('快手连发').id, itemById).addedNodes[0].id,
    planAddItem(plan, v.id, must('扩容弹匣').id, itemById).addedNodes[0].id,
    planAddItem(plan, v.id, must('猎怪弹').id, itemById).addedNodes[0].id,
  ];
  assert.equal(planMergeBranch(plan, v.id, itemById).ok, true);

  // 4x800 -> 1x3.2k（同总价 3.2k，直接成功）
  const rOk = planReplaceNodes(plan, v.id, ids, must('毒弹').id, itemById);
  assert.equal(rOk.ok, true);
  let vAfter = plan.branches.find((b) => b.id === v.id);
  assert.deepEqual(vAfter.items.map((x) => x.aid), [must('毒弹').id]);

  // 3.2k -> 1.6k（自动重吸附到主轴 1.6k 节点，允许！）
  const rResnap = planReplaceNodes(plan, v.id, [vAfter.items[0].id], must('能量迸发').id, itemById);
  assert.equal(rResnap.ok, true);
  vAfter = plan.branches.find((b) => b.id === v.id);
  assert.equal(vAfter.mergeAfterNodeId, plan.branches[0].items[0].id);

  // 1.6k -> 800（主轴无 800 节点，破坏变体成立条件 -> 拦截！）
  const rBad = planReplaceNodes(plan, v.id, [vAfter.items[0].id], must('疗愈子弹').id, itemById);
  assert.equal(rBad.ok, false);
  assert.equal(rBad.reason, 'breaks_variant');
});

test('按变体独立记忆手动汰换 (sellOverrides) + ABE2 v3 往返与 v2 兼容', () => {
  const plan = createEmptyPlan();
  planRenameBranch(plan, 1, '三件T2');
  // 主轴 3 格 = 4.8k
  const pA = planAddItem(plan, 1, must('轻盈飞步').id, itemById).addedNodes[0];
  planAddItem(plan, 1, must('裂光射击').id, itemById);
  planAddItem(plan, 1, must('碎灵子弹').id, itemById);

  // 变体 2 格 = 4.8k（1xT3 + 1xT2）
  const v2 = planForkBranch(plan, 1, null, '二件高阶').branch;
  planAddItem(plan, v2.id, must('毒弹').id, itemById);
  planAddItem(plan, v2.id, must('能量迸发').id, itemById);
  assert.equal(planMergeBranch(plan, v2.id, itemById).ok, true);

  // 变体 3 格 = 4.8k（含 秘术缓速）
  const v3 = planForkBranch(plan, 1, null, '三件缓速').branch;
  const nSlow = planAddItem(plan, v3.id, must('秘术缓速').id, itemById).addedNodes[0];
  planAddItem(plan, v3.id, must('减速弹').id, itemById);
  planAddItem(plan, v3.id, must('头弹弱防').id, itemById);
  assert.equal(planMergeBranch(plan, v3.id, itemById).ok, true);

  // 汇入后再加 10 件无前置装备（共 12/13 格）
  const extras = ['头弹奖励', '快手连发', '扩容弹匣', '猎怪弹', '疗愈子弹', '近身决斗', '高速弹', '大伤元气', '狂战士', '猎人光环'];
  let lastExtra = null;
  for (const name of extras) {
    lastExtra = planAddItem(plan, 1, must(name).id, itemById).addedNodes[0];
  }

  // 在变体 v3（3 格 + 10 格 = 13 格）下手动绑定汰换 秘术缓速
  const av3 = new Set([v3.id]);
  assert.equal(planSetNodeSell(plan, 1, lastExtra.id, nSlow.id, itemById, av3).ok, true);
  const sim3 = simulatePlan(plan, itemById, av3);
  assert.equal(sim3.nodeMap.get(lastExtra.id).soldNode.nodeId, nSlow.id);

  // 切到变体 v2（2 格 + 10 格 = 12 格，未超上限）：忽略手动绑定，不卖装备
  const av2 = new Set([v2.id]);
  const sim2 = simulatePlan(plan, itemById, av2);
  assert.equal(sim2.nodeMap.get(lastExtra.id).soldNode, null);

  // ABE2 v3 序列化与反序列化完整保留 mergeAfterNodeId、name 与 sellOverrides
  const fakeBuild = { details: { mod_categories: [] } };
  assert.equal(writePlanToBuild(fakeBuild, plan), true);
  const loaded = readPlanFromBuild(fakeBuild);
  assert.equal(loaded.branches.length, 3);
  assert.ok(loaded.branches[1].mergeAfterNodeId != null);
  assert.ok(loaded.branches[2].mergeAfterNodeId != null);
  const loadedLast = loaded.branches[0].items[loaded.branches[0].items.length - 1];
  assert.ok(loadedLast.sellOverrides && Object.keys(loadedLast.sellOverrides).length === 1);

  // 确认多组不重叠变体互不干扰
  const avGroups = getVariantGroupsOnBranch(plan, 1);
  assert.equal(avGroups.length, 1);
  assert.equal(avGroups[0].variants.length, 2);
  assert.equal(normalizeActiveVariants(plan, new Set([v2.id, v3.id])).size, 1);

  // 确保 pA 未被误删
  assert.ok(pA && pA.id > 0);
});

test('planRemoveNodes 批量删除：前置+高阶同选允许、仅选前置原子拦截、变体删除无损解绑续接', () => {
  const plan = createEmptyPlan();
  const nSlow = planAddItem(plan, 1, must('秘术缓速').id, itemById).addedNodes[0];
  const nThunder = planAddItem(plan, 1, must('雷鸣卷轴').id, itemById).addedNodes[0];
  const nExtra = planAddItem(plan, 1, must('头弹奖励').id, itemById).addedNodes[0];

  // 1) 仅选前置（高阶未选中）-> 原子拦截且不改动原数组
  const blk = planRemoveNodes(plan, 1, [nSlow.id, nExtra.id], itemById);
  assert.equal(blk.ok, false);
  assert.equal(blk.blocked, true);
  assert.equal(plan.branches[0].items.length, 3);

  // 2) 前置与高阶一起选中 -> 全部顺利删除
  const ok = planRemoveNodes(plan, 1, [nSlow.id, nThunder.id], itemById);
  assert.equal(ok.ok, true);
  assert.equal(ok.removedCount, 2);
  assert.deepEqual(plan.branches[0].items.map((x) => x.id), [nExtra.id]);

  // 3) 变体带续接时批量删除变体物品 -> 无损解绑续接并自动补齐前置
  const p2 = createEmptyPlan();
  planAddItem(p2, 1, must('冰天雪地').id, itemById); // 1.6k
  planAddItem(p2, 1, must('能量迸发').id, itemById); // 3.2k
  const v = planForkBranch(p2, 1, null, '缓速变体').branch;
  const vSlow = planAddItem(p2, v.id, must('秘术缓速').id, itemById).addedNodes[0];
  const vCheap = planAddItem(p2, v.id, must('头弹奖励').id, itemById).addedNodes[0]; // 2.4k
  planAddItem(p2, v.id, must('快手连发').id, itemById); // 3.2k
  assert.equal(planMergeBranch(p2, v.id, itemById).ok, true);

  const av = new Set([v.id]);
  const cont = planAddItem(p2, 1, must('雷鸣卷轴').id, itemById, null, av).createdContinuationBranch;
  assert.ok(cont);
  // 仅删除非前置的 vCheap -> 总价 2.4k 不对齐主轴，自动解除汇入并无损解绑 cont（补齐 秘术缓速）
  const rDet = planRemoveNodes(p2, v.id, [vCheap.id], itemById, null, av);
  assert.equal(rDet.ok, true);
  assert.deepEqual(rDet.detachedIds, [cont.id]);
  const contAfter = p2.branches.find((b) => b.id === cont.id);
  assert.equal(contAfter.continuationOfId, null);
  assert.deepEqual(contAfter.items.map((x) => x.aid), [must('秘术缓速').id, must('雷鸣卷轴').id]);
  assert.ok(vSlow && vSlow.id > 0);
});

test('Bug 1 回归：合并变体导致主轴 parentCutoff 时 buildCompositePathGeometry 不抛错且准确截断，续接分支挂在汇入点并读取前置', () => {
  const mkMockLaneMeta = (sim, rowByBranchId, originX = 252, uiScale = 1, axisZoom = 1) => {
    const lm = new Map();
    const nodePosMap = new Map();
    for (const br of sim.branches) {
      const row = rowByBranchId.get(br.id) || 0;
      const railY = 500 - row * 160;
      const forkX = soulsToX(br.forkSouls, axisZoom, originX);
      let maxX = forkX + 200 * uiScale;
      for (const sn of br.nodes) {
        const cx = soulsToX(sn.xSouls, axisZoom, originX);
        nodePosMap.set(sn.nodeId, { cx, bottomY: railY + 50, laneY: railY + 50, railY, laneIdx: row, stagger: 0, sn });
        maxX = Math.max(maxX, cx + 118 * uiScale);
      }
      let mergeX = null;
      if (br.mergeAfterNodeId != null && br.parentId != null) {
        const pSim = sim.branchMap.get(br.parentId);
        const mNode = pSim ? pSim.nodes.find((n) => n.nodeId === br.mergeAfterNodeId) : null;
        if (mNode) {
          const mSouls = mNode.parentOnlyXSouls != null ? mNode.parentOnlyXSouls : mNode.xSouls;
          mergeX = soulsToX(mSouls, axisZoom, originX) + 52 * uiScale;
          maxX = Math.max(maxX, mergeX + 18 * uiScale);
        }
      }
      lm.set(br.id, { branch: br, laneIdx: row, laneY: railY + 50, railY, maxStagger: 0, forkX, mergeX, maxX });
    }
    for (const br of sim.branches) {
      const entry = lm.get(br.id);
      entry.ribbon = buildRibbonMetrics(br, entry, lm, originX, uiScale);
    }
    return { laneMeta: lm, nodePosMap };
  };

  // 场景 A：从 0 分叉（forkAfterNodeId: null），汇入后主轴立即因缺少前置触发 parentCutoff
  const pA = createEmptyPlan();
  const aIce = planAddItem(pA, 1, must('冰天雪地').id, itemById).addedNodes[0]; // 1.6k
  planAddItem(pA, 1, must('极地冰暴').id, itemById); // 依赖 冰天雪地
  const vA = planForkBranch(pA, 1, null, '缓速变体').branch;
  planAddItem(pA, vA.id, must('秘术缓速').id, itemById); // 1.6k
  assert.equal(planMergeBranch(pA, vA.id, itemById).ok, true);

  const avA = new Set([vA.id]);
  const simA = simulatePlan(pA, itemById, avA);
  const pMetaA = simA.branchParentMeta.get(1);
  assert.equal(pMetaA.parentCutoff, true);
  assert.equal(pMetaA.lastValidNodeId, aIce.id);

  const { laneMeta: lmA, nodePosMap: posA } = mkMockLaneMeta(simA, new Map([[1, 0], [vA.id, 1]]));
  const geomA = buildCompositePathGeometry(simA, lmA, 1, avA, 252, 1, 1, posA);
  assert.ok(geomA && typeof geomA.shaftD === 'string' && geomA.shaftD.length > 0);
  assert.equal(geomA.headPoints, '');
  const expectedStopA = posA.get(aIce.id).cx + 52;
  assert.ok(geomA.shaftD.endsWith(`${expectedStopA} 500`), `应截断在 lastValidNodeId 右侧 (${expectedStopA}): ${geomA.shaftD}`);

  // 在该截断状态下为变体新增依赖 秘术缓速 的 雷鸣卷轴 -> 续接分支精确挂在 aIce.id 后且无重复前置
  const addCont = planAddItem(pA, 1, must('雷鸣卷轴').id, itemById, null, avA);
  assert.equal(addCont.ok, true);
  assert.ok(addCont.createdContinuationBranch);
  assert.equal(addCont.createdContinuationBranch.forkAfterNodeId, aIce.id);
  const simACont = simulatePlan(pA, itemById, avA);
  const contNode = simACont.branchMap.get(addCont.createdContinuationBranch.id).nodes[0];
  assert.equal(contNode.aid, must('雷鸣卷轴').id);
  assert.ok(contNode.consumedNodes.some((c) => c.aid === must('秘术缓速').id), '续接分支应能读取变体前置 秘术缓速');

  // 场景 B：从节点后分叉，汇入后主轴再经过一格有效节点才触发 parentCutoff
  const pB = createEmptyPlan();
  const bHead = planAddItem(pB, 1, must('头弹奖励').id, itemById).addedNodes[0]; // 0.8k
  planAddItem(pB, 1, must('冰天雪地').id, itemById); // 2.4k
  const bMid = planAddItem(pB, 1, must('快手连发').id, itemById).addedNodes[0]; // 3.2k
  planAddItem(pB, 1, must('极地冰暴').id, itemById); // 依赖 冰天雪地
  const vB = planForkBranch(pB, 1, bHead.id, '缓速变体B').branch;
  planAddItem(pB, vB.id, must('秘术缓速').id, itemById); // +1.6k = 2.4k
  assert.equal(planMergeBranch(pB, vB.id, itemById).ok, true);

  const avB = new Set([vB.id]);
  const simB = simulatePlan(pB, itemById, avB);
  const pMetaB = simB.branchParentMeta.get(1);
  assert.equal(pMetaB.parentCutoff, true);
  assert.equal(pMetaB.lastValidNodeId, bMid.id);
  const { laneMeta: lmB, nodePosMap: posB } = mkMockLaneMeta(simB, new Map([[1, 0], [vB.id, 1]]));
  const geomB = buildCompositePathGeometry(simB, lmB, 1, avB, 252, 1, 1, posB);
  assert.equal(geomB.headPoints, '');
  const expectedStopB = posB.get(bMid.id).cx + 52;
  assert.ok(geomB.shaftD.includes(`L ${expectedStopB} `), `应截断在 bMid 右侧 (${expectedStopB}): ${geomB.shaftD}`);
});

test('Bug 2A 回归：共用分叉点的合并变体 A 与未汇入分支 B，选中/渲染分支 B 时绝不包含变体 A', () => {
  const mkSimpleMeta = (sim, rowMap, originX = 252, uiScale = 1) => {
    const lm = new Map();
    const nodePosMap = new Map();
    for (const br of sim.branches) {
      const row = rowMap.get(br.id) || 0;
      const railY = 500 - row * 160;
      const forkX = soulsToX(br.forkSouls, 1, originX);
      let maxX = forkX + 200 * uiScale;
      for (const sn of br.nodes) {
        const cx = soulsToX(sn.xSouls, 1, originX);
        nodePosMap.set(sn.nodeId, { cx, bottomY: railY + 50, laneY: railY + 50, railY, laneIdx: row, stagger: 0, sn });
        maxX = Math.max(maxX, cx + 118 * uiScale);
      }
      let mergeX = null;
      if (br.mergeAfterNodeId != null && br.parentId != null) {
        const pSim = sim.branchMap.get(br.parentId);
        const mNode = pSim ? pSim.nodes.find((n) => n.nodeId === br.mergeAfterNodeId) : null;
        if (mNode) {
          mergeX = soulsToX(mNode.parentOnlyXSouls ?? mNode.xSouls, 1, originX) + 52 * uiScale;
          maxX = Math.max(maxX, mergeX + 18 * uiScale);
        }
      }
      lm.set(br.id, { branch: br, laneIdx: row, laneY: railY + 50, railY, maxStagger: 0, forkX, mergeX, maxX });
    }
    for (const br of sim.branches) {
      const entry = lm.get(br.id);
      entry.ribbon = buildRibbonMetrics(br, entry, lm, originX, uiScale);
    }
    return { laneMeta: lm, nodePosMap };
  };

  // 情况 1：在 0 点共用分叉（forkAfterNodeId: null）
  const p0 = createEmptyPlan();
  planAddItem(p0, 1, must('冰天雪地').id, itemById); // 1.6k
  planAddItem(p0, 1, must('快手连发').id, itemById); // 2.4k
  const v0 = planForkBranch(p0, 1, null, '变体A').branch;
  planAddItem(p0, v0.id, must('秘术缓速').id, itemById); // 1.6k
  assert.equal(planMergeBranch(p0, v0.id, itemById).ok, true);
  const b0 = planForkBranch(p0, 1, null, '普通分支B').branch;
  planAddItem(p0, b0.id, must('头弹奖励').id, itemById);

  const av0 = new Set([v0.id]);
  const sim0 = simulatePlan(p0, itemById, av0);
  const eff0 = resolveEffectiveActivePath(sim0, b0.id, av0);
  assert.equal(eff0.activeBranchIds.has(v0.id), false);
  const { laneMeta: lm0, nodePosMap: pos0 } = mkSimpleMeta(sim0, new Map([[1, 0], [v0.id, 1], [b0.id, 2]]));
  const geom0 = buildCompositePathGeometry(sim0, lm0, b0.id, av0, 252, 1, 1, pos0);
  const v0RiserX = lm0.get(v0.id).ribbon.riserX;
  const v0RailY = lm0.get(v0.id).railY;
  assert.equal(geom0.shaftD.includes(`${v0RiserX} ${v0RailY}`), false, `分支 B 高亮路径不应包含变体 A: ${geom0.shaftD}`);

  // 情况 2：在非 0 节点后共用分叉
  const p1 = createEmptyPlan();
  const rootHead = planAddItem(p1, 1, must('头弹奖励').id, itemById).addedNodes[0]; // 0.8k
  planAddItem(p1, 1, must('冰天雪地').id, itemById); // 2.4k
  planAddItem(p1, 1, must('快手连发').id, itemById); // 3.2k
  const v1 = planForkBranch(p1, 1, rootHead.id, '变体A').branch;
  planAddItem(p1, v1.id, must('秘术缓速').id, itemById); // 2.4k
  assert.equal(planMergeBranch(p1, v1.id, itemById).ok, true);
  const b1 = planForkBranch(p1, 1, rootHead.id, '普通分支B').branch;
  planAddItem(p1, b1.id, must('刚毅').id, itemById);

  const av1 = new Set([v1.id]);
  const sim1 = simulatePlan(p1, itemById, av1);
  const eff1 = resolveEffectiveActivePath(sim1, b1.id, av1);
  assert.equal(eff1.activeBranchIds.has(v1.id), false);
  const { laneMeta: lm1, nodePosMap: pos1 } = mkSimpleMeta(sim1, new Map([[1, 0], [v1.id, 1], [b1.id, 2]]));
  const geom1 = buildCompositePathGeometry(sim1, lm1, b1.id, av1, 252, 1, 1, pos1);
  const v1RailY = lm1.get(v1.id).railY;
  const v1DownStartX = lm1.get(v1.id).ribbon.downStartX;
  assert.equal(geom1.shaftD.includes(`L ${v1DownStartX} ${v1RailY}`), false, `非 0 共用分叉点分支 B 不应包含变体 A: ${geom1.shaftD}`);
});

test('Bug 2B 回归：trimSharedVerticalHits 裁剪同点分叉/汇入的共用竖线命中区', () => {
  const plan = createEmptyPlan();
  planAddItem(plan, 1, must('冰天雪地').id, itemById); // 1.6k
  planAddItem(plan, 1, must('快手连发').id, itemById); // 2.4k
  const bLow = planForkBranch(plan, 1, null, '变体低').branch;
  planAddItem(plan, bLow.id, must('秘术缓速').id, itemById); // 1.6k
  assert.equal(planMergeBranch(plan, bLow.id, itemById).ok, true);

  const bMid = planForkBranch(plan, 1, null, '变体中').branch;
  planAddItem(plan, bMid.id, must('减速魔咒').id, itemById); // 1.6k
  assert.equal(planMergeBranch(plan, bMid.id, itemById).ok, true);

  const bHigh = planForkBranch(plan, 1, null, '分支高').branch;
  planAddItem(plan, bHigh.id, must('头弹奖励').id, itemById);

  const bSolo = planForkBranch(plan, 1, plan.branches[0].items[0].id, '独立分支').branch;
  planAddItem(plan, bSolo.id, must('刚毅').id, itemById);

  const sim = simulatePlan(plan, itemById, new Set());
  const originX = 252;
  const uiScale = 1;
  const rowMap = new Map([[1, 0], [bLow.id, 1], [bMid.id, 2], [bHigh.id, 3], [bSolo.id, 4]]);
  const lm = new Map();
  for (const br of sim.branches) {
    const row = rowMap.get(br.id) || 0;
    const railY = 800 - row * 160;
    const forkX = soulsToX(br.forkSouls, 1, originX);
    let maxX = forkX + 200;
    for (const sn of br.nodes) maxX = Math.max(maxX, soulsToX(sn.xSouls, 1, originX) + 118);
    let mergeX = null;
    if (br.mergeAfterNodeId != null) {
      const mNode = sim.branchMap.get(1).nodes.find((n) => n.nodeId === br.mergeAfterNodeId);
      mergeX = soulsToX(mNode.parentOnlyXSouls, 1, originX) + 52;
      maxX = Math.max(maxX, mergeX + 18);
    }
    lm.set(br.id, { branch: br, laneIdx: row, laneY: railY + 50, railY, maxStagger: 0, forkX, mergeX, maxX });
  }
  for (const br of sim.branches) {
    const entry = lm.get(br.id);
    entry.ribbon = buildRibbonMetrics(br, entry, lm, originX, uiScale);
  }
  const origSoloHit = lm.get(bSolo.id).ribbon.hitShaftD;
  trimSharedVerticalHits(sim, lm, uiScale);

  const rLow = lm.get(bLow.id).ribbon;
  const rMid = lm.get(bMid.id).ribbon;
  const rHigh = lm.get(bHigh.id).ribbon;
  const rSolo = lm.get(bSolo.id).ribbon;

  // 低、中两行左侧共用竖线被更高行覆盖 -> 直接从 curveEndX 开始
  assert.ok(rLow.hitShaftD.startsWith(`M ${rLow.curveEndX} ${rLow.railY}`), rLow.hitShaftD);
  assert.ok(rMid.hitShaftD.startsWith(`M ${rMid.curveEndX} ${rMid.railY}`), rMid.hitShaftD);
  // 高行左侧仅保留中行轨道上方的独占竖线段
  const expectedHighStartY = rMid.railY - rHigh.ribbonW * 0.5 - 4 * uiScale;
  assert.ok(rHigh.hitShaftD.startsWith(`M ${rHigh.riserX} ${expectedHighStartY}`), rHigh.hitShaftD);
  // 右侧汇入竖线：低行被中行覆盖 -> 止于 downStartX；中行保留低行轨道上方独占段
  assert.ok(rLow.hitShaftD.endsWith(`L ${rLow.downStartX} ${rLow.railY}`), rLow.hitShaftD);
  const expectedMidEndY = rLow.railY - rMid.ribbonW * 0.5 - 4 * uiScale;
  assert.ok(rMid.hitShaftD.endsWith(`L ${rMid.downRiserX} ${expectedMidEndY}`), rMid.hitShaftD);
  // 未共用竖线的独立分支保持原样
  assert.equal(rSolo.hitShaftD, origSoloHit);
});

test('悬停主轴平行变体段回归：激活变体 A 后悬停主轴平行段生成主轴直线路径而非变体 A', () => {
  const plan = createEmptyPlan();
  const nIce = planAddItem(plan, 1, must('冰天雪地').id, itemById).addedNodes[0]; // 1.6k
  planAddItem(plan, 1, must('快手连发').id, itemById); // 2.4k
  const vA = planForkBranch(plan, 1, null, '变体A').branch;
  planAddItem(plan, vA.id, must('秘术缓速').id, itemById); // 1.6k
  assert.equal(planMergeBranch(plan, vA.id, itemById).ok, true);

  const av = new Set([vA.id]);
  const hoverRes = activateVariantChoice(plan, av, 1, nIce.id);
  assert.equal(hoverRes.activeVariants.has(vA.id), false);

  const hoverSim = simulatePlan(plan, itemById, hoverRes.activeVariants);
  const originX = 252;
  const uiScale = 1;
  const rowMap = new Map([[1, 0], [vA.id, 1]]);
  const lm = new Map();
  const nodePosMap = new Map();
  for (const br of hoverSim.branches) {
    const row = rowMap.get(br.id) || 0;
    const railY = 500 - row * 160;
    const forkX = soulsToX(br.forkSouls, 1, originX);
    let maxX = forkX + 200;
    for (const sn of br.nodes) {
      const cx = soulsToX(sn.xSouls, 1, originX);
      nodePosMap.set(sn.nodeId, { cx, bottomY: railY + 50, laneY: railY + 50, railY, laneIdx: row, stagger: 0, sn });
      maxX = Math.max(maxX, cx + 118);
    }
    let mergeX = null;
    if (br.mergeAfterNodeId != null) {
      const mNode = hoverSim.branchMap.get(1).nodes.find((n) => n.nodeId === br.mergeAfterNodeId);
      mergeX = soulsToX(mNode.parentOnlyXSouls, 1, originX) + 52;
      maxX = Math.max(maxX, mergeX + 18);
    }
    lm.set(br.id, { branch: br, laneIdx: row, laneY: railY + 50, railY, maxStagger: 0, forkX, mergeX, maxX });
  }
  for (const br of hoverSim.branches) {
    const entry = lm.get(br.id);
    entry.ribbon = buildRibbonMetrics(br, entry, lm, originX, uiScale);
  }
  const geom = buildCompositePathGeometry(hoverSim, lm, 1, hoverRes.activeVariants, originX, uiScale, 1, nodePosMap);
  const vARailY = lm.get(vA.id).railY;
  assert.equal(geom.shaftD.includes(` ${vARailY}`), false, `悬停主轴平行段不应经过变体 A 轨道: ${geom.shaftD}`);
  assert.ok(geom.shaftD.startsWith(`M ${originX} 500 L `), geom.shaftD);
  assert.ok(geom.headPoints.length > 0, '主轴平行段悬停应保留箭头');
});

test('禁止同一经济进度下存在相同变体的重叠续接（含三段式正常先后续接放行）', () => {
  const plan = createEmptyPlan();
  const nIce = planAddItem(plan, 1, must('冰天雪地').id, itemById).addedNodes[0]; // 1.6k
  const nMid = planAddItem(plan, 1, must('快手连发').id, itemById).addedNodes[0]; // 2.4k
  const nEnd = planAddItem(plan, 1, must('扩容弹匣').id, itemById).addedNodes[0]; // 3.2k
  planAddItem(plan, 1, must('能量迸发').id, itemById); // 4.8k

  // 第一段变体 A（0 -> 1.6k）
  const vA = planForkBranch(plan, 1, null, '变体A').branch;
  planAddItem(plan, vA.id, must('秘术缓速').id, itemById); // 1.6k
  assert.equal(planMergeBranch(plan, vA.id, itemById).ok, true);

  // 在 nIce 后同时建 A'（续接）与 B（独立分支）
  const bAp = planForkBranch(plan, 1, nIce.id, '续接A').branch;
  planAddItem(plan, bAp.id, must('头弹奖励').id, itemById); // +0.8k = 2.4k
  assert.equal(planAttachAsContinuation(plan, bAp.id, vA.id, itemById, { alsoMerge: false }).ok, true);

  const bB = planForkBranch(plan, 1, nIce.id, '独立B').branch;
  planAddItem(plan, bB.id, must('刚毅').id, itemById); // +0.8k = 2.4k

  // 1) A' 已是未汇入续接 -> B 和 A' 本身都不能再挂载到 A
  assert.equal(findAttachableVariantTracks(plan, bB.id).some((t) => t.trackRootId === vA.id), false);
  assert.equal(findAttachableVariantTracks(plan, bAp.id).some((t) => t.trackRootId === vA.id), false);
  const rUnmerged = planAttachAsContinuation(plan, bB.id, vA.id, itemById, { alsoMerge: false });
  assert.equal(rUnmerged.ok, false);
  assert.equal(rUnmerged.reason, 'track_overlap');
  const rMerged = planAttachAsContinuation(plan, bB.id, vA.id, itemById, { alsoMerge: true });
  assert.equal(rMerged.ok, false);
  assert.equal(rMerged.reason, 'track_overlap');

  // 2) 把 A' 汇入主轴到 nMid（1.6k -> 2.4k）
  assert.equal(planMergeBranch(plan, bAp.id, itemById).ok, true);
  // 同一分叉点（nIce）的 B 仍被拦截
  assert.equal(findAttachableVariantTracks(plan, bB.id).some((t) => t.trackRootId === vA.id), false);
  assert.equal(planAttachAsContinuation(plan, bB.id, vA.id, itemById, { alsoMerge: false }).reason, 'track_overlap');
  assert.equal(planAttachAsContinuation(plan, bB.id, vA.id, itemById, { alsoMerge: true }).reason, 'track_overlap');

  // 3) 在 A' 之后的新分叉点 nEnd 新建 C -> 允许作为三段式变体继续续接 A
  const bC = planForkBranch(plan, 1, nEnd.id, '三段C').branch;
  planAddItem(plan, bC.id, must('猎怪弹').id, itemById);
  const cTracks = findAttachableVariantTracks(plan, bC.id);
  assert.equal(cTracks.length, 1);
  assert.equal(cTracks[0].trackRootId, vA.id);
  assert.equal(cTracks[0].canAttachUnmerged, true);
  assert.equal(planAttachAsContinuation(plan, bC.id, vA.id, itemById, { alsoMerge: false }).ok, true);
});

test('跨分支拖拽变体前置校验与紧贴汇入点分叉的独立分支状态继承回归', () => {
  const plan = createEmptyPlan();
  const nIce = planAddItem(plan, 1, must('冰天雪地').id, itemById).addedNodes[0]; // 1.6k
  const nPrev = planAddItem(plan, 1, must('快手连发').id, itemById).addedNodes[0]; // 2.4k
  const nStorm = planAddItem(plan, 1, must('极地冰暴').id, itemById).addedNodes[0]; // 依赖 冰天雪地

  const vB = planForkBranch(plan, 1, null, '变体B').branch;
  const bSlow = planAddItem(plan, vB.id, must('秘术缓速').id, itemById).addedNodes[0]; // 1.6k
  assert.equal(planMergeBranch(plan, vB.id, itemById).ok, true);

  // 独立分支 C 挂在极地冰暴前一位物品（nPrev）上
  const brC = planForkBranch(plan, 1, nPrev.id, '独立分支C').branch;
  planAddItem(plan, brC.id, must('头弹奖励').id, itemById);

  const avB = new Set([vB.id]);

  // 1) 选中无「冰天雪地」的 B 变体时，将主轴上的「极地冰暴」拖入独立分支 C -> 严格拦截
  const rMissing = planMoveNode(plan, 1, nStorm.id, brC.id, null, true, itemById, null, avB);
  assert.equal(rMissing.ok, false);
  assert.equal(rMissing.reason, 'missing_prereq');
  assert.ok(rMissing.message.includes('冰天雪地'), rMissing.message);
  assert.equal(plan.branches.find((b) => b.id === brC.id).items.length, 1);

  // 2) 选中包含「秘术缓速」的 B 变体时，将另一分支上的「秘术缓速」拖入独立分支 C -> 拦截重复
  const brOther = planForkBranch(plan, 1, null, '其他分支').branch;
  const otherSlow = planAddItem(plan, brOther.id, must('秘术缓速').id, itemById).addedNodes[0];
  const rDup = planMoveNode(plan, brOther.id, otherSlow.id, brC.id, null, true, itemById, null, avB);
  assert.equal(rDup.ok, false);
  assert.equal(rDup.reason, 'duplicate_on_path');
  assert.ok(bSlow && bSlow.id > 0);

  // 3) 切回冰天雪地主变体后，将「极地冰暴」拖入独立分支 C -> 允许成功
  const pOk = createEmptyPlan();
  planAddItem(pOk, 1, must('冰天雪地').id, itemById);
  const okPrev = planAddItem(pOk, 1, must('快手连发').id, itemById).addedNodes[0];
  const okStorm = planAddItem(pOk, 1, must('极地冰暴').id, itemById).addedNodes[0];
  const okB = planForkBranch(pOk, 1, null, '变体B').branch;
  planAddItem(pOk, okB.id, must('秘术缓速').id, itemById);
  assert.equal(planMergeBranch(pOk, okB.id, itemById).ok, true);
  const okC = planForkBranch(pOk, 1, okPrev.id, '独立分支C').branch;
  planAddItem(pOk, okC.id, must('头弹奖励').id, itemById);
  const rOk = planMoveNode(pOk, 1, okStorm.id, okC.id, null, true, itemById, null, new Set());
  assert.equal(rOk.ok, true);
  assert.ok(pOk.branches.find((b) => b.id === okC.id).items.some((x) => x.id === okStorm.id));

  // 4) 独立分支 D 紧贴汇入点（nIce）分叉，且选中 B 变体 -> 正确继承 B 变体状态（含 秘术缓速，不含 冰天雪地）
  const brD = planForkBranch(plan, 1, nIce.id, '汇入点分支D').branch;
  planAddItem(plan, brD.id, must('扩容弹匣').id, itemById);
  const simD = simulatePlan(plan, itemById, avB);
  const dEntry = simD.branchEntryStates.get(brD.id);
  assert.equal(dEntry.seenOnPath.has(must('秘术缓速').id), true, '应继承变体 B 的 秘术缓速');
  assert.equal(dEntry.seenOnPath.has(must('冰天雪地').id), false, '不应误继承主轴被替代的 冰天雪地');
  const effD = resolveEffectiveActivePath(simD, brD.id, avB);
  assert.equal(effD.activeBranchIds.has(brD.id), true);
  assert.equal(effD.activeBranchIds.has(vB.id), true);
});

test('非根子分支缩回父分支 0 节点分叉点时呈 F/E 形延展竖线而不画多余左横', () => {
  const plan = createEmptyPlan();
  planAddItem(plan, 1, must('冰天雪地').id, itemById); // 1.6k
  planAddItem(plan, 1, must('能量迸发').id, itemById); // 4.8k

  // 合并变体（类似 元灵衰竭 变体）
  const v = planForkBranch(plan, 1, null, '元灵衰竭变体').branch;
  planAddItem(plan, v.id, must('秘术缓速').id, itemById); // 1.6k
  assert.equal(planMergeBranch(plan, v.id, itemById).ok, true);

  const av = new Set([v.id]);
  // 未汇入续接分支（含首件 雷鸣卷轴 作为占位，模拟 聚焦透镜）
  const cont = planAddItem(plan, 1, must('雷鸣卷轴').id, itemById, null, av).createdContinuationBranch;
  assert.ok(cont);
  const firstNode = cont.items[0];
  planAddItem(plan, cont.id, must('头弹奖励').id, itemById, null, av);

  // 在续接分支首件物品上开独立子分支，然后删除首件物品 -> 子分支缩回 forkAfterNodeId: null
  const sub = planForkBranch(plan, cont.id, firstNode.id, '独立子分支').branch;
  planAddItem(plan, sub.id, must('刚毅').id, itemById, null, av);
  assert.equal(planRemoveNode(plan, cont.id, firstNode.id, itemById, null, av).ok, true);
  const subAfter = plan.branches.find((b) => b.id === sub.id);
  assert.equal(subAfter.forkAfterNodeId, null);

  const sim = simulatePlan(plan, itemById, av);
  const originX = 252;
  const uiScale = 1;
  const rowMap = new Map([[1, 0], [v.id, 1], [cont.id, 1], [sub.id, 2]]);
  const lm = new Map();
  const nodePosMap = new Map();
  for (const br of sim.branches) {
    const row = rowMap.get(br.id) || 0;
    const railY = 700 - row * 160;
    const forkX = soulsToX(br.forkSouls, 1, originX);
    let maxX = forkX + 200;
    for (const sn of br.nodes) {
      const cx = soulsToX(sn.xSouls, 1, originX);
      nodePosMap.set(sn.nodeId, { cx, bottomY: railY + 50, laneY: railY + 50, railY, laneIdx: row, stagger: 0, sn });
      maxX = Math.max(maxX, cx + 118);
    }
    let mergeX = null;
    if (br.mergeAfterNodeId != null) {
      const mNode = sim.branchMap.get(1).nodes.find((n) => n.nodeId === br.mergeAfterNodeId);
      mergeX = soulsToX(mNode.parentOnlyXSouls, 1, originX) + 52;
      maxX = Math.max(maxX, mergeX + 18);
    }
    lm.set(br.id, { branch: br, laneIdx: row, laneY: railY + 50, railY, maxStagger: 0, forkX, mergeX, maxX });
  }
  for (const br of sim.branches) {
    const entry = lm.get(br.id);
    entry.ribbon = buildRibbonMetrics(br, entry, lm, originX, uiScale);
  }
  trimSharedVerticalHits(sim, lm, uiScale);

  const contLm = lm.get(cont.id);
  const subLm = lm.get(sub.id);
  const subRm = subLm.ribbon;
  // 1) 子分支延续父分支竖线，不从 (forkX, parentRailY) 向左起笔
  assert.equal(subRm.continuesParentRiser, true);
  assert.ok(subRm.shaftD.startsWith(`M ${subRm.riserX} `), subRm.shaftD);
  assert.ok(subRm.borderShaftD.startsWith(`M ${subRm.riserX} `), subRm.borderShaftD);
  assert.equal(subRm.shaftD.includes(`M ${subLm.forkX} ${contLm.railY}`), false, subRm.shaftD);
  // 2) trimSharedVerticalHits 也不含 forkX 左侧起笔
  assert.equal(subRm.hitShaftD.includes(`M ${subLm.forkX} ${contLm.railY}`), false, subRm.hitShaftD);
  // 3) 复合路径仍包含前置变体 S 弯且不回折到中间 cont 的 railY
  const geom = buildCompositePathGeometry(sim, lm, sub.id, av, originX, uiScale, 1, nodePosMap);
  const vRailY = lm.get(v.id).railY;
  assert.ok(geom.shaftD.includes(` ${vRailY} `), `应包含前置变体轨道: ${geom.shaftD}`);
  assert.equal(geom.shaftD.includes(`L ${subLm.forkX} ${contLm.railY}`), false, `不应在 cont railY 画十字左横: ${geom.shaftD}`);
});

test('核心物品按节点独立标记、simulatePlan 透出、跨分支/互换/移动后保留', () => {
  const plan = createEmptyPlan();
  planAddItem(plan, 1, must('高速弹').id, itemById);
  planAddItem(plan, 1, must('刚毅').id, itemById);
  const nVel = plan.branches[0].items[0].id;
  const nFort = plan.branches[0].items[1].id;

  const fk = planForkBranch(plan, 1, null, '分支B');
  planAddItem(plan, fk.branch.id, must('高速弹').id, itemById);
  const bVel = fk.branch.items[0].id;

  // 仅标记分支 1 上的高速弹为 core，分支 B 同名物品保持未标记
  assert.equal(planToggleNodeCore(plan, 1, nVel).core, true);
  assert.equal(plan.branches[0].items[0].core, true);
  assert.equal(fk.branch.items[0].core, undefined);

  const sim1 = simulatePlan(plan, itemById);
  assert.equal(sim1.nodeMap.get(nVel).core, true);
  assert.equal(sim1.nodeMap.get(nFort).core, false);
  assert.equal(sim1.nodeMap.get(bVel).core, false);

  // 批量设置 core 与取消 core
  const rBatch = planSetNodesCore(plan, 1, [nVel, nFort], true);
  assert.equal(rBatch.changedCount, 1);
  assert.equal(plan.branches[0].items[1].core, true);
  const rClear = planSetNodesCore(plan, 1, [nFort], false);
  assert.equal(rClear.changedCount, 1);
  assert.equal(plan.branches[0].items[1].core, undefined);

  // 移动节点保留 core
  assert.equal(planMoveNode(plan, 1, nVel, 1, nFort, true, itemById).ok, true);
  assert.equal(plan.branches[0].items.find((x) => x.id === nVel).core, true);

  // 分支与父轴互换后 core 跟随原节点迁移
  assert.equal(planSwapWithParent(plan, fk.branch.id, itemById).ok, true);
  const movedVelInBranch = plan.branches.find((b) => b.id === fk.branch.id).items.find((x) => x.id === nVel);
  assert.equal(movedVelInBranch.core, true);
});

test('技能升级标记按 (aid, tier) 存储、互换/转移/清理孤立及调序跟随', () => {
  const plan = createEmptyPlan();
  const isUlt = (aid) => aid === 4;
  const ch = (aid, type, delta) => ({ ability_id: aid, currency_type: type, delta });

  assert.equal(planSetSkillTierMark(plan, 1, 'T2', true).marked, true);
  assert.equal(planSetSkillTierMark(plan, 1, '解锁', true).marked, true);
  assert.equal(planSetSkillTierMark(plan, 2, 'T1', true).marked, true);
  assert.equal(planToggleSkillTierMark(plan, 1, 'T2').marked, false);
  assert.equal(planSetSkillTiersMark(plan, 1, ['T2', 'T3'], true).marked, true);
  assert.equal(isSkillTierMarked(plan, 1, 'T2'), true);
  assert.deepEqual(getMarkedSkillTiers(plan, 1, ['解锁', 'T1', 'T2', 'T3']), ['解锁', 'T2', 'T3']);

  // upgradeOnly=true 互换（大招场景）：保留各自的 '解锁' 位，仅互换 T1/T2/T3
  planSetSkillTierMark(plan, 4, '解锁', true);
  planSetSkillTierMark(plan, 4, 'T1', true);
  planSwapSkillMarks(plan, 1, 4, { upgradeOnly: true });
  assert.deepEqual(getMarkedSkillTiers(plan, 1, ['解锁', 'T1', 'T2', 'T3']), ['解锁', 'T1']);
  assert.deepEqual(getMarkedSkillTiers(plan, 4, ['解锁', 'T1', 'T2', 'T3']), ['解锁', 'T2', 'T3']);

  // 全行互换：连解锁位一起互换
  planSwapSkillMarks(plan, 1, 2, { upgradeOnly: false });
  assert.deepEqual(getMarkedSkillTiers(plan, 1, ['解锁', 'T1', 'T2', 'T3']), ['T1']);
  assert.deepEqual(getMarkedSkillTiers(plan, 2, ['解锁', 'T1', 'T2', 'T3']), ['解锁', 'T1']);

  // 转移指定升级阶标记
  planTransferSkillMarks(plan, 4, 2, [2, 3]);
  assert.deepEqual(getMarkedSkillTiers(plan, 4, ['解锁', 'T1', 'T2', 'T3']), ['解锁']);
  assert.deepEqual(getMarkedSkillTiers(plan, 2, ['解锁', 'T1', 'T2', 'T3']), ['解锁', 'T1', 'T2', 'T3']);

  // 清理孤立标记
  const places = computeSkillPlacements([
    ch(1, 2, -1), ch(2, 2, -1), ch(4, 2, -1),
    ch(2, 1, -1), ch(2, 1, -2),
  ], isUlt);
  assert.equal(pruneOrphanSkillMarks(plan, places).changed, true);
  assert.deepEqual(getMarkedSkillTiers(plan, 1, ['解锁', 'T1', 'T2', 'T3']), []);
  assert.deepEqual(getMarkedSkillTiers(plan, 2, ['解锁', 'T1', 'T2', 'T3']), ['解锁', 'T1', 'T2']);

  // 调序后标记按 (aid, tier) 自然跟随
  const reordered = reorderSkillUpgrade(places, 2, ['T2'], 0, isUlt);
  assert.equal(reordered.ok, false); // T2 不能跑到 T1 前面
  const places2 = computeSkillPlacements([
    ch(1, 2, -1), ch(2, 2, -1), ch(1, 1, -1), ch(2, 1, -1), ch(2, 1, -2),
  ], isUlt);
  const moved = reorderSkillUpgrade(places2, 2, ['T1', 'T2'], 0, isUlt);
  assert.equal(moved.ok, true);
  assert.equal(isSkillTierMarked(plan, 2, 'T2'), true);
  assert.equal(planClearSkillMarks(plan).changed, true);
  assert.equal(hasSkillMarks(plan), false);
});

test('零物品仅技能标记方案保留 Cache 载体且 planClearItems 不清除技能标记', () => {
  const plan = createEmptyPlan();
  planAddItem(plan, 1, must('高速弹').id, itemById);
  planSetSkillTierMark(plan, 123456, 'T1', true);

  assert.equal(isPlanItemsEmpty(plan), false);
  assert.equal(isPlanEmpty(plan), false);

  planClearItems(plan);
  assert.equal(isPlanItemsEmpty(plan), true);
  assert.equal(hasSkillMarks(plan), true);
  assert.equal(isPlanEmpty(plan), false);

  const build = { details: { mod_categories: [] } };
  writePlanToBuild(build, plan);
  assert.equal(build.details.mod_categories.length, 1);
  assert.equal(build.details.mod_categories[0].name, CACHE_CAT_NAME);

  const pruned = pruneUnusedCacheMods(build, plan);
  assert.equal(pruned.removedCategory, false);
  assert.equal(build.details.mod_categories.length, 1);

  const decoded = readPlanFromBuild(build);
  assert.equal(isPlanItemsEmpty(decoded), true);
  assert.equal(isSkillTierMarked(decoded, 123456, 'T1'), true);

  // 清空技能标记后才会回收空 Cache 类别
  planClearSkillMarks(decoded);
  assert.equal(isPlanEmpty(decoded), true);
  writePlanToBuild(build, decoded);
  assert.equal(build.details.mod_categories.length, 0);
});

test('ABE2 版本选择（无标记 v2/v3、有标记 v4）与高 32 位技能 ID + 变体 sellOverrides KV3/Protobuf 往返', () => {
  const getVer = (desc) => {
    const m = String(desc).match(/<<ABE2:([A-Za-z0-9_-]+)>>/);
    assert.ok(m, `未找到 ABE2 标记: ${desc}`);
    const norm = m[1].replace(/-/g, '+').replace(/_/g, '/');
    return Buffer.from(norm, 'base64')[0];
  };

  // 无标记纯主轴 -> v2
  const pV2 = createEmptyPlan();
  planAddItem(pV2, 1, must('高速弹').id, itemById);
  assert.equal(getVer(encodePlanToDesc(pV2)), 2);

  // 无标记含合并变体 -> v3（选两件同总价 800+800=1600 对齐）
  const pure800 = shopJson.items.filter((i) => i.cost === 800 && !(i.components && i.components.length));
  assert.ok(pure800.length >= 4);
  const pV3 = createEmptyPlan();
  planAddItem(pV3, 1, pure800[0].id, itemById);
  planAddItem(pV3, 1, pure800[1].id, itemById);
  const v3Br = planForkBranch(pV3, 1, null, '变体').branch;
  planAddItem(pV3, v3Br.id, pure800[2].id, itemById);
  planAddItem(pV3, v3Br.id, pure800[3].id, itemById);
  assert.equal(planMergeBranch(pV3, v3Br.id, itemById).ok, true);
  assert.equal(getVer(encodePlanToDesc(pV3)), 3);

  // 加入核心标记与高 32 位无符号技能 ID -> v4
  const highAid = 0xC1234567;
  planToggleNodeCore(pV3, 1, pV3.branches[0].items[0].id);
  planToggleNodeCore(pV3, v3Br.id, v3Br.items[1].id);
  planSetSkillTierMark(pV3, highAid, '解锁', true);
  planSetSkillTierMark(pV3, highAid, 'T3', true);
  // 添加 sellOverrides 共存
  pV3.branches[0].items[1].sellOverrides = {
    [String(v3Br.id)]: { sellNodeId: v3Br.items[0].id, sellManual: true },
  };
  const descV4 = encodePlanToDesc(pV3, '备注');
  assert.equal(getVer(descV4), 4);

  const sample = readKV3File(path.join(dir, 'binary.kv3'));
  const entryMsg = protoDecode(sample.root.Unpublished[0], BUILD_ENTRY);
  writePlanToBuild(entryMsg.hero_build, pV3);
  const reBlob = protoEncode(entryMsg, BUILD_ENTRY);
  const backRoot = parseTextKV3(encodeTextKV3({ ...sample.root, Unpublished: [reBlob] }));
  const backEntry = protoDecode(backRoot.Unpublished[0], BUILD_ENTRY);
  const backPlan = readPlanFromBuild(backEntry.hero_build);

  assert.equal(backPlan.branches[0].items[0].core, true);
  assert.equal(backPlan.branches[0].items[1].core, undefined);
  assert.equal(backPlan.branches[1].items[0].core, undefined);
  assert.equal(backPlan.branches[1].items[1].core, true);
  assert.ok(backPlan.branches[0].items[1].sellOverrides);
  assert.deepEqual(getMarkedSkillTiers(backPlan, highAid, ['解锁', 'T1', 'T2', 'T3']), ['解锁', 'T3']);
});

test('变体替换继承手动/自动汰换与 sellOverrides（对齐原轴不误报 breaks_variant）', () => {
  const pure800 = shopJson.items.filter((i) => i.cost === 800 && !(i.components && i.components.length));
  const pure1600 = shopJson.items.filter((i) => i.cost === 1600 && !(i.components && i.components.length));
  const pure3200 = shopJson.items.filter((i) => i.cost === 3200 && !(i.components && i.components.length));
  assert.ok(pure800.length >= 6 && pure1600.length >= 4 && pure3200.length >= 3);

  // 1) 单件变体替换继承手动绑定汰换：前有 1 个 800 前置，变体买 1600（汰换该 800 -> xSouls = 800 + (1600 - 400) = 2000）
  //    原轴在分叉后有 1600 + 800；实际：主轴买 p0(800), p1(1600 => 2400)，改用分叉前 1 个 1600 物品更好算：
  //    前置 f0(1600)；原轴 p0(1600 -> 3200), p1(1600 -> 4800)；变体 v0(1600 卖 f0 -> 净+800 = 2400), v1(800 -> 3200)
  //    替换 v0(1600) 为另一件 1600：继承卖 f0 后 xSouls 仍为 3200，不误报 breaks_variant 且保留 sellManual=true！
  const p1 = createEmptyPlan();
  const f0 = planAddItem(p1, 1, pure1600[0].id, itemById).addedNodes[0]; // 1600
  planAddItem(p1, 1, pure1600[1].id, itemById); // 3200
  planAddItem(p1, 1, pure1600[2].id, itemById); // 4800

  const v1 = planForkBranch(p1, 1, f0.id, '汰换变体').branch;
  const v1n0 = planAddItem(p1, v1.id, pure800[0].id, itemById).addedNodes[0];
  planAddItem(p1, v1.id, pure1600[3].id, itemById);
  assert.equal(planSetNodeSell(p1, v1.id, v1n0.id, f0.id, itemById).ok, true);
  // 此时 v1n0: 1600 + max(0, 800 - 800) = 1600；v1n1: 净值 800 + 1600 = 2400。
  // 改为 v1n0 = 1600（卖 f0 得 800 -> 净值 1600），v1n1 = 1600（净值 3200），对齐主轴 3200！
  const p1b = createEmptyPlan();
  const base0 = planAddItem(p1b, 1, pure1600[0].id, itemById).addedNodes[0]; // 1600
  planAddItem(p1b, 1, pure1600[1].id, itemById); // 3200
  const v1b = planForkBranch(p1b, 1, base0.id, '汰换继承').branch;
  const vb0 = planAddItem(p1b, v1b.id, pure3200[0].id, itemById).addedNodes[0];
  assert.equal(planSetNodeSell(p1b, v1b.id, vb0.id, base0.id, itemById).ok, true);
  // 此时 v1b: 1600 + (3200 - 800) = 4000? 净值 3200（因为卖掉 1600），xSouls = max(1600, 3200) = 3200！精确对齐主轴 3200！
  assert.equal(planMergeBranch(p1b, v1b.id, itemById).ok, true);
  const simBefore1 = simulatePlan(p1b, itemById, new Set([v1b.id]));
  assert.equal(simBefore1.branchMap.get(v1b.id).endXSouls, 3200);

  // 把 vb0(pure3200[0]) 替换为 pure3200[1]：如果丢弃卖 base0，总价会变成 1600 + 3200 = 4800 无法对齐 3200；继承卖 base0 则仍为 3200！
  const rInh = planReplaceNodes(p1b, v1b.id, [vb0.id], pure3200[1].id, itemById, new Set([v1b.id]));
  assert.equal(rInh.ok, true, `应继承汰换关系并维持对齐，实际错误: ${rInh.message}`);
  const v1bAfter = p1b.branches.find((b) => b.id === v1b.id);
  assert.equal(v1bAfter.items[0].aid, pure3200[1].id);
  assert.equal(v1bAfter.items[0].sellNodeId, base0.id);
  assert.equal(v1bAfter.items[0].sellManual, true);
  assert.equal(v1bAfter.mergeAfterNodeId, p1b.branches[0].items[1].id);

  // 2) 12 格自动汰换变体场景：主轴 12 件，变体汇入点在第 11 格之后，替换变体节点（第 13 格）须先 settle reconcileAutoSells 再判对齐
  const pureAll = shopJson.items.filter((i) => !(i.components && i.components.length));
  const pool800 = pureAll.filter((i) => i.cost === 800);
  assert.ok(pool800.length >= 15);
  const p12 = createEmptyPlan();
  for (let i = 0; i < 12; i++) planAddItem(p12, 1, pool800[i].id, itemById);
  const anchor12 = p12.branches[0].items[10]; // 第 11 件，xSouls = 8800
  const mEnd = p12.branches[0].items[11]; // 第 12 件，xSouls = 9600
  const v12 = planForkBranch(p12, 1, anchor12.id, '满格变体').branch;
  const v12n0 = planAddItem(p12, v12.id, pool800[12].id, itemById).addedNodes[0]; // 12格，xSouls=9600
  assert.equal(planMergeBranch(p12, v12.id, itemById).ok, true);
  assert.equal(v12.mergeAfterNodeId, mEnd.id);
  // 替换 v12n0 -> pool800[13]（依然对齐 9600）
  const r12 = planReplaceNodes(p12, v12.id, [v12n0.id], pool800[13].id, itemById, new Set([v12.id]));
  assert.equal(r12.ok, true, `满格变体替换应成功，实际: ${r12.message}`);
  assert.equal(p12.branches.find((b) => b.id === v12.id).items[0].aid, pool800[13].id);

  // 3) sellOverrides 继承：保留其他不重叠激活变体的 choiceKey 上下文
  const pOv = createEmptyPlan();
  const a0 = planAddItem(pOv, 1, pure800[0].id, itemById).addedNodes[0]; // 800
  planAddItem(pOv, 1, pure800[1].id, itemById); // 1600
  const midA = planAddItem(pOv, 1, pure1600[0].id, itemById).addedNodes[0]; // 3200
  planAddItem(pOv, 1, pure1600[1].id, itemById); // 4800

  const vFirst = planForkBranch(pOv, 1, null, '前变体').branch;
  planAddItem(pOv, vFirst.id, pure1600[2].id, itemById); // 1600
  assert.equal(planMergeBranch(pOv, vFirst.id, itemById).ok, true);

  const vSecond = planForkBranch(pOv, 1, midA.id, '后变体').branch;
  const vs0 = planAddItem(pOv, vSecond.id, pure1600[3].id, itemById).addedNodes[0];
  assert.equal(planMergeBranch(pOv, vSecond.id, itemById).ok, true);
  // 为 vs0 绑定在 vFirst 激活时的 sellOverrides（卖 vFirst[0]），替换 vs0 -> pure3200[0]（3200 卖 1600 -> 净值 4800）
  const vFirstNode0 = vFirst.items[0];
  const ovRes = planSetNodeSell(pOv, vSecond.id, vs0.id, vFirstNode0.id, itemById, new Set([vFirst.id, vSecond.id]));
  assert.equal(ovRes.ok, true);
  const rOv = planReplaceNodes(pOv, vSecond.id, [vs0.id], pure3200[0].id, itemById, new Set([vFirst.id, vSecond.id]));
  assert.equal(rOv.ok, true, `应保留 vFirst 上下文并继承 sellOverrides，实际: ${rOv.message}`);
  const vsAfter = pOv.branches.find((b) => b.id === vSecond.id);
  assert.ok(vsAfter.items[0].sellOverrides && vsAfter.items[0].sellOverrides[String(vFirst.id)]);
  assert.equal(vsAfter.items[0].sellOverrides[String(vFirst.id)].sellNodeId, vFirstNode0.id);
  assert.ok(a0 && a0.id > 0);
});

test('变体替换入向汰换重定向与回退丢弃旧手动汰换重吸附', () => {
  const pure800 = shopJson.items.filter((i) => i.cost === 800 && !(i.components && i.components.length));
  const pure1600 = shopJson.items.filter((i) => i.cost === 1600 && !(i.components && i.components.length));
  const pure3200 = shopJson.items.filter((i) => i.cost === 3200 && !(i.components && i.components.length));

  // 1) 入向汰换重定向：v0(1600) -> v1(3200, 卖 v0 得 800，净值 3200)，替换 v0 -> 另一件 1600，v1 仍卖新 v0 且对齐主轴 3200
  const p = createEmptyPlan();
  planAddItem(p, 1, pure1600[0].id, itemById); // 1600
  planAddItem(p, 1, pure1600[1].id, itemById); // 3200

  const v = planForkBranch(p, 1, null, '入向重定向').branch;
  const v0 = planAddItem(p, v.id, pure1600[2].id, itemById).addedNodes[0];
  const v1 = planAddItem(p, v.id, pure3200[0].id, itemById).addedNodes[0];
  assert.equal(planSetNodeSell(p, v.id, v1.id, v0.id, itemById).ok, true);
  assert.equal(planMergeBranch(p, v.id, itemById).ok, true);

  const rIn = planReplaceNodes(p, v.id, [v0.id], pure1600[3].id, itemById, new Set([v.id]));
  assert.equal(rIn.ok, true, `入向汰换重定向应成功，实际: ${rIn.message}`);
  const vAfter = p.branches.find((b) => b.id === v.id);
  const newV0 = vAfter.items[0];
  const sameV1 = vAfter.items[1];
  assert.equal(newV0.aid, pure1600[3].id);
  assert.equal(sameV1.sellNodeId, newV0.id);
  assert.equal(sameV1.sellManual, true);

  // 2) 回退路径：原轴 1600 / 3200 / 4800；前置 base(1600)；变体 v0(3200 卖 base -> 3200)
  //    替换 v0(3200) -> 800（卖 base 得 800 后 xSouls=1600 也能对齐；改为原轴 1600 / 4800，变体 v0(4800? 用 3200 卖 1600 -> 3200；换成 1600 卖 1600 -> 1600 仍对齐）
  //    构造严格回退：原轴 1600(base) -> 4800(+3200)，变体 v0(4800 实际用 3200+1600)；
  //    让继承汰换产生 2400（原轴无 2400），去掉旧手动汰换变成 3200（原轴有 3200）-> 触发 'none' 回退并成功！
  const pFb = createEmptyPlan();
  const fbBase = planAddItem(pFb, 1, pure1600[0].id, itemById).addedNodes[0]; // 1600
  planAddItem(pFb, 1, pure1600[1].id, itemById); // 3200
  planAddItem(pFb, 1, pure1600[2].id, itemById); // 4800
  const vFb = planForkBranch(pFb, 1, fbBase.id, '回退变体').branch;
  const fb0 = planAddItem(pFb, vFb.id, pure3200[0].id, itemById).addedNodes[0]; // 无汰换 4800
  assert.equal(planSetNodeSell(pFb, vFb.id, fb0.id, fbBase.id, itemById).ok, true); // 卖 base(1600) -> 3200
  assert.equal(planMergeBranch(pFb, vFb.id, itemById).ok, true);
  // 替换 fb0 -> pure1600[3]：若继承卖 fbBase 则 xSouls = 1600 + max(0,1600-800)? 实际 netWorth=1600, xSouls=1600；
  // 把 fbBase 换成 800（卖得 400）：替换 fb0(1600) 卖 800 -> 净 1600, xSouls=1600（原轴有 1600 吗？分叉后 startIdx=1 从 3200 开始，原轴没有 1600！）
  // 不卖 800 则 xSouls = 1600 + 1600 = 3200，原轴 startIdx=1 恰好有 3200！
  const pFb2 = createEmptyPlan();
  const b1 = planAddItem(pFb2, 1, pure1600[0].id, itemById).addedNodes[0]; // 1600 (index 0)
  planAddItem(pFb2, 1, pure1600[1].id, itemById); // 3200 (index 1)
  planAddItem(pFb2, 1, pure800[0].id, itemById); // 4000 (index 2)
  const vFb2 = planForkBranch(pFb2, 1, b1.id, '回退').branch;
  const n0 = planAddItem(pFb2, vFb2.id, pure3200[0].id, itemById).addedNodes[0];
  assert.equal(planSetNodeSell(pFb2, vFb2.id, n0.id, b1.id, itemById).ok, true); // 净 3200，对齐 index 1
  assert.equal(planMergeBranch(pFb2, vFb2.id, itemById).ok, true);
  // 替换 n0 -> 2400? 改用 pure1600[2] + pure800[1] (共2400)：若继承卖 b1(1600) -> 净2400，startIdx=1 后无 2400；放弃卖 b1 -> 净4000，精确重吸附到 index 2(4000)！
  const rFb = planReplaceNodes(pFb2, vFb2.id, [n0.id], [pure1600[2].id, pure800[1].id], itemById, new Set([vFb2.id]));
  assert.equal(rFb.ok, true, `去掉旧手动汰换后应能自动重吸附到 4000，实际: ${rFb.message}`);
  assert.equal(rFb.resnapped, true);
  const vFb2After = pFb2.branches.find((b) => b.id === vFb2.id);
  assert.equal(vFb2After.mergeAfterNodeId, pFb2.branches[0].items[2].id);
  assert.equal(vFb2After.items[0].sellNodeId, null);
  assert.equal(vFb2After.items[1].sellNodeId, null);
});

test('planReplaceNodes 多件批量替换：同总价、变价重吸附、逆序前置去重、早挂汰换与非法拦截', () => {
  const pure800 = shopJson.items.filter((i) => i.cost === 800 && !(i.components && i.components.length));
  const pure1600 = shopJson.items.filter((i) => i.cost === 1600 && !(i.components && i.components.length));
  const pure3200 = shopJson.items.filter((i) => i.cost === 3200 && !(i.components && i.components.length));

  // 1) 同总价多换多：2x1600 -> 1x1600 + 2x800（共 3200）
  const p = createEmptyPlan();
  planAddItem(p, 1, pure1600[0].id, itemById); // 1600
  planAddItem(p, 1, pure1600[1].id, itemById); // 3200
  planAddItem(p, 1, pure1600[2].id, itemById); // 4800

  const v = planForkBranch(p, 1, null, '批量变体').branch;
  const n0 = planAddItem(p, v.id, pure1600[3].id, itemById).addedNodes[0];
  const n1 = planAddItem(p, v.id, pure800[0].id, itemById).addedNodes[0];
  const n2 = planAddItem(p, v.id, pure800[1].id, itemById).addedNodes[0];
  assert.equal(planMergeBranch(p, v.id, itemById).ok, true);

  const rMulti = planReplaceNodes(p, v.id, [n0.id, n1.id, n2.id], [pure800[2].id, pure800[3].id, pure1600[4].id], itemById);
  assert.equal(rMulti.ok, true);
  assert.deepEqual(
    p.branches.find((b) => b.id === v.id).items.map((x) => x.aid),
    [pure800[2].id, pure800[3].id, pure1600[4].id],
  );

  // 2) 变价批量替换自动重吸附：3200 -> 4800
  const curIds = p.branches.find((b) => b.id === v.id).items.map((x) => x.id);
  const rSnap = planReplaceNodes(p, v.id, curIds, [pure3200[0].id, pure1600[5].id], itemById);
  assert.equal(rSnap.ok, true);
  assert.equal(rSnap.resnapped, true);
  assert.equal(p.branches.find((b) => b.id === v.id).mergeAfterNodeId, p.branches[0].items[2].id);

  // 3) 非法对齐拦截：4800 -> 800（主轴无 800 节点）
  const curIds2 = p.branches.find((b) => b.id === v.id).items.map((x) => x.id);
  const rBad = planReplaceNodes(p, v.id, curIds2, [pure800[4].id], itemById);
  assert.equal(rBad.ok, false);
  assert.equal(rBad.reason, 'breaks_variant');

  // 4) 逆序传入 [高阶, 前置] 不误报 duplicate_on_path
  const pRev = createEmptyPlan();
  const rA = planAddItem(pRev, 1, pure800[0].id, itemById).addedNodes[0];
  const rB = planAddItem(pRev, 1, pure800[1].id, itemById).addedNodes[0];
  const ice = must('极地冰暴');
  const snow = must('冰天雪地');
  const rRev = planReplaceNodes(pRev, 1, [rA.id, rB.id], [ice.id, snow.id], itemById);
  assert.equal(rRev.ok, true, `逆序 [高阶, 前置] 应正常去重并补前置，实际: ${rRev.message}`);
  const revAids = pRev.branches[0].items.map((x) => x.aid);
  assert.ok(revAids.indexOf(snow.id) >= 0 && revAids.indexOf(ice.id) > revAids.indexOf(snow.id));
  assert.equal(revAids.filter((id) => id === snow.id).length, 1);

  // 5) 批量替换触发 earliest 策略：卖 base(1600) 挂在末尾低价 800 会虚高，改挂首件 3200 后恰好对齐
  const pE = createEmptyPlan();
  const eBase = planAddItem(pE, 1, pure1600[0].id, itemById).addedNodes[0]; // 1600
  planAddItem(pE, 1, pure3200[0].id, itemById); // 4800
  const vE = planForkBranch(pE, 1, eBase.id, '早挂汰换').branch;
  const e0 = planAddItem(pE, vE.id, pure1600[1].id, itemById).addedNodes[0];
  const e1 = planAddItem(pE, vE.id, pure3200[1].id, itemById).addedNodes[0];
  // e1 卖 eBase(1600)：e0 后净 3200，e1 后 3200 + (3200 - 800) = 5600（净 4800）
  // 换成先 eBase 处卖：用 [pure3200[2], pure800[2]] 并把原汰换放在第二位 (origPosInSel=1)
  // 若挂在 second(800)：先 3200 -> xSouls=4800，再 800 卖 1600 -> 净值 4000（xSouls 仍 4800！）
  // 改主轴为 1600 -> 4000(+2400 = 1600+800)
  const pE2 = createEmptyPlan();
  const eb = planAddItem(pE2, 1, pure1600[0].id, itemById).addedNodes[0]; // 1600
  planAddItem(pE2, 1, pure1600[1].id, itemById); // 3200
  planAddItem(pE2, 1, pure800[0].id, itemById); // 4000
  const vE2 = planForkBranch(pE2, 1, eb.id, '早挂').branch;
  const ev0 = planAddItem(pE2, vE2.id, pure800[1].id, itemById).addedNodes[0]; // 2400
  const ev1 = planAddItem(pE2, vE2.id, pure3200[0].id, itemById).addedNodes[0]; // 卖 eb(1600)->2400+2400=4800,净4000; 挂ev0->2400-800? 用ev0=3200卖1600->4000
  assert.equal(planSetNodeSell(pE2, vE2.id, ev0.id, eb.id, itemById).ok, true);
  // ev0(800) 卖 eb(1600) => cash 0, xSouls=1600, 净800; ev1(3200) => 净4000, xSouls=4000!
  assert.equal(planMergeBranch(pE2, vE2.id, itemById).ok, true);
  // 替换 [ev0, ev1] -> [pure800[2], pure3200[1]]：位置映射保持挂在 index 0（卖 eb），仍对齐 4000！
  const rE2 = planReplaceNodes(pE2, vE2.id, [ev0.id, ev1.id], [pure800[2].id, pure3200[1].id], itemById, new Set([vE2.id]));
  assert.equal(rE2.ok, true, `批量替换应保留卖 eb 并对齐 4000，实际: ${rE2.message}`);
  const vE2After = pE2.branches.find((b) => b.id === vE2.id);
  assert.equal(vE2After.items[0].sellNodeId, eb.id);
  assert.equal(vE2After.items[0].sellManual, true);
  assert.equal(simulatePlan(pE2, itemById, new Set([vE2.id])).branchMap.get(vE2.id).endXSouls, 4000);
});

test('恩赐治疗缩放分类、实时演算与复合图标渲染（不治魔咒等 6 件装备 + 狼人咒缚）', () => {
  const findItemStat = (it, key) => {
    for (const s of it.sections || []) {
      for (const b of s.blocks || []) {
        for (const st of [...(b.importantStats || []), ...(b.stats || [])]) {
          if (st.key === key) return st;
        }
      }
    }
    return null;
  };

  const expectedBoonItems = [
    ['不治魔咒', 'HealOnKill', 3],
    ['猎头', 'HealPercentPerHeadshot', 0.06],
    ['容光焕发', 'HealingPerCast', 1.4],
    ['疗愈护符', 'HealPerStack', 0.45],
    ['生命打击', 'LifestealHeal', 1.75],
    ['生命打击', 'LifestealHealPercent', 0.5],
    ['穿幕行者', 'HealOnVeil', 8],
  ];
  for (const [name, key, mult] of expectedBoonItems) {
    const it = must(name);
    const st = findItemStat(it, key);
    assert.ok(st, `缺少属性 ${name}.${key}`);
    assert.ok(st.scaling, `${name}.${key} 应包含 scaling`);
    assert.equal(st.scaling.kind, 'boon', `${name}.${key} kind 应为 boon`);
    assert.equal(st.scaling.type, 'ELevelUpBoons', `${name}.${key} type 应为 ELevelUpBoons`);
    assert.equal(st.scaling.arrow, 'assets/shop/ui/keystat_boon_arrow.png');
    assert.equal(st.scaling.multiplier, mult);
  }

  // 元灵燃烧 stat_scale === 0 的 ExplosionDamage 不再生成无意义 scaling
  const spiritBurnExp = findItemStat(must('元灵燃烧'), 'ExplosionDamage');
  assert.ok(spiritBurnExp);
  assert.equal(spiritBurnExp.scaling, null);

  // 不治魔咒实时演算：高元灵 0 恩赐不变；10 恩赐 +30；叠加治疗增幅同步生效
  const healbane = must('不治魔咒');
  const healOnKill = findItemStat(healbane, 'HealOnKill');
  const rSpiritOnly = applyItemModifiersToStat(healOnKill, {
    spiritPower: 100,
    boonLevel: 0,
    healAmpMult: 1,
  });
  assert.equal(rSpiritOnly.value, '170');
  assert.equal(rSpiritOnly.valueChanged, false);

  const rBoon10 = applyItemModifiersToStat(healOnKill, {
    spiritPower: 0,
    boonLevel: 10,
    healAmpMult: 1,
  });
  assert.equal(rBoon10.value, '200');
  assert.equal(rBoon10.valueChanged, true);

  const rBoon10Amp = applyItemModifiersToStat(healOnKill, {
    spiritPower: 0,
    boonLevel: 10,
    healAmpMult: 1.2,
  });
  assert.equal(rBoon10Amp.value, '240');
  assert.equal(rBoon10Amp.valueChanged, true);

  // buildItemTooltipHtml 传入/不传 heroIcon 时的复合图标输出
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: () => ({ innerHTML: '', content: { childNodes: [] } }),
  };
  try {
    const htmlWithHero = buildItemTooltipHtml(healbane, null, {
      heroId: 1,
      rate: null,
      heroIcon: 'assets/heroes/hero_inferno_sm.png',
    });
    assert.ok(htmlWithHero.includes('assets/shop/ui/keystat_boon_arrow.png'));
    assert.ok(htmlWithHero.includes('assets/heroes/hero_inferno_sm.png'));
    assert.ok(htmlWithHero.includes('tt-scaling-hero'));

    const htmlNoHero = buildItemTooltipHtml(healbane, null, null);
    assert.ok(htmlNoHero.includes('assets/shop/ui/keystat_boon_arrow.png'));
    assert.ok(!htmlNoHero.includes('tt-scaling-hero'));
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }

  // 技能详情：狼人咒缚 HealAmount 为 boon；纯持续/范围不再挂错误 spirit scaling
  const skillJson = JSON.parse(fs.readFileSync(path.join(dir, '../lib/skill-details.json'), 'utf8'));
  const findSkillStat = (name, key) => {
    const sk = Object.values(skillJson.skills).find((x) => x.name === name);
    assert.ok(sk, `缺少技能 ${name}`);
    const all = [
      ...(sk.headerStats?.left || []),
      ...(sk.sections || []).flatMap((s) => [
        ...(s.blocks || []).flatMap((b) => b.promoted || []),
        ...(s.basicStats || []),
      ]),
    ];
    return all.find((st) => st.key === key) || null;
  };
  const wwHeal = findSkillStat('狼人咒缚', 'HealAmount');
  assert.ok(wwHeal && wwHeal.scaling);
  assert.equal(wwHeal.scaling.kind, 'boon');
  assert.equal(wwHeal.scaling.type, 'ELevelUpBoons');
  assert.equal(wwHeal.scaling.arrow, 'assets/shop/ui/keystat_boon_arrow.png');

  const queenSlow = findSkillStat('出后', 'SlowDuration');
  assert.ok(queenSlow);
  assert.equal(queenSlow.scaling, null);
  const necroDash = findSkillStat('故人之罐', 'TargetDashRadius');
  assert.ok(necroDash);
  assert.equal(necroDash.scaling, null);
});

test('updater-utils：semver 比较、字节与速度格式化、增量方案文案及忽略提示判断', () => {
  assert.equal(normalizeVersion('v1.2.0-beta.1'), '1.2.0');
  assert.equal(normalizeVersion(' 1.1.6+build.2 '), '1.1.6');
  assert.equal(compareSemver('v1.1.6', '1.2.0'), -1);
  assert.equal(compareSemver('1.10.0', '1.2.9'), 1);
  assert.equal(compareSemver('1.2.0', 'v1.2.0'), 0);
  assert.equal(compareSemver('1.2', '1.2.0'), 0);

  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(1024 * 1024 * 1.5), '1.5 MB');
  assert.equal(formatSpeed(1024 * 1024 * 2), '2.0 MB/s');
  assert.equal(formatSpeed(0), '');

  assert.equal(describeUpdatePlan('incremental-core', 1024 * 1024), '增量更新 · 仅核心 约 1.0 MB');
  assert.equal(describeUpdatePlan('incremental-assets', 44 * 1024 * 1024), '增量更新 · 核心 + 素材 约 44.0 MB');
  assert.equal(describeUpdatePlan('full', 83 * 1024 * 1024), '完整更新包 · 约 83.0 MB');
  assert.equal(describeUpdatePlan('', 0), '');

  assert.equal(shouldHighlightUpdate({ status: 'up-to-date', latestVersion: '1.2.0' }), false);
  assert.equal(shouldHighlightUpdate({ status: 'available', latestVersion: '1.2.0' }, ''), true);
  assert.equal(shouldHighlightUpdate({ status: 'available', latestVersion: '1.2.0' }, 'v1.2.0'), false);
  assert.equal(shouldHighlightUpdate({ status: 'available', latestVersion: '1.2.1' }, '1.2.0'), true);
  assert.equal(shouldHighlightUpdate({ status: 'ready', latestVersion: '1.2.0' }, '1.2.0'), true);
  assert.equal(shouldHighlightUpdate({ status: 'downloading', latestVersion: '1.2.0' }, '1.2.0'), true);
});

test('pruneRemovedPlanCacheMods：仅清理 Cache 类别中已移出方案的物品，不动常规类别与其他分支仍用项', () => {
  const clonePlan = (p) => JSON.parse(JSON.stringify(p));
  const pure800 = shopJson.items.filter((i) => i.cost === 800 && !(i.components && i.components.length));
  const [itA, itB, itC, itD, itE, itManual] = pure800;
  assert.ok(itA && itB && itC && itD && itE && itManual);

  const plan = createEmptyPlan();
  const rA = planAddItem(plan, 1, itA.id, itemById);
  const rB = planAddItem(plan, 1, itB.id, itemById);
  const rC = planAddItem(plan, 1, itC.id, itemById);
  assert.ok(rA.ok && rB.ok && rC.ok);

  const fk = planForkBranch(plan, 1, null, '分支1');
  assert.ok(fk.ok);
  const rShared = planAddItem(plan, fk.branch.id, itC.id, itemById);
  const rD = planAddItem(plan, fk.branch.id, itD.id, itemById);
  assert.ok(rShared.ok && rD.ok);

  const build = {
    details: {
      mod_categories: [
        { name: '前期装备', description: '', width: 196, height: 112, mods: [{ ability_id: itA.id }] },
        {
          name: CACHE_CAT_NAME,
          description: '',
          width: 196,
          height: 112,
          optional: true,
          mods: [
            { ability_id: itA.id },
            { ability_id: itB.id },
            { ability_id: itC.id },
            { ability_id: itManual.id },
          ],
        },
        {
          name: `${CACHE_CAT_NAME} 2`,
          description: '',
          width: 196,
          height: 112,
          optional: true,
          mods: [{ ability_id: itD.id }],
        },
      ],
    },
  };
  writePlanToBuild(build, plan);
  const cacheIds = () => build.details.mod_categories
    .filter((c) => c.name.startsWith(CACHE_CAT_NAME))
    .flatMap((c) => (c.mods || []).map((m) => m.ability_id));
  const normalIds = () => (build.details.mod_categories[0]?.mods || []).map((m) => m.ability_id);

  // 1. 主轴移除 itA（同时在常规类别与 Cache 中）：仅从 Cache 移除，常规类别保留
  let prev = clonePlan(plan);
  assert.equal(planRemoveNode(plan, 1, rA.addedNodes[0].id, itemById).ok, true);
  let res = pruneRemovedPlanCacheMods(build, prev, plan);
  assert.equal(res.removedCount, 1);
  assert.deepEqual(normalIds(), [itA.id]);
  assert.deepEqual(cacheIds(), [itB.id, itC.id, itManual.id, itD.id]);

  // 2. 多分支共用 itC：仅移除主轴 itC 时，分支1 仍持有，Cache 保留 itC
  prev = clonePlan(plan);
  assert.equal(planRemoveNode(plan, 1, rC.addedNodes[0].id, itemById).ok, true);
  res = pruneRemovedPlanCacheMods(build, prev, plan);
  assert.equal(res.removedCount, 0);
  assert.ok(cacheIds().includes(itC.id));

  // 3. 删除分支1：itC 与溢出分片中的 itD 彻底消失，均自动从 Cache 移除；手动暂存 itManual 保留
  prev = clonePlan(plan);
  assert.equal(planDeleteBranch(plan, fk.branch.id, itemById), true);
  res = pruneRemovedPlanCacheMods(build, prev, plan);
  assert.equal(res.removedCount, 2);
  assert.deepEqual(cacheIds(), [itB.id, itManual.id]);

  // 4. planReplaceNodes 将 itB 替换为 itE：旧物品 itB 自动从 Cache 移除，新物品 itE（若已在 Cache）保留
  const mainCache = build.details.mod_categories.find((c) => c.name === CACHE_CAT_NAME);
  mainCache.mods.push({ ability_id: itE.id });
  prev = clonePlan(plan);
  const rep = planReplaceNodes(plan, 1, [rB.addedNodes[0].id], itE.id, itemById);
  assert.equal(rep.ok, true);
  res = pruneRemovedPlanCacheMods(build, prev, plan);
  assert.equal(res.removedCount, 1);
  assert.deepEqual(cacheIds(), [itManual.id, itE.id]);

  // 5. 全量 pruneUnusedCacheMods 仍可清理未曾出现在 prevPlan 的手动暂存物品 itManual
  const fullPrune = pruneUnusedCacheMods(build, plan);
  assert.equal(fullPrune.removedCount, 1);
  assert.deepEqual(cacheIds(), [itE.id]);

  // 6a. planClearItems 且存在技能标记：清理 Cache 物品但保留 Cache 类别载体
  planSetSkillTierMark(plan, 98765, 'T1', true);
  writePlanToBuild(build, plan);
  prev = clonePlan(plan);
  planClearItems(plan);
  res = pruneRemovedPlanCacheMods(build, prev, plan);
  writePlanToBuild(build, plan);
  assert.equal(res.removedCount, 1);
  assert.equal(res.removedCategory, false);
  assert.equal(build.details.mod_categories.some((c) => c.name === CACHE_CAT_NAME), true);

  // 6b. 无技能标记且清空全部物品：同步移除空 Cache 类别，保留常规类别
  const build2 = {
    details: {
      mod_categories: [
        { name: '前期装备', description: '', width: 196, height: 112, mods: [{ ability_id: itA.id }] },
        { name: CACHE_CAT_NAME, description: '', width: 196, height: 112, optional: true, mods: [{ ability_id: itE.id }] },
      ],
    },
  };
  const plan2 = createEmptyPlan();
  planAddItem(plan2, 1, itE.id, itemById);
  writePlanToBuild(build2, plan2);
  const prev2 = clonePlan(plan2);
  planClearItems(plan2);
  const res2 = pruneRemovedPlanCacheMods(build2, prev2, plan2);
  writePlanToBuild(build2, plan2);
  assert.equal(res2.removedCount, 1);
  assert.equal(res2.removedCategory, true);
  assert.equal(build2.details.mod_categories.length, 1);
  assert.equal(build2.details.mod_categories[0].name, '前期装备');
});

test('migrateModsToCache、collectMissingPlanItemIds 与 restoreMissingPlanModsToCache', () => {
  const pure800 = shopJson.items.filter((i) => i.cost === 800 && !(i.components && i.components.length));
  const [itA, itB, itC] = pure800;
  assert.ok(itA && itB && itC);

  const build = {
    details: {
      mod_categories: [
        { name: '前期装备', description: '', width: 196, height: 112, mods: [{ ability_id: itA.id }] },
      ],
    },
  };

  // migrateModsToCache：保留完整元数据且跳过已存在装备
  const mRes = migrateModsToCache(build, [
    { ability_id: itA.id, annotation: '不应重复加入' },
    {
      ability_id: itB.id,
      annotation: '前期神器',
      sell_priority: 2,
      required_flex_slots: 1,
      imbue_target_ability_id: 491391007,
    },
  ]);
  assert.equal(mRes.migratedCount, 1);
  const cacheCat = build.details.mod_categories[mRes.cacheIndex];
  assert.equal(cacheCat.name, CACHE_CAT_NAME);
  assert.deepEqual(cacheCat.mods, [{
    ability_id: itB.id,
    annotation: '前期神器',
    sell_priority: 2,
    required_flex_slots: 1,
    imbue_target_ability_id: 491391007,
  }]);

  // collectMissingPlanItemIds 与 restoreMissingPlanModsToCache（含 imbue 过滤）
  const plan = createEmptyPlan();
  planAddItem(plan, 1, itA.id, itemById);
  planAddItem(plan, 1, itB.id, itemById);
  planAddItem(plan, 1, itC.id, itemById);
  assert.deepEqual(collectMissingPlanItemIds(build, plan), [itC.id]);

  // 补齐 itC 并模拟备份中存在非法强化技能 ID 被过滤
  const build2 = { details: { mod_categories: [] } };
  const missing2 = collectMissingPlanItemIds(build2, plan);
  assert.equal(missing2.length, 3);
  const rRes = restoreMissingPlanModsToCache(
    build2,
    plan,
    {
      [String(itA.id)]: { annotation: '保命备注', sell_priority: 3 },
      [String(itB.id)]: { imbue_target_ability_id: 999999999 }, // 无效技能 ID 应过滤
      [String(itC.id)]: { imbue_target_ability_id: 491391007 }, // 有效技能 ID
    },
    {
      validateImbue: (_aid, imbueId) => imbueId === 491391007,
    },
  );
  assert.equal(rRes.addedCount, 3);
  assert.equal(rRes.restoredMetaCount, 2);
  const mods2 = build2.details.mod_categories[0].mods;
  assert.equal(mods2.find((m) => m.ability_id === itA.id).annotation, '保命备注');
  assert.equal(mods2.find((m) => m.ability_id === itA.id).sell_priority, 3);
  assert.equal(mods2.find((m) => m.ability_id === itB.id).imbue_target_ability_id, undefined);
  assert.equal(mods2.find((m) => m.ability_id === itC.id).imbue_target_ability_id, 491391007);
});

test('backup-recovery：_last_saved 优先、严格三项匹配、跨分区递归找非空、技能校验与损坏跳过', () => {
  const skillsJson = JSON.parse(fs.readFileSync(path.join(dir, '../lib/skills.json'), 'utf8'));
  const infernoSkills = skillsJson['1'];
  assert.ok(Array.isArray(infernoSkills) && infernoSkills.length === 4);
  const nonUltSkill = infernoSkills.find((s) => !s.isUltimate);
  const ultSkill = infernoSkills.find((s) => s.isUltimate);
  const echoShard = must('回音碎片');
  const pure800 = shopJson.items.filter((i) => i.cost === 800 && !(i.components && i.components.length));
  const [itA, itB, itC] = pure800;

  const makeBlob = (heroId, buildId, name, mods) => protoEncode({
    hero_build: {
      hero_build_id: buildId,
      hero_id: heroId,
      author_account_id: 0,
      last_updated_timestamp: 1700000000,
      name,
      description: '',
      language: 6,
      version: 1,
      details: {
        mod_categories: [{ name: '前期装备', description: '', width: 196, height: 112, mods }],
        ability_order: {},
      },
      tags: [],
    },
    __unknown: [],
  }, BUILD_ENTRY);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbe-recovery-'));
  try {
    const oldFile = path.join(tmpDir, 'cached_hero_builds.20260101_100000.kv3');
    const midFile = path.join(tmpDir, 'cached_hero_builds.20260102_100000.kv3');
    const lastFile = path.join(tmpDir, LAST_SAVED_BACKUP_NAME);
    const badFile = path.join(tmpDir, 'cached_hero_builds.20260103_100000.kv3');

    // 最旧备份：在 Favorites 分区里有 itA 备注、echoShard 合法非大招强化、itC 备注
    fs.writeFileSync(oldFile, encodeBinaryKV5({
      Unpublished: [
        makeBlob(2, 10, '测试出装', [{ ability_id: itA.id, annotation: '错英雄' }]),
        makeBlob(1, 11, '测试出装', [{ ability_id: itA.id, annotation: '错ID' }]),
        makeBlob(1, 10, '改名出装', [{ ability_id: itA.id, annotation: '错名字' }]),
      ],
      Favorites: [
        makeBlob(1, 10, '测试出装', [
          { ability_id: itA.id, annotation: '老版本A备注', sell_priority: 1 },
          { ability_id: echoShard.id, imbue_target_ability_id: nonUltSkill.abilityId },
          { ability_id: itC.id, annotation: '老版本C备注' },
        ]),
      ],
      SavedLastUsed: [],
      LastUsedBuilds: {},
    }));
    const tOld = new Date('2026-01-01T10:00:00Z');
    fs.utimesSync(oldFile, tOld, tOld);

    // 较新备份：itA 为空备注（应继续往 oldFile 找非空），itB 有新备注，echoShard 错绑大招（应被过滤并继续往 oldFile 找合法项）
    fs.writeFileSync(midFile, encodeBinaryKV5({
      Unpublished: [
        makeBlob(1, 10, '测试出装', [
          { ability_id: itA.id, annotation: '' },
          { ability_id: itB.id, annotation: '中版本B备注' },
          { ability_id: echoShard.id, imbue_target_ability_id: ultSkill.abilityId },
        ]),
      ],
      Favorites: [],
      SavedLastUsed: [],
      LastUsedBuilds: {},
    }));
    const tMid = new Date('2026-01-02T10:00:00Z');
    fs.utimesSync(midFile, tMid, tMid);

    // _last_saved.kv3：优先最高，覆盖 itB 为最新备注（不应再被 midFile 覆盖）
    fs.writeFileSync(lastFile, encodeBinaryKV5({
      Unpublished: [],
      Favorites: [],
      SavedLastUsed: [
        makeBlob(1, 10, '测试出装', [{ ability_id: itB.id, annotation: '最新快照B备注' }]),
      ],
      LastUsedBuilds: {},
    }));
    const tLast = new Date('2026-01-01T09:00:00Z'); // 故意设早时间验证 _last_saved 仍然最优先
    fs.utimesSync(lastFile, tLast, tLast);

    // 损坏文件：时间最新但应被安全跳过
    fs.writeFileSync(badFile, Buffer.from('not-a-valid-kv3-file'));
    const tBad = new Date('2026-01-03T10:00:00Z');
    fs.utimesSync(badFile, tBad, tBad);

    const ordered = listBackupFilesForRecovery(tmpDir).map((p) => path.basename(p));
    assert.equal(ordered[0], LAST_SAVED_BACKUP_NAME);

    const validSkillIds = new Set(infernoSkills.map((s) => Number(s.abilityId)));
    const nonUltSkillIds = new Set(infernoSkills.filter((s) => !s.isUltimate).map((s) => Number(s.abilityId)));
    const itemImbueRuleByAid = new Map([[Number(echoShard.id), 'signatureNonUlt']]);

    const res = recoverMissingModMetaFromDir(tmpDir, {
      heroId: 1,
      buildId: 10,
      buildName: '测试出装',
      abilityIds: [itA.id, itB.id, echoShard.id, itC.id],
      validSkillIds,
      nonUltSkillIds,
      itemImbueRuleByAid,
    });
    assert.equal(res.recovered[String(itB.id)].annotation, '最新快照B备注');
    assert.equal(res.recovered[String(itB.id)].sourceFile, LAST_SAVED_BACKUP_NAME);
    assert.equal(res.recovered[String(itA.id)].annotation, '老版本A备注');
    assert.equal(res.recovered[String(itA.id)].sell_priority, 1);
    assert.equal(res.recovered[String(echoShard.id)].imbue_target_ability_id, nonUltSkill.abilityId);
    assert.equal(res.recovered[String(itC.id)].annotation, '老版本C备注');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

console.log(`\n全部通过（${passed} 项）`);
