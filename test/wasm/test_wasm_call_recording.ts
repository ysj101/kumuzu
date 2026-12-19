import { waitUntilTableActive } from "../../src/runner/worldBoss/tableReadiness.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CreateTableCommand,
  DescribeTableCommand,
  DynamoDBClient,
  PutItemCommand,
  TransactWriteItemsCommand,
} from "@aws-sdk/client-dynamodb";
import {
  CreateTopicCommand,
  PublishCommand,
  SNSClient,
  SubscribeCommand,
} from "@aws-sdk/client-sns";
import {
  CreateQueueCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  SQSClient,
} from "@aws-sdk/client-sqs";
import type { AwsActivity } from "../../src/browserAws/awsActivity.ts";
import { createAwsWorkerClient } from "../../src/browserAws/awsWorkerClient.ts";
import { recordingCalls } from "../../src/browserAws/callRecording.ts";
import { browserAwsClientConfig } from "../../src/browserAws/sdkRequestHandler.ts";
import { terminalLineOf } from "../../src/web/terminal/terminalLine.ts";
import { DISTRIBUTION } from "../fake_aws_worker.ts";
import { sendToWasm } from "./node_wasm.ts";

// Worker の代わりに、届いた依頼を Node の中の Wasm へ渡して答える
const wasmWorkerClient = () =>
  createAwsWorkerClient(({ receive }) => {
    queueMicrotask(() => receive({ type: "ready", distribution: DISTRIBUTION }));
    return {
      send: (message) =>
        void sendToWasm(message.service, message.request).then((response) =>
          receive({ type: "response", requestId: message.requestId, response }),
        ),
      terminate: () => undefined,
    };
  });

const ignoreFailure = (sending: Promise<unknown>) => sending.catch(() => undefined);

test("Wasm の実際の応答から、ターミナルに操作名・対象・結果を出す", async () => {
  const recorded: AwsActivity[] = [];
  const client = recordingCalls(
    wasmWorkerClient(),
    (activity) => recorded.push(activity),
    () => 0,
  );
  const send = client.send;
  const sqs = new SQSClient(browserAwsClientConfig("sqs", send));
  const sns = new SNSClient(browserAwsClientConfig("sns", send));
  const dynamodb = new DynamoDBClient(browserAwsClientConfig("dynamodb", send));

  const { QueueUrl } = await sqs.send(new CreateQueueCommand({ QueueName: "shipping" }));
  await sqs.send(new ReceiveMessageCommand({ QueueUrl }));
  await sqs.send(new SendMessageCommand({ QueueUrl, MessageBody: "order-1" }));
  await sqs.send(new ReceiveMessageCommand({ QueueUrl }));
  await ignoreFailure(sqs.send(new ReceiveMessageCommand({ QueueUrl: `${QueueUrl}-missing` })));
  const { TopicArn } = await sns.send(new CreateTopicCommand({ Name: "orders" }));
  await sns.send(
    new SubscribeCommand({
      TopicArn,
      Protocol: "sqs",
      Endpoint: "arn:aws:sqs:us-east-1:123456789012:shipping",
    }),
  );
  await sns.send(new PublishCommand({ TopicArn, Message: "order-2" }));
  await ignoreFailure(
    sns.send(new PublishCommand({ TopicArn: `${TopicArn}-missing`, Message: "x" })),
  );
  await dynamodb.send(
    new CreateTableCommand({
      TableName: "boss",
      KeySchema: [{ AttributeName: "id", KeyType: "HASH" }],
      AttributeDefinitions: [{ AttributeName: "id", AttributeType: "S" }],
      BillingMode: "PAY_PER_REQUEST",
    }),
  );
  const probe = new DynamoDBClient(browserAwsClientConfig("dynamodb", sendToWasm));
  await waitUntilTableActive({
    tableName: "boss",
    readStatus: async () =>
      (await probe.send(new DescribeTableCommand({ TableName: "boss" }))).Table?.TableStatus,
    pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  const item = { id: { S: "1" } };
  await dynamodb.send(new PutItemCommand({ TableName: "boss", Item: item }));
  const onlyNew = "attribute_not_exists(id)";
  await ignoreFailure(
    dynamodb.send(
      new PutItemCommand({ TableName: "boss", Item: item, ConditionExpression: onlyNew }),
    ),
  );
  await ignoreFailure(
    dynamodb.send(
      new TransactWriteItemsCommand({
        TransactItems: [{ Put: { TableName: "boss", Item: item, ConditionExpression: onlyNew } }],
      }),
    ),
  );

  assert.deepEqual(
    recorded.map((activity) => {
      const { tag, text } = terminalLineOf({ ...activity, id: 1, at: 0 });
      return `${tag} ${text}`;
    }),
    [
      "sqs CreateQueue shipping → 200 0ms",
      "sqs ReceiveMessage shipping → 200 0 件 0ms",
      "sqs SendMessage shipping → 200 0ms",
      "sqs ReceiveMessage shipping → 200 1 件 0ms",
      "sqs ReceiveMessage shipping-missing → 400 QueueDoesNotExist 0ms",
      "sns CreateTopic orders → 200 0ms",
      "sns Subscribe orders → shipping → 200 0ms",
      "sns Publish orders → 200 0ms",
      "sns Publish orders-missing → 404 NotFound 0ms",
      "dynamodb CreateTable boss → 200 0ms",
      "dynamodb PutItem boss → 200 0ms",
      "dynamodb PutItem boss → 400 ConditionalCheckFailedException 0ms",
      "dynamodb TransactWriteItems boss → 400 TransactionCanceledException 0ms",
    ],
  );
});
