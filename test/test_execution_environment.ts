import assert from "node:assert/strict";
import { test } from "node:test";
import {
  environmentOfEmulatorStatus,
  LOCAL_RUNNER_DOWN,
} from "../src/web/runtime/executionEnvironment.ts";

test("エミュレーターに届けば使える", () => {
  assert.deepEqual(
    environmentOfEmulatorStatus({ reachable: true, endpoint: "https://127.0.0.1:9297" }),
    { state: "ready" },
  );
});

test("エミュレーターに届かなければ、理由と実行部が返した起動コマンドを復旧手段にする", () => {
  assert.deepEqual(
    environmentOfEmulatorStatus({
      reachable: false,
      reason: "起動していません",
      retryCommand: "pnpm emulator:start",
    }),
    {
      state: "unavailable",
      reason:
        "AWS Emulator に接続できません（起動していません）。起動すると、失敗した要素を再試行できます。",
      recovery: { kind: "command", command: "pnpm emulator:start" },
    },
  );
});

test("ローカル実行部に届かないときは、実行部の起動コマンドを案内する", () => {
  assert.deepEqual(LOCAL_RUNNER_DOWN, {
    state: "unavailable",
    reason: "ローカル実行部に接続できません。起動し直してください。",
    recovery: { kind: "command", command: "pnpm dev" },
  });
});
