import assert from "node:assert/strict";
import { test } from "node:test";
import { queuePolicyAllowingTopics } from "../src/runner/queuePolicy.ts";

const QUEUE_ARN = "arn:aws:sqs:us-east-1:000000000000:shipping";
const ORDERS_ARN = "arn:aws:sns:us-east-1:000000000000:orders";
const RETURNS_ARN = "arn:aws:sns:us-east-1:000000000000:returns";

test("指定したトピックからの送信だけを、そのキューに許可する", () => {
  assert.deepEqual(JSON.parse(queuePolicyAllowingTopics(QUEUE_ARN, [ORDERS_ARN])), {
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { Service: "sns.amazonaws.com" },
        Action: "sqs:SendMessage",
        Resource: QUEUE_ARN,
        Condition: { ArnEquals: { "aws:SourceArn": [ORDERS_ARN] } },
      },
    ],
  });
});

test("トピックが無ければ、ポリシーを取り除く空文字を返す", () => {
  assert.equal(queuePolicyAllowingTopics(QUEUE_ARN, []), "");
});

test("トピックの順序と重複が違っても同じポリシーになる", () => {
  assert.equal(
    queuePolicyAllowingTopics(QUEUE_ARN, [RETURNS_ARN, ORDERS_ARN, RETURNS_ARN]),
    queuePolicyAllowingTopics(QUEUE_ARN, [ORDERS_ARN, RETURNS_ARN]),
  );
});
