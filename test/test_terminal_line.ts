import assert from "node:assert/strict";
import { test } from "node:test";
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

test("起動の流れの行は moto の印で、文と調子をそのまま出す", () => {
  assert.deepEqual(
    terminalLineOf({
      kind: "lifecycle",
      text: "Moto を初期化中",
      tone: "info",
      id: 1,
      at: localTime(6, 58, 1, 234),
    }),
    { time: "06:58:01.234", tag: "moto", text: "Moto を初期化中", tone: "info" },
  );
});
