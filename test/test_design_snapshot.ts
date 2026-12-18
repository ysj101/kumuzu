import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY_DESIGN, type Design } from "../src/domain/orders/design.ts";
import { isSameConfiguration, snapshotDesign } from "../src/domain/orders/designSnapshot.ts";
import { AUDIT_QUEUE, FAN_OUT_DESIGN, ORDERS_TOPIC, SHIPPING_QUEUE } from "./design_fixtures.ts";

const changed = (change: (design: Design) => Design): boolean =>
  !isSameConfiguration(snapshotDesign(FAN_OUT_DESIGN), snapshotDesign(change(FAN_OUT_DESIGN)));

test("snapshotDesign はノードにリソース名を付け、座標を含めない", () => {
  const snapshot = snapshotDesign({ nodes: [SHIPPING_QUEUE], connections: [] });

  assert.deepEqual(snapshot, {
    nodes: [
      {
        id: "queue001",
        kind: "sqsQueue",
        label: "shipping",
        resourceName: "kumuzu-shipping-queue001",
      },
    ],
    connections: [],
  });
});

test("座標だけを変えても同じ構成と判定する", () => {
  assert.equal(
    changed((design) => ({
      ...design,
      nodes: design.nodes.map((node) => ({ ...node, position: { x: 999, y: -5 } })),
    })),
    false,
  );
});

test("要素の並び順と接続線の ID が違っても同じ構成と判定する", () => {
  assert.equal(
    changed((design) => ({
      nodes: [...design.nodes].reverse(),
      connections: [...design.connections]
        .reverse()
        .map((connection, index) => ({ ...connection, id: `renamed${index}` })),
    })),
    false,
  );
});

test("接続の追加・削除・向きの変更は別の構成と判定する", () => {
  assert.equal(
    changed((design) => ({ ...design, connections: design.connections.slice(0, 1) })),
    true,
  );
  assert.equal(
    changed((design) => ({
      ...design,
      connections: [
        ...design.connections,
        { id: "conn0003", sourceNodeId: SHIPPING_QUEUE.id, targetNodeId: AUDIT_QUEUE.id },
      ],
    })),
    true,
  );
  assert.equal(
    changed((design) => ({
      ...design,
      connections: design.connections.map((connection) => ({
        ...connection,
        sourceNodeId: connection.targetNodeId,
        targetNodeId: connection.sourceNodeId,
      })),
    })),
    true,
  );
});

test("ノードの追加・削除・名前の変更は別の構成と判定する", () => {
  assert.equal(
    changed(() => ({ nodes: [ORDERS_TOPIC, SHIPPING_QUEUE], connections: [] })),
    true,
  );
  assert.equal(
    changed((design) => ({
      ...design,
      nodes: design.nodes.map((node) =>
        node.id === AUDIT_QUEUE.id ? { ...node, label: "audit-v2" } : node,
      ),
    })),
    true,
  );
});

test("空の構成どうしは同じ構成と判定する", () => {
  assert.equal(
    isSameConfiguration(snapshotDesign(EMPTY_DESIGN), snapshotDesign(EMPTY_DESIGN)),
    true,
  );
  assert.equal(
    isSameConfiguration(snapshotDesign(EMPTY_DESIGN), snapshotDesign(FAN_OUT_DESIGN)),
    false,
  );
});

test("snapshotDesign は元の構成を書き換えない", () => {
  const before = structuredClone(FAN_OUT_DESIGN);
  const reversed: Design = { ...FAN_OUT_DESIGN, nodes: [...FAN_OUT_DESIGN.nodes].reverse() };
  const reversedBefore = structuredClone(reversed);

  snapshotDesign(reversed);

  assert.deepEqual(reversed, reversedBefore);
  assert.deepEqual(FAN_OUT_DESIGN, before);
});
