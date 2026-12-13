import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { z } from "zod";
import {
  BrowserRunnerNotReadyError,
  createBrowserRuntime,
} from "../src/web/runtime/browserRuntime.ts";
import { createLocalRuntime } from "../src/web/runtime/localRuntime.ts";
import { requestThrough } from "../src/web/runtime/runnerRequest.ts";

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

test("ブラウザ内の実行部は、準備前の依頼をネットワークへ送らずに断る", async () => {
  const fetched = recordFetches(() => Response.json({}));
  const runtime = createBrowserRuntime();

  await assert.rejects(
    requestThrough(runtime.transport, `${ORIGIN}/api/runs`, z.array(z.unknown())),
    (error) => error instanceof BrowserRunnerNotReadyError && /\/api\/runs/.test(error.message),
  );
  await assert.rejects(
    requestThrough(runtime.transport, `${ORIGIN}/api/design/apply`, z.unknown(), { nodes: [] }),
    BrowserRunnerNotReadyError,
  );
  assert.deepEqual(await runtime.readEnvironment(), { state: "preparing", stage: "未初期化" });
  assert.equal(fetched.length, 0);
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
