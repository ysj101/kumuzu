import assert from "node:assert/strict";
import { test } from "node:test";
import { deliveryStage } from "../src/web/orders/guideProgress.ts";
import { ORDERS_TOPIC, SHIPPING_QUEUE } from "./design_fixtures.ts";
import { acceptedInput, failedInput } from "./run_record_fixtures.ts";

test("第2問で有効な直接送信の後だけ配送を再開でき、新しい送信では再び不在になる", () => {
  const input = acceptedInput("1", SHIPPING_QUEUE);
  assert.equal(deliveryStage(undefined, null), "waiting");
  assert.equal(deliveryStage(failedInput("1", SHIPPING_QUEUE), null), "waiting");
  assert.equal(deliveryStage(acceptedInput("1", ORDERS_TOPIC), "1"), "waiting");
  assert.equal(deliveryStage({ ...input, payload: "{}" }, null), "waiting");
  assert.equal(deliveryStage(input, null), "stored");
  assert.equal(deliveryStage(input, "1"), "resumed");
  assert.equal(deliveryStage(acceptedInput("2", SHIPPING_QUEUE), "1"), "stored");
});
