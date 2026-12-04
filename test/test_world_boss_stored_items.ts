import assert from "node:assert/strict";
import { test } from "node:test";
import { toAttributeItem, toPlainItem } from "../src/runner/worldBoss/attributeValues.ts";
import {
  BOSS_ITEM_ID,
  attackItemIdOf,
  initialBossItem,
  snapshotOfStoredItems,
  type PlainItem,
} from "../src/runner/worldBoss/storedItems.ts";
import { AOI_ATTACK_ID, REN_ATTACK_ID } from "./world_boss_fixtures.ts";

const RUN_ID = "run-1";

const defeatedBoss: PlainItem = {
  runId: RUN_ID,
  itemId: BOSS_ITEM_ID,
  confirmedHp: 0,
  stateVersion: 1,
  winnerPlayerId: "ren",
  decisiveAttackId: REN_ATTACK_ID,
};

const renDecisiveHit: PlainItem = {
  runId: RUN_ID,
  itemId: attackItemIdOf(REN_ATTACK_ID),
  attackId: REN_ATTACK_ID,
  playerId: "ren",
  damage: 1,
  outcome: "hitConfirmed",
  confirmedHp: 0,
  stateVersion: 1,
  decisive: true,
};

const aoiRejected: PlainItem = {
  runId: RUN_ID,
  itemId: attackItemIdOf(AOI_ATTACK_ID),
  attackId: AOI_ATTACK_ID,
  playerId: "aoi",
  damage: 1,
  outcome: "rejectedAfterDefeat",
  confirmedHp: 0,
  stateVersion: 1,
  decisiveAttackId: REN_ATTACK_ID,
};

test("初期化の項目は、初期HP・初期バージョン・勝者なしの確定状態として読める", () => {
  assert.deepEqual(snapshotOfStoredItems(RUN_ID, [initialBossItem(RUN_ID, 3)]), {
    boss: { confirmedHp: 3, stateVersion: 0, lastHit: null },
    attackResults: [],
  });
});

test("ボスの項目が無ければ、その実行の確定状態は無い", () => {
  assert.equal(snapshotOfStoredItems(RUN_ID, []), undefined);
  assert.equal(snapshotOfStoredItems(RUN_ID, [renDecisiveHit]), undefined);
});

test("討伐後の項目からは、勝者とその根拠の決定打を、項目の並びではなく確定順で読める", () => {
  const snapshot = snapshotOfStoredItems(RUN_ID, [aoiRejected, renDecisiveHit, defeatedBoss]);

  assert.deepEqual(snapshot?.boss.lastHit, {
    winnerPlayerId: "ren",
    decisiveAttackId: REN_ATTACK_ID,
  });
  assert.deepEqual(
    snapshot?.attackResults.map((result) => [result.attackId, result.outcome]),
    [
      [REN_ATTACK_ID, "hitConfirmed"],
      [AOI_ATTACK_ID, "rejectedAfterDefeat"],
    ],
  );
  assert.ok(snapshot?.attackResults.every((result) => !("runId" in result)));
});

test("ボスでも攻撃結果でもない項目は確定状態に入れない", () => {
  const other: PlainItem = { runId: RUN_ID, itemId: "EVENT#1", note: "x" };

  assert.deepEqual(snapshotOfStoredItems(RUN_ID, [other, initialBossItem(RUN_ID, 1)]), {
    boss: { confirmedHp: 1, stateVersion: 0, lastHit: null },
    attackResults: [],
  });
});

test("確定状態として読めない項目は、実行ID を含むエラーになる", () => {
  const unreadable: unknown[][] = [
    [null],
    [{ runId: RUN_ID }],
    [{ runId: RUN_ID, itemId: BOSS_ITEM_ID }],
    [{ ...initialBossItem(RUN_ID, 1), confirmedHp: -1 }],
    [{ ...initialBossItem(RUN_ID, 1), confirmedHp: "1" }],
    [{ ...defeatedBoss, confirmedHp: 1 }],
    [defeatedBoss],
    [defeatedBoss, { ...renDecisiveHit, playerId: "aoi" }],
    [initialBossItem(RUN_ID, 1), { ...renDecisiveHit, outcome: "unknown" }],
    [initialBossItem(RUN_ID, 1), renDecisiveHit],
    [defeatedBoss, renDecisiveHit, renDecisiveHit],
  ];

  unreadable.forEach((items) => {
    assert.throws(() => snapshotOfStoredItems(RUN_ID, items), /run-1/, JSON.stringify(items));
  });
});

test("勝者と決定打の片方しか無いボス項目は読めない", () => {
  const { decisiveAttackId: omitted, ...winnerOnly } = defeatedBoss;

  assert.equal(omitted, REN_ATTACK_ID);
  assert.throws(() => snapshotOfStoredItems(RUN_ID, [winnerOnly, renDecisiveHit]), /片方しか/);
});

test("項目は DynamoDB の属性値との間で往復できる", () => {
  assert.deepEqual(toAttributeItem(renDecisiveHit), {
    runId: { S: RUN_ID },
    itemId: { S: `ATTACK#${REN_ATTACK_ID}` },
    attackId: { S: REN_ATTACK_ID },
    playerId: { S: "ren" },
    damage: { N: "1" },
    outcome: { S: "hitConfirmed" },
    confirmedHp: { N: "0" },
    stateVersion: { N: "1" },
    decisive: { BOOL: true },
  });
  assert.deepEqual(toPlainItem(toAttributeItem(renDecisiveHit)), renDecisiveHit);
  assert.deepEqual(toPlainItem({ empty: { S: "" }, off: { BOOL: false }, zero: { N: "0" } }), {
    empty: "",
    off: false,
    zero: 0,
  });
  assert.deepEqual(toPlainItem({}), {});
});

test("文字列・数値・真偽値でない属性値は、属性名を含むエラーになる", () => {
  assert.throws(() => toPlainItem({ tags: { SS: ["a"] } }), /tags/);
  assert.throws(() => toPlainItem({ nothing: { NULL: true } }), /nothing/);
});
