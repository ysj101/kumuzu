import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorldBossConfiguration } from "../src/domain/worldBoss/configuration.ts";
import {
  REFERENCE_ASYNC_CONFIGURATION,
  REFERENCE_NOTIFIED_CONFIGURATION,
} from "../src/domain/worldBoss/referenceConfigurations.ts";
import { holdNotifications } from "../src/runner/worldBoss/notificationHold.ts";
import { runProcedure } from "../src/runner/worldBoss/procedureRunner.ts";
import { endRun, startRun } from "../src/runner/worldBoss/runManager.ts";
import {
  INPUT_BEFORE_OUTAGE,
  OUTAGE_INITIAL_HP,
  observationsAfterRecovery,
  observationsDuringOutage,
  observationsOnFreshRun,
  startSceneBeforeOutage,
  type OutageScene,
} from "../scripts/worldBossOutage/outageChecks.ts";
import {
  announcementOf,
  CONFIRM_FLAG,
  isConfirmed,
  OUTAGE_COMMAND,
} from "../scripts/worldBossOutage/announcement.ts";
import type { Observation } from "../scripts/worldBossSpike/observation.ts";
import {
  dependenciesOnSwitchableEmulator,
  freshEmulator,
  STOPPED_EMULATOR,
  type SimulatedEmulator,
  type SwitchableEmulator,
} from "./world_boss_outage_harness.ts";
import { PRESS_AOI } from "./world_boss_experiment_harness.ts";

const CONFIGURATIONS: [string, WorldBossConfiguration][] = [
  ["同期・通知", REFERENCE_NOTIFIED_CONFIGURATION],
  ["非同期・読直し", REFERENCE_ASYNC_CONFIGURATION],
];

const unexpectedOf = (observations: Observation[]): string[] =>
  observations.flatMap(({ question, observed, verdict }) =>
    verdict === "unexpected" ? [`${question} → ${observed}`] : [],
  );

const recordedOf = (observations: Observation[]): string[] =>
  observations.flatMap(({ question, observed, verdict }) =>
    verdict === "recorded" ? [`${question} → ${observed}`] : [],
  );

const questionsOf = (observations: Observation[]): string[] =>
  observations.map(({ question }) => question);

// テーブルを用意するまで、項目の削除が失敗する保存先
const withoutDeletingBeforeTable = (emulator: SimulatedEmulator): SimulatedEmulator => {
  const table = { ready: false };
  return {
    ...emulator,
    store: {
      ...emulator.store,
      ensureTable: async () => {
        await emulator.store.ensureTable();
        table.ready = true;
      },
      deleteRun: async (runId) => {
        if (!table.ready) {
          throw new Error("ResourceNotFoundException: テーブルがありません");
        }
        await emulator.store.deleteRun(runId);
      },
    },
  };
};

type Staged = SwitchableEmulator & { scene: OutageScene };

const stagedScene = async (
  label: string,
  configuration: WorldBossConfiguration,
): Promise<Staged> => {
  const switchable = dependenciesOnSwitchableEmulator();
  const scene = await startSceneBeforeOutage(switchable.dependencies, label, configuration);
  return { ...switchable, scene };
};

const endAllRuns = async ({ dependencies }: SwitchableEmulator): Promise<void> => {
  const ended = await Promise.all(
    dependencies.registry.list().map(({ runId }) => endRun(dependencies, runId)),
  );
  assert.deepEqual(
    ended.map(({ status }) => status),
    ended.map(() => "ended"),
  );
};

for (const [label, configuration] of CONFIGURATIONS) {
  test(`${label}：エミュレーターを止めているあいだの操作は、どれも届かない失敗になり、成功を一つも作らない`, async () => {
    const staged = await stagedScene(label, configuration);
    staged.switchTo(STOPPED_EMULATOR);

    const observations = await observationsDuringOutage(staged.dependencies, staged.scene);

    assert.deepEqual(unexpectedOf(observations), []);
    assert.equal(observations.length, 6);
    assert.equal(staged.dependencies.registry.list().length, 1);
  });

  test(`${label}：起動し直したあと、資源が消えた実行は成功にならず、新しい実行と流し直しに前回が混ざらない`, async () => {
    const staged = await stagedScene(label, configuration);
    staged.switchTo(STOPPED_EMULATOR);
    await observationsDuringOutage(staged.dependencies, staged.scene);
    staged.switchTo(freshEmulator());

    const observations = await observationsAfterRecovery(staged.dependencies, staged.scene);

    assert.deepEqual(unexpectedOf(observations), []);
    assert.deepEqual(recordedOf(observations), []);
    assert.match(questionsOf(observations).join("\n"), /^復旧の直後に流し直す$/m);
    await endAllRuns(staged);
  });

  test(`${label}：テーブルが無いと終了できない保存先では、復旧の直後の流し直しを想定と違うと判定する`, async () => {
    const staged = await stagedScene(label, configuration);
    staged.switchTo(STOPPED_EMULATOR);
    staged.switchTo(withoutDeletingBeforeTable(freshEmulator()));

    const observations = await observationsAfterRecovery(staged.dependencies, staged.scene);

    assert.equal(unexpectedOf(observations).length, 1);
    assert.match(
      unexpectedOf(observations).join(),
      /復旧の直後に流し直す → failed.*の終了に失敗.*ResourceNotFoundException/,
    );
  });

  test(`${label}：止まっていないエミュレーターに同じ確認を掛けると、想定と違うと判定する`, async () => {
    const staged = await stagedScene(label, configuration);

    const observations = await observationsDuringOutage(staged.dependencies, staged.scene);

    assert.equal(unexpectedOf(observations).length, 6);
  });
}

