import assert from "node:assert/strict";
import { test } from "node:test";
import type { AwsWorkerClient } from "../src/browserAws/awsWorkerClient.ts";
import { createBrowserAws } from "../src/browserAws/browserAws.ts";
import { pauseFor } from "../src/runner/browserRunner.ts";
import { fakeAwsWorker, READY } from "./fake_aws_worker.ts";

const TOPIC_ARN = "arn:aws:sns:us-east-1:123456789012:orders";
const QUEUE = { queueUrl: "https://sqs/queue", queueArn: "arn:aws:sqs:us-east-1:123456789012:q" };

test("Worker を作り直すと、前の Moto で覚えた購読を新しい Moto に持ち込まない", async () => {
  const first = fakeAwsWorker();
  const second = fakeAwsWorker();
  const current: { client: AwsWorkerClient } = { client: first.client };
  first.events.receive(READY);
  const { gateway } = createBrowserAws(() => current.client, pauseFor);

  const subscribed = await gateway.subscribe(TOPIC_ARN, QUEUE.queueArn);
  assert.deepEqual(await gateway.listSubscriptions(TOPIC_ARN), [subscribed]);

  current.client = second.client;
  second.events.receive(READY);
  assert.deepEqual(await gateway.listSubscriptions(TOPIC_ARN), []);
  current.client = first.client;
  assert.deepEqual(await gateway.listSubscriptions(TOPIC_ARN), [subscribed]);
});
