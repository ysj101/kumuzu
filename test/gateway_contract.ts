import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { z } from "zod";
import type { MessagingGateway, QueueRef } from "../src/runner/messagingGateway.ts";

const UNIQUE_SUFFIX_LENGTH = 8;

// 本物のエミュレーターでは前回の実行のリソースが残るので、実行ごとに違う名前を使う
const uniqueName = (purpose: string): string =>
  `contract-${purpose}-${randomUUID().slice(0, UNIQUE_SUFFIX_LENGTH)}`;

const notificationSchema = z.object({ Message: z.string() });

const publishedMessagesIn = async (gateway: MessagingGateway, queue: QueueRef): Promise<string[]> =>
  (await gateway.receiveAndDelete(queue.queueUrl)).map(
    (received) => notificationSchema.parse(JSON.parse(received.body)).Message,
  );

const subscribeAllowed = async (
  gateway: MessagingGateway,
  topicArn: string,
  queue: QueueRef,
): Promise<string> => {
  await gateway.allowTopicsToSend(queue, [topicArn]);
  return (await gateway.subscribe(topicArn, queue.queueArn)).subscriptionArn;
};

// メモリ内実装と本物の実装に同じ検証を通し、偽物が実機の挙動から離れないようにする
export const describeGatewayContract = (
  implementation: string,
  createGateway: () => MessagingGateway,
): void => {
  const contract = (name: string, body: (gateway: MessagingGateway) => Promise<void>): void => {
    test(`${implementation}: ${name}`, () => body(createGateway()));
  };

  contract("同じ名前のキューとトピックは作り直しても同じものを返す", async (gateway) => {
    const queueName = uniqueName("queue");
    const topicName = uniqueName("topic");

    assert.deepEqual(await gateway.ensureQueue(queueName), await gateway.ensureQueue(queueName));
    assert.deepEqual(await gateway.ensureTopic(topicName), await gateway.ensureTopic(topicName));
    assert.notDeepEqual(
      await gateway.ensureQueue(queueName),
      await gateway.ensureQueue(uniqueName("queue")),
    );
  });

  contract("キューへ送ったメッセージはそのキューでだけ、一度だけ受信できる", async (gateway) => {
    const shipping = await gateway.ensureQueue(uniqueName("shipping"));
    const audit = await gateway.ensureQueue(uniqueName("audit"));

    const accepted = await gateway.sendMessage(shipping.queueUrl, '{"orderId":"A"}');

    assert.notEqual(accepted.messageId, "");
    assert.deepEqual(await gateway.receiveAndDelete(audit.queueUrl), []);
    assert.deepEqual(
      (await gateway.receiveAndDelete(shipping.queueUrl)).map((received) => received.body),
      ['{"orderId":"A"}'],
    );
    assert.deepEqual(await gateway.receiveAndDelete(shipping.queueUrl), []);
  });

  contract("存在しないキューへの送信は失敗する", async (gateway) => {
    const existing = await gateway.ensureQueue(uniqueName("existing"));
    const missingUrl = existing.queueUrl.replace(/[^/]+$/, uniqueName("missing"));

    await assert.rejects(gateway.sendMessage(missingUrl, "x"));
  });

  contract("発行は受け付けられても、キューポリシーが無ければ届かない", async (gateway) => {
    const { topicArn } = await gateway.ensureTopic(uniqueName("orders"));
    const shipping = await gateway.ensureQueue(uniqueName("shipping"));
    await gateway.subscribe(topicArn, shipping.queueArn);

    const accepted = await gateway.publish(topicArn, '{"orderId":"B"}');

    assert.notEqual(accepted.messageId, "");
    assert.deepEqual(await gateway.receiveAndDelete(shipping.queueUrl), []);
  });

  contract("許可と購読のあるキューすべてに、発行した内容が届く", async (gateway) => {
    const { topicArn } = await gateway.ensureTopic(uniqueName("orders"));
    const shipping = await gateway.ensureQueue(uniqueName("shipping"));
    const audit = await gateway.ensureQueue(uniqueName("audit"));
    const bystander = await gateway.ensureQueue(uniqueName("bystander"));
    await subscribeAllowed(gateway, topicArn, shipping);
    await subscribeAllowed(gateway, topicArn, audit);
    await gateway.allowTopicsToSend(bystander, [topicArn]);

    await gateway.publish(topicArn, '{"orderId":"C"}');

    assert.deepEqual(await publishedMessagesIn(gateway, shipping), ['{"orderId":"C"}']);
    assert.deepEqual(await publishedMessagesIn(gateway, audit), ['{"orderId":"C"}']);
    assert.deepEqual(await gateway.receiveAndDelete(bystander.queueUrl), []);
  });

  contract("同じ組の購読は繰り返しても増えない", async (gateway) => {
    const { topicArn } = await gateway.ensureTopic(uniqueName("orders"));
    const shipping = await gateway.ensureQueue(uniqueName("shipping"));

    const first = await subscribeAllowed(gateway, topicArn, shipping);
    const second = await subscribeAllowed(gateway, topicArn, shipping);
    await gateway.publish(topicArn, "once");

    assert.equal(first, second);
    assert.deepEqual(await gateway.listSubscriptions(topicArn), [
      { subscriptionArn: first, queueArn: shipping.queueArn },
    ]);
    assert.deepEqual(await publishedMessagesIn(gateway, shipping), ["once"]);
  });

  contract("購読を解除したキューには届かなくなる", async (gateway) => {
    const { topicArn } = await gateway.ensureTopic(uniqueName("orders"));
    const shipping = await gateway.ensureQueue(uniqueName("shipping"));
    const audit = await gateway.ensureQueue(uniqueName("audit"));
    await subscribeAllowed(gateway, topicArn, shipping);
    const auditSubscriptionArn = await subscribeAllowed(gateway, topicArn, audit);

    await gateway.unsubscribe(auditSubscriptionArn);
    await gateway.publish(topicArn, "after-unsubscribe");

    assert.deepEqual(await publishedMessagesIn(gateway, shipping), ["after-unsubscribe"]);
    assert.deepEqual(await gateway.receiveAndDelete(audit.queueUrl), []);
    assert.deepEqual(
      (await gateway.listSubscriptions(topicArn)).map((subscription) => subscription.queueArn),
      [shipping.queueArn],
    );
  });

  contract("1 つのキューは複数のトピックからの通知を許可できる", async (gateway) => {
    const orders = await gateway.ensureTopic(uniqueName("orders"));
    const returns = await gateway.ensureTopic(uniqueName("returns"));
    const audit = await gateway.ensureQueue(uniqueName("audit"));
    await gateway.allowTopicsToSend(audit, [orders.topicArn, returns.topicArn]);
    await gateway.subscribe(orders.topicArn, audit.queueArn);
    await gateway.subscribe(returns.topicArn, audit.queueArn);

    await gateway.publish(orders.topicArn, "order");
    await gateway.publish(returns.topicArn, "return");

    assert.deepEqual((await publishedMessagesIn(gateway, audit)).sort(), ["order", "return"]);
  });

  contract("許可を取り消すと、購読が残っていても届かなくなる", async (gateway) => {
    const { topicArn } = await gateway.ensureTopic(uniqueName("orders"));
    const shipping = await gateway.ensureQueue(uniqueName("shipping"));
    await subscribeAllowed(gateway, topicArn, shipping);

    await gateway.allowTopicsToSend(shipping, []);
    await gateway.publish(topicArn, "after-revoke");

    assert.deepEqual(await gateway.receiveAndDelete(shipping.queueUrl), []);
  });
};
