import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assessOrders,
  defaultOrderRoles,
  hasOrderId,
  retainOrderRoles,
} from "../src/domain/orders/assessment.ts";
import { ASSESSMENT_LABEL } from "../src/domain/assessment.ts";
import type { Design } from "../src/domain/orders/design.ts";
import type { InputRecord, ReceiveRecord, RunRecord } from "../src/domain/orders/runRecord.ts";
import { resourceNameOf } from "../src/domain/orders/resourceName.ts";
import { FAN_OUT_DESIGN, ORDERS_TOPIC, SHIPPING_QUEUE, AUDIT_QUEUE } from "./design_fixtures.ts";

// Build plain records without loading the runtime validation dependency.
const snapshot = (design: Design) => ({
  nodes: design.nodes.map((node) => ({ ...node, resourceName: resourceNameOf(node) })),
  connections: design.connections.map(({ sourceNodeId, targetNodeId }) => ({
    sourceNodeId,
    targetNodeId,
  })),
});
const base = (id: string, node = ORDERS_TOPIC) => ({
  id,
  at: "2026-12-19T00:00:00.000Z",
  target: {
    nodeId: node.id,
    kind: node.kind,
    label: node.label,
    resourceName: resourceNameOf(node),
  },
  configuration: snapshot(FAN_OUT_DESIGN),
});
const input = (id = "input1", direct = false): InputRecord => ({
  ...base(id, direct ? SHIPPING_QUEUE : ORDERS_TOPIC),
  kind: "input",
  operation: direct ? "sendMessage" : "publish",
  payload: '{"orderId":"A"}',
  outcome: { status: "accepted", messageId: id },
});
const receive = (sent: InputRecord, audit = false): ReceiveRecord => ({
  ...base(audit ? "audit1" : "delivery1", audit ? AUDIT_QUEUE : SHIPPING_QUEUE),
  kind: "receive",
  outcome: {
    status: "received",
    effect: "removedFromQueue",
    messages: [
      {
        messageId: sent.id,
        payload: sent.payload,
        deliveredBy:
          sent.operation === "publish"
            ? {
                topicArn: `arn:aws:sns:us-east-1:000000000000:${sent.target.resourceName}`,
                publishedMessageId: sent.id,
                connectionId: audit ? "conn0002" : "conn0001",
              }
            : null,
      },
    ],
  },
});
const assess = (records: RunRecord[], design = FAN_OUT_DESIGN) =>
  assessOrders(design, records, defaultOrderRoles(design)).map((result) => result.status);

test("共通状態は4種類を文字で区別する", () => {
  assert.deepEqual(Object.values(ASSESSMENT_LABEL), ["達成", "未達成", "未確認", "評価対象外"]);
});
test("orderId は空でない文字列を持つJSONが必要", () => {
  for (const payload of ["x", "null", "[]", "{}", '{"orderId":1}', '{"orderId":" "}'])
    assert.equal(hasOrderId(payload), false);
  assert.equal(hasOrderId('{"orderId":"A"}'), true);
});
test("SNSの同じ発行を配送、監査の順で受信すると基本・追加が達成", () => {
  const sent = input();
  assert.deepEqual(assess([sent]), ["unobserved", "unobserved"]);
  assert.deepEqual(assess([sent, receive(sent)]), ["achieved", "unobserved"]);
  assert.deepEqual(assess([sent, receive(sent), receive(sent, true)]), ["achieved", "achieved"]);
  assert.deepEqual(assess([sent, receive(sent, true), receive(sent)]), ["achieved", "unmet"]);
});
test("SQS直接送信はメッセージIDと本文を照合し基本のみ達成", () => {
  const sent = input("direct1", true);
  assert.deepEqual(assess([sent, receive(sent)]), ["achieved", "unmet"]);
  assert.equal(assess([sent, receive(input("other", true))])[0], "unmet");
});
test("受信失敗は未確認、空や不一致は未達成、再受信で更新", () => {
  const sent = input();
  const empty: ReceiveRecord = {
    ...receive(sent),
    outcome: { status: "received", effect: "removedFromQueue", messages: [] },
  };
  const failed: ReceiveRecord = {
    ...receive(sent),
    outcome: { status: "failed", reason: "offline" },
  };
  assert.equal(assess([sent, failed])[0], "unobserved");
  assert.equal(assess([sent, empty])[0], "unmet");
  assert.equal(assess([sent, receive(input("different"))])[0], "unmet");
  assert.equal(assess([sent, empty, receive(sent)])[0], "achieved");
  assert.equal(assess([sent, receive(sent), empty])[0], "unmet");
});
test("最後の入力と本文・現在の購読経路だけを照合する", () => {
  const sent = input();
  assert.equal(assess([sent, input("new"), receive(sent)])[0], "unmet");
  assert.equal(assess([{ ...sent, payload: "{}" }, receive(sent)])[0], "unmet");
  const wrongBody = receive(sent);
  assert.equal(wrongBody.outcome.status, "received");
  if (wrongBody.outcome.status === "received") {
    const message = wrongBody.outcome.messages[0];
    assert.ok(message);
    message.payload = '{"orderId":"B"}';
  }
  assert.equal(assess([sent, wrongBody])[0], "unmet");
  const wrongRoute = receive(sent);
  assert.equal(wrongRoute.outcome.status, "received");
  if (wrongRoute.outcome.status === "received") {
    const message = wrongRoute.outcome.messages[0];
    assert.ok(message?.deliveredBy);
    message.deliveredBy.connectionId = "removed";
  }
  assert.equal(assess([sent, wrongRoute])[0], "unmet");
  assert.equal(
    assess([sent, receive(sent)], { ...FAN_OUT_DESIGN, connections: [] })[0],
    "unobserved",
  );
  const renamed = {
    ...FAN_OUT_DESIGN,
    nodes: FAN_OUT_DESIGN.nodes.map((node) => ({ ...node, label: "changed" })),
  };
  assert.equal(assess([sent, receive(sent)], renamed)[0], "unobserved");
});
test("既定の役割も一度配置したIDを保持し、削除後に別キューへ振り替えない", () => {
  const selected = retainOrderRoles(FAN_OUT_DESIGN, {});
  assert.deepEqual(selected, { delivery: SHIPPING_QUEUE.id, audit: AUDIT_QUEUE.id });
  const deleted = {
    ...FAN_OUT_DESIGN,
    nodes: FAN_OUT_DESIGN.nodes.filter((node) => node.id !== SHIPPING_QUEUE.id),
  };
  assert.deepEqual(retainOrderRoles(deleted, selected), selected);
  assert.equal(retainOrderRoles(FAN_OUT_DESIGN, { delivery: null }).delivery, null);
});

test("役割はIDで選び、未配置・削除・同じ要素の兼任では達成しない", () => {
  const sent = input();
  const records = [sent, receive(sent), receive(sent, true)];
  for (const roles of [
    { delivery: null, audit: null },
    { delivery: "deleted", audit: AUDIT_QUEUE.id },
    { delivery: SHIPPING_QUEUE.id, audit: SHIPPING_QUEUE.id },
  ]) {
    assert.ok(
      assessOrders(FAN_OUT_DESIGN, records, roles).every((result) => result.status !== "achieved"),
    );
  }
  const duplicateNames = {
    ...FAN_OUT_DESIGN,
    nodes: FAN_OUT_DESIGN.nodes.map((node) => ({ ...node, label: "same" })),
  };
  assert.deepEqual(defaultOrderRoles(duplicateNames), {
    delivery: SHIPPING_QUEUE.id,
    audit: AUDIT_QUEUE.id,
  });
});
