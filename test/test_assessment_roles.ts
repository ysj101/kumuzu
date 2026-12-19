import assert from "node:assert/strict";
import { test } from "node:test";
import { orderChoices } from "../src/domain/orders/roles.ts";
import { databaseChoices, databaseRoleProblem } from "../src/domain/privateDatabase/roles.ts";
import {
  FAN_OUT_DESIGN as design,
  ORDERS_TOPIC as topic,
  SHIPPING_QUEUE as shipping,
  AUDIT_QUEUE as audit,
} from "./design_fixtures.ts";
import {
  PRIVATE_DATABASE_CONFIGURATION as configuration,
  WEB_SERVER as web,
  DATABASE_SERVER as db,
  INTERNET,
  FROM_INTERNET,
  connectionOf,
  fromInstance,
} from "./private_database_fixtures.ts";

test("接続先のキューだけを候補にし、候補が増えても以前の自動設定を引き継がない", () => {
  assert.equal(orderChoices(design, null, {}, false).delivery.id, null);
  const direct = orderChoices(design, shipping.id, {}, true);
  assert.equal(direct.delivery.id, shipping.id);
  assert.equal(direct.audit.id, null);
  const single = orderChoices(
    { ...design, connections: design.connections.slice(0, 1) },
    topic.id,
    {},
    false,
  );
  assert.equal(single.delivery.id, shipping.id);
  assert.equal(
    orderChoices(design, topic.id, { delivery: single.delivery.manual }, false).delivery.id,
    null,
  );
  assert.equal(
    orderChoices(design, topic.id, { delivery: shipping.id }, false).audit.candidates.length,
    0,
  );
  const third = { ...audit, id: "third" };
  const many = {
    nodes: [...design.nodes, third].map((node) => ({ ...node, label: "同名" })),
    connections: [
      ...design.connections,
      { id: "link", sourceNodeId: topic.id, targetNodeId: third.id },
    ],
  };
  const selected = { delivery: shipping.id, audit: third.id };
  const roles = orderChoices(many, topic.id, selected, true);
  assert.equal(roles.delivery.manual, shipping.id);
  assert.equal(roles.audit.manual, third.id);
  assert.equal(roles.audit.candidates.length, 2);
  const changed = orderChoices(design, topic.id, selected, true);
  assert.equal(changed.audit.manual, null);
  assert.equal(changed.audit.id, audit.id);
});
test("WebとDBは接続元、ポート、要素IDで区別し、兼任や無効な指定は認めない", () => {
  assert.equal(databaseChoices(configuration).web.id, null);
  const db2 = { ...db, id: "other" };
  const connected = {
    ...configuration,
    internet: INTERNET,
    elements: [...configuration.elements, db2],
    connections: [
      connectionOf("a", FROM_INTERNET, web.id, 443),
      connectionOf("b", fromInstance(web.id), db.id, 5432),
    ],
  };
  assert.equal(databaseChoices(connected).web.id, web.id);
  assert.equal(databaseChoices(connected).database.id, db.id);
  const many = {
    ...connected,
    connections: [...connected.connections, connectionOf("c", fromInstance(web.id), db2.id, 5432)],
  };
  assert.equal(databaseChoices(many).database.id, null);
  assert.equal(databaseChoices(many, { databaseId: db2.id }).database.manual, db2.id);
  assert.equal(databaseChoices(connected, { databaseId: db2.id }).database.manual, null);
  for (const webId of [null, "deleted", db.id])
    assert.notEqual(databaseRoleProblem(configuration, { webId, databaseId: db.id }), null);
});
