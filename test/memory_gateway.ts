import { randomUUID } from "node:crypto";
import type {
  MessagingGateway,
  ReceivedMessage,
  SubscriptionRef,
} from "../src/runner/messagingGateway.ts";

const ARN_SCOPE = "us-east-1:000000000000";
const QUEUE_URL_BASE = "https://127.0.0.1:9297/000000000000";

type MemoryQueue = { queueArn: string; allowedTopicArns: string[]; messages: ReceivedMessage[] };

const notificationBody = (topicArn: string, messageId: string, message: string): string =>
  JSON.stringify({
    Type: "Notification",
    MessageId: messageId,
    TopicArn: topicArn,
    Message: message,
  });

// 実機で観察した挙動（docs/emulator-verification.md）をなぞる、テスト用のメモリ内実装
export const createMemoryGateway = (): MessagingGateway => {
  const queuesByUrl = new Map<string, MemoryQueue>();
  const subscriptionsByTopicArn = new Map<string, SubscriptionRef[]>();

  const queueAt = (queueUrl: string): MemoryQueue => {
    const queue = queuesByUrl.get(queueUrl);
    if (queue === undefined) {
      throw new Error(`QueueDoesNotExist: ${queueUrl}`);
    }
    return queue;
  };
  const subscriptionsOf = (topicArn: string): SubscriptionRef[] => {
    const subscriptions = subscriptionsByTopicArn.get(topicArn);
    if (subscriptions === undefined) {
      throw new Error(`NotFound: ${topicArn}`);
    }
    return subscriptions;
  };

  return {
    ensureQueue: async (queueName) => {
      const queueUrl = `${QUEUE_URL_BASE}/${queueName}`;
      const queueArn = `arn:aws:sqs:${ARN_SCOPE}:${queueName}`;
      if (!queuesByUrl.has(queueUrl)) {
        queuesByUrl.set(queueUrl, { queueArn, allowedTopicArns: [], messages: [] });
      }
      return { queueUrl, queueArn };
    },
    ensureTopic: async (topicName) => {
      const topicArn = `arn:aws:sns:${ARN_SCOPE}:${topicName}`;
      if (!subscriptionsByTopicArn.has(topicArn)) {
        subscriptionsByTopicArn.set(topicArn, []);
      }
      return { topicArn };
    },
    allowTopicsToSend: async (queue, topicArns) => {
      queueAt(queue.queueUrl).allowedTopicArns = [...topicArns];
    },
    subscribe: async (topicArn, queueArn) => {
      const subscriptions = subscriptionsOf(topicArn);
      const existing = subscriptions.find((subscription) => subscription.queueArn === queueArn);
      if (existing !== undefined) {
        return existing;
      }
      const created = { subscriptionArn: `${topicArn}:${randomUUID()}`, queueArn };
      subscriptions.push(created);
      return created;
    },
    listSubscriptions: async (topicArn) => [...subscriptionsOf(topicArn)],
    unsubscribe: async (subscriptionArn) => {
      subscriptionsByTopicArn.forEach((subscriptions, topicArn) => {
        subscriptionsByTopicArn.set(
          topicArn,
          subscriptions.filter((subscription) => subscription.subscriptionArn !== subscriptionArn),
        );
      });
    },
    sendMessage: async (queueUrl, body) => {
      const messageId = randomUUID();
      queueAt(queueUrl).messages.push({ messageId, body });
      return { messageId };
    },
    publish: async (topicArn, message) => {
      const messageId = randomUUID();
      const subscribedQueueArns = subscriptionsOf(topicArn).map(({ queueArn }) => queueArn);
      [...queuesByUrl.values()]
        .filter((queue) => subscribedQueueArns.includes(queue.queueArn))
        .filter((queue) => queue.allowedTopicArns.includes(topicArn))
        .forEach((queue) => {
          queue.messages.push({
            messageId: randomUUID(),
            body: notificationBody(topicArn, messageId, message),
          });
        });
      return { messageId };
    },
    receiveAndDelete: async (queueUrl) => queueAt(queueUrl).messages.splice(0),
  };
};
