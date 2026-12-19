import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assessWorldBoss,
  type AssessmentRecord,
  type WorldBossAssessmentKind,
} from "../src/domain/worldBoss/assessment.ts";
import type { ConfirmedSnapshot } from "../src/domain/worldBoss/bossState.ts";
import { snapshotConfiguration } from "../src/domain/worldBoss/configurationSnapshot.ts";
import type { ReferenceConfiguration } from "../src/domain/worldBoss/experimentExpectation.ts";
import type { ObservationEvent } from "../src/domain/worldBoss/observationEvent.ts";
import { REFERENCE_CONFIGURATIONS } from "../src/domain/worldBoss/referenceConfigurations.ts";
import type { WorldBossRun } from "../src/domain/worldBoss/run.ts";
import {
  accepted,
  AOI_ATTACK_ID,
  confirmed,
  confirmedStateRead,
  enqueued,
  observationLogOf,
  pressed,
  terminalReflected,
  workerSwitched,
  E1_REFERENCE_SYNC_LOG,
  E2_REFERENCE_SYNC_LOG,
} from "./world_boss_fixtures.ts";

const runOf = (
  observations: ObservationEvent[],
  initialHp: number,
  reference: ReferenceConfiguration = "referenceSync",
): WorldBossRun => ({
  runId: observations[0]?.runId ?? "empty-run",
  initialHp,
  configuration: snapshotConfiguration(REFERENCE_CONFIGURATIONS[reference]),
  declaration: {},
  rerunOfRunId: null,
  startedAt: "2026-12-19T00:00:00.000Z",
  endedAt: null,
});
const recordOf = (observations: ObservationEvent[]): AssessmentRecord => ({
  observations,
  executedSteps: [],
});
const statusOf = (
  kind: WorldBossAssessmentKind,
  observations: ObservationEvent[],
  initialHp = 1,
  reference: ReferenceConfiguration = "referenceSync",
) =>
  assessWorldBoss(runOf(observations, initialHp, reference), recordOf(observations), kind).status;
const without = (events: ObservationEvent[], point: ObservationEvent["point"]) =>
  events.filter((e) => e.point !== point);

const queuedSnapshot: ConfirmedSnapshot = {
  boss: {
    confirmedHp: 0,
    stateVersion: 1,
    lastHit: { winnerPlayerId: "aoi", decisiveAttackId: AOI_ATTACK_ID },
  },
  attackResults: [
    {
      attackId: AOI_ATTACK_ID,
      playerId: "aoi",
      damage: 1,
      outcome: "hitConfirmed",
      confirmedHp: 0,
      stateVersion: 1,
      decisive: true,
    },
  ],
};
const queuedLog = observationLogOf("run-queued", [
  workerSwitched("workerStopped"),
  pressed(AOI_ATTACK_ID, "aoi"),
  accepted(AOI_ATTACK_ID, "aoi"),
  enqueued(AOI_ATTACK_ID, "aoi", "message-1"),
  terminalReflected(
    {
      playerId: "aoi",
      displayedHp: 1,
      lastReceivedVersion: 0,
      attacks: [{ attackId: AOI_ATTACK_ID, status: "accepted" }],
    },
    AOI_ATTACK_ID,
  ),
  confirmedStateRead({
    boss: { confirmedHp: 1, stateVersion: 0, lastHit: null },
    attackResults: [],
  }),
  workerSwitched("workerResumed"),
  ...queuedSnapshot.attackResults.map(confirmed),
  confirmedStateRead(queuedSnapshot),
]);

test("#207 fresh DB HP 0 and both terminal displays prove shared defeat", () => {
  assert.equal(statusOf("free", E2_REFERENCE_SYNC_LOG), "achieved");
  assert.equal(statusOf("free", E1_REFERENCE_SYNC_LOG, 3), "unobserved");
  assert.equal(
    statusOf(
      "free",
      E2_REFERENCE_SYNC_LOG.filter(
        (e) => e.point !== "terminalReflected" || e.terminalPlayerId !== "aoi",
      ),
    ),
    "unobserved",
  );
});

test("#207 failed, absent, stale and cross-run DB observations cannot pass", () => {
  const log = E2_REFERENCE_SYNC_LOG;
  assert.equal(statusOf("free", without(log, "confirmedStateRead")), "unobserved");
  const failed: ObservationEvent = {
    source: "database",
    attackId: null,
    terminalPlayerId: null,
    runId: "run-e2",
    sequence: 100,
    point: "confirmedStateRead",
    outcome: { status: "failed", reason: "DB unavailable" },
  };
  assert.equal(statusOf("free", [...log, failed]), "unobserved");
  const later = observationLogOf("run-e2", [pressed("later", "aoi")]).map((e) => ({
    ...e,
    sequence: 100,
  }));
  assert.equal(statusOf("free", [...log, ...later]), "unobserved");
  assert.equal(
    statusOf(
      "free",
      log.map((e, index) => (index === 0 ? { ...e, runId: "another-run" } : e)),
    ),
    "unobserved",
  );
  assert.equal(
    statusOf(
      "free",
      log.map((e) => ({ ...e, sequence: 1 })),
    ),
    "unobserved",
  );
});

test("#208 paused accepted HP 1 and same-attack resumed decisive hit", () => {
  assert.equal(statusOf("queued", queuedLog, 1, "referenceAsync"), "achieved");
  assert.equal(
    statusOf("queued", without(queuedLog, "workerResumed"), 1, "referenceAsync"),
    "unobserved",
  );
  assert.equal(
    statusOf(
      "queued",
      queuedLog.map((e) => (e.point === "pressed" ? { ...e, attackId: "different" } : e)),
      1,
      "referenceAsync",
    ),
    "unobserved",
  );
  assert.equal(statusOf("queued", queuedLog), "out-of-scope");
});

test("each unmet or unobserved assessment provides a Japanese reason and next action", () => {
  for (const kind of ["free", "queued"] as const) {
    const assessment = assessWorldBoss(runOf([], 1), null, kind);
    assert.ok(assessment.reason);
    assert.ok(assessment.nextAction);
    assert.notEqual(assessment.status, "achieved");
  }
});
