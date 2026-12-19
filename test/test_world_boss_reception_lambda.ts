import assert from "node:assert/strict";
import { test } from "node:test";
import { invokeReceptionLambda } from "../src/runner/worldBoss/receptionLambda.ts";
import { AOI_ATTACK, startedExperiment, storedSnapshot } from "./world_boss_experiment_harness.ts";
import { startedAsyncExperiment } from "./world_boss_async_harness.ts";

test("受付Lambdaの応答時点は同期ならHP確定後、非同期ならキュー登録後", async () => {
  const sync = await startedExperiment(3);
  const queued = await startedAsyncExperiment(3);
  for (const run of [sync, queued]) {
    const { dependencies, runId } = run;
    const response = await invokeReceptionLambda(dependencies, runId, {
      requestContext: { http: { method: "POST" } },
      body: JSON.stringify({ ...AOI_ATTACK, runId: "other" }),
    });
    assert.equal(response.status, run === sync ? "confirmed" : "accepted");
    assert.equal(
      (await storedSnapshot(dependencies, runId)).boss.confirmedHp,
      run === sync ? 2 : 3,
    );
  }
});

test("受付Lambdaは不正な呼び出しを記録前に拒否する", async () => {
  const { dependencies, runId } = await startedExperiment(1);
  for (const [method, body] of [
    ["GET", JSON.stringify(AOI_ATTACK)],
    ["POST", "{"],
    ["POST", "{}"],
  ] as const) {
    const result = await invokeReceptionLambda(dependencies, runId, {
      requestContext: { http: { method } },
      body,
    });
    assert.equal(result.status, "invalidRequest");
  }
  assert.deepEqual(dependencies.observations.read(runId), []);
});
