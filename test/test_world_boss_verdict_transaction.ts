import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeAttack, type AttackVerdict } from "../src/domain/worldBoss/attackJudgement.ts";
import type { BossState } from "../src/domain/worldBoss/bossState.ts";
import {
  ATTACK_RESULT_REASON_INDEX,
  BOSS_REASON_INDEX,
  readCancellation,
  verdictTransaction,
} from "../src/runner/worldBoss/verdictTransaction.ts";
import { AOI_ATTACK_ID, REN_ATTACK_ID } from "./world_boss_fixtures.ts";

const TABLE = "table-1";
const RUN_ID = "run-1";
const BOSS_KEY = { runId: { S: RUN_ID }, itemId: { S: "BOSS" } };

const verdictOf = (boss: BossState): AttackVerdict => {
  const judgement = judgeAttack(boss, { attackId: AOI_ATTACK_ID, playerId: "aoi", damage: 1 });
  if (judgement.outcome === "decisiveAlreadyConfirmed") {
    throw new Error("確定させる判定になりませんでした");
  }
  return judgement;
};

const HIT = verdictOf({ confirmedHp: 3, stateVersion: 5, lastHit: null });
const DECISIVE_HIT = verdictOf({ confirmedHp: 1, stateVersion: 5, lastHit: null });
const REJECTION = verdictOf({
  confirmedHp: 0,
  stateVersion: 5,
  lastHit: { winnerPlayerId: "ren", decisiveAttackId: REN_ATTACK_ID },
});

test("命中の確定は、読んだ版のままを条件にしたボスの更新と、未保存を条件にした結果の保存を並べる", () => {
  const items = verdictTransaction(TABLE, RUN_ID, HIT).TransactItems ?? [];

  assert.equal(items.length, 2);
  assert.deepEqual(items[BOSS_REASON_INDEX], {
    Update: {
      TableName: TABLE,
      Key: BOSS_KEY,
      UpdateExpression: "SET #confirmedHp = :confirmedHp, #stateVersion = :stateVersion",
      ConditionExpression: "#stateVersion = :judgedStateVersion",
      ExpressionAttributeNames: { "#confirmedHp": "confirmedHp", "#stateVersion": "stateVersion" },
      ExpressionAttributeValues: {
        ":confirmedHp": { N: "2" },
        ":stateVersion": { N: "6" },
        ":judgedStateVersion": { N: "5" },
      },
      ReturnValuesOnConditionCheckFailure: "ALL_OLD",
    },
  });
  assert.deepEqual(items[ATTACK_RESULT_REASON_INDEX], {
    Put: {
      TableName: TABLE,
      Item: {
        runId: { S: RUN_ID },
        itemId: { S: `ATTACK#${AOI_ATTACK_ID}` },
        attackId: { S: AOI_ATTACK_ID },
        playerId: { S: "aoi" },
        damage: { N: "1" },
        outcome: { S: "hitConfirmed" },
        confirmedHp: { N: "2" },
        stateVersion: { N: "6" },
        decisive: { BOOL: false },
      },
      ConditionExpression: "attribute_not_exists(itemId)",
      ReturnValuesOnConditionCheckFailure: "ALL_OLD",
    },
  });
});

test("決定打の確定は、同じ更新で勝者と決定打の攻撃ID も書く", () => {
  const update = verdictTransaction(TABLE, RUN_ID, DECISIVE_HIT).TransactItems?.[BOSS_REASON_INDEX]
    ?.Update;

  assert.equal(
    update?.UpdateExpression,
    "SET #confirmedHp = :confirmedHp, #stateVersion = :stateVersion, #winnerPlayerId = :winnerPlayerId, #decisiveAttackId = :decisiveAttackId",
  );
  assert.deepEqual(update?.ExpressionAttributeValues, {
    ":confirmedHp": { N: "0" },
    ":stateVersion": { N: "6" },
    ":winnerPlayerId": { S: "aoi" },
    ":decisiveAttackId": { S: AOI_ATTACK_ID },
    ":judgedStateVersion": { N: "5" },
  });
  assert.equal(update?.ConditionExpression, "#stateVersion = :judgedStateVersion");
});

