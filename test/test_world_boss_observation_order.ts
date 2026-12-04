import assert from "node:assert/strict";
import { test } from "node:test";
import { attackOrderAt, attackOrdersOf } from "../src/domain/worldBoss/observationOrder.ts";
import {
  accepted,
  AOI_ATTACK_ID,
  E1_REFERENCE_SYNC_LOG,
  E2_REFERENCE_SYNC_LOG,
  failedAcceptance,
  observationLogOf,
  pressed,
  REN_ATTACK_ID,
} from "./world_boss_fixtures.ts";

test("記録が空なら、どの順序も空", () => {
  assert.deepEqual(attackOrdersOf([]), { pressed: [], accepted: [], confirmed: [] });
});

test("E1 は一つの攻撃を押下から確定まで追える", () => {
  assert.deepEqual(attackOrdersOf(E1_REFERENCE_SYNC_LOG), {
    pressed: [AOI_ATTACK_ID],
    accepted: [AOI_ATTACK_ID],
    confirmed: [AOI_ATTACK_ID],
  });
});

test("E2 は同じ記録から、アオイが先に押し、レンが先に受け付けられ確定したと読める", () => {
  assert.deepEqual(attackOrdersOf(E2_REFERENCE_SYNC_LOG), {
    pressed: [AOI_ATTACK_ID, REN_ATTACK_ID],
    accepted: [REN_ATTACK_ID, AOI_ATTACK_ID],
    confirmed: [REN_ATTACK_ID, AOI_ATTACK_ID],
  });
});

test("順序は配列の並びではなく観測番号で決まる", () => {
  assert.deepEqual(
    attackOrdersOf(E2_REFERENCE_SYNC_LOG.toReversed()),
    attackOrdersOf(E2_REFERENCE_SYNC_LOG),
  );
});

test("攻撃に結び付かない観測点には、順序に並ぶ攻撃がない", () => {
  assert.deepEqual(attackOrderAt(E2_REFERENCE_SYNC_LOG, "confirmedStateRead"), []);
});

test("保留と解放も、同じ読み方で順序を読める", () => {
  assert.deepEqual(attackOrderAt(E2_REFERENCE_SYNC_LOG, "held"), [AOI_ATTACK_ID]);
  assert.deepEqual(attackOrderAt(E2_REFERENCE_SYNC_LOG, "released"), [AOI_ATTACK_ID]);
});

test("失敗した受付は受付順に数えない", () => {
  const log = observationLogOf("run-failed", [
    pressed(AOI_ATTACK_ID, "aoi"),
    failedAcceptance(AOI_ATTACK_ID, "aoi"),
    pressed(REN_ATTACK_ID, "ren"),
    accepted(REN_ATTACK_ID, "ren"),
  ]);

  assert.deepEqual(attackOrdersOf(log), {
    pressed: [AOI_ATTACK_ID, REN_ATTACK_ID],
    accepted: [REN_ATTACK_ID],
    confirmed: [],
  });
});

test("失敗のあとに受け付けられた攻撃は、受け付けられた位置に並ぶ", () => {
  const log = observationLogOf("run-retried", [
    pressed(AOI_ATTACK_ID, "aoi"),
    failedAcceptance(AOI_ATTACK_ID, "aoi"),
    pressed(REN_ATTACK_ID, "ren"),
    accepted(REN_ATTACK_ID, "ren"),
    pressed(AOI_ATTACK_ID, "aoi"),
    accepted(AOI_ATTACK_ID, "aoi"),
  ]);

  assert.deepEqual(attackOrderAt(log, "accepted"), [REN_ATTACK_ID, AOI_ATTACK_ID]);
});

test("同じ攻撃の再送は、最初に観測した位置だけに並ぶ", () => {
  const log = observationLogOf("run-resent", [
    pressed(AOI_ATTACK_ID, "aoi"),
    pressed(REN_ATTACK_ID, "ren"),
    pressed(AOI_ATTACK_ID, "aoi"),
  ]);

  assert.deepEqual(attackOrderAt(log, "pressed"), [AOI_ATTACK_ID, REN_ATTACK_ID]);
});
