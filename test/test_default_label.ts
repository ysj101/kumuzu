import assert from "node:assert/strict";
import { test } from "node:test";
import { firstFreeLabel } from "../src/domain/defaultLabel.ts";

const LABEL_POOL = [
  "server-1",
  "server-2",
  "server-3",
  "server-5",
  "server",
  "",
  "web",
  "server-1",
];
const ROUNDS = 2000;
const MAX_TAKEN = 10;
const MINSTD_MULTIPLIER = 48271;
const MINSTD_MODULUS = 2147483647;

// 再現できるよう、種を固定した疑似乱数で使用中の名前の組を作る
const takenLabelSets = (): string[][] => {
  const state = { seed: 7 };
  const next = () => {
    state.seed = (state.seed * MINSTD_MULTIPLIER) % MINSTD_MODULUS;
    return state.seed / MINSTD_MODULUS;
  };
  return Array.from({ length: ROUNDS }, () =>
    Array.from(
      { length: Math.floor(next() * MAX_TAKEN) },
      () => LABEL_POOL[Math.floor(next() * LABEL_POOL.length)] ?? "",
    ),
  );
};

test("使われていない最小の番号の名前を返し、それより小さい番号はすべて使用中", () => {
  for (const taken of takenLabelSets()) {
    const label = firstFreeLabel("server", taken);
    const number = Number(label.replace("server-", ""));

    assert.ok(!taken.includes(label), `${label} は使用中: ${taken.join(",")}`);
    assert.ok(Number.isInteger(number) && number >= 1, label);
    for (const smaller of Array.from({ length: number - 1 }, (_unused, index) => index + 1)) {
      assert.ok(taken.includes(`server-${smaller}`), `server-${smaller} が空いている`);
    }
  }
});
