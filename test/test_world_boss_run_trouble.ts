import assert from "node:assert/strict";
import { test } from "node:test";
import type { ConfigurationProblem } from "../src/domain/worldBoss/configurationResolution.ts";
import {
  troubleOfFailure,
  troubleOfRequestError,
  troubleOfUnresolved,
} from "../src/web/worldBoss/runTrouble.ts";

test("エミュレーターに届かない失敗は接続断で、起動コマンドを添える", () => {
  assert.deepEqual(
    troubleOfFailure(
      {
        status: "emulatorUnreachable",
        reason: "connect ECONNREFUSED",
        retryCommand: "pnpm emulator:start",
      },
      "AWS Emulator",
    ),
    {
      category: "disconnected",
      message: "AWS Emulator に接続できません（connect ECONNREFUSED）",
      command: "pnpm emulator:start",
    },
  );
});

test("ブラウザ内の実行環境では、届かない相手をブラウザ内の AWS と示す", () => {
  assert.deepEqual(
    troubleOfFailure(
      { status: "emulatorUnreachable", reason: "止まっています", retryCommand: "画面の「再試行」" },
      "ブラウザ内の AWS（AWS Emulator WASM）",
    ),
    {
      category: "disconnected",
      message: "ブラウザ内の AWS（AWS Emulator WASM） に接続できません（止まっています）",
      command: "画面の「再試行」",
    },
  );
});

test("それ以外の失敗は実行失敗で、理由をそのまま示す", () => {
  assert.deepEqual(
    troubleOfFailure({ status: "failed", reason: "確定に失敗しました" }, "AWS Emulator"),
    {
      category: "failed",
      message: "確定に失敗しました",
    },
  );
});

test("構成の問題は設定不足で、問題の一覧をそのまま持つ", () => {
  const problems: ConfigurationProblem[] = [
    { kind: "missingConnection", nodeId: "reception", message: "線がありません" },
  ];

  assert.deepEqual(troubleOfUnresolved(problems), { category: "misconfigured", problems });
  assert.deepEqual(troubleOfUnresolved([]), { category: "misconfigured", problems: [] });
});

test("依頼が通らなかったとき、実行部が応答しなければ接続断、応答すれば実行失敗", () => {
  const error = new Error("/api/world-boss/runs が 409 を返しました");

  assert.deepEqual(troubleOfRequestError("攻撃の送信", error, false), {
    category: "disconnected",
    message: "ローカル実行部に接続できません（攻撃の送信を依頼できませんでした）",
    command: "pnpm dev",
  });
  assert.deepEqual(troubleOfRequestError("攻撃の送信", error, true), {
    category: "failed",
    message: "攻撃の送信を依頼できませんでした: /api/world-boss/runs が 409 を返しました",
  });
  assert.match(
    JSON.stringify(troubleOfRequestError("実行の開始", "文字列の例外", true)),
    /文字列の例外/,
  );
});
