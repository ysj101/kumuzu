import assert from "node:assert/strict";
import type { Hono } from "hono";
import { test } from "node:test";
import type { RunId } from "../src/domain/worldBoss/attack.ts";
import {
  experimentPathOf,
  experimentRecordResponseSchema,
  holdsPathOf,
  pressesPathOf,
} from "../src/domain/worldBoss/experimentControl.ts";
import { latestConfirmedObservationOf } from "../src/domain/worldBoss/confirmedObservation.ts";
import type { ExperimentStep } from "../src/domain/worldBoss/experimentProcedure.ts";
import type { ObservationLog } from "../src/domain/worldBoss/observationEvent.ts";
import { playerIdSchema, type PlayerId } from "../src/domain/worldBoss/player.ts";
import {
  confirmedStateReadsPathOf,
  readConfirmedStateResponseSchema,
  refreshTerminalsResponseSchema,
  terminalRefreshesPathOf,
} from "../src/domain/worldBoss/terminalControl.ts";
import type { TerminalDisplay } from "../src/domain/worldBoss/terminalDisplay.ts";
import { terminalReadingOf } from "../src/domain/worldBoss/terminalDisplayLog.ts";
import { initialTerminalDisplayOf } from "../src/domain/worldBoss/terminalDisplayProgress.ts";
import { createRunnerApp } from "../src/runner/app.ts";
import { createMemoryPrivateNetwork } from "./memory_private_network.ts";
import { armHold } from "../src/runner/worldBoss/holdGate.ts";
import { endRun, type WorldBossDependencies } from "../src/runner/worldBoss/runManager.ts";
import {
  pressFromTerminal,
  refreshTerminals,
  releaseToTerminals,
  resendDecisiveFromTerminal,
} from "../src/runner/worldBoss/terminalReflection.ts";
import { createMemoryGateway } from "./memory_gateway.ts";
import {
  UNREACHABLE_REASON,
  UNREACHABLE_WORLD_BOSS_STORE,
} from "./unreachable_world_boss_store.ts";
import { endRunOf, postJson, startedRunId } from "./world_boss_attack_harness.ts";
import {
  AOI_ATTACK,
  REN_ATTACK,
  startedExperiment,
  storedSnapshot,
} from "./world_boss_experiment_harness.ts";
import { AOI_ATTACK_ID, REN_ATTACK_ID } from "./world_boss_fixtures.ts";
import { FIXED_NOW, worldBossDependencies } from "./world_boss_run_harness.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";

const HOLD_POINT = "beforeAcceptance";
const REFRESH_ALL: Extract<ExperimentStep, { action: "refreshTerminals" }> = {
  action: "refreshTerminals",
};

const displayOf = (
  dependencies: WorldBossDependencies,
  runId: RunId,
  playerId: PlayerId,
  initialHp: number,
): TerminalDisplay =>
  terminalReadingOf(initialHp, dependencies.observations.read(runId), playerId).display;

const pointsOf = (log: ObservationLog): unknown[] =>
  log.map((event) => [event.point, event.terminalPlayerId, event.outcome.status]);

const reflectedCountOf = (log: ObservationLog): number =>
  log.filter((event) => event.point === "terminalReflected").length;

test("保留されない押下は、応答を受けた端末の表示を進め、見せた内容を観測記録に残す", async () => {
  const { dependencies, runId } = await startedExperiment(3);

  const response = await pressFromTerminal(dependencies, runId, AOI_ATTACK);

  assert.equal(response.status, "confirmed");
  const log = dependencies.observations.read(runId);
  assert.deepEqual(pointsOf(log), [
    ["pressed", "aoi", "observed"],
    ["accepted", "aoi", "observed"],
    ["confirmed", "aoi", "observed"],
    ["terminalReflected", "aoi", "observed"],
  ]);
  assert.deepEqual(log.at(-1)?.attackId, AOI_ATTACK_ID);
  assert.deepEqual(log.at(-1)?.source, "terminal");
  assert.deepEqual(displayOf(dependencies, runId, "aoi", 3), {
    playerId: "aoi",
    displayedHp: 2,
    lastReceivedVersion: 1,
    attacks: [{ attackId: AOI_ATTACK_ID, status: "hitConfirmed" }],
  });
});

