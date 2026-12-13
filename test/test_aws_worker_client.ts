import assert from "node:assert/strict";
import { test } from "node:test";
import type { SerializedRequest, ToWorkerMessage } from "../src/browserAws/awsWorkerProtocol.ts";
import {
  createAwsWorkerClient,
  TERMINATED_REASON,
  type AwsWorkerState,
} from "../src/browserAws/awsWorkerClient.ts";

const REQUEST: SerializedRequest = {
  method: "POST",
  hostname: "sqs.us-east-1.amazonaws.com",
  path: "/",
  queryString: "",
  headers: { "content-type": "application/x-amz-json-1.0" },
  body: "{}",
};

const responseOf = (body: string) => ({ statusCode: 200, headers: {}, body });

const DISTRIBUTION = { distributionVersion: "v1", fromCache: 30, fetched: 4, refetched: 0 };
const READY = { type: "ready", distribution: DISTRIBUTION };

const fakeWorker = () => {
  const sent: ToWorkerMessage[] = [];
  const terminated = { count: 0 };
  const events: { receive: (data: unknown) => void; crash: (reason: string) => void } = {
    receive: () => undefined,
    crash: () => undefined,
  };
  const client = createAwsWorkerClient((given) => {
    events.receive = given.receive;
    events.crash = given.crash;
    return {
      send: (message) => sent.push(message),
      terminate: () => {
        terminated.count += 1;
      },
    };
  });
  const states: AwsWorkerState[] = [];
  client.subscribe((state) => states.push(state));
  return { client, sent, terminated, states, events };
};

test("起動段階と準備完了を順に知らせる", () => {
  const { client, states, events } = fakeWorker();

  assert.deepEqual(client.state(), { status: "starting", stage: null });
  events.receive({ type: "stage", stage: "loadingPython" });
  events.receive({ type: "stage", stage: "installingPackages" });
  events.receive({ type: "stage", stage: "startingMoto" });
  events.receive(READY);

  assert.deepEqual(states, [
    { status: "starting", stage: "loadingPython" },
    { status: "starting", stage: "installingPackages" },
    { status: "starting", stage: "startingMoto" },
    { status: "ready", distribution: DISTRIBUTION },
  ]);
  assert.deepEqual(client.state(), { status: "ready", distribution: DISTRIBUTION });
});

test("起動中の依頼も送り、応答は要求 ID で元の依頼へ返す（順不同でも混ざらない）", async () => {
  const { client, sent, events } = fakeWorker();

  const first = client.send("sqs", REQUEST);
  const second = client.send("dynamodb", { ...REQUEST, body: '{"TableName":"t"}' });
  assert.deepEqual(
    sent.map(({ requestId, service }) => ({ requestId, service })),
    [
      { requestId: 1, service: "sqs" },
      { requestId: 2, service: "dynamodb" },
    ],
  );
  events.receive({ type: "response", requestId: 2, response: responseOf("second") });
  events.receive({ type: "response", requestId: 1, response: responseOf("first") });

  assert.equal((await first).body, "first");
  assert.equal((await second).body, "second");
});

test("失敗した依頼だけを、その理由で失敗させる", async () => {
  const { client, events } = fakeWorker();

  const failing = client.send("sqs", REQUEST);
  const succeeding = client.send("sqs", REQUEST);
  events.receive({ type: "requestFailed", requestId: 1, reason: "QueueDoesNotExist" });
  events.receive({ type: "response", requestId: 2, response: responseOf("ok") });

  await assert.rejects(failing, { message: "QueueDoesNotExist" });
  assert.equal((await succeeding).body, "ok");
});

test("破棄すると、応答待ちの依頼を失敗させ、以後の依頼は送らずに断る", async () => {
  const { client, sent, terminated, events } = fakeWorker();
  events.receive(READY);

  const waiting = client.send("sns", REQUEST);
  client.terminate();
  events.receive({ type: "response", requestId: 1, response: responseOf("late") });

  await assert.rejects(waiting, { message: TERMINATED_REASON });
  await assert.rejects(client.send("sqs", REQUEST), { message: TERMINATED_REASON });
  assert.equal(sent.length, 1);
  assert.equal(terminated.count, 1);
  assert.deepEqual(client.state(), { status: "terminated" });
});

test("異常終了と起動失敗は、応答待ちの依頼をその理由で失敗させ、あとの知らせで状態を戻さない", async () => {
  const crashed = fakeWorker();
  const waiting = crashed.client.send("sqs", REQUEST);
  crashed.events.crash("out of memory");
  crashed.events.receive(READY);

  await assert.rejects(waiting, { message: "異常終了しました: out of memory" });
  assert.deepEqual(crashed.client.state(), {
    status: "failed",
    reason: "異常終了しました: out of memory",
  });

  const failedStart = fakeWorker();
  const queued = failedStart.client.send("sqs", REQUEST);
  failedStart.events.receive({ type: "startFailed", reason: "wheel を取得できません" });

  await assert.rejects(queued, { message: "起動できませんでした: wheel を取得できません" });
  await assert.rejects(failedStart.client.send("sqs", REQUEST), /起動できませんでした/);
  assert.equal(failedStart.sent.length, 1);
});

test("取り消された依頼は送らず、待っている間に取り消されたら遅れた応答を捨てる", async () => {
  const { client, sent, events } = fakeWorker();

  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(client.send("sqs", REQUEST, aborted.signal), { name: "AbortError" });
  assert.equal(sent.length, 0);

  const later = new AbortController();
  const waiting = client.send("sqs", REQUEST, later.signal);
  later.abort();
  events.receive({ type: "response", requestId: 1, response: responseOf("late") });
  await assert.rejects(waiting, { name: "AbortError" });

  const next = client.send("sqs", REQUEST);
  events.receive({ type: "response", requestId: 2, response: responseOf("next") });
  assert.equal((await next).body, "next");
});

test("読めない知らせと、知らない要求 ID への応答は無視する", async () => {
  const { client, states, events } = fakeWorker();
  const waiting = client.send("sqs", REQUEST);

  [
    null,
    "ready",
    { type: "ready" },
    { type: "unknown" },
    { type: "stage", stage: "flying" },
    { type: "response", requestId: "1", response: responseOf("x") },
    { type: "response", requestId: 1, response: { statusCode: 200 } },
    { type: "response", requestId: 99, response: responseOf("stray") },
  ].forEach((data) => events.receive(data));

  assert.deepEqual(states, []);
  events.receive({ type: "response", requestId: 1, response: responseOf("ok") });
  assert.equal((await waiting).body, "ok");
});
