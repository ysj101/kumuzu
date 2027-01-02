import assert from "node:assert/strict";
import { test } from "node:test";
import { describeAwsCall, outcomeOfResponse } from "../src/browserAws/awsCallDescription.ts";
import type { SerializedRequest } from "../src/browserAws/awsWorkerProtocol.ts";

const QUEUE_URL = "https://sqs.us-east-1.amazonaws.com/123456789012/shipping";
const TOPIC_ARN = "arn:aws:sns:us-east-1:123456789012:orders";

const jsonRequest = (target: string, body: unknown): SerializedRequest => ({
  method: "POST",
  hostname: "sqs.us-east-1.amazonaws.com",
  path: "/",
  queryString: "",
  headers: { "content-type": "application/x-amz-json-1.0", "x-amz-target": target },
  body: JSON.stringify(body),
});

const formRequest = (parameters: Record<string, string>): SerializedRequest => ({
  method: "POST",
  hostname: "sns.us-east-1.amazonaws.com",
  path: "/",
  queryString: "",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ Version: "2010-03-31", ...parameters }).toString(),
});

test("SQS と DynamoDB は x-amz-target から操作名を、本文から対象を読む", () => {
  const cases: [SerializedRequest, string, string | null][] = [
    [jsonRequest("AmazonSQS.CreateQueue", { QueueName: "shipping" }), "CreateQueue", "shipping"],
    [
      jsonRequest("AmazonSQS.SendMessage", { QueueUrl: QUEUE_URL, MessageBody: "x" }),
      "SendMessage",
      "shipping",
    ],
    [
      jsonRequest("AmazonSQS.ReceiveMessage", { QueueUrl: QUEUE_URL }),
      "ReceiveMessage",
      "shipping",
    ],
    [jsonRequest("DynamoDB_20120810.PutItem", { TableName: "boss", Item: {} }), "PutItem", "boss"],
    [
      jsonRequest("DynamoDB_20120810.PutItem", {
        TableName: "boss",
        ConditionExpression: "private",
        Item: { secret: "hidden" },
      }),
      "PutItem",
      "boss（条件付き）",
    ],
    [jsonRequest("DynamoDB_20120810.Query", { TableName: "boss" }), "Query", "boss"],
    [jsonRequest("AmazonSQS.ListQueues", {}), "ListQueues", null],
    [jsonRequest("NoDot", { QueueName: "q" }), "NoDot", "q"],
  ];
  cases.forEach(([request, operation, target]) =>
    assert.deepEqual(describeAwsCall(request), { operation, target }, request.body),
  );
});

test("DynamoDB のトランザクションは、書き込む表を重ねずに並べる", () => {
  const items = [
    { Put: { TableName: "boss", Item: {} } },
    { Update: { TableName: "attacks", Key: {} } },
    { ConditionCheck: { TableName: "boss", Key: {} } },
  ];
  assert.deepEqual(
    describeAwsCall(jsonRequest("DynamoDB_20120810.TransactWriteItems", { TransactItems: items })),
    { operation: "TransactWriteItems", target: "boss,attacks" },
  );
  const unreadable: unknown[] = [[], "x", [{ Put: { Item: {} } }], [{ Put: "boss" }]];
  unreadable.forEach((transactItems) =>
    assert.deepEqual(
      describeAwsCall(
        jsonRequest("DynamoDB_20120810.TransactWriteItems", { TransactItems: transactItems }),
      ),
      { operation: "TransactWriteItems", target: null },
      JSON.stringify(transactItems),
    ),
  );
});

test("SNS は本文の Action から操作名を、トピック・購読・届け先から対象を読む", () => {
  const cases: [Record<string, string>, string, string | null][] = [
    [{ Action: "CreateTopic", Name: "orders" }, "CreateTopic", "orders"],
    [{ Action: "Publish", Message: "x", TopicArn: TOPIC_ARN }, "Publish", "orders"],
    [
      {
        Action: "Subscribe",
        TopicArn: TOPIC_ARN,
        Protocol: "sqs",
        Endpoint: "arn:aws:sqs:us-east-1:123456789012:shipping",
      },
      "Subscribe",
      "orders → shipping",
    ],
    [{ Action: "Unsubscribe", SubscriptionArn: `${TOPIC_ARN}:f7997fef` }, "Unsubscribe", "orders"],
    [
      { Action: "ListSubscriptionsByTopic", TopicArn: TOPIC_ARN },
      "ListSubscriptionsByTopic",
      "orders",
    ],
    [{ Action: "ListTopics" }, "ListTopics", null],
    [{ Action: "Publish", TopicArn: "" }, "Publish", null],
  ];
  cases.forEach(([parameters, operation, target]) =>
    assert.deepEqual(
      describeAwsCall(formRequest(parameters)),
      { operation, target },
      parameters.Action,
    ),
  );
});

