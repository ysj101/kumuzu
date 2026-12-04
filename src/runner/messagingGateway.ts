export type QueueRef = { queueUrl: string; queueArn: string };
export type TopicRef = { topicArn: string };
export type SubscriptionRef = { subscriptionArn: string; queueArn: string };
export type AcceptedMessage = { messageId: string };
export type ReceivedMessage = { messageId: string; body: string };

// 作成と購読は、同じ引数で繰り返しても同じリソースを返す（重複して作らない）
export type MessagingGateway = {
  ensureQueue: (queueName: string) => Promise<QueueRef>;
  ensureTopic: (topicName: string) => Promise<TopicRef>;
  allowTopicsToSend: (queue: QueueRef, topicArns: string[]) => Promise<void>;
  subscribe: (topicArn: string, queueArn: string) => Promise<SubscriptionRef>;
  listSubscriptions: (topicArn: string) => Promise<SubscriptionRef[]>;
  unsubscribe: (subscriptionArn: string) => Promise<void>;
  sendMessage: (queueUrl: string, body: string) => Promise<AcceptedMessage>;
  publish: (topicArn: string, message: string) => Promise<AcceptedMessage>;
  // 受信したメッセージはキューから取り除く
  receiveAndDelete: (queueUrl: string) => Promise<ReceivedMessage[]>;
};
