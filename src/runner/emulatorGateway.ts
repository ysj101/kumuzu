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
  QueueDoesNotExist,
  ReceiveMessageCommand,
  SendMessageCommand,
  SetQueueAttributesCommand,
  SQSClient,
} from "@aws-sdk/client-sqs";
import type { EmulatorFiles } from "../emulator/location.ts";
import {
  readEmulatorClientConfig,
  reportingUnreachable,
  type EmulatorConnectionDependencies,
} from "./emulatorConnection.ts";
import type {
  HeldMessage,
  MessagingGateway,
  QueueOptions,
  ReceivedMessage,
  SubscriptionRef,
} from "./messagingGateway.ts";
import { queuePolicyAllowingTopics } from "./queuePolicy.ts";

const RECEIVE_BATCH_SIZE = 10;
const RECEIVE_WAIT_SECONDS = 1;

type Clients = { sqs: SQSClient; sns: SNSClient };

const required = <Value>(value: Value | undefined, name: string): Value => {
  if (value === undefined) {
    throw new Error(`エミュレーターの応答に ${name} がありません`);
  }
  return value;
};

const openClients = async (files: EmulatorFiles): Promise<Clients> => {
  const config = await readEmulatorClientConfig(files);
  return { sqs: new SQSClient(config), sns: new SNSClient(config) };
};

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

const operations = (clients: Clients): MessagingGateway => ({
  ensureQueue: async (queueName, options) => {
    const created = await clients.sqs.send(
      new CreateQueueCommand({ QueueName: queueName, Attributes: queueAttributesOf(options) }),
    );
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

export type EmulatorGatewayDependencies = EmulatorConnectionDependencies;

// 接続先はループバックのエミュレーターに固定する。引数でも環境変数でも変えられない
export const createEmulatorGateway = ({
  files,
  checkHealth,
}: EmulatorGatewayDependencies): MessagingGateway => {
  const run = <Result>(
    operation: (gateway: MessagingGateway) => Promise<Result>,
  ): Promise<Result> =>
    reportingUnreachable(checkHealth, async () => {
      const clients = await openClients(files);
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
