import assert from "node:assert/strict";
import { test } from "node:test";
import { guideStep } from "../src/web/orders/guideProgress.ts";
import type { DesignApplication } from "../src/web/orders/design/useAppliedDesign.ts";
import { FAN_OUT_DESIGN, ORDERS_TOPIC, SHIPPING_QUEUE, AUDIT_QUEUE } from "./design_fixtures.ts";
import { acceptedInput, completedReceive, failedInput } from "./run_record_fixtures.ts";
import { resourceNameOf } from "../src/domain/orders/resourceName.ts";
import type { RunRecord } from "../src/domain/orders/runRecord.ts";

const application: DesignApplication = {
  configurationKey: "current",
  retry: () => {},
  applied: {
    configurationKey: "current",
    outcome: {
      applied: true,
      result: {
        nodes: {},
        connections: { conn0001: { status: "available", subscriptionArn: "arn:subscription" } },
      },
    },
  },
};
const step = (...records: RunRecord[]) =>
  guideStep(FAN_OUT_DESIGN, records, application, null, ORDERS_TOPIC.id);
test("キューへの直接送信・失敗・別経路からの同じ本文ではガイドを完了しない", () => {
  const input = acceptedInput("1", ORDERS_TOPIC);
  assert.equal(step(acceptedInput("2", SHIPPING_QUEUE)), "publish");
  assert.equal(step(failedInput("3", ORDERS_TOPIC)), "publish");
  assert.equal(step(input, completedReceive("4", SHIPPING_QUEUE, [])), "publish");
  const received = completedReceive("5", SHIPPING_QUEUE, [input.payload]);
  assert.equal(step(input, received), "publish");
  assert.ok(received.outcome.status === "received");
  const message = received.outcome.messages[0];
  assert.ok(message);
  message.deliveredBy = {
    topicArn: `arn:aws:sns:us-east-1:000000000000:${resourceNameOf(ORDERS_TOPIC)}`,
    publishedMessageId: "message-1",
    connectionId: "conn0001",
  };
  assert.equal(
    step(input, { ...received, target: { ...received.target, nodeId: AUDIT_QUEUE.id } }),
    "receive",
  );
  assert.equal(step(input, acceptedInput("6", ORDERS_TOPIC), received), "publish");
  assert.equal(step(input, received), "complete");
  message.deliveredBy.connectionId = "oldconnection";
  assert.equal(step(input, received), "publish");
});

test("注文IDなしと旧構成の記録では完了せず再発行できる", () => {
  const sent = acceptedInput("7", ORDERS_TOPIC);
  assert.equal(step({ ...sent, payload: "{}" }), "publish");
  assert.equal(
    step({ ...sent, configuration: { ...sent.configuration, connections: [] } }),
    "publish",
  );
});
