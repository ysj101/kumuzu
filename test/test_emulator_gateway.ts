import assert from "node:assert/strict";
import { test } from "node:test";
import { emulatorFiles } from "../src/emulator/location.ts";
import { createEmulatorGateway } from "../src/runner/emulatorGateway.ts";
import { EmulatorUnreachableError } from "../src/runner/emulatorUnreachableError.ts";

const FILES_OF_STOPPED_EMULATOR = emulatorFiles("/nonexistent/kumuzu-repository");

test("エミュレーターに届かないときの操作は、起動方法を含む専用のエラーで失敗する", async () => {
  const gateway = createEmulatorGateway({
    files: FILES_OF_STOPPED_EMULATOR,
    checkHealth: async () => ({ reachable: false, reason: "接続を拒否されました" }),
  });

  await assert.rejects(gateway.ensureQueue("any"), (error) => {
    assert.ok(error instanceof EmulatorUnreachableError);
    assert.match(error.message, /接続を拒否されました/);
    assert.match(error.message, /pnpm emulator:start/);
    return true;
  });
  await assert.rejects(gateway.receiveAndDelete("any"), EmulatorUnreachableError);
});

test("エミュレーターが応答しているときの失敗は、元のエラーのまま返す", async () => {
  const gateway = createEmulatorGateway({
    files: FILES_OF_STOPPED_EMULATOR,
    checkHealth: async () => ({ reachable: true }),
  });

  await assert.rejects(gateway.publish("any", "x"), (error) => {
    assert.ok(!(error instanceof EmulatorUnreachableError));
    return true;
  });
});