test("見出しの大文字小文字を問わず、本文が空なら問い合わせ文字列から読む", () => {
  const upper = jsonRequest("AmazonSQS.SendMessage", { QueueUrl: QUEUE_URL });
  assert.deepEqual(
    describeAwsCall({ ...upper, headers: { "X-Amz-Target": "AmazonSQS.SendMessage" } }),
    { operation: "SendMessage", target: "shipping" },
  );
  assert.deepEqual(
    describeAwsCall({
      ...formRequest({}),
      body: "",
      queryString: "Action=Publish&TopicArn=arn%3Aa%3Ab%3Aorders",
    }),
    { operation: "Publish", target: "orders" },
  );
});

test("操作名も対象も読めない要求は、読めないまま null にする", () => {
  const blank = { ...formRequest({}), headers: {} };
  const cases: SerializedRequest[] = [
    { ...blank, body: "" },
    { ...blank, body: "{壊れた JSON" },
    { ...blank, body: "[1,2]" },
    { ...blank, body: "null" },
    { ...blank, body: JSON.stringify({ Action: 1, QueueUrl: 2, TableName: null }) },
  ];
  cases.forEach((request) =>
    assert.deepEqual(describeAwsCall(request), { operation: null, target: null }, request.body),
  );
});

test("成功した応答は状態コードを、受信は届いた件数も添える", () => {
  const cases: [string | null, string, string | null][] = [
    ["GetItem", "{}", "0 件"],
    ["GetItem", JSON.stringify({ Item: { secret: { S: "hidden" } } }), "1 件"],
    ["GetItem", "null", null],
    ["ReceiveMessage", "{}", "0 件"],
    ["ReceiveMessage", JSON.stringify({ Messages: [{}, {}] }), "2 件"],
    ["ReceiveMessage", JSON.stringify({ Messages: [] }), "0 件"],
    ["ReceiveMessage", "<xml/>", null],
    ["ReceiveMessage", JSON.stringify({ Messages: "x" }), null],
    ["SendMessage", JSON.stringify({ Messages: [{}] }), null],
    [null, "{}", null],
  ];
  cases.forEach(([operation, body, detail]) =>
    assert.deepEqual(
      outcomeOfResponse(operation, { statusCode: 200, headers: {}, body }),
      { kind: "answered", statusCode: 200, errorCode: null, detail },
      `${operation} ${body}`,
    ),
  );
});

test("失敗した応答は、JSON の __type か XML の Code からエラーコードを読む", () => {
  const cases: [number, string, string | null][] = [
    [
      400,
      JSON.stringify({
        __type: "com.amazonaws.dynamodb.v20120810#ConditionalCheckFailedException",
      }),
      "ConditionalCheckFailedException",
    ],
    [
      400,
      JSON.stringify({ __type: "com.amazonaws.sqs#QueueDoesNotExist", message: "x" }),
      "QueueDoesNotExist",
    ],
    [400, JSON.stringify({ __type: "ValidationException" }), "ValidationException"],
    [
      404,
      "<ErrorResponse><Error><Type>Sender</Type><Code>NotFound</Code></Error></ErrorResponse>",
      "NotFound",
    ],
    [500, "Internal Server Error", null],
    [400, "", null],
    [400, JSON.stringify({ __type: 1 }), null],
    [399, JSON.stringify({ __type: "a#NotAnError" }), null],
  ];
  cases.forEach(([statusCode, body, errorCode]) =>
    assert.deepEqual(
      outcomeOfResponse("SendMessage", { statusCode, headers: {}, body }),
      statusCode < 400
        ? { kind: "answered", statusCode, errorCode: null, detail: null }
        : { kind: "answered", statusCode, errorCode, detail: null },
      body,
    ),
  );
});
