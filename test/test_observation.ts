import assert from "node:assert/strict";
import { test } from "node:test";
import { queueObservationOf } from "../src/domain/orders/observation.ts";
import { AUDIT_QUEUE, ORDERS_TOPIC, SHIPPING_QUEUE } from "./design_fixtures.ts";
import {
  acceptedInput,
  completedReceive,
  failedInput,
  failedReceive,
} from "./run_record_fixtures.ts";

const UNOBSERVED = { state: "unobserved" };

test("履歴が空なら、どのキューも未確認", () => {
  assert.deepEqual(queueObservationOf([], SHIPPING_QUEUE.id), UNOBSERVED);
});

test("発行が受け付けられただけでは、下流のキューは未確認のまま", () => {
  const records = [acceptedInput("1", ORDERS_TOPIC)];

  assert.deepEqual(queueObservationOf(records, SHIPPING_QUEUE.id), UNOBSERVED);
  assert.deepEqual(queueObservationOf(records, AUDIT_QUEUE.id), UNOBSERVED);
});

test("調べたキューだけが観察済みになり、調べていないキューは未確認のまま", () => {
  const shippingReceive = completedReceive("2", SHIPPING_QUEUE, ['{"orderId":"A"}']);
  const records = [acceptedInput("1", ORDERS_TOPIC), shippingReceive];

  assert.deepEqual(queueObservationOf(records, SHIPPING_QUEUE.id), {
    state: "observed",
    receive: shippingReceive,
  });
  assert.deepEqual(queueObservationOf(records, AUDIT_QUEUE.id), UNOBSERVED);
});

test("何も受信しなかった受信も、観察として扱う", () => {
  const emptyReceive = completedReceive("2", AUDIT_QUEUE, []);

  assert.deepEqual(
    queueObservationOf([acceptedInput("1", ORDERS_TOPIC), emptyReceive], AUDIT_QUEUE.id),
    { state: "observed", receive: emptyReceive },
  );
});

test("新しい入力が受け付けられると、それより前の観察は未確認に戻る", () => {
  const records = [
    acceptedInput("1", ORDERS_TOPIC),
    completedReceive("2", SHIPPING_QUEUE, ["A"]),
    acceptedInput("3", ORDERS_TOPIC),
  ];

  assert.deepEqual(queueObservationOf(records, SHIPPING_QUEUE.id), UNOBSERVED);
});

test("失敗した入力は、それまでの観察を未確認に戻さない", () => {
  const shippingReceive = completedReceive("2", SHIPPING_QUEUE, ["A"]);
  const records = [
    acceptedInput("1", ORDERS_TOPIC),
    shippingReceive,
    failedInput("3", ORDERS_TOPIC),
  ];

  assert.deepEqual(queueObservationOf(records, SHIPPING_QUEUE.id), {
    state: "observed",
    receive: shippingReceive,
  });
});

test("失敗した受信は観察にならない", () => {
  const records = [acceptedInput("1", ORDERS_TOPIC), failedReceive("2", SHIPPING_QUEUE)];

  assert.deepEqual(queueObservationOf(records, SHIPPING_QUEUE.id), UNOBSERVED);
});

test("同じキューを続けて調べたら、最後の受信を観察として返す", () => {
  const second = completedReceive("3", SHIPPING_QUEUE, []);
  const records = [
    acceptedInput("1", ORDERS_TOPIC),
    completedReceive("2", SHIPPING_QUEUE, ["A"]),
    second,
  ];

  assert.deepEqual(queueObservationOf(records, SHIPPING_QUEUE.id), {
    state: "observed",
    receive: second,
  });
});

test("入力より前に調べただけのキューも、入力が無ければ観察済み", () => {
  const receive = completedReceive("1", SHIPPING_QUEUE, []);

  assert.deepEqual(queueObservationOf([receive], SHIPPING_QUEUE.id), {
    state: "observed",
    receive,
  });
});
