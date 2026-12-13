import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { z } from "zod";
import { applyResultSchema } from "../src/domain/applyResult.ts";
import { emulatorStatusSchema } from "../src/domain/emulatorStatus.ts";
import { runHistorySchema } from "../src/domain/runRecord.ts";
import { runnerHealthSchema } from "../src/domain/runnerHealth.ts";
import { runRecordsResponseSchema } from "../src/domain/worldBoss/runRecords.ts";
import { createBrowserRuntime } from "../src/web/runtime/browserRuntime.ts";
import { createLocalRuntime } from "../src/web/runtime/localRuntime.ts";
import { requestThrough } from "../src/web/runtime/runnerRequest.ts";
import type { RunnerTransport } from "../src/web/runtime/runtime.ts";
import { FAN_OUT_DESIGN } from "./design_fixtures.ts";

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

test("ブラウザ内の実行部は、タブの中で応答し、ネットワークへ送らない", async () => {
  const fetched = recordFetches(() => Response.json({}));
  const { transport } = createBrowserRuntime();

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
  const { transport } = createBrowserRuntime();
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

test("ブラウザ内の AWS をつなぐまでは、AWS を使う操作を届かない失敗として返し、成功を作らない", async () => {
  const { transport } = createBrowserRuntime();

  const emulator = await requestThrough(transport, `${ORIGIN}/api/emulator`, emulatorStatusSchema);
  assert.deepEqual(emulator, {
    reachable: false,
    reason: "まだ起動していません",
    retryCommand: "画面の「再試行」",
  });
  const applied = applyResultSchema.parse(
    await (
      await sendThrough(transport, "/api/design/apply", JSON.stringify(FAN_OUT_DESIGN))
    ).json(),
  );
  assert.ok(Object.values(applied.nodes).every((node) => node.status === "failed"));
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
