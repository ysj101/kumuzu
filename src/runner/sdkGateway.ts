import {
  CreateTopicCommand,
  ListSubscriptionsByTopicCommand,
  PublishCommand,
  SNSClient,
  SubscribeCommand,
  UnsubscribeCommand,
} from "@aws-sdk/client-sns";
import {
  CreateQueueCommand,
  DeleteMessageCommand,
  DeleteQueueCommand,
  GetQueueAttributesCommand,
  GetQueueUrlCommand,
  QueueNameExists,
  QueueDoesNotExist,
  ReceiveMessageCommand,
  SendMessageCommand,
  SetQueueAttributesCommand,
  SQSClient,
} from "@aws-sdk/client-sqs";
import type {
  HeldMessage,
  MessagingGateway,
  QueueOptions,
  ReceivedMessage,
  SubscriptionRef,
} from "./messagingGateway.ts";
import { queuePolicyAllowingTopics } from "./queuePolicy.ts";
import { reportingUnreachable, type BackendConnection } from "./reportingUnreachable.ts";
import { required } from "./requiredField.ts";

const RECEIVE_BATCH_SIZE = 10;
const RECEIVE_WAIT_SECONDS = 1;

export type MessagingClients = { sqs: SQSClient; sns: SNSClient };

const toSubscriptionRef = (subscription: {
  SubscriptionArn?: string;
  Endpoint?: string;
}): SubscriptionRef => ({
  subscriptionArn: required(subscription.SubscriptionArn, "SubscriptionArn"),
  queueArn: required(subscription.Endpoint, "Endpoint"),
});

const queueAttributesOf = ({ visibilityTimeoutSeconds }: QueueOptions = {}):
  Record<string, string> | undefined =>
  visibilityTimeoutSeconds === undefined
    ? undefined
    : { VisibilityTimeout: String(visibilityTimeoutSeconds) };

const operations = (clients: MessagingClients): MessagingGateway => ({
  ensureQueue: async (queueName, options) => {
    const created = await clients.sqs
      .send(
        new CreateQueueCommand({ QueueName: queueName, Attributes: queueAttributesOf(options) }),
      )
      .catch(async (error: unknown) => {
        // Policy を設定済みの同名キューは CreateQueue が拒否する。明示した属性の不一致は隠さない。
        if (!(error instanceof QueueNameExists) || options?.visibilityTimeoutSeconds !== undefined)
          throw error;
        return clients.sqs.send(new GetQueueUrlCommand({ QueueName: queueName }));
      });
    const queueUrl = required(created.QueueUrl, "QueueUrl");
    const described = await clients.sqs.send(
      new GetQueueAttributesCommand({ QueueUrl: queueUrl, AttributeNames: ["QueueArn"] }),
    );
    return { queueUrl, queueArn: required(described.Attributes?.QueueArn, "QueueArn") };
  },
  ensureTopic: async (topicName) => {
    const created = await clients.sns.send(new CreateTopicCommand({ Name: topicName }));
    return { topicArn: required(created.TopicArn, "TopicArn") };
  },
  allowTopicsToSend: async (queue, topicArns) => {
    await clients.sqs.send(
      new SetQueueAttributesCommand({
        QueueUrl: queue.queueUrl,
        Attributes: { Policy: queuePolicyAllowingTopics(queue.queueArn, topicArns) },
      }),
    );
  },
  subscribe: async (topicArn, queueArn) => {
    const subscribed = await clients.sns.send(
      new SubscribeCommand({
        TopicArn: topicArn,
        Protocol: "sqs",
        Endpoint: queueArn,
        ReturnSubscriptionArn: true,
      }),
    );
    return { subscriptionArn: required(subscribed.SubscriptionArn, "SubscriptionArn"), queueArn };
  },
  listSubscriptions: async (topicArn) => {
    const listed = await clients.sns.send(
      new ListSubscriptionsByTopicCommand({ TopicArn: topicArn }),
    );
    return (listed.Subscriptions ?? []).map(toSubscriptionRef);
  },
  unsubscribe: async (subscriptionArn) => {
    await clients.sns.send(new UnsubscribeCommand({ SubscriptionArn: subscriptionArn }));
  },
  sendMessage: async (queueUrl, body) => {
    const sent = await clients.sqs.send(
      new SendMessageCommand({ QueueUrl: queueUrl, MessageBody: body }),
    );
    return { messageId: required(sent.MessageId, "MessageId") };
  },
  publish: async (topicArn, message) => {
    const published = await clients.sns.send(
      new PublishCommand({ TopicArn: topicArn, Message: message }),
    );
    return { messageId: required(published.MessageId, "MessageId") };
  },
  receiveAndDelete: async (queueUrl) => {
    const received = await clients.sqs.send(
      new ReceiveMessageCommand({
        QueueUrl: queueUrl,
        MaxNumberOfMessages: RECEIVE_BATCH_SIZE,
        WaitTimeSeconds: RECEIVE_WAIT_SECONDS,
      }),
    );
    const messages = received.Messages ?? [];
    await Promise.all(
      messages.map((message) =>
        clients.sqs.send(
          new DeleteMessageCommand({
            QueueUrl: queueUrl,
            ReceiptHandle: required(message.ReceiptHandle, "ReceiptHandle"),
          }),
        ),
      ),
    );
    return messages.map((message): ReceivedMessage => ({
      messageId: required(message.MessageId, "MessageId"),
      body: message.Body ?? "",
    }));
  },
  receive: async (queueUrl, { waitSeconds, signal }) => {
    const received = await clients.sqs.send(
      new ReceiveMessageCommand({
        QueueUrl: queueUrl,
        MaxNumberOfMessages: RECEIVE_BATCH_SIZE,
        WaitTimeSeconds: waitSeconds,
      }),
      { abortSignal: signal },
    );
    return (received.Messages ?? []).map((message): HeldMessage => ({
      messageId: required(message.MessageId, "MessageId"),
      body: message.Body ?? "",
      receiptHandle: required(message.ReceiptHandle, "ReceiptHandle"),
    }));
  },
  deleteMessage: async (queueUrl, receiptHandle) => {
    await clients.sqs.send(
      new DeleteMessageCommand({ QueueUrl: queueUrl, ReceiptHandle: receiptHandle }),
    );
  },
  deleteQueue: async (queueUrl) => {
    try {
      await clients.sqs.send(new DeleteQueueCommand({ QueueUrl: queueUrl }));
    } catch (error) {
      if (!(error instanceof QueueDoesNotExist)) {
        throw error;
      }
    }
  },
});

