import assert from "node:assert/strict";
import { test } from "node:test";
import type { ApplyResult } from "../src/domain/orders/applyResult.ts";
import { moveNode, removeConnection } from "../src/domain/orders/designEditing.ts";
import {
  configurationKeyOf,
  connectionStatusOf,
  nodeStatusOf,
  type AppliedDesign,
} from "../src/web/orders/design/elementStatus.ts";
import { FAN_OUT_DESIGN } from "./design_fixtures.ts";

const KEY = configurationKeyOf(FAN_OUT_DESIGN);
const RESULT: ApplyResult = {
  nodes: {
    topic001: { status: "available", resourceName: "kumuzu-orders-topic001", resourceArn: "arn:t" },
    queue002: { status: "failed", reason: "作成に失敗" },
  },
  connections: {
    conn0001: { status: "available", subscriptionArn: "arn:s" },
    conn0002: { status: "failed", reason: "購読に失敗" },
  },
};
const APPLIED: AppliedDesign = {
  configurationKey: KEY,
  outcome: { applied: true, result: RESULT },
};

test("今の構成に対する反映結果は、要素ごとの状態になる", () => {
  assert.deepEqual(nodeStatusOf(APPLIED, KEY, "topic001"), {
    state: "available",
    resourceName: "kumuzu-orders-topic001",
  });
  assert.deepEqual(nodeStatusOf(APPLIED, KEY, "queue002"), {
    state: "failed",
    reason: "作成に失敗",
  });
  assert.deepEqual(connectionStatusOf(APPLIED, KEY, "conn0001"), {
    state: "available",
    resourceName: null,
  });
  assert.deepEqual(connectionStatusOf(APPLIED, KEY, "conn0002"), {
    state: "failed",
    reason: "購読に失敗",
  });
});

test("まだ反映していない・結果に載っていない要素は作成中になる", () => {
  assert.deepEqual(nodeStatusOf(null, KEY, "topic001"), { state: "pending" });
  assert.deepEqual(nodeStatusOf(APPLIED, KEY, "queue001"), { state: "pending" });
  assert.deepEqual(connectionStatusOf(APPLIED, KEY, "conn0009"), { state: "pending" });
  assert.deepEqual(nodeStatusOf(APPLIED, KEY, "toString"), { state: "pending" });
});

test("構成が変わったあとは、前の構成の結果を今の状態として使わない", () => {
  const changedKey = configurationKeyOf(removeConnection(FAN_OUT_DESIGN, "conn0002"));

  assert.notEqual(changedKey, KEY);
  assert.deepEqual(nodeStatusOf(APPLIED, changedKey, "topic001"), { state: "pending" });
  assert.deepEqual(connectionStatusOf(APPLIED, changedKey, "conn0001"), { state: "pending" });
});

test("ノードを動かしただけでは、反映結果はそのまま使える", () => {
  const movedKey = configurationKeyOf(moveNode(FAN_OUT_DESIGN, "queue001", { x: 400, y: 20 }));

  assert.equal(movedKey, KEY);
  assert.equal(nodeStatusOf(APPLIED, movedKey, "topic001").state, "available");
});

test("反映の依頼そのものが失敗したら、全要素がその理由で失敗になる", () => {
  const failed: AppliedDesign = {
    configurationKey: KEY,
    outcome: { applied: false, reason: "実行部に接続できません" },
  };

  assert.deepEqual(nodeStatusOf(failed, KEY, "topic001"), {
    state: "failed",
    reason: "実行部に接続できません",
  });
  assert.deepEqual(connectionStatusOf(failed, KEY, "conn0001"), {
    state: "failed",
    reason: "実行部に接続できません",
  });
});
