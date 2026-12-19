import assert from "node:assert/strict";
import type { Hono } from "hono";
import { test } from "node:test";
import type { RunId } from "../src/domain/worldBoss/attack.ts";
import type { RunDeclaration } from "../src/domain/worldBoss/challenge.ts";
import { INITIAL_CONFIGURATION } from "../src/domain/worldBoss/configurationEditing.ts";
import { snapshotConfiguration } from "../src/domain/worldBoss/configurationSnapshot.ts";
import {
  procedurePathOf,
  procedureRunResponseSchema,
} from "../src/domain/worldBoss/experimentControl.ts";
import { pendingNotificationsOf } from "../src/domain/worldBoss/notificationLog.ts";
import {
  REFERENCE_ASYNC_CONFIGURATION,
  REFERENCE_NOTIFIED_CONFIGURATION,
  REFERENCE_SYNC_CONFIGURATION,
} from "../src/domain/worldBoss/referenceConfigurations.ts";
import { WORLD_BOSS_RUNS_PATH, startRunResponseSchema } from "../src/domain/worldBoss/run.ts";
import { compareRuns } from "../src/domain/worldBoss/runComparison.ts";
import {
  rerunResponseSchema,
  rerunsPathOf,
  runRecordsResponseSchema,
  type RerunResponse,
} from "../src/domain/worldBoss/runRecords.ts";
import { createRunnerApp } from "../src/runner/app.ts";
import { createMemoryPrivateNetwork } from "./memory_private_network.ts";
import { listRunRecords } from "../src/runner/worldBoss/experimentRig.ts";
import { armHold } from "../src/runner/worldBoss/holdGate.ts";
import { holdNotifications } from "../src/runner/worldBoss/notificationHold.ts";
import { observeConfirmedState, runProcedure } from "../src/runner/worldBoss/procedureRunner.ts";
import { rerunFrom } from "../src/runner/worldBoss/rerun.ts";
import { endRun, startRun } from "../src/runner/worldBoss/runManager.ts";
import { pressFromTerminal } from "../src/runner/worldBoss/terminalReflection.ts";
import { createMemoryGateway } from "./memory_gateway.ts";
import { startedAsyncExperiment } from "./world_boss_async_harness.ts";
import { postJson } from "./world_boss_attack_harness.ts";
import { AOI_ATTACK, REN_ATTACK, startedExperiment } from "./world_boss_experiment_harness.ts";
import { AOI_ATTACK_ID, E2_LAST_HIT } from "./world_boss_fixtures.ts";
import { operateE2ByHand, recordOf } from "./world_boss_rerun_harness.ts";
import { FIXED_NOW, worldBossDependencies } from "./world_boss_run_harness.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";

const E2_HP = E2_LAST_HIT.procedure.initialHp;
const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const NO_WAIT_SECONDS = 0;

const DECLARATION: RunDeclaration = { lastHitRule: "先に受付へ届いた攻撃が最後の一撃" };

type Rerun = Extract<RerunResponse, { status: "rerun" }>;

const rerunOf = (response: Awaited<ReturnType<typeof rerunFrom>>): Rerun => {
  assert.equal(response.status, "rerun", JSON.stringify(response));
  return response;
};

const e2OnSync = async () => {
  const started = await startedExperiment(E2_HP);
  const flowed = await runProcedure(started.dependencies, started.runId, E2_LAST_HIT.procedure);
  assert.equal(flowed.status, "completed");
  return started;
};

test("再実行は、新しい実行ID・同じ初期HP・指定の構成で始まり、再実行元を記録する", async () => {
  const { dependencies, runId } = await e2OnSync();

  const rerun = rerunOf(
    await rerunFrom(dependencies, runId, { configuration: REFERENCE_ASYNC_CONFIGURATION }),
  );

  assert.notEqual(rerun.run.runId, runId);
  assert.equal(rerun.sourceRunId, runId);
  assert.equal(rerun.run.rerunOfRunId, runId);
  assert.equal(rerun.run.initialHp, E2_HP);
  assert.deepEqual(rerun.run.configuration, snapshotConfiguration(REFERENCE_ASYNC_CONFIGURATION));
  assert.equal(rerun.run.endedAt, null);
  assert.equal(rerun.outcome.status, "completed", JSON.stringify(rerun.outcome));
  assert.deepEqual(rerun.notes, []);
});

