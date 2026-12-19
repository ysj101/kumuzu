import assert from "node:assert/strict";
import { test } from "node:test";
import type { RunId } from "../src/domain/worldBoss/attack.ts";
import type { ConfirmedSnapshot } from "../src/domain/worldBoss/bossState.ts";
import { runProcedure } from "../src/runner/worldBoss/procedureRunner.ts";
import {
  endRun,
  startRun,
  type WorldBossDependencies,
} from "../src/runner/worldBoss/runManager.ts";
import {
  assertMatchesExpectation,
  observedFactsOf,
  storedSnapshot,
} from "./world_boss_experiment_harness.ts";
import {
  E2_LAST_HIT,
  E2_REFERENCE_SYNC_LOG,
  E5_SIMULTANEOUS_AND_RESEND,
} from "./world_boss_fixtures.ts";

const E2_ROUNDS = 10;
const E5_ROUNDS = 10;

// 成否にかかわらず実行を終了して、共用のテーブルに項目を残さない
const withRun = async <Result>(
  dependencies: WorldBossDependencies,
  initialHp: number,
  body: (runId: RunId) => Promise<Result>,
): Promise<Result> => {
  const started = await startRun(dependencies, { initialHp });
  assert.equal(started.status, "started", JSON.stringify(started));
  try {
    return await body(started.run.runId);
  } finally {
    assert.equal((await endRun(dependencies, started.run.runId)).status, "ended");
  }
};

const roundsOf = (count: number): number[] =>
  Array.from({ length: count }, (unused, round) => round);

const E2_EXPECTED_FACTS = observedFactsOf(E2_REFERENCE_SYNC_LOG);

const winnerOf = (confirmed: ConfirmedSnapshot): string | undefined =>
  confirmed.boss.lastHit?.winnerPlayerId;

// 同じ手順と期待値を、本物の保存先（AWS Emulator、ブラウザ内の Wasm）に通す
export const describeExperimentScenarios = (
  implementation: string,
  createDependencies: () => WorldBossDependencies,
): void => {
  test(`${implementation}: E2 の手順を繰り返し流すと、毎回レンが勝ち、観測記録も毎回同じになる`, async () => {
    const dependencies = createDependencies();
    const { procedure } = E2_LAST_HIT;

    for (const round of roundsOf(E2_ROUNDS)) {
      await withRun(dependencies, procedure.initialHp, async (runId) => {
        const response = await runProcedure(dependencies, runId, procedure);

        assert.equal(response.status, "completed", `${round} 回目: ${JSON.stringify(response)}`);
        const confirmed = await storedSnapshot(dependencies, runId);
        const log = dependencies.observations.read(runId);
        assertMatchesExpectation(E2_LAST_HIT, confirmed, log);
        assert.deepEqual(observedFactsOf(log), E2_EXPECTED_FACTS, `${round} 回目`);
      });
    }
  });

  test(`${implementation}: E5 の手順を繰り返し流しても、勝者は毎回 1 人で、決定打の再送は何も確定しない`, async () => {
    const dependencies = createDependencies();
    const { procedure } = E5_SIMULTANEOUS_AND_RESEND;

    for (const round of roundsOf(E5_ROUNDS)) {
      await withRun(dependencies, procedure.initialHp, async (runId) => {
        const response = await runProcedure(dependencies, runId, procedure);

        assert.equal(response.status, "completed", `${round} 回目: ${JSON.stringify(response)}`);
        const confirmed = await storedSnapshot(dependencies, runId);
        assertMatchesExpectation(
          E5_SIMULTANEOUS_AND_RESEND,
          confirmed,
          dependencies.observations.read(runId),
        );
        assert.ok(winnerOf(confirmed), `${round} 回目`);
        const resend = response.reports.find((report) => report.step.action === "resendDecisive");
        assert.equal(
          resend?.result.status === "confirmed" && resend.result.newlyConfirmed,
          false,
          `${round} 回目`,
        );
      });
    }
  });
};
