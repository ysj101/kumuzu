import { z } from "zod";

const REQUEST_TIMEOUT_MS = 30_000;
const ROUTING_DATE = "20000101";
const ROUTING_REGION = "us-east-1";

export type AwsService = { targetPrefix: string; signingName: string | undefined };

export const DYNAMODB: AwsService = { targetPrefix: "DynamoDB_20120810", signingName: undefined };
export const SQS: AwsService = { targetPrefix: "AmazonSQS", signingName: "sqs" };
export const SQS_WITHOUT_ROUTING: AwsService = {
  targetPrefix: "AmazonSQS",
  signingName: undefined,
};

export type AwsJsonResponse = { errorType: string | undefined; body: unknown };

export type AwsJsonCall = (
  service: AwsService,
  operation: string,
  input: unknown,
) => Promise<AwsJsonResponse>;

const errorBodySchema = z.object({ __type: z.string() });

export const errorTypeName = (body: unknown): string | undefined => {
  const parsed = errorBodySchema.safeParse(body);
  return parsed.success ? parsed.data.__type.split("#").at(-1) : undefined;
};

// 署名検証を切っていても、SQS への振り分けは Authorization のサービス名で決まる
export const routingAuthorization = (signingName: string): string =>
  [
    `AWS4-HMAC-SHA256 Credential=unsigned/${ROUTING_DATE}/${ROUTING_REGION}/${signingName}/aws4_request`,
    "SignedHeaders=host",
    "Signature=0",
  ].join(", ");

export const requestHeaders = (service: AwsService, operation: string): Record<string, string> => ({
  "Content-Type": "application/x-amz-json-1.0",
  "X-Amz-Target": `${service.targetPrefix}.${operation}`,
  ...(service.signingName === undefined
    ? {}
    : { Authorization: routingAuthorization(service.signingName) }),
});

const parseBody = (text: string): unknown => {
  try {
    return text === "" ? {} : JSON.parse(text);
  } catch {
    return text;
  }
};

export const toAwsJsonResponse = (
  httpOk: boolean,
  status: number,
  text: string,
): AwsJsonResponse => {
  const body = parseBody(text);
  return { errorType: httpOk ? undefined : (errorTypeName(body) ?? `HTTP ${status}`), body };
};

export const createAwsJsonCall =
  (endpoint: string): AwsJsonCall =>
  async (service, operation, input) => {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: requestHeaders(service, operation),
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      return toAwsJsonResponse(response.ok, response.status, await response.text());
    } catch (error) {
      throw new Error(`${service.targetPrefix}.${operation} を ${endpoint} へ送れませんでした`, {
        cause: error,
      });
    }
  };
