import assert from "node:assert/strict";
import { test } from "node:test";
import type { Attack } from "../src/domain/worldBoss/attack.ts";
import { attackMessageBodyOf, attackOfMessageBody } from "../src/domain/worldBoss/attackMessage.ts";

const ATTACK: Attack = { runId: "run-1", attackId: "attack-1", playerId: "aoi", damage: 1 };

const reasonOf = (body: string, runId = "run-1"): string => {
  const reading = attackOfMessageBody(body, runId);
  assert.equal(reading.readable, false, body);
  return reading.readable ? "" : reading.reason;
};

test("攻撃は本文にして読み戻しても同じで、攻撃ID を本文で運ぶ", () => {
  const body = attackMessageBodyOf(ATTACK);

  assert.deepEqual(attackOfMessageBody(body, "run-1"), { readable: true, attack: ATTACK });
  assert.match(body, /"attackId":"attack-1"/);
});

test("余分な項目は捨てて、攻撃の項目だけを読む", () => {
  const body = JSON.stringify({ ...ATTACK, note: "extra" });

  assert.deepEqual(attackOfMessageBody(body, "run-1"), { readable: true, attack: ATTACK });
});

test("JSON でない本文と空の本文は、理由つきで読めないと返す", () => {
  assert.equal(reasonOf("not json"), "本文が JSON ではありません");
  assert.equal(reasonOf(""), "本文が JSON ではありません");
});

test("攻撃の形でない本文は、理由つきで読めないと返す", () => {
  const malformed: unknown[] = [
    null,
    [],
    "attack-1",
    {},
    { ...ATTACK, attackId: "" },
    { ...ATTACK, attackId: undefined },
    { ...ATTACK, playerId: "mio" },
    { ...ATTACK, damage: 0 },
    { ...ATTACK, damage: "1" },
    { ...ATTACK, runId: 1 },
  ];

  for (const value of malformed) {
    assert.match(reasonOf(JSON.stringify(value)), /^本文が攻撃の形ではありません: /);
  }
});

test("別の実行の攻撃は、その実行ID を理由に含めて読めないと返す", () => {
  assert.equal(reasonOf(attackMessageBodyOf(ATTACK), "run-2"), "別の実行 run-1 の攻撃です");
});
