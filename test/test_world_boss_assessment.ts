import { gameGoalsOf } from "../src/domain/worldBoss/gameGoals.ts";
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
  held,
  observationLogOf,
  pressed,
  released,
  REN_ATTACK_ID,
  terminalReflected,
  workerSwitched,
  E1_REFERENCE_SYNC_LOG,
  E2_REFERENCE_SYNC_LOG,
  E3_REFERENCE_ASYNC_LOG,
  E4_REFERENCE_NOTIFIED_LOG,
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

const raceLog = (winner: "aoi" | "ren") => {
  const loser = winner === "aoi" ? "ren" : "aoi";
  const winnerId = winner === "aoi" ? AOI_ATTACK_ID : REN_ATTACK_ID;
  const loserId = loser === "aoi" ? AOI_ATTACK_ID : REN_ATTACK_ID;
  const snapshot: ConfirmedSnapshot = {
    boss: {
      confirmedHp: 0,
      stateVersion: 1,
      lastHit: { winnerPlayerId: winner, decisiveAttackId: winnerId },
    },
    attackResults: [
      {
        attackId: winnerId,
        playerId: winner,
        damage: 1,
        outcome: "hitConfirmed",
        confirmedHp: 0,
        stateVersion: 1,
        decisive: true,
      },
      {
        attackId: loserId,
        playerId: loser,
        damage: 1,
        outcome: "rejectedAfterDefeat",
        confirmedHp: 0,
        stateVersion: 1,
        decisiveAttackId: winnerId,
      },
    ],
  };
  return observationLogOf("run-race", [
    pressed(AOI_ATTACK_ID, "aoi"),
    held(AOI_ATTACK_ID, "aoi"),
    pressed(REN_ATTACK_ID, "ren"),
    held(REN_ATTACK_ID, "ren"),
    released(AOI_ATTACK_ID, "aoi"),
    released(REN_ATTACK_ID, "ren"),
    accepted(winnerId, winner),
    accepted(loserId, loser),
    ...snapshot.attackResults.map(confirmed),
    confirmedStateRead(snapshot),
  ]);
};
const raceRecord = (winner: "aoi" | "ren"): AssessmentRecord => ({
  observations: raceLog(winner),
  executedSteps: [{ action: "releaseTogether", attackIds: [AOI_ATTACK_ID, REN_ATTACK_ID] }],
});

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

test("#209 either race winner is valid, but both simultaneous releases are required", () => {
  for (const winner of ["aoi", "ren"] as const) {
    const record = raceRecord(winner);
    const run = runOf(record.observations, 1);
    assert.equal(assessWorldBoss(run, record, "race").status, "achieved");
    assert.equal(
      assessWorldBoss(run, { ...record, executedSteps: [] }, "race").status,
      "unobserved",
    );
    assert.equal(
      assessWorldBoss(
        run,
        { ...record, observations: without(record.observations, "released") },
        "race",
      ).status,
      "unobserved",
    );
    assert.equal(
      assessWorldBoss(
        run,
        { ...record, observations: without(record.observations, "held") },
        "race",
      ).status,
      "unmet",
    );
  }
});

test("#210 E1 requires Aoi's sole hit and both HP 2 displays", () => {
  assert.equal(statusOf("E1", E1_REFERENCE_SYNC_LOG, 3), "achieved");
  assert.equal(
    statusOf("E1", without(E1_REFERENCE_SYNC_LOG, "confirmedStateRead"), 3),
    "unobserved",
  );
  assert.equal(
    statusOf(
      "E1",
      E1_REFERENCE_SYNC_LOG.filter(
        (e) => e.point !== "terminalReflected" || e.terminalPlayerId !== "ren",
      ),
      3,
    ),
    "unobserved",
  );
  assert.equal(statusOf("E1", E1_REFERENCE_SYNC_LOG, 1), "unmet");
});

