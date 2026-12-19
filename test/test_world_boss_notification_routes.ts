import assert from "node:assert/strict";
import type { Hono } from "hono";
import { test } from "node:test";
import type { RunId } from "../src/domain/worldBoss/attack.ts";
import type { WorldBossConfiguration } from "../src/domain/worldBoss/configuration.ts";
import {
  experimentPathOf,
  experimentRecordResponseSchema,
  pressAttackResponseSchema,
  pressesPathOf,
  procedurePathOf,
  procedureRunResponseSchema,
} from "../src/domain/worldBoss/experimentControl.ts";
import {
  holdNotificationsResponseSchema,
  notificationHoldsPathOf,
  notificationReleasesPathOf,
  notificationsPathOf,
  notificationStatusResponseSchema,
  releaseNotificationsResponseSchema,
} from "../src/domain/worldBoss/notificationControl.ts";
import type { PlayerId } from "../src/domain/worldBoss/player.ts";
import {
  REFERENCE_NOTIFIED_CONFIGURATION,
  REFERENCE_SYNC_CONFIGURATION,
} from "../src/domain/worldBoss/referenceConfigurations.ts";
import { WORLD_BOSS_RUNS_PATH, startRunResponseSchema } from "../src/domain/worldBoss/run.ts";
import { NOTIFICATION_HOLD_NOT_APPLICABLE_REASON } from "../src/domain/worldBoss/stepApplicability.ts";
import {
  confirmedStateReadsPathOf,
  readConfirmedStateResponseSchema,
  refreshTerminalsResponseSchema,
  terminalRefreshesPathOf,
} from "../src/domain/worldBoss/terminalControl.ts";
import { terminalReadingOf } from "../src/domain/worldBoss/terminalDisplayLog.ts";
import { createRunnerApp } from "../src/runner/app.ts";
import { createMemoryPrivateNetwork } from "./memory_private_network.ts";
import { createMemoryGateway } from "./memory_gateway.ts";
import { endRunOf, postJson } from "./world_boss_attack_harness.ts";
import { observedFactsOf, REN_ATTACK } from "./world_boss_experiment_harness.ts";
import {
  E4_AOI_DISPLAY_AFTER_RELEASE,
  E4_AOI_DISPLAY_WHILE_HELD,
  E4_CONFIRMED,
  E4_DELAYED_DISPLAY,
  E4_REFERENCE_NOTIFIED_LOG,
  E4_REFERENCE_NOTIFIED_STEP_STATUSES,
  E4_REFERENCE_SYNC_LOG,
  E4_REN_DISPLAY,
  E4_STATE_UPDATE,
} from "./world_boss_fixtures.ts";
import { FIXED_NOW, worldBossDependencies } from "./world_boss_run_harness.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";

const E4_INITIAL_HP = E4_DELAYED_DISPLAY.procedure.initialHp;
const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;

const notificationApp = (): Hono =>
  createRunnerApp({
    privateNetwork: createMemoryPrivateNetwork(),
    backend: LOCAL_EMULATOR_BACKEND,
    checkEmulatorHealth: async () => ({ reachable: true }),
    gateway: createMemoryGateway(),
    now: () => new Date(FIXED_NOW),
    worldBoss: worldBossDependencies(),
  });

const startedRunIdWith = async (
  app: Hono,
  configuration: WorldBossConfiguration,
): Promise<RunId> => {
  const body = JSON.stringify({ initialHp: E4_INITIAL_HP, configuration });
  const started = startRunResponseSchema.parse(
    await (await postJson(app, WORLD_BOSS_RUNS_PATH, body)).json(),
  );
  assert.equal(started.status, "started", JSON.stringify(started));
  return started.run.runId;
};

const okJson = async (response: Response): Promise<unknown> => {
  assert.equal(response.status, HTTP_OK);
  return response.json();
};

const targetOf = (playerId: PlayerId): string => JSON.stringify({ playerId });

const holdFor = async (app: Hono, runId: RunId, playerId: PlayerId) =>
  holdNotificationsResponseSchema.parse(
    await okJson(await postJson(app, notificationHoldsPathOf(runId), targetOf(playerId))),
  );

const releaseFor = async (app: Hono, runId: RunId, playerId: PlayerId) =>
  releaseNotificationsResponseSchema.parse(
    await okJson(await postJson(app, notificationReleasesPathOf(runId), targetOf(playerId))),
  );

