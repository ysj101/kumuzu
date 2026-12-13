import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { z } from "zod";
import type { MessagingGateway, QueueRef } from "../src/runner/messagingGateway.ts";

const UNIQUE_SUFFIX_LENGTH = 8;
const SHORT_VISIBILITY_TIMEOUT_SECONDS = 1;
const REDELIVERY_WAIT_SECONDS = 5;
const NO_WAIT = { waitSeconds: 0 };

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

const bodiesOf = (messages: { body: string }[]): string[] => messages.map(({ body }) => body);

// メモリ内実装と本物の実装に同じ検証を通し、偽物が実機の挙動から離れないようにする。
// expireVisibility は、可視性タイムアウトを時間で進めない実装が、経過したことにするために使う
export const describeMessagingContract = <Gateway extends MessagingGateway>(
  implementation: string,
  createGateway: () => Gateway,
  expireVisibility: (gateway: Gateway, queueUrl: string) => void = () => undefined,
): void => {
  const contract = (name: string, body: (gateway: Gateway) => Promise<void>): void => {
    test(`${implementation}: ${name}`, () => body(createGateway()));
  };

  contract(
    "受信しただけのメッセージは消えず、すぐには見えないが、あとで再び受信できる",
    async (gateway) => {
      const queue = await gateway.ensureQueue(uniqueName("attacks"), {
        visibilityTimeoutSeconds: SHORT_VISIBILITY_TIMEOUT_SECONDS,
      });
      try {
        const sent = await gateway.sendMessage(queue.queueUrl, "kept");

        const first = await gateway.receive(queue.queueUrl, NO_WAIT);
        const whileHeld = await gateway.receive(queue.queueUrl, NO_WAIT);
        expireVisibility(gateway, queue.queueUrl);
        const redelivered = await gateway.receive(queue.queueUrl, {
          waitSeconds: REDELIVERY_WAIT_SECONDS,
        });

        assert.deepEqual(bodiesOf(first), ["kept"]);
        assert.deepEqual(whileHeld, []);
        assert.deepEqual(bodiesOf(redelivered), ["kept"]);
        assert.deepEqual(
          [first[0]?.messageId, redelivered[0]?.messageId],
          [sent.messageId, sent.messageId],
        );
        assert.notEqual(redelivered[0]?.receiptHandle, first[0]?.receiptHandle);
      } finally {
        await gateway.deleteQueue(queue.queueUrl);
      }
    },
  );

  contract("受信して削除したメッセージは、再び受信されない", async (gateway) => {
    const queue = await gateway.ensureQueue(uniqueName("attacks"), {
      visibilityTimeoutSeconds: SHORT_VISIBILITY_TIMEOUT_SECONDS,
    });
    try {
      await gateway.sendMessage(queue.queueUrl, "deleted");
      await gateway.sendMessage(queue.queueUrl, "kept");
      const received = await gateway.receive(queue.queueUrl, NO_WAIT);
      const deleted = received.find(({ body }) => body === "deleted");
      assert.ok(deleted, JSON.stringify(received));

      await gateway.deleteMessage(queue.queueUrl, deleted.receiptHandle);
      expireVisibility(gateway, queue.queueUrl);
      const redelivered = await gateway.receive(queue.queueUrl, {
        waitSeconds: REDELIVERY_WAIT_SECONDS,
      });

      assert.deepEqual(bodiesOf(received).toSorted(), ["deleted", "kept"]);
      assert.deepEqual(bodiesOf(redelivered), ["kept"]);
    } finally {
      await gateway.deleteQueue(queue.queueUrl);
    }
  });

  contract("削除したキューには送信も受信もできず、無いキューの削除は成功する", async (gateway) => {
    const queue = await gateway.ensureQueue(uniqueName("attacks"));

    await gateway.deleteQueue(queue.queueUrl);

    await assert.rejects(gateway.sendMessage(queue.queueUrl, "x"));
    await assert.rejects(gateway.receive(queue.queueUrl, NO_WAIT));
    await gateway.deleteQueue(queue.queueUrl);
  });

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

// 待ち受けている受信と同時に、ほかの操作や中断が進むこと。同期でしか応答しない実装には通せない
export const describeWaitingReceiveContract = <Gateway extends MessagingGateway>(
  implementation: string,
  createGateway: () => Gateway,
): void => {
  const contract = (name: string, body: (gateway: Gateway) => Promise<void>): void => {
    test(`${implementation}: ${name}`, () => body(createGateway()));
  };

  contract(
    "待ち受け中の受信は、メッセージが届いたら待ち受けの上限を待たずに返る",
    async (gateway) => {
      const queue = await gateway.ensureQueue(uniqueName("attacks"));
      try {
        const waiting = gateway.receive(queue.queueUrl, { waitSeconds: REDELIVERY_WAIT_SECONDS });
        const sent = await gateway.sendMessage(queue.queueUrl, "arrived");

        assert.deepEqual(
          (await waiting).map(({ messageId, body }) => [messageId, body]),
          [[sent.messageId, "arrived"]],
        );
      } finally {
        await gateway.deleteQueue(queue.queueUrl);
      }
    },
  );

  contract(
    "待ち受けを中断すると受信は失敗し、あとから送ったメッセージは次の受信で読める",
    async (gateway) => {
      const queue = await gateway.ensureQueue(uniqueName("attacks"));
      const interruption = new AbortController();
      try {
        const waiting = gateway.receive(queue.queueUrl, {
          waitSeconds: REDELIVERY_WAIT_SECONDS,
          signal: interruption.signal,
        });
        interruption.abort();
        await assert.rejects(waiting);
        await gateway.sendMessage(queue.queueUrl, "after-interruption");

        assert.deepEqual(bodiesOf(await gateway.receive(queue.queueUrl, NO_WAIT)), [
          "after-interruption",
        ]);
      } finally {
        await gateway.deleteQueue(queue.queueUrl);
      }
    },
  );
};

export const describeGatewayContract = <Gateway extends MessagingGateway>(
  implementation: string,
  createGateway: () => Gateway,
  expireVisibility: (gateway: Gateway, queueUrl: string) => void = () => undefined,
): void => {
  describeMessagingContract(implementation, createGateway, expireVisibility);
  describeWaitingReceiveContract(implementation, createGateway);
};
