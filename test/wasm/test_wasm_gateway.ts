import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { z } from "zod";

import type { MessagingGateway, QueueRef } from "../../src/runner/messagingGateway.ts";
import { describeGatewayContract } from "../gateway_contract.ts";
import { browserWasmGateway } from "./node_wasm.ts";

const notificationSchema = z.object({ Message: z.string() });

const uniqueName = (purpose: string): string => `wasm-${purpose}-${randomUUID().slice(0, 8)}`;

const deliveredTo = async (gateway: MessagingGateway, queue: QueueRef): Promise<string[]> =>
  (await gateway.receiveAndDelete(queue.queueUrl)).map(
    ({ body }) => notificationSchema.parse(JSON.parse(body)).Message,
  );

describeGatewayContract("ブラウザ内の Wasm", browserWasmGateway);

test("二つのキューのうち片方の許可を外すと、その側の購読は残って通知だけが止まり、許可し直すと次の注文が 1 件届く", async () => {
  const gateway = browserWasmGateway();
  const { topicArn } = await gateway.ensureTopic(uniqueName("orders"));
  const shippingName = uniqueName("shipping");
  const shipping = await gateway.ensureQueue(shippingName);
  const audit = await gateway.ensureQueue(uniqueName("audit"));
  await gateway.allowTopicsToSend(shipping, [topicArn]);
  await gateway.allowTopicsToSend(audit, [topicArn]);
  const subscribed = [
    await gateway.subscribe(topicArn, shipping.queueArn),
    await gateway.subscribe(topicArn, audit.queueArn),
  ];

  await gateway.allowTopicsToSend(audit, []);
  assert.deepEqual(await gateway.ensureQueue(shippingName), shipping);
  await gateway.publish(topicArn, "while-revoked");

  assert.deepEqual(new Set(await gateway.listSubscriptions(topicArn)), new Set(subscribed));
  assert.deepEqual(await deliveredTo(gateway, shipping), ["while-revoked"]);
  assert.deepEqual(await deliveredTo(gateway, audit), []);

  await gateway.allowTopicsToSend(audit, [topicArn]);
  await gateway.publish(topicArn, "after-reallow");

  assert.deepEqual(new Set(await gateway.listSubscriptions(topicArn)), new Set(subscribed));
  assert.deepEqual(await deliveredTo(gateway, shipping), ["after-reallow"]);
  assert.deepEqual(await deliveredTo(gateway, audit), ["after-reallow"]);
});

test("許可より先に購読しても、許可した時点から届く。購読を解除すると、許可を戻しても届かない", async () => {
  const gateway = browserWasmGateway();
  const { topicArn } = await gateway.ensureTopic(uniqueName("orders"));
  const shippingName = uniqueName("shipping");
  const shipping = await gateway.ensureQueue(shippingName);
  const { subscriptionArn } = await gateway.subscribe(topicArn, shipping.queueArn);

  await gateway.publish(topicArn, "before-allow");
  await gateway.allowTopicsToSend(shipping, [topicArn]);
  await gateway.publish(topicArn, "after-allow");
  assert.deepEqual(await deliveredTo(gateway, shipping), ["after-allow"]);

  await gateway.unsubscribe(subscriptionArn);
  await gateway.allowTopicsToSend(shipping, []);
  await gateway.allowTopicsToSend(shipping, [topicArn]);
  await gateway.publish(topicArn, "after-unsubscribe");
  assert.deepEqual(await deliveredTo(gateway, shipping), []);
  assert.deepEqual(await gateway.listSubscriptions(topicArn), []);
});
