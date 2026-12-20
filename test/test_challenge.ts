import { BUILTIN_CHALLENGES } from "../src/domain/catalog.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { challengeFromPastedText } from "../src/domain/challenge.ts";

test("貼り付けた要件文は、全文を目的に、最初の行を題にしたお題になる", () => {
  const challenge = challengeFromPastedText("写真を投稿できるようにする\n\n投稿後に縮小版を作る");

  assert.deepEqual(challenge, {
    title: "写真を投稿できるようにする",
    goal: "写真を投稿できるようにする\n\n投稿後に縮小版を作る",
    constraints: [],
    followUp: null,
    sampleInput: '{"orderId":"A-001"}',
  });
});

test("本文の前後の空白と空行を残し、題は最初の空でない行から取る", () => {
  const challenge = challengeFromPastedText("\r\n   \r\n  要件 A  \r\n詳細\n\n");

  assert.equal(challenge?.title, "要件 A");
  assert.equal(challenge?.goal, "\r\n   \r\n  要件 A  \r\n詳細\n\n");
});

test("空または空白だけの入力は、お題にしない", () => {
  ["", " ", "\n\n", "\t \r\n"].forEach((pastedText) => {
    assert.equal(challengeFromPastedText(pastedText), undefined);
  });
});

test("長い最初の行は題だけを切り詰め、目的は全文のまま残す", () => {
  const exactlyAtLimit = "あ".repeat(40);
  const overLimit = "あ".repeat(41);

  assert.equal(challengeFromPastedText(exactlyAtLimit)?.title, exactlyAtLimit);
  assert.equal(challengeFromPastedText(overLimit)?.title, `${"あ".repeat(40)}…`);
  assert.equal(challengeFromPastedText(overLimit)?.goal, overLimit);
});

test("題の切り詰めは、絵文字などの 1 文字を途中で割らない", () => {
  const title = challengeFromPastedText("🙂".repeat(41))?.title;

  assert.equal(title, `${"🙂".repeat(40)}…`);
});

test("収録お題は、題・目的・入力例を持つ", () => {
  assert.ok(BUILTIN_CHALLENGES.length > 0);
  BUILTIN_CHALLENGES.forEach((challenge) => {
    assert.notEqual(challenge.title, "");
    assert.notEqual(challenge.goal, "");
    assert.doesNotThrow(() => JSON.parse(challenge.sampleInput));
  });
});
