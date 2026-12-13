import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { z } from "zod";
import { createPermissionAwareGateway } from "../../src/browserAws/permissionAwareGateway.ts";
import type { MessagingGateway, QueueRef } from "../../src/runner/messagingGateway.ts";
import { describeMessagingContract } from "../gateway_contract.ts";
import { rawMotoGateway } from "./node_moto.ts";

const notificationSchema = z.object({ Message: z.string() });

const uniqueName = (purpose: string): string => `moto-${purpose}-${randomUUID().slice(0, 8)}`;

const deliveredTo = async (gateway: MessagingGateway, queue: QueueRef): Promise<string[]> =>
  (await gateway.receiveAndDelete(queue.queueUrl)).map(
    ({ body }) => notificationSchema.parse(JSON.parse(body)).Message,
  );

describeMessagingContract("ブラウザ内の Moto（許可と購読を分けて扱う）", () =>
  createPermissionAwareGateway(rawMotoGateway()),
);

test("Moto をそのまま使うと、許可を取り消しても購読があれば届く（包む理由。直ったらこの試験が落ちる）", async () => {
  const gateway = rawMotoGateway();
  const { topicArn } = await gateway.ensureTopic(uniqueName("orders"));
  const shipping = await gateway.ensureQueue(uniqueName("shipping"));
  await gateway.allowTopicsToSend(shipping, [topicArn]);
  await gateway.subscribe(topicArn, shipping.queueArn);

  await gateway.allowTopicsToSend(shipping, []);
  await gateway.publish(topicArn, "after-revoke");

  assert.deepEqual(await deliveredTo(gateway, shipping), ["after-revoke"]);
});

test("二つのキューのうち片方の許可を外すと、その側の購読は残って通知だけが止まり、許可し直すと次の注文が 1 件届く", async () => {
  const gateway = createPermissionAwareGateway(rawMotoGateway());
  const { topicArn } = await gateway.ensureTopic(uniqueName("orders"));
  const shipping = await gateway.ensureQueue(uniqueName("shipping"));
  const audit = await gateway.ensureQueue(uniqueName("audit"));
  await gateway.allowTopicsToSend(shipping, [topicArn]);
  await gateway.allowTopicsToSend(audit, [topicArn]);
  const subscribed = [
    await gateway.subscribe(topicArn, shipping.queueArn),
    await gateway.subscribe(topicArn, audit.queueArn),
  ];

  await gateway.allowTopicsToSend(audit, []);
  await gateway.publish(topicArn, "while-revoked");

  assert.deepEqual(await gateway.listSubscriptions(topicArn), subscribed);
  assert.deepEqual(await deliveredTo(gateway, shipping), ["while-revoked"]);
  assert.deepEqual(await deliveredTo(gateway, audit), []);

  await gateway.allowTopicsToSend(audit, [topicArn]);
  await gateway.publish(topicArn, "after-reallow");

  assert.deepEqual(await gateway.listSubscriptions(topicArn), subscribed);
  assert.deepEqual(await deliveredTo(gateway, shipping), ["after-reallow"]);
  assert.deepEqual(await deliveredTo(gateway, audit), ["after-reallow"]);
});

test("許可より先に購読しても、許可した時点から届く。購読を解除すると、許可を戻しても届かない", async () => {
  const gateway = createPermissionAwareGateway(rawMotoGateway());
  const { topicArn } = await gateway.ensureTopic(uniqueName("orders"));
  const shipping = await gateway.ensureQueue(uniqueName("shipping"));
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