test("再実行に、前の実行の手順・観測・HP は混ざらない", async () => {
  const { dependencies, runId } = await e2OnSync();
  const before = recordOf(dependencies, runId);

  const rerun = rerunOf(
    await rerunFrom(dependencies, runId, { configuration: REFERENCE_ASYNC_CONFIGURATION }),
  );
  const fresh = recordOf(dependencies, rerun.run.runId);

  assert.deepEqual(fresh.executedSteps, E2_LAST_HIT.procedure.steps);
  assert.ok(fresh.observations.every((event) => event.runId === rerun.run.runId));
  assert.equal(fresh.observations.at(0)?.sequence, 1);
  assert.equal(fresh.observations.at(0)?.point, "pressed");
  assert.equal((await dependencies.store.readConfirmed(rerun.run.runId))?.boss.stateVersion, 1);
  assert.deepEqual(
    (await dependencies.store.readConfirmed(rerun.run.runId))?.attackResults.map(
      (result) => result.outcome,
    ),
    ["hitConfirmed", "rejectedAfterDefeat"],
  );
  const after = recordOf(dependencies, runId);
  assert.deepEqual(after.executedSteps, before.executedSteps);
  assert.deepEqual(after.observations, before.observations);
});

test("再実行は前の実行を終了して保存先の項目を片付け、記録は終了後も読める", async () => {
  const { dependencies, runId } = await e2OnSync();

  await rerunFrom(dependencies, runId, { configuration: REFERENCE_SYNC_CONFIGURATION });

  const source = recordOf(dependencies, runId);
  assert.equal(source.run.endedAt, FIXED_NOW);
  assert.equal(await dependencies.store.readConfirmed(runId), undefined);
  assert.equal(source.observations.at(-1)?.point, "confirmedStateRead");
  assert.equal(source.executedSteps.length, E2_LAST_HIT.procedure.steps.length);
});

test("非同期の実行を流し直すと、前の実行のキューと集計ワーカーは残らない", async () => {
  const experiment = await startedAsyncExperiment(3);
  const { dependencies, runId, gateway, queueUrl } = experiment;
  await pressFromTerminal(dependencies, runId, AOI_ATTACK);
  assert.equal(await dependencies.asyncPath.runNextCycle(runId), "processed");
  await observeConfirmedState(dependencies, runId);

  const rerun = rerunOf(
    await rerunFrom(dependencies, runId, { configuration: REFERENCE_SYNC_CONFIGURATION }),
  );

  assert.equal(rerun.outcome.status, "completed", JSON.stringify(rerun.outcome));
  assert.equal(dependencies.asyncPath.workerStatusOf(runId), undefined);
  await assert.rejects(
    gateway.receive(queueUrl, { waitSeconds: NO_WAIT_SECONDS }),
    /QueueDoesNotExist/,
  );
  assert.equal((await dependencies.store.readConfirmed(rerun.run.runId))?.boss.confirmedHp, 2);
});

test("前の実行で保留中だった入力と通知は、再実行に持ち込まれない", async () => {
  const { dependencies, runId } = await startedExperiment(
    E2_HP,
    {},
    REFERENCE_NOTIFIED_CONFIGURATION,
  );
  armHold(dependencies, runId, { attackId: AOI_ATTACK_ID, holdPoint: "beforeAcceptance" });
  holdNotifications(dependencies, runId, "aoi");
  await pressFromTerminal(dependencies, runId, AOI_ATTACK);
  await pressFromTerminal(dependencies, runId, REN_ATTACK);

  const rerun = rerunOf(
    await rerunFrom(dependencies, runId, { configuration: REFERENCE_NOTIFIED_CONFIGURATION }),
  );
  const fresh = recordOf(dependencies, rerun.run.runId);

  assert.equal(pendingNotificationsOf(fresh.observations, "aoi").length, 1);
  assert.equal(fresh.observations.filter((event) => event.point === "held").length, 1);
  assert.equal(fresh.observations.filter((event) => event.point === "confirmed").length, 1);
  assert.equal(pendingNotificationsOf(recordOf(dependencies, runId).observations, "aoi").length, 1);
});

