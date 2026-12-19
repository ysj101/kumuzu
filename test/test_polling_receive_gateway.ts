import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createPollingReceiveGateway,
  pauseUnlessAborted,
  RECEIVE_POLL_INTERVAL_MS,
  type Clock,
} from "../src/browserAws/pollingReceiveGateway.ts";
import type { HeldMessage, ReceiveOptions } from "../src/runner/messagingGateway.ts";
import { createMemoryGateway } from "./memory_gateway.ts";

const MESSAGE: HeldMessage = { messageId: "m1", body: "attack", receiptHandle: "r1" };

// 時刻を待つたびに進める時計と、呼ばれるたびに決めた結果を返す受信
const fakeClock = () => {
  const state: { nowMs: number; pauses: number[] } = { nowMs: 0, pauses: [] };
  const clock: Clock = {
    now: () => state.nowMs,
    pause: async (durationMs, signal) => {
      state.pauses.push(durationMs);
      state.nowMs += durationMs;
      if (signal?.aborted === true) {
        throw new DOMException("中断", "AbortError");
      }
    },
  };
  return { clock, state };
};

const scriptedReceive = (results: HeldMessage[][]) => {
  const calls: ReceiveOptions[] = [];
  const inner = {
    ...createMemoryGateway(),
    receive: async (_queueUrl: string, options: ReceiveOptions) => {
      calls.push(options);
      return results.shift() ?? [];
    },
  };
  return { inner, calls };
};

test("メッセージが届くまで、待たない受信を間隔を空けて繰り返す", async () => {
  const { clock, state } = fakeClock();
  const { inner, calls } = scriptedReceive([[], [], [MESSAGE]]);

  const received = await createPollingReceiveGateway(inner, clock).receive("q", { waitSeconds: 5 });

  assert.deepEqual(received, [MESSAGE]);
  assert.deepEqual(
    calls.map(({ waitSeconds }) => waitSeconds),
    [0, 0, 0],
  );
  assert.deepEqual(state.pauses, [RECEIVE_POLL_INTERVAL_MS, RECEIVE_POLL_INTERVAL_MS]);
});

test("待ち受けの上限まで届かなければ空で返し、上限を越えて待たない", async () => {
  const { clock, state } = fakeClock();
  const { inner, calls } = scriptedReceive([]);
  const waitSeconds = 1;

  assert.deepEqual(
    await createPollingReceiveGateway(inner, clock).receive("q", { waitSeconds }),
    [],
  );
  assert.equal(
    state.pauses.reduce((sum, each) => sum + each, 0),
    waitSeconds * 1000,
  );
  assert.equal(calls.length, (waitSeconds * 1000) / RECEIVE_POLL_INTERVAL_MS + 1);
});

test("待たない受信は一度だけ送る", async () => {
  const { clock, state } = fakeClock();
  const { inner, calls } = scriptedReceive([]);

  assert.deepEqual(
    await createPollingReceiveGateway(inner, clock).receive("q", { waitSeconds: 0 }),
    [],
  );
  assert.equal(calls.length, 1);
  assert.deepEqual(state.pauses, []);
});

test("中断されていれば受信を送らずに失敗し、待っている間に中断されたら次の受信を送らない", async () => {
  const { clock } = fakeClock();
  const before = scriptedReceive([]);
  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(
    createPollingReceiveGateway(before.inner, clock).receive("q", {
      waitSeconds: 5,
      signal: aborted.signal,
    }),
    { name: "AbortError" },
  );
  assert.equal(before.calls.length, 0);

  const during = scriptedReceive([]);
  const controller = new AbortController();
  const abortingClock: Clock = {
    now: clock.now,
    pause: async (durationMs, signal) => {
      controller.abort();
      return clock.pause(durationMs, signal);
    },
  };
  await assert.rejects(
    createPollingReceiveGateway(during.inner, abortingClock).receive("q", {
      waitSeconds: 5,
      signal: controller.signal,
    }),
    { name: "AbortError" },
  );
  assert.equal(during.calls.length, 1);
});

test("中断できる待ちは、時間が来れば終わり、中断されれば途中で失敗する", async () => {
  await pauseUnlessAborted(1);
  const controller = new AbortController();
  const waiting = pauseUnlessAborted(60_000, controller.signal);
  controller.abort();
  await assert.rejects(waiting, { name: "AbortError" });
  const already = new AbortController();
  already.abort();
  await assert.rejects(pauseUnlessAborted(1, already.signal), { name: "AbortError" });
});

test("注文の受信と削除でも Worker を待機させず、届いた分だけ削除する", async () => {
  const { clock } = fakeClock();
  const { inner, calls } = scriptedReceive([[], [MESSAGE]]);
  const deleted: string[] = [];
  inner.deleteMessage = async (_url, receipt) => {
    deleted.push(receipt);
  };
  const gateway = createPollingReceiveGateway(inner, clock);
  assert.deepEqual(await gateway.receiveAndDelete("q"), [{ messageId: "m1", body: "attack" }]);
  assert.deepEqual(
    calls.map((call) => call.waitSeconds),
    [0, 0],
  );
  assert.deepEqual(deleted, ["r1"]);
});
