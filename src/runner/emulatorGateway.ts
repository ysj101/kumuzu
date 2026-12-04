import { readFile } from "node:fs/promises";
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
  GetQueueAttributesCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  SetQueueAttributesCommand,
  SQSClient,
} from "@aws-sdk/client-sqs";
import { parseEmulatorCredentials } from "../emulator/credentials.ts";
import type { EmulatorHealth } from "../emulator/health.ts";
import { EMULATOR_ENDPOINT, EMULATOR_REGION, type EmulatorFiles } from "../emulator/location.ts";
import { EmulatorUnreachableError } from "./emulatorUnreachableError.ts";
import type { MessagingGateway, ReceivedMessage, SubscriptionRef } from "./messagingGateway.ts";
import { queuePolicyAllowingTopics } from "./queuePolicy.ts";

const CONNECTION_TIMEOUT_MS = 2000;
const REQUEST_TIMEOUT_MS = 10_000;
const SINGLE_ATTEMPT = 1;
const RECEIVE_BATCH_SIZE = 10;
const RECEIVE_WAIT_SECONDS = 1;

type Clients = { sqs: SQSClient; sns: SNSClient };

const required = <Value>(value: Value | undefined, name: string): Value => {
  if (value === undefined) {
    throw new Error(`エミュレーターの応答に ${name} がありません`);
  }
  return value;
};

// エミュレーターは起動のたびに証明書と認証情報を作り直すので、操作ごとに読み直す
const openClients = async (files: EmulatorFiles): Promise<Clients> => {
  const [caCertificate, credentialsText] = await Promise.all([
    readFile(files.caCertificatePath),
    readFile(files.credentialsPath, "utf8"),
  ]);
  const config = {
    endpoint: EMULATOR_ENDPOINT,
    region: EMULATOR_REGION,
    credentials: parseEmulatorCredentials(credentialsText),
    maxAttempts: SINGLE_ATTEMPT,
    disableHostPrefix: true,
    requestHandler: {
      httpsAgent: { ca: caCertificate },
      connectionTimeout: CONNECTION_TIMEOUT_MS,
      requestTimeout: REQUEST_TIMEOUT_MS,
    },
  };
  return { sqs: new SQSClient(config), sns: new SNSClient(config) };
};

const toSubscriptionRef = (subscription: {
  SubscriptionArn?: string;
  Endpoint?: string;
}): SubscriptionRef => ({
  subscriptionArn: required(subscription.SubscriptionArn, "SubscriptionArn"),
  queueArn: required(subscription.Endpoint, "Endpoint"),
});

const operations = (clients: Clients): MessagingGateway => ({
  ensureQueue: async (queueName) => {
    const created = await clients.sqs.send(new CreateQueueCommand({ QueueName: queueName }));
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
});

export type EmulatorGatewayDependencies = {
  files: EmulatorFiles;
  checkHealth: () => Promise<EmulatorHealth>;
};

// 接続先はループバックのエミュレーターに固定する。引数でも環境変数でも変えられない
export const createEmulatorGateway = ({
  files,
  checkHealth,
}: EmulatorGatewayDependencies): MessagingGateway => {
  const run = async <Result>(
    operation: (gateway: MessagingGateway) => Promise<Result>,
  ): Promise<Result> => {
    try {
      const clients = await openClients(files);
      try {
        return await operation(operations(clients));
      } finally {
        clients.sqs.destroy();
        clients.sns.destroy();
      }
    } catch (error) {
      const health = await checkHealth();
      if (!health.reachable) {
        throw new EmulatorUnreachableError(health.reason);
      }
      throw error;
    }
  };
  return {
    ensureQueue: (queueName) => run((gateway) => gateway.ensureQueue(queueName)),
    ensureTopic: (topicName) => run((gateway) => gateway.ensureTopic(topicName)),
    allowTopicsToSend: (queue, topicArns) =>
      run((gateway) => gateway.allowTopicsToSend(queue, topicArns)),
    subscribe: (topicArn, queueArn) => run((gateway) => gateway.subscribe(topicArn, queueArn)),
    listSubscriptions: (topicArn) => run((gateway) => gateway.listSubscriptions(topicArn)),
    unsubscribe: (subscriptionArn) => run((gateway) => gateway.unsubscribe(subscriptionArn)),
    sendMessage: (queueUrl, body) => run((gateway) => gateway.sendMessage(queueUrl, body)),
    publish: (topicArn, message) => run((gateway) => gateway.publish(topicArn, message)),
    receiveAndDelete: (queueUrl) => run((gateway) => gateway.receiveAndDelete(queueUrl)),
  };
};
