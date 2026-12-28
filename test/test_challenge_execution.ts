import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { createActivityLog } from "../src/browserAws/activityLog.ts";
import { createChallengeExecution } from "../src/web/runtime/challengeExecution.ts";
import type { RunnerTransport } from "../src/web/runtime/runtime.ts";
import { terminalLineOf } from "../src/web/terminal/terminalLine.ts";

const fixture = (transport: RunnerTransport = async () => Response.json({ ok: true })) => {
  let time = 0;
  const activity = createActivityLog(() => time);
  const execution = createChallengeExecution(
    { mode: "local", activity, transport },
    "sample",
    () => time,
  );
  return {
    execution,
    advance: () => {
      time += 8;
    },
    events: () => activity.entries().filter((e) => e.kind === "execution"),
  };
};

test("画面内のサービスと実行の所要時間を同じ番号で記録し、例外をそのまま返す", () => {
  const { execution, events, advance } = fixture();
  const error = new Error("private");
  assert.throws(
    () =>
      execution.simulate("保存", (service) => {
        advance();
        return service("DB", "書込", () => {
          advance();
          throw error;
        });
      }),
    (e) => e === error,
  );
  const lines = events();
  assert.equal(new Set(lines.map((e) => e.executionId)).size, 1);
  assert.deepEqual(
    lines.map((e) => [e.service, e.phase, e.phase === "started" ? null : e.durationMs]),
    [
      [undefined, "started", null],
      ["DB", "failed", 8],
      [undefined, "failed", 16],
    ],
  );
  assert.doesNotMatch(JSON.stringify(lines), /private/);
});

test("並行する実行が逆順に終わってもサービスと成否が混ざらない", async () => {
  const { execution, events } = fixture();
  let rejectFirst: (error: Error) => void = assert.fail;
  const gate = new Promise<never>((_, reject) => {
    rejectFirst = reject;
  });
  const first = execution.simulate("先", (service) => service("DB", "取得", () => gate));
  await execution.simulate("後", (service) =>
    service("DB", "取得", async () => ({ ok: true }) as const),
  );
  rejectFirst(new Error("private"));
  await assert.rejects(first, /private/);
  const lines = events();
  const a = lines[0]?.executionId,
    b = lines[1]?.executionId;
  assert.notEqual(a, b);
  assert.deepEqual(
    lines.map((e) => [e.executionId, e.phase]),
    [
      [a, "started"],
      [b, "started"],
      [b, "completed"],
      [b, "completed"],
      [a, "failed"],
      [a, "failed"],
    ],
  );
});
const url = "https://example.test/api";
const schema = z.object({ ok: z.boolean() });
test("ローカルでも応答の成否を判定し、監視、入力、応答、例外の本文を記録しない", async () => {
  const { execution, events } = fixture(async (req) =>
    req.url === url
      ? Response.json({ ok: false, secret: "private" })
      : new Response("private", { status: 500 }),
  );
  await execution.read(url, schema);
  assert.deepEqual(events(), []);
  const value = await execution.request("申込", url, schema, { memo: "private" }, (r) => !r.ok);
  assert.equal(value.ok, false);
  await assert.rejects(
    execution.request("再送", url + "/retry?memo=private", schema, {}),
    /private/,
  );
  assert.deepEqual(
    events().map((e) => e.phase),
    ["started", "completed", "failed", "started", "failed", "failed"],
  );
  const lines = events().map(terminalLineOf);
  assert.match(lines[1]?.text ?? "", /HTTP POST \/api → 完了（200）/);
  assert.match(lines[4]?.text ?? "", /HTTP POST \/api\/retry → 失敗（500）/);
  assert.ok(
    events().every((e) => e.challengeId === "sample" && terminalLineOf(e).tag === "ローカル"),
  );
  assert.doesNotMatch(JSON.stringify(events()), /private/);
});
