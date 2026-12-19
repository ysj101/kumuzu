import assert from "node:assert/strict";
import { test } from "node:test";
import type { AwsWorkerState } from "../src/browserAws/awsWorkerClient.ts";
import { healthOfWorkerState } from "../src/browserAws/browserAws.ts";
import type { EmulatorHealth } from "../src/emulator/health.ts";
import type { ExecutionEnvironment } from "../src/web/runtime/executionEnvironment.ts";
import { unsupportedReasonOf } from "../src/web/runtime/challengeSupport.ts";
import {
  availableExecutionModes,
  discardedOnLeaving,
  selectExecutionMode,
} from "../src/web/runtime/executionMode.ts";
import { environmentOfWorkerState } from "../src/web/runtime/workerEnvironment.ts";
import { DISTRIBUTION } from "./fake_aws_worker.ts";

test("静的に配るサイトではブラウザ内だけを選べ、ローカルの指定は無かったものとする", () => {
  const staticSite = availableExecutionModes(true);

  assert.deepEqual(staticSite, ["browser"]);
  assert.deepEqual(availableExecutionModes(false), ["local", "browser"]);
  assert.equal(selectExecutionMode("?mode=local", "local", staticSite), "browser");
  assert.equal(selectExecutionMode("", "local", staticSite), "browser");
  assert.equal(selectExecutionMode("", undefined, staticSite), "browser");
  assert.equal(selectExecutionMode("?mode=browser", undefined, staticSite), "browser");
});

test("切り替えで引き継がないものを、離れる実行環境ごとに示す", () => {
  const leavingBrowser = discardedOnLeaving("browser");
  const leavingLocal = discardedOnLeaving("local");

  assert.ok(leavingBrowser.some((item) => item.includes("ブラウザ内の AWS")));
  assert.ok(leavingBrowser.some((item) => item.includes("実行の記録")));
  assert.ok(leavingLocal.some((item) => item.includes("消えない")));
  [leavingBrowser, leavingLocal].forEach((items) => {
    assert.ok(items.some((item) => item.includes("描いた構成")));
  });
});

test("収録お題は、ローカルでもブラウザ内でも実行できる", () => {
  assert.equal(unsupportedReasonOf("local", "design"), null);
  assert.equal(unsupportedReasonOf("local", "worldBoss"), null);
  assert.equal(unsupportedReasonOf("browser", "design"), null);
  assert.equal(unsupportedReasonOf("browser", "worldBoss"), null);
  assert.equal(unsupportedReasonOf("local", "privateDatabase"), null);
  assert.equal(unsupportedReasonOf("browser", "privateDatabase"), null);
});

test("Worker の状態を、画面の状態と実行部の到達性に写す", () => {
  const cases: {
    state: AwsWorkerState;
    environment: ExecutionEnvironment;
    health: EmulatorHealth;
  }[] = [
    {
      state: { status: "starting", stage: null },
      environment: { state: "preparing", stage: "起動を始めています" },
      health: { reachable: false, reason: "準備中です（起動を始めています）" },
    },
    {
      state: { status: "starting", stage: "startingWasm" },
      environment: { state: "preparing", stage: "AWS Emulator を初期化中" },
      health: { reachable: false, reason: "準備中です（AWS Emulator を初期化中）" },
    },
    {
      state: { status: "ready", distribution: DISTRIBUTION },
      environment: { state: "ready" },
      health: { reachable: true },
    },
    {
      state: { status: "failed", reason: "起動できませんでした: 404" },
      environment: {
        state: "unavailable",
        reason: "ブラウザ内の AWS（AWS Emulator WASM）を使えません（起動できませんでした: 404）。",
        recovery: { kind: "retry" },
      },
      health: { reachable: false, reason: "起動できませんでした: 404" },
    },
    {
      state: { status: "terminated" },
      environment: {
        state: "unavailable",
        reason: "ブラウザ内の AWS（AWS Emulator WASM）が止まっています。",
        recovery: { kind: "retry" },
      },
      health: { reachable: false, reason: "止まっています" },
    },
  ];

  cases.forEach(({ state, environment, health }) => {
    assert.deepEqual(environmentOfWorkerState(state), environment, state.status);
    assert.deepEqual(healthOfWorkerState(state), health, state.status);
  });
});