test("手で操作した実行を非同期の構成に流し直しても、レンの確定のあとにアオイが届く", async () => {
  const { dependencies, runId } = await startedExperiment(E2_HP);
  await operateE2ByHand(dependencies, runId);

  const rerun = rerunOf(
    await rerunFrom(dependencies, runId, { configuration: REFERENCE_ASYNC_CONFIGURATION }),
  );
  const comparison = compareRuns(
    recordOf(dependencies, runId),
    recordOf(dependencies, rerun.run.runId),
  );

  assert.equal(rerun.outcome.status, "completed", JSON.stringify(rerun.outcome));
  assert.deepEqual(comparison.conditionDifferences, []);
  const orders = comparison.sections.find((section) => section.id === "orders")?.rows ?? [];
  assert.deepEqual(
    orders.map((row) => row.verdict),
    ["same", "same", "same"],
  );
  await endRun(dependencies, rerun.run.runId);
});

test("宣言は開始時に実行へ付き、再実行は省けば引き継ぎ、渡せば置き換える", async () => {
  const dependencies = worldBossDependencies();
  const started = await startRun(dependencies, { initialHp: E2_HP, declaration: DECLARATION });
  assert.equal(started.status, "started");
  assert.deepEqual(started.run.declaration, DECLARATION);
  assert.equal(started.run.rerunOfRunId, null);
  await runProcedure(dependencies, started.run.runId, E2_LAST_HIT.procedure);

  const inherited = rerunOf(
    await rerunFrom(dependencies, started.run.runId, {
      configuration: REFERENCE_SYNC_CONFIGURATION,
    }),
  );
  const replaced = rerunOf(
    await rerunFrom(dependencies, inherited.run.runId, {
      configuration: REFERENCE_SYNC_CONFIGURATION,
      declaration: {},
    }),
  );

  assert.deepEqual(inherited.run.declaration, DECLARATION);
  assert.deepEqual(replaced.run.declaration, {});
  assert.equal(replaced.run.rerunOfRunId, inherited.run.runId);
});

test("宣言を省いた開始は、未記入の宣言で始まる", async () => {
  const started = await startRun(worldBossDependencies(), { initialHp: E2_HP });

  assert.equal(started.status, "started");
  assert.deepEqual(started.run.declaration, {});
});

test("何も操作していない実行の再実行は断り、元の実行を終了させず、実行も増やさない", async () => {
  const { dependencies, runId } = await startedExperiment(E2_HP);

  const response = await rerunFrom(dependencies, runId, {
    configuration: REFERENCE_SYNC_CONFIGURATION,
  });

  assert.equal(response.status, "notReproducible");
  assert.equal(dependencies.registry.find(runId)?.endedAt, null);
  assert.equal(dependencies.registry.list().length, 1);
});

test("解決できない構成への再実行は、問題を返し、元の実行を終了させない", async () => {
  const { dependencies, runId } = await e2OnSync();

  const response = await rerunFrom(dependencies, runId, { configuration: INITIAL_CONFIGURATION });

  assert.equal(response.status, "configurationUnresolved");
  assert.equal(dependencies.registry.find(runId)?.endedAt, null);
  assert.equal(dependencies.registry.list().length, 1);
});

test("エミュレーターに届かないときの再実行は、接続の失敗を返し、成功の形も新しい実行も作らない", async () => {
  const { dependencies, runId } = await e2OnSync();
  const broken = {
    ...dependencies,
    checkEmulatorHealth: async () => ({ reachable: false as const, reason: "接続できません" }),
  };

  const response = await rerunFrom(broken, runId, { configuration: REFERENCE_SYNC_CONFIGURATION });

  assert.equal(response.status, "emulatorUnreachable");
  assert.ok(!("run" in response));
  assert.equal(dependencies.registry.find(runId)?.endedAt, null);
  assert.equal(dependencies.registry.list().length, 1);
});

test("知らない実行の再実行は、知らない実行として返す", async () => {
  const response = await rerunFrom(worldBossDependencies(), "run-unknown", {
    configuration: REFERENCE_SYNC_CONFIGURATION,
  });

  assert.deepEqual(response, { status: "unknownRun", runId: "run-unknown" });
});

test("実行の一覧は、終了した実行も含めて、開始した順に記録を返す", async () => {
  const { dependencies, runId } = await e2OnSync();
  const rerun = rerunOf(
    await rerunFrom(dependencies, runId, { configuration: REFERENCE_SYNC_CONFIGURATION }),
  );

  const { records } = listRunRecords(dependencies);

  assert.deepEqual(
    records.map(({ run }) => [run.runId, run.endedAt, run.rerunOfRunId]),
    [
      [runId, FIXED_NOW, null],
      [rerun.run.runId, null, runId],
    ],
  );
  assert.deepEqual(records[0], recordOf(dependencies, runId));
  assert.deepEqual(listRunRecords(worldBossDependencies()).records, []);
});

