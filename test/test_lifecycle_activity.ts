import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActivityTone } from "../src/browserAws/awsActivity.ts";
import { TERMINATED_REASON, type AwsWorkerState } from "../src/browserAws/awsWorkerClient.ts";
import { lifecycleActivityOf } from "../src/browserAws/lifecycleActivity.ts";
import { DISTRIBUTION } from "./fake_aws_worker.ts";

test("Worker の状態ごとに、ターミナルの 1 行を作る", () => {
  const cases: [AwsWorkerState, string, ActivityTone][] = [
    [{ status: "starting", stage: null }, "起動を始めています", "info"],
    [{ status: "starting", stage: "loadingPython" }, "Python（Pyodide）を起動中", "info"],
    [{ status: "starting", stage: "installingPackages" }, "Moto と依存を導入中", "info"],
    [{ status: "starting", stage: "startingMoto" }, "Moto を初期化中", "info"],
    [
      { status: "ready", distribution: DISTRIBUTION },
      "準備できました（配布物 v1：キャッシュから 30 件・取得 4 件・取り直し 0 件）",
      "ready",
    ],
    [
      { status: "failed", reason: "起動できませんでした: 404" },
      "起動できませんでした: 404",
      "failed",
    ],
    [{ status: "failed", reason: "" }, "", "failed"],
    [{ status: "terminated" }, TERMINATED_REASON, "failed"],
  ];
  cases.forEach(([state, text, tone]) => {
    assert.deepEqual(lifecycleActivityOf(state), { kind: "lifecycle", text, tone });
  });
});