test("接続確認だけが失敗して保存先には届く実行部は、作られた成功を見つけて想定と違うと判定する", async () => {
  const staged = await stagedScene("同期・通知", REFERENCE_NOTIFIED_CONFIGURATION);
  const { store } = staged.dependencies;
  const halfBroken = dependenciesOnSwitchableEmulator({
    ...staged.dependencies,
    store,
    checkEmulatorHealth: async () => STOPPED_EMULATOR.health,
  });

  const observations = await observationsDuringOutage(halfBroken.dependencies, staged.scene);

  assert.match(unexpectedOf(observations).join(), /進行中の実行への攻撃 → confirmed/);
  assert.match(unexpectedOf(observations).join(), /成功の観測 [1-9]/);
});

test("資源が残っている実行に「消えた実行」の確認を掛けると、成功になった攻撃を想定と違うと判定する", async () => {
  const staged = await stagedScene("同期・通知", REFERENCE_NOTIFIED_CONFIGURATION);

  const observations = await observationsAfterRecovery(staged.dependencies, staged.scene);

  assert.match(unexpectedOf(observations).join(), /資源が消えた実行への攻撃は、成功にならない/);
});

const startedRunId = async (
  { dependencies }: SwitchableEmulator,
  initialHp: number,
): Promise<string> => {
  const started = await startRun(dependencies, {
    initialHp,
    configuration: REFERENCE_NOTIFIED_CONFIGURATION,
  });
  assert.equal(started.status, "started");
  return started.run.runId;
};

test("前の実行そのものを新しい実行として渡すと、同じ実行ID を想定と違うと判定する", async () => {
  const staged = await stagedScene("同期・通知", REFERENCE_NOTIFIED_CONFIGURATION);
  const { runId } = staged.scene;

  const observations = observationsOnFreshRun(staged.dependencies, runId, runId, "流し直し");

  assert.match(unexpectedOf(observations).join(), /新しい実行ID で/);
});

test("最初の確定が初期HP から始まらない実行は、HP の持ち込みとして想定と違うと判定する", async () => {
  const switchable = dependenciesOnSwitchableEmulator();
  const lowerHp = OUTAGE_INITIAL_HP - 1;
  const runId = await startedRunId(switchable, lowerHp);
  await runProcedure(switchable.dependencies, runId, { initialHp: lowerHp, steps: [PRESS_AOI] });

  const observations = observationsOnFreshRun(switchable.dependencies, "run-stale", runId, "x");

  assert.deepEqual(unexpectedOf(observations), [
    "x：最初の確定は初期HP から始まる → 確定HP 1・版 1",
  ]);
});

test("最初から通知の保留が効いている実行は、保留の持ち込みとして想定と違うと判定する", async () => {
  const switchable = dependenciesOnSwitchableEmulator();
  const runId = await startedRunId(switchable, OUTAGE_INITIAL_HP);
  holdNotifications(switchable.dependencies, runId, "aoi");
  await runProcedure(switchable.dependencies, runId, {
    initialHp: OUTAGE_INITIAL_HP,
    steps: [PRESS_AOI],
  });

  const observations = observationsOnFreshRun(switchable.dependencies, "run-stale", runId, "x");

  assert.match(unexpectedOf(observations).join(), /アオイへの最初の通知 notificationHeld・版 1/);
});

test("何も流していない実行は、観測が無いので、混ざっていないとは判定しない", async () => {
  const switchable = dependenciesOnSwitchableEmulator();
  const runId = await startedRunId(switchable, OUTAGE_INITIAL_HP);

  const observations = observationsOnFreshRun(switchable.dependencies, "run-stale", runId, "x");

  assert.equal(unexpectedOf(observations).length, 3);
});

test("停止の前の実行を始められなければ、構成の呼び名と理由を含むエラーにする", async () => {
  const switchable = dependenciesOnSwitchableEmulator();
  switchable.switchTo(STOPPED_EMULATOR);

  await assert.rejects(
    startSceneBeforeOutage(switchable.dependencies, "同期・通知", REFERENCE_NOTIFIED_CONFIGURATION),
    /停止の前の実行（同期・通知）を開始できません: emulatorUnreachable/,
  );
  assert.equal(INPUT_BEFORE_OUTAGE.initialHp, OUTAGE_INITIAL_HP);
});

test("確かめる旗が無ければ実行せず、止めるものと、実行するための書き方を表示する", () => {
  assert.equal(isConfirmed(["node", "scripts/worldBossOutage.ts"]), false);
  assert.equal(isConfirmed(["node", "scripts/worldBossOutage.ts", "--stop"]), false);
  assert.equal(isConfirmed([]), false);
  assert.equal(isConfirmed(["node", "scripts/worldBossOutage.ts", CONFIRM_FLAG]), true);
  const unconfirmed = announcementOf(false);
  assert.match(
    unconfirmed,
    /共用の AWS Emulator（コンテナ kumuzu-aws-emulator、.*）を止めて、起動し直します/,
  );
  assert.match(unconfirmed, /すべて消えます/);
  assert.match(unconfirmed, /何も止めていません/);
  assert.ok(unconfirmed.includes(`${OUTAGE_COMMAND} ${CONFIRM_FLAG}`));
});

test("確かめる旗があるときの表示は、止めるものを示し、実行の書き方は繰り返さない", () => {
  const confirmed = announcementOf(true);

  assert.match(confirmed, /止めて、起動し直します/);
  assert.doesNotMatch(confirmed, /何も止めていません/);
});