test("#211 E2 requires hold evidence, ordered Ren confirmation, then Aoi release", () => {
  assert.equal(statusOf("E2", E2_REFERENCE_SYNC_LOG), "achieved");
  assert.equal(statusOf("E2", without(E2_REFERENCE_SYNC_LOG, "held")), "unobserved");
  const releasedEarly = E2_REFERENCE_SYNC_LOG.map((e) =>
    e.point === "released" ? { ...e, sequence: 0 } : e,
  );
  assert.notEqual(statusOf("E2", releasedEarly), "achieved");
  assert.equal(statusOf("E2", raceLog("aoi")), "unmet");
});

test("#212 E3 final HP 2 alone does not prove paused HP 3 and resumed same hit", () => {
  assert.equal(statusOf("E3", E3_REFERENCE_ASYNC_LOG, 3, "referenceAsync"), "achieved");
  const noPausedRead = E3_REFERENCE_ASYNC_LOG.filter(
    (e) =>
      e.point !== "confirmedStateRead" || e.sequence === E3_REFERENCE_ASYNC_LOG.at(-1)?.sequence,
  );
  assert.equal(statusOf("E3", noPausedRead, 3, "referenceAsync"), "unobserved");
  assert.equal(
    statusOf("E3", without(E3_REFERENCE_ASYNC_LOG, "terminalReflected"), 3, "referenceAsync"),
    "unmet",
  );
  assert.equal(statusOf("E3", E3_REFERENCE_ASYNC_LOG, 3), "out-of-scope");
});

test("#213 E4 requires delay, release and before/after DB evidence", () => {
  assert.equal(statusOf("E4", E4_REFERENCE_NOTIFIED_LOG, 1, "referenceNotified"), "achieved");
  for (const point of [
    "notificationHoldArmed",
    "notificationHeld",
    "notificationReleased",
  ] as const)
    assert.equal(
      statusOf("E4", without(E4_REFERENCE_NOTIFIED_LOG, point), 1, "referenceNotified"),
      "unobserved",
    );
  const beforeRelease = E4_REFERENCE_NOTIFIED_LOG.filter((e) => e.sequence <= 9);
  assert.equal(statusOf("E4", beforeRelease, 1, "referenceNotified"), "unobserved");
  const noBeforeRead = E4_REFERENCE_NOTIFIED_LOG.filter(
    (e) => e.point !== "confirmedStateRead" || e.sequence === 13,
  );
  assert.equal(statusOf("E4", noBeforeRead, 1, "referenceNotified"), "unobserved");
  assert.equal(statusOf("E4", E4_REFERENCE_NOTIFIED_LOG), "out-of-scope");
});

test("each unmet or unobserved assessment provides a Japanese reason and next action", () => {
  for (const kind of ["free", "queued", "race", "E1", "E2", "E3", "E4"] as const) {
    const assessment = assessWorldBoss(runOf([], 1), null, kind);
    assert.ok(assessment.reason);
    assert.ok(assessment.nextAction);
    assert.notEqual(assessment.status, "achieved");
  }
});

test("ゲームの要件を実験の成否と分け、端末への応答・HP・勝者を独立に確認する", () => {
  const log = E2_REFERENCE_SYNC_LOG;
  const run = runOf(log, 1);
  const statuses = (events: ObservationEvent[]) =>
    gameGoalsOf(run, recordOf(events)).goals.map((g) => g.status);
  assert.deepEqual(statuses(log), ["achieved", "achieved", "achieved"]);
  assert.deepEqual(statuses(without(log, "confirmedStateRead")), [
    "achieved",
    "unobserved",
    "unobserved",
  ]);
  assert.deepEqual(statuses(without(log, "terminalReflected")), [
    "unobserved",
    "unmet",
    "achieved",
  ]);
  assert.deepEqual(
    statuses([...log, { ...pressed("extra", "ren"), runId: run.runId, sequence: 99 }]),
    ["unobserved", "unobserved", "unobserved"],
  );
  assert.deepEqual(statuses(E1_REFERENCE_SYNC_LOG), ["unobserved", "unobserved", "unobserved"]);
  const partial = gameGoalsOf(runOf(E1_REFERENCE_SYNC_LOG, 3), recordOf(E1_REFERENCE_SYNC_LOG));
  assert.deepEqual(
    partial.goals.map((g) => g.status),
    ["achieved", "achieved", "unobserved"],
  );
});