const statusOf = async (app: Hono, runId: RunId) =>
  notificationStatusResponseSchema.parse(
    await okJson(await app.request(notificationsPathOf(runId))),
  );

const pressRen = async (app: Hono, runId: RunId) =>
  pressAttackResponseSchema.parse(
    await okJson(await postJson(app, pressesPathOf(runId), JSON.stringify(REN_ATTACK))),
  );

const readDatabase = async (app: Hono, runId: RunId) =>
  readConfirmedStateResponseSchema.parse(
    await okJson(await postJson(app, confirmedStateReadsPathOf(runId))),
  );

const recordOf = async (app: Hono, runId: RunId) =>
  experimentRecordResponseSchema.parse(await okJson(await app.request(experimentPathOf(runId))));

const displaysOf = async (app: Hono, runId: RunId) => {
  const { observations } = await recordOf(app, runId);
  return {
    aoi: terminalReadingOf(E4_INITIAL_HP, observations, "aoi").display,
    ren: terminalReadingOf(E4_INITIAL_HP, observations, "ren").display,
  };
};

test("API: E4 — アオイへの通知を保留してレンが討伐すると、レンは討伐済み、アオイは HP1、DB は HP0 を同時に読める", async () => {
  const app = notificationApp();
  const runId = await startedRunIdWith(app, REFERENCE_NOTIFIED_CONFIGURATION);

  const held = await holdFor(app, runId, "aoi");
  const pressed = await pressRen(app, runId);
  const read = await readDatabase(app, runId);
  const displaysWhileHeld = await displaysOf(app, runId);
  const statusWhileHeld = await statusOf(app, runId);

  assert.deepEqual(held, { status: "notificationHoldArmed", playerId: "aoi" });
  assert.equal(pressed.status, "confirmed");
  assert.deepEqual(read, { status: "confirmedStateRead", confirmed: E4_CONFIRMED });
  assert.deepEqual(displaysWhileHeld, { aoi: E4_AOI_DISPLAY_WHILE_HELD, ren: E4_REN_DISPLAY });
  assert.deepEqual(statusWhileHeld, {
    status: "read",
    terminals: [
      { playerId: "aoi", holding: true, pendingUpdates: [E4_STATE_UPDATE] },
      { playerId: "ren", holding: false, pendingUpdates: [] },
    ],
  });

  const released = await releaseFor(app, runId, "aoi");
  await readDatabase(app, runId);

  assert.deepEqual(released, {
    status: "notificationsReleased",
    playerId: "aoi",
    deliveredUpdates: [E4_STATE_UPDATE],
    display: E4_AOI_DISPLAY_AFTER_RELEASE,
  });
  assert.deepEqual(await displaysOf(app, runId), {
    aoi: E4_AOI_DISPLAY_AFTER_RELEASE,
    ren: E4_REN_DISPLAY,
  });
  const record = await recordOf(app, runId);
  assert.deepEqual(
    observedFactsOf(record.observations),
    observedFactsOf(E4_REFERENCE_NOTIFIED_LOG),
  );
  assert.deepEqual(
    record.executedSteps.map((step) => step.action),
    ["holdNotifications", "press", "observe", "releaseNotifications", "observe"],
  );
  await endRunOf(app, runId);
});

test("API: E4 の手順をまとめて流しても、同じ観測記録になる", async () => {
  const app = notificationApp();
  const runId = await startedRunIdWith(app, REFERENCE_NOTIFIED_CONFIGURATION);

  const outcome = procedureRunResponseSchema.parse(
    await okJson(
      await postJson(app, procedurePathOf(runId), JSON.stringify(E4_DELAYED_DISPLAY.procedure)),
    ),
  );

  assert.equal(outcome.status, "completed");
  assert.deepEqual(
    outcome.status === "completed" && outcome.reports.map((report) => report.result.status),
    E4_REFERENCE_NOTIFIED_STEP_STATUSES,
  );
  assert.deepEqual(
    observedFactsOf((await recordOf(app, runId)).observations),
    observedFactsOf(E4_REFERENCE_NOTIFIED_LOG),
  );
});

