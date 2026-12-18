import assert from "node:assert/strict";
import { test } from "node:test";
import { designSchema, EMPTY_DESIGN, type Design } from "../src/domain/orders/design.ts";
import {
  addNode,
  connectNodes,
  defaultLabelOf,
  moveNode,
  nextNodePosition,
  removeConnection,
  removeNode,
  renameNode,
} from "../src/domain/orders/designEditing.ts";
import { isSameConfiguration, snapshotDesign } from "../src/domain/orders/designSnapshot.ts";
import { AUDIT_QUEUE, FAN_OUT_DESIGN, ORDERS_TOPIC, SHIPPING_QUEUE } from "./design_fixtures.ts";

const NODES_ONLY: Design = { ...FAN_OUT_DESIGN, connections: [] };

test("addNode は種別ごとの既定の名前と、空いている位置でノードを足す", () => {
  const one = addNode(EMPTY_DESIGN, "node0001", "sqsQueue");
  const two = addNode(one, "node0002", "sqsQueue");
  const three = addNode(two, "node0003", "snsTopic");

  assert.deepEqual(
    three.nodes.map((node) => [node.id, node.kind, node.label]),
    [
      ["node0001", "sqsQueue", "queue-1"],
      ["node0002", "sqsQueue", "queue-2"],
      ["node0003", "snsTopic", "topic-1"],
    ],
  );
  assert.equal(new Set(three.nodes.map((node) => JSON.stringify(node.position))).size, 3);
  assert.equal(designSchema.safeParse(three).success, true);
  assert.deepEqual(EMPTY_DESIGN, { nodes: [], connections: [] });
});

test("defaultLabelOf は、すでに使われている名前を避ける", () => {
  const renamed = renameNode(addNode(EMPTY_DESIGN, "node0001", "sqsQueue"), "node0001", "queue-2");

  assert.equal(defaultLabelOf(renamed, "sqsQueue"), "queue-1");
  assert.equal(defaultLabelOf(addNode(renamed, "node0002", "sqsQueue"), "sqsQueue"), "queue-3");
});

test("nextNodePosition は、外したノードの空きを再利用し、動かしたノードとは重ならない", () => {
  const three = ["node0001", "node0002", "node0003"].reduce(
    (design, id) => addNode(design, id, "sqsQueue"),
    EMPTY_DESIGN,
  );
  const secondRow = three.nodes[1]?.position;
  const firstMovedAway = moveNode(three, "node0001", { x: 100, y: 500 });

  assert.deepEqual(nextNodePosition(removeNode(three, "node0002"), "sqsQueue"), secondRow);
  assert.deepEqual(nextNodePosition(firstMovedAway, "sqsQueue"), three.nodes[0]?.position);
});

test("トピックは左の列、キューは右の列に、それぞれ上から並ぶ", () => {
  const design = [
    ["node0001", "sqsQueue"] as const,
    ["node0002", "snsTopic"] as const,
    ["node0003", "sqsQueue"] as const,
  ].reduce((current, [id, kind]) => addNode(current, id, kind), EMPTY_DESIGN);
  const [firstQueue, topic, secondQueue] = design.nodes.map((node) => node.position);

  assert.ok((topic?.x ?? 0) < (firstQueue?.x ?? 0));
  assert.equal(topic?.y, firstQueue?.y);
  assert.equal(secondQueue?.x, firstQueue?.x);
  assert.ok((secondQueue?.y ?? 0) > (firstQueue?.y ?? 0));
});

test("renameNode は前後の空白を落として名前を変え、他のノードに触れない", () => {
  const renamed = renameNode(NODES_ONLY, SHIPPING_QUEUE.id, "  delivery  ");

  assert.deepEqual(
    renamed.nodes.map((node) => node.label),
    ["orders", "delivery", "audit"],
  );
  assert.deepEqual(renameNode(NODES_ONLY, "gone0001", "x"), NODES_ONLY);
});

test("moveNode は座標だけを変え、構成としては同じまま。負の座標は 0 に寄せる", () => {
  const moved = moveNode(FAN_OUT_DESIGN, SHIPPING_QUEUE.id, { x: -20, y: 300 });

  assert.deepEqual(moved.nodes[1]?.position, { x: 0, y: 300 });
  assert.equal(isSameConfiguration(snapshotDesign(moved), snapshotDesign(FAN_OUT_DESIGN)), true);
});

test("removeNode は、そのノードにつながる接続も外す", () => {
  const withoutAudit = removeNode(FAN_OUT_DESIGN, AUDIT_QUEUE.id);
  const withoutTopic = removeNode(FAN_OUT_DESIGN, ORDERS_TOPIC.id);

  assert.deepEqual(
    withoutAudit.connections.map((connection) => connection.id),
    ["conn0001"],
  );
  assert.deepEqual(withoutTopic.connections, []);
  assert.equal(designSchema.safeParse(withoutTopic).success, true);
  assert.deepEqual(removeNode(FAN_OUT_DESIGN, "gone0001"), FAN_OUT_DESIGN);
});

test("connectNodes は、実行できる組み合わせだけを接続として足す", () => {
  const attempt = connectNodes(NODES_ONLY, "conn0001", ORDERS_TOPIC.id, SHIPPING_QUEUE.id);

  assert.equal(attempt.connected, true);
  assert.deepEqual(attempt.connected ? attempt.design.connections : [], [
    { id: "conn0001", sourceNodeId: ORDERS_TOPIC.id, targetNodeId: SHIPPING_QUEUE.id },
  ]);
  assert.deepEqual(NODES_ONLY.connections, []);
});

test("connectNodes は、実行できない組み合わせ・重複・図に無い相手を理由つきで断る", () => {
  const refused: [Design, string, string, RegExp][] = [
    [NODES_ONLY, SHIPPING_QUEUE.id, AUDIT_QUEUE.id, /別のキューへ自分から送りません/],
    [NODES_ONLY, SHIPPING_QUEUE.id, ORDERS_TOPIC.id, /自動で転送する仕組みはありません/],
    [NODES_ONLY, ORDERS_TOPIC.id, ORDERS_TOPIC.id, /同じ要素どうし/],
    [NODES_ONLY, ORDERS_TOPIC.id, "gone0001", /図にありません/],
    [FAN_OUT_DESIGN, ORDERS_TOPIC.id, SHIPPING_QUEUE.id, /すでに接続されています/],
  ];

  refused.forEach(([design, sourceNodeId, targetNodeId, reason]) => {
    const attempt = connectNodes(design, "conn0009", sourceNodeId, targetNodeId);
    assert.equal(attempt.connected, false);
    assert.match(attempt.connected ? "" : attempt.reason, reason);
  });
});

test("removeConnection は指定した接続だけを外す", () => {
  assert.deepEqual(
    removeConnection(FAN_OUT_DESIGN, "conn0001").connections.map((connection) => connection.id),
    ["conn0002"],
  );
  assert.deepEqual(removeConnection(FAN_OUT_DESIGN, "gone0001"), FAN_OUT_DESIGN);
});
