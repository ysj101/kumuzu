import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isDelivering,
  reconciliationOf,
  type SubscriptionRecord,
} from "../src/browserAws/subscriptionReconciliation.ts";

const ORDERS = "arn:aws:sns:us-east-1:123456789012:orders";
const RETURNS = "arn:aws:sns:us-east-1:123456789012:returns";
const SHIPPING = "arn:aws:sqs:us-east-1:123456789012:shipping";
const AUDIT = "arn:aws:sqs:us-east-1:123456789012:audit";

const record = (
  topicArn: string,
  queueArn: string,
  activeArn: string | null,
): SubscriptionRecord => ({
  subscriptionArn: `${topicArn}:${queueArn}`,
  topicArn,
  queueArn,
  activeArn,
});

test("購読した組は、そのキューがそのトピックを許可しているときだけ届く", () => {
  const allowances = new Map([[SHIPPING, new Set([ORDERS])]]);

  assert.equal(isDelivering({ topicArn: ORDERS, queueArn: SHIPPING }, allowances), true);
  assert.equal(isDelivering({ topicArn: RETURNS, queueArn: SHIPPING }, allowances), false);
  assert.equal(isDelivering({ topicArn: ORDERS, queueArn: AUDIT }, allowances), false);
  assert.equal(isDelivering({ topicArn: ORDERS, queueArn: SHIPPING }, new Map()), false);
  assert.equal(
    isDelivering({ topicArn: ORDERS, queueArn: SHIPPING }, new Map([[SHIPPING, new Set()]])),
    false,
  );
});

test("許可されて張っていない組を張り、許可が無いのに張っている組を外し、それ以外は触らない", () => {
  const records = [
    record(ORDERS, SHIPPING, null),
    record(ORDERS, AUDIT, "moto:audit"),
    record(RETURNS, SHIPPING, "moto:returns"),
    record(RETURNS, AUDIT, null),
  ];
  const allowances = new Map([
    [SHIPPING, new Set([ORDERS, RETURNS])],
    [AUDIT, new Set<string>()],
  ]);

  const { activate, deactivate } = reconciliationOf(records, allowances);

  assert.deepEqual(activate, [record(ORDERS, SHIPPING, null)]);
  assert.deepEqual(deactivate, [record(ORDERS, AUDIT, "moto:audit")]);
});

test("購読が無ければ何もしない。許可だけでは張らない", () => {
  assert.deepEqual(reconciliationOf([], new Map([[SHIPPING, new Set([ORDERS])]])), {
    activate: [],
    deactivate: [],
  });
});

test("張り終えた状態をもう一度照らしても、何もしない", () => {
  const allowances = new Map([[SHIPPING, new Set([ORDERS])]]);
  const settled = [record(ORDERS, SHIPPING, "moto:shipping"), record(ORDERS, AUDIT, null)];

  assert.deepEqual(reconciliationOf(settled, allowances), { activate: [], deactivate: [] });
});
