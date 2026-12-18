import assert from "node:assert/strict";
import { test } from "node:test";
import { designSchema, EMPTY_DESIGN, findNode } from "../src/domain/orders/design.ts";
import { FAN_OUT_DESIGN, nodeOf, ORDERS_TOPIC, SHIPPING_QUEUE } from "./design_fixtures.ts";

test("designSchema は空の構成と配信の構成を受け入れる", () => {
  assert.equal(designSchema.safeParse(EMPTY_DESIGN).success, true);
  assert.equal(designSchema.safeParse(FAN_OUT_DESIGN).success, true);
});

test("designSchema は同じ ID のノードを拒否する", () => {
  const result = designSchema.safeParse({
    nodes: [SHIPPING_QUEUE, { ...SHIPPING_QUEUE, label: "other" }],
    connections: [],
  });

  assert.equal(result.success, false);
});

test("designSchema はノードと同じ ID の接続を拒否する", () => {
  const result = designSchema.safeParse({
    nodes: [ORDERS_TOPIC, SHIPPING_QUEUE],
    connections: [
      { id: ORDERS_TOPIC.id, sourceNodeId: ORDERS_TOPIC.id, targetNodeId: SHIPPING_QUEUE.id },
    ],
  });

  assert.equal(result.success, false);
});

test("designSchema は図に無いノードへの接続を拒否する", () => {
  const result = designSchema.safeParse({
    nodes: [ORDERS_TOPIC],
    connections: [{ id: "conn0001", sourceNodeId: ORDERS_TOPIC.id, targetNodeId: "gone0001" }],
  });

  assert.equal(result.success, false);
});

test("designSchema はリソース名に使えない ID を拒否する", () => {
  const invalidIds = ["", "abc", "UPPER001", "with-hyphen", "a".repeat(17), "日本語のID"];

  invalidIds.forEach((id) => {
    const result = designSchema.safeParse({
      nodes: [nodeOf(id, "sqsQueue", "q")],
      connections: [],
    });
    assert.equal(result.success, false, id);
  });
});

test("designSchema は未知のサービス種別と欠けた項目を拒否する", () => {
  const unknownKind = { ...SHIPPING_QUEUE, kind: "lambdaFunction" };

  assert.equal(designSchema.safeParse({ nodes: [unknownKind], connections: [] }).success, false);
  assert.equal(designSchema.safeParse({ nodes: [] }).success, false);
  assert.equal(designSchema.safeParse(null).success, false);
});

test("findNode は ID の一致するノードだけを返す", () => {
  assert.equal(findNode(FAN_OUT_DESIGN, SHIPPING_QUEUE.id), SHIPPING_QUEUE);
  assert.equal(findNode(FAN_OUT_DESIGN, "gone0001"), undefined);
  assert.equal(findNode(EMPTY_DESIGN, SHIPPING_QUEUE.id), undefined);
});
