import assert from "node:assert/strict";
import { test } from "node:test";
import type { AwsWorkerClient } from "../src/browserAws/awsWorkerClient.ts";
import { createBrowserAws } from "../src/browserAws/browserAws.ts";
import { pauseFor } from "../src/runner/browserRunner.ts";
import { fakeAwsWorker, READY } from "./fake_aws_worker.ts";

const TOPIC_ARN = "arn:aws:sns:us-east-1:123456789012:orders";

test("Worker を作り直すと、依頼が新しい Worker に届く", async () => {
  const first = fakeAwsWorker();
  const second = fakeAwsWorker();
  const current: { client: AwsWorkerClient } = { client: first.client };
  const { gateway } = createBrowserAws(() => current.client, pauseFor);

  for (const worker of [first, second]) {
    current.client = worker.client;
    worker.events.receive(READY);
    const pending = gateway.listSubscriptions(TOPIC_ARN);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(worker.sent.length, 1);
    worker.events.receive({
      type: "response",
      requestId: 1,
      response: {
        statusCode: 200,
        headers: {},
        body: "<ListSubscriptionsByTopicResponse><ListSubscriptionsByTopicResult><Subscriptions/></ListSubscriptionsByTopicResult></ListSubscriptionsByTopicResponse>",
      },
    });
    assert.deepEqual(await pending, []);
  }
});
