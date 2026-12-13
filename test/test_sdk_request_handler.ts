import assert from "node:assert/strict";
import { test } from "node:test";
import type { AwsService, SerializedRequest } from "../src/browserAws/awsWorkerProtocol.ts";
import {
  bodyTextOf,
  browserAwsClientConfig,
  queryStringOf,
  serializeRequest,
  toSdkResponse,
} from "../src/browserAws/sdkRequestHandler.ts";

test("クエリを、配列と値の無いキーも含めて文字列にする", () => {
  assert.equal(queryStringOf(), "");
  assert.equal(queryStringOf({}), "");
  assert.equal(queryStringOf({ Action: "Publish" }), "Action=Publish");
  assert.equal(queryStringOf({ a: ["1", "2"], b: null, c: undefined }), "a=1&a=2&b=&c=");
  assert.equal(queryStringOf({ "x y": "a&b=c" }), "x+y=a%26b%3Dc");
});

test("本文は文字列と UTF-8 のバイト列を受け、無ければ空にし、それ以外は断る", () => {
  assert.equal(bodyTextOf(undefined), "");
  assert.equal(bodyTextOf(null), "");
  assert.equal(bodyTextOf('{"a":1}'), '{"a":1}');
  assert.equal(bodyTextOf(new TextEncoder().encode("注文 #1")), "注文 #1");
  [{}, 1, new ArrayBuffer(1), [1]].forEach((body) => {
    assert.throws(() => bodyTextOf(body), /渡せない形の本文/);
  });
});

test("SDK の要求をそのまま渡せる形にし、応答はバイト列の本文に戻す", () => {
  assert.deepEqual(
    serializeRequest({
      method: "POST",
      hostname: "sns.us-east-1.amazonaws.com",
      path: "/",
      query: { Action: "Publish" },
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "TopicArn=arn",
    }),
    {
      method: "POST",
      hostname: "sns.us-east-1.amazonaws.com",
      path: "/",
      queryString: "Action=Publish",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "TopicArn=arn",
    },
  );
  const { response } = toSdkResponse({ statusCode: 400, headers: { a: "b" }, body: "失敗" });
  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.headers, { a: "b" });
  assert.equal(new TextDecoder().decode(response.body), "失敗");
});

test("サービスごとに架空の接続先と認証情報で、送信をブラウザ内の AWS へ渡す", async () => {
  const delivered: { service: AwsService; request: SerializedRequest; signal?: AbortSignal }[] = [];
  const config = browserAwsClientConfig("dynamodb", async (service, request, signal) => {
    delivered.push({ service, request, signal });
    return { statusCode: 200, headers: {}, body: "{}" };
  });
  const controller = new AbortController();

  await config.requestHandler.handle(
    { method: "POST", hostname: "dynamodb.us-east-1.amazonaws.com", path: "/", headers: {} },
    { abortSignal: controller.signal },
  );
  await config.requestHandler.handle(
    { method: "GET", hostname: "dynamodb.us-east-1.amazonaws.com", path: "/", headers: {} },
    { abortSignal: { aborted: false } },
  );

  assert.equal(config.endpoint, "https://dynamodb.us-east-1.amazonaws.com");
  assert.equal(config.region, "us-east-1");
  assert.equal(config.maxAttempts, 1);
  assert.match(config.credentials.accessKeyId, /BROWSERONLY/);
  assert.deepEqual(
    delivered.map(({ service, signal }) => ({ service, signal })),
    [
      { service: "dynamodb", signal: controller.signal },
      { service: "dynamodb", signal: undefined },
    ],
  );
});
