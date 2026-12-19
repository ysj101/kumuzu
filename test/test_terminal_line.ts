import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActivityTone, AwsActivityEntry } from "../src/browserAws/awsActivity.ts";
import { formatClockWithMilliseconds, terminalLineOf } from "../src/web/terminal/terminalLine.ts";

const localTime = (hours: number, minutes: number, seconds: number, milliseconds: number) =>
  new Date(2026, 11, 16, hours, minutes, seconds, milliseconds).getTime();

test("時刻は手元の時間帯で、時・分・秒を 2 桁、ミリ秒を 3 桁で出す", () => {
  const cases: [number, string][] = [
    [localTime(6, 58, 1, 234), "06:58:01.234"],
    [localTime(0, 0, 0, 0), "00:00:00.000"],
    [localTime(23, 59, 59, 999), "23:59:59.999"],
    [localTime(12, 5, 9, 7), "12:05:09.007"],
  ];
  cases.forEach(([at, expected]) => assert.equal(formatClockWithMilliseconds(at), expected));
});

test("起動の流れの行は wasm の印で、文と調子をそのまま出す", () => {
  assert.deepEqual(
    terminalLineOf({
      kind: "lifecycle",
      text: "AWS Emulator を初期化中",
      tone: "info",
      id: 1,
      at: localTime(6, 58, 1, 234),
    }),
    { time: "06:58:01.234", tag: "wasm", text: "AWS Emulator を初期化中", tone: "info" },
  );
});

const callEntry = (
  overrides: Partial<Extract<AwsActivityEntry, { kind: "call" }>>,
): AwsActivityEntry => ({
  kind: "call",
  service: "sqs",
  operation: "ReceiveMessage",
  target: "shipping",
  outcome: { kind: "answered", statusCode: 200, errorCode: null, detail: "0 件" },
  durationMs: 3,
  count: 1,
  id: 1,
  at: localTime(6, 58, 1, 234),
  ...overrides,
});

test("呼び出しの行は、サービスの印で、操作名・対象・結果・所要時間・回数を出す", () => {
  const cases: [
    Partial<Extract<AwsActivityEntry, { kind: "call" }>>,
    string,
    string,
    ActivityTone,
  ][] = [
    [{}, "sqs", "ReceiveMessage shipping → 200 0 件 3ms", "info"],
    [{ count: 25 }, "sqs", "ReceiveMessage shipping → 200 0 件 3ms ×25", "info"],
    [
      {
        service: "sns",
        operation: "Subscribe",
        target: "orders → shipping",
        outcome: { kind: "answered", statusCode: 200, errorCode: null, detail: null },
      },
      "sns",
      "Subscribe orders → shipping → 200 3ms",
      "info",
    ],
    [
      {
        service: "dynamodb",
        operation: "PutItem",
        target: "boss",
        outcome: {
          kind: "answered",
          statusCode: 400,
          errorCode: "ConditionalCheckFailedException",
          detail: null,
        },
      },
      "dynamodb",
      "PutItem boss → 400 ConditionalCheckFailedException 3ms",
      "failed",
    ],
    [
      { outcome: { kind: "answered", statusCode: 500, errorCode: null, detail: null } },
      "sqs",
      "ReceiveMessage shipping → 500 3ms",
      "failed",
    ],
    [
      {
        operation: null,
        target: null,
        outcome: { kind: "unanswered", reason: "依頼を取り消しました" },
      },
      "sqs",
      "（操作名を読めません） → 応答なし（依頼を取り消しました） 3ms",
      "failed",
    ],
  ];
  cases.forEach(([overrides, tag, text, tone]) =>
    assert.deepEqual(terminalLineOf(callEntry(overrides)), {
      time: "06:58:01.234",
      tag,
      text,
      tone,
    }),
  );
});