test("他方の端末の確定は、表示を更新するまでその端末の表示に現れない", async () => {
  const { dependencies, runId } = await startedExperiment(3);
  await pressFromTerminal(dependencies, runId, AOI_ATTACK);

  assert.deepEqual(displayOf(dependencies, runId, "ren", 3), initialTerminalDisplayOf("ren", 3));

  const refreshed = await refreshTerminals(dependencies, runId, {
    action: "refreshTerminals",
    playerIds: ["ren"],
  });

  const expected = { playerId: "ren", displayedHp: 2, lastReceivedVersion: 1, attacks: [] };
  assert.deepEqual(refreshed, { status: "terminalsRefreshed", displays: [expected] });
  assert.deepEqual(displayOf(dependencies, runId, "ren", 3), expected);
  assert.deepEqual(dependencies.observations.read(runId).at(-1)?.attackId, null);
});

test("保留された押下は、端末を送信中のままにし、表示HP を変えない", async () => {
  const { dependencies, runId } = await startedExperiment(1);
  armHold(dependencies, runId, { attackId: AOI_ATTACK_ID, holdPoint: HOLD_POINT });

  const response = await pressFromTerminal(dependencies, runId, AOI_ATTACK);
  await pressFromTerminal(dependencies, runId, REN_ATTACK);

  assert.equal(response.status, "held");
  assert.deepEqual(displayOf(dependencies, runId, "aoi", 1), {
    playerId: "aoi",
    displayedHp: 1,
    lastReceivedVersion: 0,
    attacks: [{ attackId: AOI_ATTACK_ID, status: "sending" }],
  });
  assert.equal(displayOf(dependencies, runId, "ren", 1).displayedHp, 0);
});

test("解放で届いた攻撃の応答は、押した端末の表示に現れる", async () => {
  const { dependencies, runId } = await startedExperiment(1);
  armHold(dependencies, runId, { attackId: AOI_ATTACK_ID, holdPoint: HOLD_POINT });
  await pressFromTerminal(dependencies, runId, AOI_ATTACK);
  await pressFromTerminal(dependencies, runId, REN_ATTACK);

  const released = await releaseToTerminals(dependencies, runId, [AOI_ATTACK_ID]);

  assert.equal(released.status, "released");
  assert.deepEqual(displayOf(dependencies, runId, "aoi", 1), {
    playerId: "aoi",
    displayedHp: 0,
    lastReceivedVersion: 1,
    attacks: [{ attackId: AOI_ATTACK_ID, status: "rejectedAfterDefeat" }],
  });
  const last = dependencies.observations.read(runId).at(-1);
  assert.deepEqual(
    [last?.point, last?.terminalPlayerId, last?.attackId],
    ["terminalReflected", "aoi", AOI_ATTACK_ID],
  );
});

test("同時解放では、解放した攻撃それぞれの端末に応答が現れ、不成立は一つだけ", async () => {
  const { dependencies, runId } = await startedExperiment(1);
  armHold(dependencies, runId, { attackId: AOI_ATTACK_ID, holdPoint: HOLD_POINT });
  armHold(dependencies, runId, { attackId: REN_ATTACK_ID, holdPoint: HOLD_POINT });
  await pressFromTerminal(dependencies, runId, AOI_ATTACK);
  await pressFromTerminal(dependencies, runId, REN_ATTACK);

  await releaseToTerminals(dependencies, runId, [AOI_ATTACK_ID, REN_ATTACK_ID]);

  const statuses = playerIdSchema.options.flatMap((playerId) =>
    displayOf(dependencies, runId, playerId, 1).attacks.map((attack) => attack.status),
  );
  assert.deepEqual(statuses.toSorted(), ["hitConfirmed", "rejectedAfterDefeat"]);
  playerIdSchema.options.forEach((playerId) => {
    assert.equal(displayOf(dependencies, runId, playerId, 1).displayedHp, 0);
  });
});

test("規則に反する操作と知らない実行への操作では、端末の表示を記録しない", async () => {
  const { dependencies, runId } = await startedExperiment(3);
  await pressFromTerminal(dependencies, runId, AOI_ATTACK);
  const before = dependencies.observations.read(runId);

  const stolen = await pressFromTerminal(dependencies, runId, { ...AOI_ATTACK, playerId: "ren" });
  const notHeld = await releaseToTerminals(dependencies, runId, [AOI_ATTACK_ID]);
  const noDecisive = await resendDecisiveFromTerminal(dependencies, runId);
  const unknown = await pressFromTerminal(dependencies, "run-unknown", AOI_ATTACK);

  assert.deepEqual(
    [stolen.status, notHeld.status, noDecisive.status, unknown.status],
    ["refused", "refused", "refused", "unknownRun"],
  );
  assert.deepEqual(dependencies.observations.read(runId), before);
  assert.deepEqual(dependencies.observations.read("run-unknown"), []);
});

