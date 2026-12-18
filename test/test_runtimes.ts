import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { z } from "zod";
import { applyResultSchema } from "../src/domain/orders/applyResult.ts";
import { emulatorStatusSchema } from "../src/domain/emulatorStatus.ts";
import { runHistorySchema } from "../src/domain/orders/runRecord.ts";
import { runnerHealthSchema } from "../src/domain/runnerHealth.ts";
import { runRecordsResponseSchema } from "../src/domain/worldBoss/runRecords.ts";
import { createBrowserRuntime } from "../src/web/runtime/browserRuntime.ts";
import { createLocalRuntime } from "../src/web/runtime/localRuntime.ts";
import { requestThrough } from "../src/web/runtime/runnerRequest.ts";
import type { RunnerTransport } from "../src/web/runtime/runtime.ts";
import { FAN_OUT_DESIGN } from "./design_fixtures.ts";
import { fakeAwsWorker, READY } from "./fake_aws_worker.ts";

const ORIGIN = "http://127.0.0.1:5173";
const originalFetch = globalThis.fetch;

const recordFetches = (respond: (request: Request) => Response): Request[] => {
  const requests: Request[] = [];
  globalThis.fetch = async (input) => {
    const request = input instanceof Request ? input : new Request(input);
    requests.push(request);
    return respond(request);
  };
  return requests;
};

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const sendThrough = (transport: RunnerTransport, path: string, body?: string) =>
  transport(
    new Request(`${ORIGIN}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body,
    }),
  );

const POLL_INTERVAL_MS = 10;
const WAIT_LIMIT_MS = 2000;

// SDK は署名などを非同期に済ませてから送るので、Worker に届くまで待つ
const waitUntil = async (condition: () => boolean): Promise<void> => {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  while (!condition() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
};

const browserRuntimeWithFakeWorkers = () => {
  const workers: ReturnType<typeof fakeAwsWorker>[] = [];
  const runtime = createBrowserRuntime(() => {
    const worker = fakeAwsWorker();
    workers.push(worker);
    return worker.client;
  });
  return { runtime, workers };
};

test("ブラウザ内の実行部は、タブの中で応答し、ネットワークへ送らない", async () => {
  const fetched = recordFetches(() => Response.json({}));
  const { transport } = browserRuntimeWithFakeWorkers().runtime;

  assert.deepEqual(await requestThrough(transport, `${ORIGIN}/api/health`, runnerHealthSchema), {
    status: "ok",
  });
  assert.deepEqual(await requestThrough(transport, `${ORIGIN}/api/runs`, runHistorySchema), []);
  assert.deepEqual(
    await requestThrough(transport, `${ORIGIN}/api/world-boss/runs`, runRecordsResponseSchema),
    { status: "read", records: [] },
  );
  assert.equal(fetched.length, 0);
});

test("ブラウザ内の実行部は、読めない入力を 400 で断る", async () => {
  const { transport } = browserRuntimeWithFakeWorkers().runtime;
  const unreadable = [
    ["/api/runs/input", "{"],
    ["/api/runs/input", "{}"],
    ["/api/runs/receive", "[]"],
    ["/api/design/apply", '{"nodes":"x"}'],
    ["/api/world-boss/runs", '{"initialHp":-1}'],
  ];

  const statuses = await Promise.all(
    unreadable.map(async ([path, body]) => (await sendThrough(transport, path ?? "", body)).status),
  );
  assert.deepEqual(
    statuses,
    unreadable.map(() => 400),
  );
});

test("実行環境の状態は Worker の起動段階に従い、変わるたびに知らせる", async () => {
  const { runtime, workers } = browserRuntimeWithFakeWorkers();
  const notified = { count: 0 };
  runtime.subscribe(() => {
    notified.count += 1;
  });
  const worker = workers[0];
  assert.ok(worker !== undefined);

  assert.deepEqual(await runtime.readEnvironment(), {
    state: "preparing",
    stage: "起動を始めています",
  });
  worker.events.receive({ type: "stage", stage: "installingPackages" });
  assert.deepEqual(await runtime.readEnvironment(), {
    state: "preparing",
    stage: "Moto と依存を導入中",
  });
  worker.events.receive(READY);
  assert.deepEqual(await runtime.readEnvironment(), { state: "ready" });
  assert.equal(notified.count, 2);
});

test("起動に失敗したら再試行を案内し、再試行で古い Worker を止めて新しい Worker で起動し直す", async () => {
  const { runtime, workers } = browserRuntimeWithFakeWorkers();
  workers[0]?.events.receive({ type: "startFailed", reason: "404" });

  assert.deepEqual(await runtime.readEnvironment(), {
    state: "unavailable",
    reason: "ブラウザ内の AWS（Moto）を使えません（起動できませんでした: 404）。",
    recovery: { kind: "retry" },
  });
  runtime.retry();

  assert.equal(workers.length, 2);
  assert.equal(workers[0]?.terminated.count, 1);
  assert.deepEqual(await runtime.readEnvironment(), {
    state: "preparing",
    stage: "起動を始めています",
  });
  workers[1]?.events.receive(READY);
  assert.deepEqual(await runtime.readEnvironment(), { state: "ready" });
});

test("AWS を使う操作はそのときの Worker へ渡し、Worker が使えなければ届かない失敗にして成功を作らない", async () => {
  const { runtime, workers } = browserRuntimeWithFakeWorkers();
  const worker = workers[0];
  assert.ok(worker !== undefined);
  worker.events.receive(READY);

  const applying = sendThrough(
    runtime.transport,
    "/api/design/apply",
    JSON.stringify(FAN_OUT_DESIGN),
  );
  await waitUntil(() => worker.sent.length > 0);
  const reached = worker.sent.map(({ service, request }) => `${service} ${request.hostname}`);
  worker.events.crash("Worker を止めた");
  const applied = applyResultSchema.parse(await (await applying).json());

  assert.ok(reached.length > 0);
  assert.ok(reached.every((line) => /^(sqs|sns) (sqs|sns)\.us-east-1\.amazonaws\.com$/.test(line)));
  assert.ok(Object.values(applied.nodes).every((node) => node.status === "failed"));
  const emulator = await requestThrough(
    runtime.transport,
    `${ORIGIN}/api/emulator`,
    emulatorStatusSchema,
  );
  assert.deepEqual(emulator, {
    reachable: false,
    reason: "異常終了しました: Worker を止めた",
    retryCommand: "画面の「再試行」",
  });
});

test("ローカルの実行部へは GET と JSON の POST を送る", async () => {
  const fetched = recordFetches(() => Response.json({ ok: true }));
  const runtime = createLocalRuntime(ORIGIN);

  await requestThrough(runtime.transport, `${ORIGIN}/api/runs`, z.unknown());
  await requestThrough(runtime.transport, `${ORIGIN}/api/runs/input`, z.unknown(), { a: 1 });

  assert.deepEqual(
    await Promise.all(
      fetched.map(async (request) => ({
        method: request.method,
        path: new URL(request.url).pathname,
        type: request.headers.get("content-type"),
        body: await request.text(),
      })),
    ),
    [
      { method: "GET", path: "/api/runs", type: null, body: "" },
      { method: "POST", path: "/api/runs/input", type: "application/json", body: '{"a":1}' },
    ],
  );
});

test("実行部が失敗を返したら、パス・状態・本文を添えて失敗する", async () => {
  recordFetches(() => new Response("壊れた入力", { status: 400 }));

  await assert.rejects(
    requestThrough(createLocalRuntime(ORIGIN).transport, `${ORIGIN}/api/runs`, z.unknown()),
    { message: `${ORIGIN}/api/runs が 400 を返しました: 壊れた入力` },
  );
});

test("ローカルの実行環境は、エミュレーターの状態を読み、実行部に届かなければ実行部の起動を案内する", async () => {
  recordFetches(() =>
    Response.json({
      reachable: false,
      reason: "起動していません",
      retryCommand: "pnpm emulator:start",
    }),
  );
  assert.deepEqual(await createLocalRuntime(ORIGIN).readEnvironment(), {
    state: "unavailable",
    reason:
      "AWS Emulator に接続できません（起動していません）。起動すると、失敗した要素を再試行できます。",
    recovery: { kind: "command", command: "pnpm emulator:start" },
  });

  globalThis.fetch = async () => {
    throw new TypeError("fetch failed");
  };
  assert.deepEqual(await createLocalRuntime(ORIGIN).readEnvironment(), {
    state: "unavailable",
    reason: "ローカル実行部に接続できません。起動し直してください。",
    recovery: { kind: "command", command: "pnpm dev" },
  });
});

test("AWS を止めると Worker を破棄して使えなくなり、再試行で新しい Worker の窓口から始める", async () => {
  const { runtime, workers } = browserRuntimeWithFakeWorkers();
  workers[0]?.events.receive(READY);
  assert.ok(runtime.stopAws !== null);

  runtime.stopAws();
  assert.equal(workers[0]?.terminated.count, 1);
  assert.deepEqual(await runtime.readEnvironment(), {
    state: "unavailable",
    reason: "ブラウザ内の AWS（Moto）が止まっています。",
    recovery: { kind: "retry" },
  });
  runtime.retry();
  workers[1]?.events.receive(READY);
  assert.deepEqual(await runtime.readEnvironment(), { state: "ready" });
});

test("ローカルの実行環境は、画面から AWS を止められない", () => {
  assert.equal(createLocalRuntime(ORIGIN).stopAws, null);
});

test("ブラウザ内の実行環境は、Worker の起動・停止・再試行の流れを順に記録する", () => {
  const { runtime, workers } = browserRuntimeWithFakeWorkers();
  workers[0]?.events.receive({ type: "stage", stage: "loadingPython" });
  workers[0]?.events.receive({ type: "stage", stage: "installingPackages" });
  workers[0]?.events.receive({ type: "stage", stage: "startingMoto" });
  workers[0]?.events.receive(READY);
  runtime.stopAws?.();
  runtime.retry();
  workers[1]?.events.receive({ type: "startFailed", reason: "404" });

  assert.deepEqual(
    runtime.activity
      ?.entries()
      .map((entry) => (entry.kind === "lifecycle" ? `${entry.tone} ${entry.text}` : entry.kind)),
    [
      "info 起動を始めています",
      "info Python（Pyodide）を起動中",
      "info Moto と依存を導入中",
      "info Moto を初期化中",
      "ready 準備できました（配布物 v1：キャッシュから 30 件・取得 4 件・取り直し 0 件）",
      "failed ブラウザ内の AWS を止めました",
      "info 再試行：古い Worker を捨て、新しい Worker で起動し直します",
      "info 起動を始めています",
      "failed 起動できませんでした: 404",
    ],
  );
});

test("Worker が異常終了したら、その理由を記録する", () => {
  const { runtime, workers } = browserRuntimeWithFakeWorkers();
  workers[0]?.events.crash("メモリ不足");

  assert.deepEqual(runtime.activity?.entries().at(-1), {
    kind: "lifecycle",
    text: "異常終了しました: メモリ不足",
    tone: "failed",
    id: 2,
    at: runtime.activity?.entries().at(-1)?.at,
  });
});

test("ブラウザ内の実行環境は、Worker へ渡した AWS の呼び出しも記録する", async () => {
  const { runtime, workers } = browserRuntimeWithFakeWorkers();
  const worker = workers[0];
  assert.ok(worker !== undefined);
  worker.events.receive(READY);

  const applying = sendThrough(
    runtime.transport,
    "/api/design/apply",
    JSON.stringify(FAN_OUT_DESIGN),
  );
  await waitUntil(() => worker.sent.length > 0);
  worker.events.crash("Worker を止めた");
  await applying;

  const calls = (runtime.activity?.entries() ?? []).flatMap((entry) =>
    entry.kind === "call" ? [entry] : [],
  );
  assert.ok(calls.length > 0);
  assert.ok(calls.every(({ service }) => service === "sqs" || service === "sns"));
  assert.ok(calls.every(({ operation }) => operation !== null));
  assert.deepEqual(calls[0]?.outcome, {
    kind: "unanswered",
    reason: "異常終了しました: Worker を止めた",
  });
});

test("ローカルの実行環境は、タブの中の AWS の記録を持たない", () => {
  assert.equal(createLocalRuntime(ORIGIN).activity, null);
});
