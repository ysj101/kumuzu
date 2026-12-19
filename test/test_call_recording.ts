import assert from "node:assert/strict";
import { test } from "node:test";
import type { AwsActivity } from "../src/browserAws/awsActivity.ts";
import type { SerializedRequest } from "../src/browserAws/awsWorkerProtocol.ts";
import { recordingCalls } from "../src/browserAws/callRecording.ts";
import { fakeAwsWorker, READY } from "./fake_aws_worker.ts";

const PUBLISH: SerializedRequest = {
  method: "POST",
  hostname: "sns.us-east-1.amazonaws.com",
  path: "/",
  queryString: "",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: "Action=Publish&TopicArn=arn%3Aaws%3Asns%3Aus-east-1%3A1%3Aorders&Message=x",
};

const recorder = () => {
  const worker = fakeAwsWorker();
  const recorded: AwsActivity[] = [];
  const clock = { now: 1000 };
  const client = recordingCalls(
    worker.client,
    (activity) => recorded.push(activity),
    () => clock.now,
  );
  return { worker, recorded, clock, client };
};

test("応答が来た呼び出しは、操作名・対象・状態コード・所要時間を記録し、応答をそのまま返す", async () => {
  const { worker, recorded, clock, client } = recorder();
  worker.events.receive(READY);
  const sending = client.send("sns", PUBLISH);
  clock.now = 1012.4;
  const response = { statusCode: 200, headers: {}, body: "<PublishResponse/>" };
  worker.events.receive({ type: "response", requestId: 1, response });

  assert.deepEqual(await sending, response);
  assert.deepEqual(recorded, [
    {
      kind: "call",
      service: "sns",
      operation: "Publish",
      target: "orders",
      outcome: { kind: "answered", statusCode: 200, errorCode: null, detail: null },
      durationMs: 12,
      count: 1,
    },
  ]);
});

test("応答が来なかった呼び出しは、その理由を記録して、同じ失敗で断る", async () => {
  const { worker, recorded, client } = recorder();
  const controller = new AbortController();
  const failing = client.send("sns", PUBLISH);
  const aborting = client.send("sns", PUBLISH, controller.signal);
  worker.events.receive({ type: "requestFailed", requestId: 1, reason: "Wasm が例外を投げました" });
  controller.abort();
  worker.events.crash("メモリ不足");
  const afterCrash = client.send("sns", PUBLISH);

  await assert.rejects(failing, { message: "Wasm が例外を投げました" });
  await assert.rejects(aborting, { name: "AbortError" });
  await assert.rejects(afterCrash, { message: "異常終了しました: メモリ不足" });
  assert.deepEqual(
    recorded.map((activity) => (activity.kind === "call" ? activity.outcome : activity.kind)),
    [
      { kind: "unanswered", reason: "Wasm が例外を投げました" },
      { kind: "unanswered", reason: "依頼を取り消しました" },
      { kind: "unanswered", reason: "異常終了しました: メモリ不足" },
    ],
  );
});

test("送信のほかは、包んだ Worker の口をそのまま使う", () => {
  const { worker, client } = recorder();
  const states: string[] = [];
  client.subscribe((state) => states.push(state.status));
  worker.events.receive(READY);
  client.terminate();

  assert.deepEqual(states, ["ready", "terminated"]);
  assert.equal(client.state().status, "terminated");
  assert.equal(worker.terminated.count, 1);
});
