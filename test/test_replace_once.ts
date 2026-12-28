import assert from "node:assert/strict";
import { test } from "node:test";
import { replaceOnce } from "../wasm/replaceOnce.ts";

const DELAY = "const DELAY: u64 = 3;";
const NO_DELAY = "const DELAY: u64 = 0;";

test("ちょうど 1 か所にある記述だけを書き換え、前後は変えない", () => {
  assert.equal(
    replaceOnce(`before\n${DELAY}\nafter\n`, DELAY, NO_DELAY),
    `before\n${NO_DELAY}\nafter\n`,
  );
});

test("置き換え後の文字列にある $ の並びを、そのまま入れる", () => {
  assert.equal(replaceOnce("a", "a", "$&$1$$"), "$&$1$$");
});

test("記述が無ければ、探した記述を示して失敗する", () => {
  assert.throws(() => replaceOnce("const DELAY: u64 = 5;", DELAY, NO_DELAY), {
    message: `書き換える記述がちょうど 1 か所ではありません（0 か所）: ${DELAY}`,
  });
  assert.throws(() => replaceOnce("", DELAY, NO_DELAY), /0 か所/);
});

test("記述が複数あれば、どれを書き換えるか決められないので失敗する", () => {
  assert.throws(() => replaceOnce(`${DELAY}\n${DELAY}`, DELAY, NO_DELAY), /2 か所/);
});