test("決定打の再送の応答は、決定打を押した端末に届き、表示を変えない", async () => {
  const { dependencies, runId } = await startedExperiment(1);
  await pressFromTerminal(dependencies, runId, REN_ATTACK);
  const before = displayOf(dependencies, runId, "ren", 1);

  const resent = await resendDecisiveFromTerminal(dependencies, runId);

  assert.equal(resent.status === "confirmed" && resent.newlyConfirmed, false);
  const last = dependencies.observations.read(runId).at(-1);
  assert.deepEqual([last?.point, last?.terminalPlayerId], ["terminalReflected", "ren"]);
  assert.deepEqual(displayOf(dependencies, runId, "ren", 1), before);
  assert.equal(reflectedCountOf(dependencies.observations.read(runId)), 2);
});

test("保存先に届かない攻撃は、端末に失敗と表示し、成功も HP の変化も見せない", async () => {
  const { dependencies, runId } = await startedExperiment(1);
  const broken = { ...dependencies, store: UNREACHABLE_WORLD_BOSS_STORE };

  const response = await pressFromTerminal(broken, runId, REN_ATTACK);

  assert.equal(response.status, "emulatorUnreachable");
  assert.deepEqual(displayOf(dependencies, runId, "ren", 1), {
    playerId: "ren",
    displayedHp: 1,
    lastReceivedVersion: 0,
    attacks: [{ attackId: REN_ATTACK_ID, status: "failed" }],
  });
  assert.equal((await storedSnapshot(dependencies, runId)).boss.lastHit, null);
});

test("表示の更新は、端末を指定しなければ全員が読み直し、実行した手順として覚える", async () => {
  const { dependencies, runId } = await startedExperiment(3);
  await pressFromTerminal(dependencies, runId, AOI_ATTACK);

  const refreshed = await refreshTerminals(dependencies, runId, REFRESH_ALL);

  assert.equal(refreshed.status, "terminalsRefreshed");
  assert.deepEqual(
    refreshed.status === "terminalsRefreshed" &&
      refreshed.displays.map((display) => [display.playerId, display.displayedHp]),
    [
      ["aoi", 2],
      ["ren", 2],
    ],
  );
  assert.deepEqual(dependencies.experimentRig.executedStepsOf(runId).at(-1), REFRESH_ALL);
  assert.equal(reflectedCountOf(dependencies.observations.read(runId)), 3);
});

test("表示の更新で保存先を読めなければ、表示を変えず、読めなかったことを端末ごとに残す", async () => {
  const { dependencies, runId } = await startedExperiment(3);
  await pressFromTerminal(dependencies, runId, AOI_ATTACK);
  const broken = { ...dependencies, store: UNREACHABLE_WORLD_BOSS_STORE };

  const refreshed = await refreshTerminals(broken, runId, REFRESH_ALL);

  assert.equal(refreshed.status, "emulatorUnreachable");
  const log = dependencies.observations.read(runId);
  assert.deepEqual(pointsOf(log).slice(-2), [
    ["terminalReflected", "aoi", "failed"],
    ["terminalReflected", "ren", "failed"],
  ]);
  const ren = terminalReadingOf(3, log, "ren");
  assert.deepEqual(ren.display, initialTerminalDisplayOf("ren", 3));
  assert.match(ren.failedRefresh?.reason ?? "", new RegExp(UNREACHABLE_REASON));
  assert.equal(terminalReadingOf(3, log, "aoi").display.displayedHp, 2);
});

test("知らない実行と終了した実行では、表示を更新せず、何も記録しない", async () => {
  const { dependencies, runId } = await startedExperiment(3);
  await endRun(dependencies, runId);

  const onEnded = await refreshTerminals(dependencies, runId, REFRESH_ALL);
  const onUnknown = await refreshTerminals(dependencies, "run-unknown", REFRESH_ALL);

  assert.deepEqual([onEnded.status, onUnknown.status], ["runEnded", "unknownRun"]);
  assert.deepEqual(dependencies.observations.read(runId), []);
  assert.deepEqual(dependencies.experimentRig.executedStepsOf(runId), []);
});

const appOf = (worldBoss: WorldBossDependencies): Hono =>
  createRunnerApp({
    privateNetwork: createMemoryPrivateNetwork(),
    backend: LOCAL_EMULATOR_BACKEND,
    checkEmulatorHealth: async () => ({ reachable: true }),
    gateway: createMemoryGateway(),
    now: () => new Date(FIXED_NOW),
    worldBoss,
  });

const recordOf = async (app: Hono, runId: RunId) => {
  const response = await app.request(experimentPathOf(runId));
  assert.equal(response.status, 200);
  return experimentRecordResponseSchema.parse(await response.json());
};