test("不成立の確定は、ボスを書き換えずに版の確認だけを並べ、結果は未保存を条件に保存する", () => {
  const items = verdictTransaction(TABLE, RUN_ID, REJECTION).TransactItems ?? [];

  assert.deepEqual(items[BOSS_REASON_INDEX], {
    ConditionCheck: {
      TableName: TABLE,
      Key: BOSS_KEY,
      ConditionExpression: "#stateVersion = :judgedStateVersion",
      ExpressionAttributeNames: { "#stateVersion": "stateVersion" },
      ExpressionAttributeValues: { ":judgedStateVersion": { N: "5" } },
      ReturnValuesOnConditionCheckFailure: "ALL_OLD",
    },
  });
  assert.equal(items[ATTACK_RESULT_REASON_INDEX]?.Put?.Item?.outcome?.S, "rejectedAfterDefeat");
  assert.equal(items[ATTACK_RESULT_REASON_INDEX]?.Put?.Item?.stateVersion?.N, "5");
  assert.equal(
    items[ATTACK_RESULT_REASON_INDEX]?.Put?.ConditionExpression,
    "attribute_not_exists(itemId)",
  );
});

const NONE = { Code: "None" };
const CONDITION_FAILED = { Code: "ConditionalCheckFailed" };
const CONFLICT = { Code: "TransactionConflict" };
const STORED_ITEM = { attackId: { S: AOI_ATTACK_ID } };

test("攻撃結果の側だけ条件が外れた取り消しは再送で、理由に入っている保存済みの項目を返す", () => {
  const reasons = [NONE, { ...CONDITION_FAILED, Item: STORED_ITEM }];

  assert.deepEqual(readCancellation(reasons), {
    status: "alreadyRecorded",
    storedItem: STORED_ITEM,
  });
});

test("両方の条件が外れた取り消しも再送として読む", () => {
  const reasons = [
    { ...CONDITION_FAILED, Item: BOSS_KEY },
    { ...CONDITION_FAILED, Item: STORED_ITEM },
  ];

  assert.deepEqual(readCancellation(reasons), {
    status: "alreadyRecorded",
    storedItem: STORED_ITEM,
  });
});

test("再送の理由に項目が入っていなければ、項目なしの再送として返す", () => {
  assert.deepEqual(readCancellation([NONE, CONDITION_FAILED]), {
    status: "alreadyRecorded",
    storedItem: undefined,
  });
});

test("ボスの側だけ条件が外れた取り消しは競合として読む", () => {
  assert.deepEqual(readCancellation([{ ...CONDITION_FAILED, Item: BOSS_KEY }, NONE]), {
    status: "bossChanged",
  });
});

test("どちらかの側がトランザクションの衝突で取り消されたら、競合として読む", () => {
  assert.deepEqual(readCancellation([CONFLICT, NONE]), { status: "bossChanged" });
  assert.deepEqual(readCancellation([NONE, CONFLICT]), { status: "bossChanged" });
});

test("条件不一致でも衝突でもない取り消しは、理由の一覧つきで読めないものとして返す", () => {
  assert.deepEqual(readCancellation([NONE, NONE]), {
    status: "unexplained",
    codes: ["None", "None"],
  });
  assert.deepEqual(readCancellation([{ Code: "ValidationError" }, NONE]), {
    status: "unexplained",
    codes: ["ValidationError", "None"],
  });
  assert.deepEqual(readCancellation([]), { status: "unexplained", codes: [] });
  assert.deepEqual(readCancellation([{}]), { status: "unexplained", codes: ["undefined"] });
});

test("理由が一つしか無い取り消しでも、ボスの側の条件不一致は競合として読める", () => {
  assert.deepEqual(readCancellation([CONDITION_FAILED]), { status: "bossChanged" });
});
