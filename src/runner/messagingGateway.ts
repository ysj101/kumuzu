export type QueueRef = { queueUrl: string; queueArn: string };
export type TopicRef = { topicArn: string };
export type SubscriptionRef = { subscriptionArn: string; queueArn: string };
export type AcceptedMessage = { messageId: string };
export type ReceivedMessage = { messageId: string; body: string };
// receiptHandle は受信のたびに変わる。削除には、その受信で受け取ったものを使う
export type HeldMessage = ReceivedMessage & { receiptHandle: string };
export type QueueOptions = { visibilityTimeoutSeconds?: number };
export type ReceiveOptions = { waitSeconds: number; signal?: AbortSignal };

// 作成と購読は、同じ引数で繰り返しても同じリソースを返す（重複して作らない）
export type MessagingGateway = {
  ensureQueue: (queueName: string, options?: QueueOptions) => Promise<QueueRef>;
  ensureTopic: (topicName: string) => Promise<TopicRef>;
  allowTopicsToSend: (queue: QueueRef, topicArns: string[]) => Promise<void>;
  subscribe: (topicArn: string, queueArn: string) => Promise<SubscriptionRef>;
  listSubscriptions: (topicArn: string) => Promise<SubscriptionRef[]>;
  unsubscribe: (subscriptionArn: string) => Promise<void>;
  sendMessage: (queueUrl: string, body: string) => Promise<AcceptedMessage>;
  publish: (topicArn: string, message: string) => Promise<AcceptedMessage>;
  // 受信したメッセージはキューから取り除く
  receiveAndDelete: (queueUrl: string) => Promise<ReceivedMessage[]>;
  // 受信したメッセージはキューに残り、削除しなければ可視性タイムアウトのあとで再び受信できる。
  // メッセージが無ければ waitSeconds まで待ち受け、signal が中断されたら待ち受けを打ち切って失敗する
  receive: (queueUrl: string, options: ReceiveOptions) => Promise<HeldMessage[]>;
  deleteMessage: (queueUrl: string, receiptHandle: string) => Promise<void>;
  // 無いキューに対しても成功する
  deleteQueue: (queueUrl: string) => Promise<void>;
};
