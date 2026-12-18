import assert from "node:assert/strict";
import { test } from "node:test";
import type { Design } from "../src/domain/orders/design.ts";
import type { NodeProvision } from "../src/runner/orders/provisioning/nodeProvision.ts";
import {
  planConnections,
  staleSubscriptions,
  topicArnsAllowedOn,
} from "../src/runner/orders/provisioning/planConnections.ts";
import { AUDIT_QUEUE, FAN_OUT_DESIGN, ORDERS_TOPIC, SHIPPING_QUEUE } from "./design_fixtures.ts";

const queueProvision = (name: string): NodeProvision => ({
  status: "available",
  resource: {
    kind: "sqsQueue",
    resourceName: name,
    queue: { queueUrl: `https://emulator/${name}`, queueArn: `arn:sqs:${name}` },
  },
});
const topicProvision = (name: string): NodeProvision => ({
  status: "available",
  resource: { kind: "snsTopic", resourceName: name, topic: { topicArn: `arn:sns:${name}` } },
});
const FAILED: NodeProvision = { status: "failed", reason: "作成に失敗" };

const ALL_AVAILABLE = new Map([
  [ORDERS_TOPIC.id, topicProvision("orders")],
  [SHIPPING_QUEUE.id, queueProvision("shipping")],
  [AUDIT_QUEUE.id, queueProvision("audit")],
]);

test("利用可能なトピックとキューの接続は購読として計画する", () => {
  assert.deepEqual(planConnections(FAN_OUT_DESIGN, ALL_AVAILABLE), [
    {
      connectionId: "conn0001",
      action: "subscribe",
      topicArn: "arn:sns:orders",
      queue: { queueUrl: "https://emulator/shipping", queueArn: "arn:sqs:shipping" },
    },
    {
      connectionId: "conn0002",
      action: "subscribe",
      topicArn: "arn:sns:orders",
      queue: { queueUrl: "https://emulator/audit", queueArn: "arn:sqs:audit" },
    },
  ]);
});

test("端のノードが失敗・未作成の接続は、そのノードの名前を挙げて見送る", () => {
  const auditFailed = new Map([...ALL_AVAILABLE, [AUDIT_QUEUE.id, FAILED]]);
  const topicMissing = new Map([[SHIPPING_QUEUE.id, queueProvision("shipping")]]);

  assert.deepEqual(
    planConnections(FAN_OUT_DESIGN, auditFailed).map((plan) => plan.action),
    ["subscribe", "refuse"],
  );
  assert.deepEqual(planConnections(FAN_OUT_DESIGN, auditFailed)[1], {
    connectionId: "conn0002",
    action: "refuse",
    reason: "「audit」を利用できないため、接続を反映できません",
  });
  assert.deepEqual(planConnections(FAN_OUT_DESIGN, topicMissing)[0], {
    connectionId: "conn0001",
    action: "refuse",
    reason: "「orders」を利用できないため、接続を反映できません",
  });
});

test("接続ルールで不可の組み合わせは、ルールの理由で見送る", () => {
  const queueToQueue: Design = {
    nodes: [SHIPPING_QUEUE, AUDIT_QUEUE],
    connections: [
      { id: "conn0009", sourceNodeId: SHIPPING_QUEUE.id, targetNodeId: AUDIT_QUEUE.id },
    ],
  };

  const [plan] = planConnections(queueToQueue, ALL_AVAILABLE);

  assert.equal(plan?.action, "refuse");
  assert.match(plan?.action === "refuse" ? plan.reason : "", /別のキューへ自分から送りません/);
});

test("接続の無い構成の計画は空になる", () => {
  assert.deepEqual(
    planConnections({ nodes: [SHIPPING_QUEUE], connections: [] }, ALL_AVAILABLE),
    [],
  );
});

test("topicArnsAllowedOn は、そのキューを購読する計画のトピックだけを返す", () => {
  const plans = planConnections(
    FAN_OUT_DESIGN,
    new Map([...ALL_AVAILABLE, [AUDIT_QUEUE.id, FAILED]]),
  );

  assert.deepEqual(topicArnsAllowedOn(plans, "arn:sqs:shipping"), ["arn:sns:orders"]);
  assert.deepEqual(topicArnsAllowedOn(plans, "arn:sqs:audit"), []);
  assert.deepEqual(topicArnsAllowedOn([], "arn:sqs:shipping"), []);
});

test("staleSubscriptions は、計画に無いキューへの購読だけを返す", () => {
  const plans = planConnections(FAN_OUT_DESIGN, ALL_AVAILABLE).slice(0, 1);
  const shipping = { subscriptionArn: "sub-shipping", queueArn: "arn:sqs:shipping" };
  const audit = { subscriptionArn: "sub-audit", queueArn: "arn:sqs:audit" };

  assert.deepEqual(staleSubscriptions([shipping, audit], plans, "arn:sns:orders"), [audit]);
  assert.deepEqual(staleSubscriptions([shipping], plans, "arn:sns:orders"), []);
  assert.deepEqual(staleSubscriptions([], plans, "arn:sns:orders"), []);
});

test("staleSubscriptions は、別のトピックの計画を残す理由にしない", () => {
  const plans = planConnections(FAN_OUT_DESIGN, ALL_AVAILABLE);
  const shippingOnOtherTopic = { subscriptionArn: "sub-other", queueArn: "arn:sqs:shipping" };

  assert.deepEqual(staleSubscriptions([shippingOnOtherTopic], plans, "arn:sns:returns"), [
    shippingOnOtherTopic,
  ]);
});
