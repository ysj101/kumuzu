import assert from "node:assert/strict";
import { test } from "node:test";
import { observeMessage } from "../src/runner/orders/runs/observeMessage.ts";

const notification = (fields: Record<string, unknown>): string =>
  JSON.stringify({
    Type: "Notification",
    MessageId: "published-1",
    TopicArn: "arn:aws:sns:us-east-1:000000000000:orders",
    Message: '{"orderId":"A"}',
    ...fields,
  });

test("SNS の通知は、発行された内容と発行元に開く", () => {
  assert.deepEqual(observeMessage({ messageId: "sqs-1", body: notification({}) }), {
    messageId: "sqs-1",
    payload: '{"orderId":"A"}',
    deliveredBy: {
      topicArn: "arn:aws:sns:us-east-1:000000000000:orders",
      publishedMessageId: "published-1",
    },
  });
});

test("キューへ直接送られた本文は、JSON でもそのまま返す", () => {
  const bodies = ['{"orderId":"A"}', "plain text", "", "{broken", "null", "[1,2]", '"text"'];

  bodies.forEach((body) => {
    assert.deepEqual(observeMessage({ messageId: "sqs-1", body }), {
      messageId: "sqs-1",
      payload: body,
      deliveredBy: null,
    });
  });
});

test("通知の形に足りない JSON は、通知として開かない", () => {
  const lookalikes = [
    notification({ Type: "SubscriptionConfirmation" }),
    notification({ Message: undefined }),
    notification({ Message: 1 }),
    notification({ TopicArn: undefined }),
    notification({ MessageId: null }),
  ];

  lookalikes.forEach((body) => {
    assert.equal(observeMessage({ messageId: "sqs-1", body }).deliveredBy, null, body);
    assert.equal(observeMessage({ messageId: "sqs-1", body }).payload, body);
  });
});

test("利用者が通知に似た内容を発行しても、開くのは外側の 1 段だけ", () => {
  const inner = notification({ Message: "inner" });

  assert.equal(
    observeMessage({ messageId: "sqs-1", body: notification({ Message: inner }) }).payload,
    inner,
  );
});
