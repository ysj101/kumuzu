import assert from "node:assert/strict";
import { test } from "node:test";
import {
  TABLE_ACTIVE,
  TABLE_POLL_ATTEMPTS,
  TABLE_POLL_INTERVAL_MS,
  waitUntilTableActive,
} from "../src/runner/worldBoss/tableReadiness.ts";

const probeReturning = (statuses: (string | undefined)[]) => {
  const pauses: number[] = [];
  const remaining = [...statuses];
  const polls = { count: 0 };
  return {
    pauses,
    polls,
    probe: {
      tableName: "table-under-test",
      readStatus: async () => {
        polls.count += 1;
        return remaining.length > 1 ? remaining.shift() : remaining[0];
      },
      pause: async (durationMs: number) => {
        pauses.push(durationMs);
      },
    },
  };
};

test("最初の問い合わせで ACTIVE なら、待たずに戻る", async () => {
  const { probe, pauses, polls } = probeReturning([TABLE_ACTIVE]);

  await waitUntilTableActive(probe);

  assert.equal(polls.count, 1);
  assert.deepEqual(pauses, []);
});

test("ACTIVE になるまで、短い間隔で問い合わせを繰り返す", async () => {
  const { probe, pauses, polls } = probeReturning(["CREATING", undefined, TABLE_ACTIVE]);

  await waitUntilTableActive(probe);

  assert.equal(polls.count, 3);
  assert.deepEqual(pauses, [TABLE_POLL_INTERVAL_MS, TABLE_POLL_INTERVAL_MS]);
});

test("上限まで問い合わせても ACTIVE にならなければ、テーブル名と状態を含むエラーになる", async () => {
  const { probe, pauses, polls } = probeReturning(["CREATING"]);

  await assert.rejects(waitUntilTableActive(probe), /table-under-test.*CREATING/);

  assert.equal(polls.count, TABLE_POLL_ATTEMPTS);
  assert.equal(pauses.length, TABLE_POLL_ATTEMPTS - 1);
});

test("状態の問い合わせの失敗は、そのまま返す", async () => {
  const { probe } = probeReturning([]);
  const failing = {
    ...probe,
    readStatus: async () => {
      throw new Error("ResourceNotFoundException");
    },
  };

  await assert.rejects(waitUntilTableActive(failing), /ResourceNotFoundException/);
});
