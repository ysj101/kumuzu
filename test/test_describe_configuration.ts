import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY_DESIGN } from "../src/domain/orders/design.ts";
import { describeConfiguration } from "../src/domain/orders/describeConfiguration.ts";
import { snapshotDesign } from "../src/domain/orders/designSnapshot.ts";
import { FAN_OUT_DESIGN, SHIPPING_QUEUE } from "./design_fixtures.ts";

test("接続は「始点 → 終点」の行になる", () => {
  assert.deepEqual(describeConfiguration(snapshotDesign(FAN_OUT_DESIGN)), [
    "orders（SNS トピック） → shipping（SQS キュー）",
    "orders（SNS トピック） → audit（SQS キュー）",
  ]);
});

test("どこにもつながっていないノードは「接続なし」の行になる", () => {
  const snapshot = snapshotDesign({
    ...FAN_OUT_DESIGN,
    connections: FAN_OUT_DESIGN.connections.slice(0, 1),
  });

  assert.deepEqual(describeConfiguration(snapshot), [
    "orders（SNS トピック） → shipping（SQS キュー）",
    "audit（SQS キュー）：接続なし",
  ]);
  assert.deepEqual(
    describeConfiguration(snapshotDesign({ nodes: [SHIPPING_QUEUE], connections: [] })),
    ["shipping（SQS キュー）：接続なし"],
  );
});

test("空の構成は行を持たない", () => {
  assert.deepEqual(describeConfiguration(snapshotDesign(EMPTY_DESIGN)), []);
});

test("接続の端が構成に無くても、不明として行にする", () => {
  const snapshot = snapshotDesign(FAN_OUT_DESIGN);

  assert.deepEqual(describeConfiguration({ ...snapshot, nodes: [] }), [
    "（不明） → （不明）",
    "（不明） → （不明）",
  ]);
});