const rerunApp = (): Hono =>
  createRunnerApp({
    privateNetwork: createMemoryPrivateNetwork(),
    backend: LOCAL_EMULATOR_BACKEND,
    checkEmulatorHealth: async () => ({ reachable: true }),
    gateway: createMemoryGateway(),
    now: () => new Date(FIXED_NOW),
    worldBoss: worldBossDependencies(),
  });

const okJson = async (response: Response): Promise<unknown> => {
  assert.equal(response.status, HTTP_OK);
  return response.json();
};

const startedE2ViaApi = async (app: Hono): Promise<RunId> => {
  const body = JSON.stringify({
    initialHp: E2_HP,
    configuration: REFERENCE_SYNC_CONFIGURATION,
    declaration: DECLARATION,
  });
  const started = startRunResponseSchema.parse(
    await okJson(await postJson(app, WORLD_BOSS_RUNS_PATH, body)),
  );
  assert.equal(started.status, "started");
  const flowed = procedureRunResponseSchema.parse(
    await okJson(
      await postJson(
        app,
        procedurePathOf(started.run.runId),
        JSON.stringify(E2_LAST_HIT.procedure),
      ),
    ),
  );
  assert.equal(flowed.status, "completed");
  return started.run.runId;
};

const rerunViaApi = async (app: Hono, runId: RunId, body: unknown): Promise<Response> =>
  postJson(app, rerunsPathOf(runId), JSON.stringify(body));

test("API: E2 を同期の参照構成で実行し、同じ入力を非同期の参照構成で再実行して比べられる", async () => {
  const app = rerunApp();
  const sourceRunId = await startedE2ViaApi(app);

  const rerun = rerunResponseSchema.parse(
    await okJson(
      await rerunViaApi(app, sourceRunId, { configuration: REFERENCE_ASYNC_CONFIGURATION }),
    ),
  );
  assert.equal(rerun.status, "rerun", JSON.stringify(rerun));
  const { records } = runRecordsResponseSchema.parse(
    await okJson(await app.request(WORLD_BOSS_RUNS_PATH)),
  );
  const [source, fresh] = records;
  assert.ok(source && fresh);
  const comparison = compareRuns(source, fresh);
  const rowsOf = (sectionId: string) =>
    comparison.sections.find((section) => section.id === sectionId)?.rows ?? [];

  assert.deepEqual(
    [comparison.left.configurationSummary, comparison.right.configurationSummary],
    ["同期・読直し", "非同期・読直し"],
  );
  assert.equal(comparison.right.rerunOfRunId, sourceRunId);
  assert.equal(comparison.right.lastHitRule, DECLARATION.lastHitRule);
  assert.deepEqual(comparison.conditionDifferences, []);
  assert.deepEqual(
    rowsOf("responses").map((row) => [row.left.text, row.right.text, row.verdict]),
    [
      ["確定を待った応答：討伐後のため不成立", "受付済み（確定を待たずに応答）", "different"],
      ["確定を待った応答：命中確定", "受付済み（確定を待たずに応答）", "different"],
    ],
  );
  assert.equal(rowsOf("finalState")[0]?.verdict, "same");
  assert.match(rowsOf("finalState")[0]?.right.text ?? "", /勝者 レン/);
  assert.equal(source.run.endedAt, FIXED_NOW);
});

test("API: 再実行できない記録は理由を返し、知らない実行は 404、読めない依頼は 400", async () => {
  const app = rerunApp();
  const started = startRunResponseSchema.parse(
    await okJson(await postJson(app, WORLD_BOSS_RUNS_PATH, JSON.stringify({ initialHp: E2_HP }))),
  );
  assert.equal(started.status, "started");
  const body = { configuration: REFERENCE_SYNC_CONFIGURATION };

  const refused = rerunResponseSchema.parse(
    await okJson(await rerunViaApi(app, started.run.runId, body)),
  );
  const unknown = await rerunViaApi(app, "run-unknown", body);
  const unreadable = await rerunViaApi(app, started.run.runId, { configuration: "sync" });

  assert.equal(refused.status, "notReproducible");
  assert.match(refused.status === "notReproducible" ? refused.reasons.join() : "", /流し直す入力/);
  assert.equal(unknown.status, HTTP_NOT_FOUND);
  assert.equal(unreadable.status, HTTP_BAD_REQUEST);
});