test("API: 読直しの構成では、通知の保留・解放・状態の読出しが適用不能で、アオイは表示を更新するまで HP1", async () => {
  const app = notificationApp();
  const runId = await startedRunIdWith(app, REFERENCE_SYNC_CONFIGURATION);
  const notApplicable = {
    status: "notApplicable",
    reason: NOTIFICATION_HOLD_NOT_APPLICABLE_REASON,
  };

  const held = await holdFor(app, runId, "aoi");
  const status = await statusOf(app, runId);
  await pressRen(app, runId);
  await readDatabase(app, runId);
  const released = await releaseFor(app, runId, "aoi");
  await readDatabase(app, runId);

  assert.deepEqual([held, status, released], [notApplicable, notApplicable, notApplicable]);
  assert.deepEqual(await displaysOf(app, runId), {
    aoi: E4_AOI_DISPLAY_WHILE_HELD,
    ren: E4_REN_DISPLAY,
  });
  assert.deepEqual(
    observedFactsOf((await recordOf(app, runId)).observations),
    observedFactsOf(E4_REFERENCE_SYNC_LOG),
  );

  const refreshed = refreshTerminalsResponseSchema.parse(
    await okJson(
      await postJson(app, terminalRefreshesPathOf(runId), JSON.stringify({ playerIds: ["aoi"] })),
    ),
  );

  assert.equal(refreshed.status, "terminalsRefreshed");
  assert.deepEqual((await displaysOf(app, runId)).aoi, E4_AOI_DISPLAY_AFTER_RELEASE);
});

test("API: 通知の構成では、表示の更新は適用不能と返り、端末の表示は変わらない", async () => {
  const app = notificationApp();
  const runId = await startedRunIdWith(app, REFERENCE_NOTIFIED_CONFIGURATION);
  await holdFor(app, runId, "aoi");
  await pressRen(app, runId);

  const refreshed = refreshTerminalsResponseSchema.parse(
    await okJson(
      await postJson(app, terminalRefreshesPathOf(runId), JSON.stringify({ playerIds: ["aoi"] })),
    ),
  );

  assert.equal(refreshed.status, "notApplicable");
  assert.deepEqual((await displaysOf(app, runId)).aoi, E4_AOI_DISPLAY_WHILE_HELD);
});

test("API: 規則に反する通知の保留と解放は 409、読めない依頼は 400、知らない実行は 404", async () => {
  const app = notificationApp();
  const runId = await startedRunIdWith(app, REFERENCE_NOTIFIED_CONFIGURATION);
  await holdFor(app, runId, "aoi");

  const heldAgain = await postJson(app, notificationHoldsPathOf(runId), targetOf("aoi"));
  const releasedOther = await postJson(app, notificationReleasesPathOf(runId), targetOf("ren"));
  const unreadable = [
    await postJson(app, notificationHoldsPathOf(runId), JSON.stringify({ playerId: "mio" })),
    await postJson(app, notificationReleasesPathOf(runId), JSON.stringify({})),
    await postJson(app, notificationHoldsPathOf(runId), "{"),
    await postJson(app, notificationReleasesPathOf(runId)),
  ];
  const unknown = [
    await postJson(app, notificationHoldsPathOf("run-unknown"), targetOf("aoi")),
    await postJson(app, notificationReleasesPathOf("run-unknown"), targetOf("aoi")),
    await app.request(notificationsPathOf("run-unknown")),
  ];

  assert.equal(heldAgain.status, HTTP_CONFLICT);
  assert.match(JSON.stringify(await heldAgain.json()), /すでに保留しています/);
  assert.equal(releasedOther.status, HTTP_CONFLICT);
  assert.deepEqual(
    unreadable.map((response) => response.status),
    unreadable.map(() => HTTP_BAD_REQUEST),
  );
  assert.deepEqual(
    unknown.map((response) => response.status),
    unknown.map(() => HTTP_NOT_FOUND),
  );
});

test("API: 終了した実行では、通知の保留・解放・状態の読出しは 409", async () => {
  const app = notificationApp();
  const runId = await startedRunIdWith(app, REFERENCE_NOTIFIED_CONFIGURATION);
  await endRunOf(app, runId);

  const responses = [
    await postJson(app, notificationHoldsPathOf(runId), targetOf("aoi")),
    await postJson(app, notificationReleasesPathOf(runId), targetOf("aoi")),
    await app.request(notificationsPathOf(runId)),
  ];

  assert.deepEqual(
    responses.map((response) => response.status),
    responses.map(() => HTTP_CONFLICT),
  );
});
