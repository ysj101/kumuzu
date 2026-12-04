import assert from "node:assert/strict";
import { test } from "node:test";
import type { AttackResult } from "../src/domain/worldBoss/bossState.ts";
import { inConfirmationOrder } from "../src/domain/worldBoss/confirmationOrder.ts";

const hit = (attackId: string, stateVersion: number, confirmedHp: number): AttackResult => ({
  attackId,
  playerId: "aoi",
  damage: 1,
  outcome: "hitConfirmed",
  confirmedHp,
  stateVersion,
  decisive: confirmedHp === 0,
});

const rejected = (attackId: string, stateVersion: number): AttackResult => ({
  attackId,
  playerId: "ren",
  damage: 1,
  outcome: "rejectedAfterDefeat",
  confirmedHp: 0,
  stateVersion,
  decisiveAttackId: "z-decisive",
});

const idsOf = (results: AttackResult[]): string[] => results.map((result) => result.attackId);

test("命中は、攻撃ID の順ではなく確定後のバージョンの順に並ぶ", () => {
  const results = [hit("a-third", 3, 0), hit("m-first", 1, 2), hit("z-second", 2, 1)];

  assert.deepEqual(idsOf(inConfirmationOrder(results)), ["m-first", "z-second", "a-third"]);
});

test("不成立は、同じバージョンを持つ討伐の命中より後ろに並ぶ", () => {
  const results = [rejected("a-late", 2), hit("z-decisive", 2, 0), hit("m-first", 1, 1)];

  assert.deepEqual(idsOf(inConfirmationOrder(results)), ["m-first", "z-decisive", "a-late"]);
});

test("不成立どうしは攻撃ID の順で固定され、入力の並びに左右されない", () => {
  const forward = [hit("z-decisive", 1, 0), rejected("b", 1), rejected("a", 1)];
  const backward = forward.toReversed();

  assert.deepEqual(idsOf(inConfirmationOrder(forward)), ["z-decisive", "a", "b"]);
  assert.deepEqual(idsOf(inConfirmationOrder(backward)), ["z-decisive", "a", "b"]);
});

test("空の結果と 1 件の結果はそのまま返り、入力の配列は並べ替えない", () => {
  const results = [rejected("b", 1), hit("z-decisive", 1, 0)];

  assert.deepEqual(inConfirmationOrder([]), []);
  assert.deepEqual(inConfirmationOrder([rejected("b", 1)]), [rejected("b", 1)]);
  inConfirmationOrder(results);
  assert.deepEqual(idsOf(results), ["b", "z-decisive"]);
});