export type SdkGatewayDependencies = BackendConnection & {
  // 操作ごとに開き、終わったら閉じる
  openClients: () => Promise<MessagingClients>;
};

export const createSdkGateway = ({
  openClients,
  ...connection
}: SdkGatewayDependencies): MessagingGateway => {
  const run = <Result>(
    operation: (gateway: MessagingGateway) => Promise<Result>,
  ): Promise<Result> =>
    reportingUnreachable(connection, async () => {
      const clients = await openClients();
      try {
        return await operation(operations(clients));
      } finally {
        clients.sqs.destroy();
        clients.sns.destroy();
      }
    });
  return {
    ensureQueue: (queueName, options) => run((gateway) => gateway.ensureQueue(queueName, options)),
    ensureTopic: (topicName) => run((gateway) => gateway.ensureTopic(topicName)),
    allowTopicsToSend: (queue, topicArns) =>
      run((gateway) => gateway.allowTopicsToSend(queue, topicArns)),
    subscribe: (topicArn, queueArn) => run((gateway) => gateway.subscribe(topicArn, queueArn)),
    listSubscriptions: (topicArn) => run((gateway) => gateway.listSubscriptions(topicArn)),
    unsubscribe: (subscriptionArn) => run((gateway) => gateway.unsubscribe(subscriptionArn)),
    sendMessage: (queueUrl, body) => run((gateway) => gateway.sendMessage(queueUrl, body)),
    publish: (topicArn, message) => run((gateway) => gateway.publish(topicArn, message)),
    receiveAndDelete: (queueUrl) => run((gateway) => gateway.receiveAndDelete(queueUrl)),
    receive: (queueUrl, options) => run((gateway) => gateway.receive(queueUrl, options)),
    deleteMessage: (queueUrl, receiptHandle) =>
      run((gateway) => gateway.deleteMessage(queueUrl, receiptHandle)),
    deleteQueue: (queueUrl) => run((gateway) => gateway.deleteQueue(queueUrl)),
  };
};
