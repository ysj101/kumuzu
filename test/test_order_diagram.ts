import { test } from "node:test";
import assert from "node:assert/strict";
import {
  connectServices,
  placeService,
  orderRoute,
  messaging,
  type Diagram,
} from "../src/domain/orders/diagram.ts";
import { moveNode, removeNode, removeConnection } from "../src/domain/orders/designEditing.ts";
import { designSchema, EMPTY_DESIGN } from "../src/domain/orders/design.ts";

const pair = placeService(
  placeService(EMPTY_DESIGN, "database", "rds", undefined, 1),
  "server01",
  "ec2",
  undefined,
  1,
);
function link(diagram: Diagram, from: string, to: string) {
  const result = connectServices(diagram, from + to, from, to);
  assert.ok(result.connected);
  return result.design;
}
test("注文の保存には受付先と、そのサーバーからDBへの接続が必要。配置順や座標は問わない", () => {
  assert.equal(orderRoute(pair, "server01").database, undefined);
  assert.equal(connectServices(pair, "reverse1", "database", "server01").connected, false);
  const connected = link(pair, "server01", "database");
  assert.equal(orderRoute(connected, null).database, undefined);
  const moved = moveNode(connected, "database", { x: 11, y: 5 });
  assert.equal(orderRoute(moved, "server01").database?.id, "database");
  assert.equal(orderRoute(removeNode(connected, "database"), "server01").database, undefined);
  assert.deepEqual(messaging(connected), EMPTY_DESIGN);
});
test("保存先を残して配送経路を切り替え、エミュレーターには購読だけを渡す", () => {
  let d = link(pair, "server01", "database");
  d = placeService(d, "shipping", "sqsQueue", undefined, 2);
  d = link(d, "server01", "shipping");
  assert.equal(orderRoute(d, "server01").recipient?.id, "shipping");
  d = placeService(d, "topic001", "snsTopic", undefined, 3);
  assert.equal(connectServices(d, "conflict", "server01", "topic001").connected, false);
  d = removeConnection(d, "server01shipping");
  d = link(d, "server01", "topic001");
  d = link(d, "topic001", "shipping");
  const route = orderRoute(d, "server01");
  assert.equal(route.database?.id, "database");
  assert.equal(route.recipient?.id, "topic001");
  const projected = designSchema.parse(messaging(d));
  assert.deepEqual(
    projected.nodes.map((n) => n.kind),
    ["sqsQueue", "snsTopic"],
  );
  assert.equal(projected.connections.length, 1);
  assert.equal(projected.connections[0]?.sourceNodeId, "topic001");
});