const REFRESH_REN_BODY = JSON.stringify({ playerIds: ["ren"] });

test("API: 押下 → 確定状態の読出し → 表示の更新が、同じ観測記録に順に残る", async () => {
  const app = appOf(worldBossDependencies());
  const runId = await startedRunId(app, 3);
  await postJson(app, pressesPathOf(runId), JSON.stringify(AOI_ATTACK));

  const readResponse = await postJson(app, confirmedStateReadsPathOf(runId));
  const refreshResponse = await postJson(app, terminalRefreshesPathOf(runId), REFRESH_REN_BODY);

  assert.equal(readResponse.status, 200);
  const read = readConfirmedStateResponseSchema.parse(await readResponse.json());
  assert.equal(read.status === "confirmedStateRead" && read.confirmed.boss.confirmedHp, 2);
  assert.equal(refreshResponse.status, 200);
  assert.deepEqual(refreshTerminalsResponseSchema.parse(await refreshResponse.json()), {
    status: "terminalsRefreshed",
    displays: [{ playerId: "ren", displayedHp: 2, lastReceivedVersion: 1, attacks: [] }],
  });
  const record = await recordOf(app, runId);
  assert.deepEqual(
    record.observations.map((event) => [event.point, event.source]),
    [
      ["pressed", "terminal"],
      ["accepted", "reception"],
      ["confirmed", "database"],
      ["terminalReflected", "terminal"],
      ["confirmedStateRead", "database"],
      ["terminalReflected", "terminal"],
    ],
  );
  assert.deepEqual(record.executedSteps.slice(1), [
    { action: "observe" },
    { action: "refreshTerminals", playerIds: ["ren"] },
  ]);
  assert.equal(latestConfirmedObservationOf(record.observations).status, "observed");
});

test("API: 保留中の攻撃は、記録から送信中と読める", async () => {
  const app = appOf(worldBossDependencies());
  const runId = await startedRunId(app, 1);
  const hold = JSON.stringify({ attackId: AOI_ATTACK_ID, holdPoint: HOLD_POINT });
  await postJson(app, holdsPathOf(runId), hold);

  await postJson(app, pressesPathOf(runId), JSON.stringify(AOI_ATTACK));

  const { observations } = await recordOf(app, runId);
  assert.deepEqual(terminalReadingOf(1, observations, "aoi").display.attacks, [
    { attackId: AOI_ATTACK_ID, status: "sending" },
  ]);
});

test("API: 保存先に届かない読出しと更新は、失敗を返し、失敗として記録に残す", async () => {
  const dependencies = worldBossDependencies();
  const runId = await startedRunId(appOf(dependencies), 3);
  const broken = appOf({ ...dependencies, store: UNREACHABLE_WORLD_BOSS_STORE });

  const read = await postJson(broken, confirmedStateReadsPathOf(runId));
  const refresh = await postJson(broken, terminalRefreshesPathOf(runId), REFRESH_REN_BODY);

  assert.equal(
    readConfirmedStateResponseSchema.parse(await read.json()).status,
    "emulatorUnreachable",
  );
  assert.equal(
    refreshTerminalsResponseSchema.parse(await refresh.json()).status,
    "emulatorUnreachable",
  );
  const { observations } = await recordOf(broken, runId);
  assert.deepEqual(
    observations.map((event) => [event.point, event.source, event.outcome.status]),
    [
      ["confirmedStateRead", "experimentRig", "failed"],
      ["terminalReflected", "terminal", "failed"],
    ],
  );
  assert.equal(latestConfirmedObservationOf(observations).status, "readFailed");
});

test("API: 読めない依頼は 400、知らない実行は 404、終了した実行は 409", async () => {
  const app = appOf(worldBossDependencies());
  const runId = await startedRunId(app, 3);
  const invalidBodies = [
    "{}",
    "not json",
    JSON.stringify({ playerIds: [] }),
    '{"playerIds":["x"]}',
  ];

  for (const body of invalidBodies) {
    const response = await postJson(app, terminalRefreshesPathOf(runId), body);
    assert.equal(response.status, 400, body);
  }
  await endRunOf(app, runId);
  const statusesOn = async (target: RunId): Promise<number[]> => [
    (await postJson(app, terminalRefreshesPathOf(target), REFRESH_REN_BODY)).status,
    (await postJson(app, confirmedStateReadsPathOf(target))).status,
  ];

  assert.deepEqual(await statusesOn(runId), [409, 409]);
  assert.deepEqual(await statusesOn("run-unknown"), [404, 404]);
  assert.deepEqual((await recordOf(app, runId)).observations, []);
});
