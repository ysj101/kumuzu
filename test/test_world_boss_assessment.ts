import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assessWorldBoss,
  type AssessmentRecord,
  type WorldBossAssessmentKind,
} from "../src/domain/worldBoss/assessment.ts";
import { snapshotConfiguration } from "../src/domain/worldBoss/configurationSnapshot.ts";
import type { ReferenceConfiguration } from "../src/domain/worldBoss/experimentExpectation.ts";
import type { ObservationEvent } from "../src/domain/worldBoss/observationEvent.ts";
import { REFERENCE_CONFIGURATIONS } from "../src/domain/worldBoss/referenceConfigurations.ts";
import type { WorldBossRun } from "../src/domain/worldBoss/run.ts";
import {
  observationLogOf,
  pressed,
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

test("each unmet or unobserved assessment provides a Japanese reason and next action", () => {
  for (const kind of ["free"] as const) {
    const assessment = assessWorldBoss(runOf([], 1), null, kind);
    assert.ok(assessment.reason);
    assert.ok(assessment.nextAction);
    assert.notEqual(assessment.status, "achieved");
  }
});
