import assert from "node:assert/strict";
import { test } from "node:test";
import { assessOrders, hasOrderId } from "../src/domain/orders/assessment.ts";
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
  assessOrders(design, records, { delivery: SHIPPING_QUEUE.id, audit: AUDIT_QUEUE.id }, true).map(
    (result) => result.status,
  );

test("共通状態は4種類を文字で区別する", () => {
  assert.deepEqual(Object.values(ASSESSMENT_LABEL), ["達成", "未達成", "未確認", "評価対象外"]);
});
test("orderId は空でない文字列を持つJSONが必要", () => {
  for (const payload of ["x", "null", "[]", "{}", '{"orderId":1}', '{"orderId":" "}'])
    assert.equal(hasOrderId(payload), false);
  assert.equal(hasOrderId('{"orderId":"A"}'), true);
});
test("監査を停止せず同じ発行を順に受信しても基本だけ達成", () => {
  const sent = input();
  assert.deepEqual(assess([sent]), ["unobserved", "unobserved"]);
  assert.deepEqual(assess([sent, receive(sent)]), ["achieved", "unmet"]);
  assert.deepEqual(assess([sent, receive(sent), receive(sent, true)]), ["achieved", "unmet"]);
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
  assert.equal(assess([sent, receive(sent), empty])[0], "achieved");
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
test("監査と同じIDでも基本要件だけは独立して判定する", () => {
  const sent = input();
  const roles = { delivery: SHIPPING_QUEUE.id, audit: SHIPPING_QUEUE.id };
  const records = [sent, receive(sent)];
  assert.deepEqual(
    assessOrders(FAN_OUT_DESIGN, records, roles).map((a) => a.status),
    ["achieved"],
  );
  assert.deepEqual(
    assessOrders(FAN_OUT_DESIGN, records, roles, true).map((a) => a.status),
    ["achieved", "unmet"],
  );
  for (const delivery of [null, "deleted"])
    assert.equal(
      assessOrders(FAN_OUT_DESIGN, records, { delivery, audit: null })[0]?.status,
      "unobserved",
    );
});

test("監査用のキュー追加は配送の証拠を消さず、別の配送経路では流用しない", () => {
  const configuration = snapshot({
    nodes: [ORDERS_TOPIC, SHIPPING_QUEUE],
    connections: FAN_OUT_DESIGN.connections.slice(0, 1),
  });
  const sent = { ...input(), configuration };
  const received = { ...receive(sent), configuration };
  assert.deepEqual(assess([sent, received]), ["achieved", "unobserved"]);
  assert.equal(assess([sent, received, input("next")])[0], "unobserved");
  assert.notEqual(
    assess([sent, received], {
      ...FAN_OUT_DESIGN,
      connections: FAN_OUT_DESIGN.connections.map((c) => ({ ...c, id: "new" })),
    })[0],
    "achieved",
  );
});
test("停止中の発行・配送と再開後の監査だけを達成とし、後の空受信でも維持する", () => {
  const sent = input();
  const shipping = receive(sent);
  const audit = receive(sent, true);
  const roles = { delivery: SHIPPING_QUEUE.id, audit: AUDIT_QUEUE.id };
  const records = [sent, shipping, audit];
  const check = (
    start: number,
    end: number | null,
    events: RunRecord[] = records,
    queueId = roles.audit,
  ) => assessOrders(FAN_OUT_DESIGN, events, roles, true, [{ queueId, start, end }])[1]?.status;
  assert.equal(check(0, 2), "achieved");
  assert.equal(check(0, null, [sent, shipping]), "unobserved");
  assert.equal(check(0, 2, [sent, shipping]), "unobserved");
  assert.equal(check(1, 2), "unmet");
  assert.equal(check(0, 1), "unmet");
  assert.equal(check(0, 3), "unmet");
  assert.equal(check(0, 2, records, roles.delivery), "unmet");
  assert.equal(check(0, 2, [sent, shipping, receive(input("other"), true)]), "unmet");
  const empty: ReceiveRecord["outcome"] = {
    status: "received",
    effect: "removedFromQueue",
    messages: [],
  };
  assert.equal(
    check(0, 2, [...records, { ...shipping, outcome: empty }, { ...audit, outcome: empty }]),
    "achieved",
  );
});
