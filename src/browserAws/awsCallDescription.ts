import { z } from "zod";
import type { AwsCallOutcome } from "./awsActivity.ts";
import type { SerializedRequest, SerializedResponse } from "./awsWorkerProtocol.ts";

export type AwsCallSummary = { operation: string | null; target: string | null };

const FIRST_ERROR_STATUS = 400;

const jsonObjectSchema = z.record(z.string(), z.unknown());
const transactItemsSchema = z.array(z.record(z.string(), z.object({ TableName: z.string() })));
const receivedMessagesSchema = z.object({ Messages: z.array(z.unknown()).optional() });
const errorTypeSchema = z.object({ __type: z.string() });

const headerOf = (headers: Record<string, string>, name: string): string | undefined =>
  Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1];

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const lastPart = (value: string, separator: string): string =>
  value.split(separator).at(-1) ?? value;

// SQS と DynamoDB は JSON の本文、SNS はフォーム形式の本文（または問い合わせ文字列）で引数を送る
const parametersOf = (request: SerializedRequest): Record<string, unknown> => {
  const json = jsonObjectSchema.safeParse(parsedJson(request.body));
  if (json.success) {
    return json.data;
  }
  return Object.fromEntries(new URLSearchParams(request.body || request.queryString));
};

const operationOf = (request: SerializedRequest, parameters: Record<string, unknown>) => {
  const target = headerOf(request.headers, "x-amz-target");
  if (target !== undefined) {
    return lastPart(target, ".");
  }
  return typeof parameters.Action === "string" ? parameters.Action : null;
};

const stringAt = (parameters: Record<string, unknown>, key: string): string | null => {
  const value = parameters[key];
  return typeof value === "string" && value !== "" ? value : null;
};

const transactTablesOf = (parameters: Record<string, unknown>): string | null => {
  const items = transactItemsSchema.safeParse(parameters.TransactItems);
  if (!items.success) {
    return null;
  }
  const tables = new Set(
    items.data.flatMap((item) => Object.values(item).map((each) => each.TableName)),
  );
  return tables.size > 0 ? [...tables].join(",") : null;
};

// 購読の ARN は「トピックの ARN:購読 ID」なので、最後から 2 番目がトピック名
const subscriptionTopicOf = (subscriptionArn: string): string | null =>
  subscriptionArn.split(":").at(-2) ?? null;

const resourceOf = (parameters: Record<string, unknown>): string | null => {
  const queueUrl = stringAt(parameters, "QueueUrl");
  const topicArn = stringAt(parameters, "TopicArn");
  const subscriptionArn = stringAt(parameters, "SubscriptionArn");
  return (
    (queueUrl === null ? null : lastPart(queueUrl, "/")) ??
    stringAt(parameters, "QueueName") ??
    stringAt(parameters, "TableName") ??
    transactTablesOf(parameters) ??
    (topicArn === null ? null : lastPart(topicArn, ":")) ??
    (subscriptionArn === null ? null : subscriptionTopicOf(subscriptionArn)) ??
    stringAt(parameters, "Name")
  );
};

// 購読はトピックから届け先へ向かうので、届け先も添える
const targetOf = (parameters: Record<string, unknown>): string | null => {
  const resource = resourceOf(parameters);
  const endpoint = stringAt(parameters, "Endpoint");
  if (resource === null || endpoint === null) {
    return resource;
  }
  return `${resource} → ${lastPart(endpoint, ":")}`;
};

export const describeAwsCall = (request: SerializedRequest): AwsCallSummary => {
  const parameters = parametersOf(request);
  const operation = operationOf(request, parameters);
  const target = targetOf(parameters);
  if (operation === "PutItem" && target) {
    if (target === "kumuzu-festival") {
      const item = z
        .object({ minutes: z.object({ N: z.string().regex(/^\d{1,3}$/) }) })
        .safeParse(parameters.Item);
      if (item.success) return { operation, target: `${target} 待ち時間 ${item.data.minutes.N}分` };
    }
    if (stringAt(parameters, "ConditionExpression"))
      return { operation, target: `${target}（条件付き）` };
  }
  return { operation, target };
};

// JSON の応答は __type の「#」の後ろ、SNS の XML の応答は <Code> にエラーコードがある
const errorCodeOf = (body: string): string | null => {
  const json = errorTypeSchema.safeParse(parsedJson(body));
  if (json.success) {
    return lastPart(json.data.__type, "#");
  }
  return /<Code>([^<]+)<\/Code>/.exec(body)?.[1] ?? null;
};

// 受信は空振りと受け取れたときで同じ 200 になるので、件数で見分ける
const detailOf = (operation: string | null, body: string): string | null => {
  if (operation === "GetItem") {
    const result = jsonObjectSchema.safeParse(parsedJson(body));
    if (!result.success) return null;
    if (!("Item" in result.data)) return "0 件";
    return jsonObjectSchema.safeParse(result.data.Item).success ? "1 件" : null;
  }
  if (operation !== "ReceiveMessage") {
    return null;
  }
  const received = receivedMessagesSchema.safeParse(parsedJson(body));
  return received.success ? `${received.data.Messages?.length ?? 0} 件` : null;
};

export const outcomeOfResponse = (
  operation: string | null,
  { statusCode, body }: SerializedResponse,
): AwsCallOutcome =>
  statusCode >= FIRST_ERROR_STATUS
    ? { kind: "answered", statusCode, errorCode: errorCodeOf(body), detail: null }
    : { kind: "answered", statusCode, errorCode: null, detail: detailOf(operation, body) };
