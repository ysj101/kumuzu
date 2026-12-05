import type { AttackId, RunId } from "../../src/domain/worldBoss/attack.ts";
import { attackIdOf } from "../../src/domain/worldBoss/attackNaming.ts";
import type { SubmitAttackRequest } from "../../src/domain/worldBoss/attackSubmission.ts";
import { INITIAL_STATE_VERSION } from "../../src/domain/worldBoss/bossState.ts";
import { ATTACK_DAMAGE } from "../../src/domain/worldBoss/challenge.ts";
import type { WorldBossConfiguration } from "../../src/domain/worldBoss/configuration.ts";
import {
  AOI_FIRST_ATTACK_ID,
  REN_FIRST_ATTACK_ID,
} from "../../src/domain/worldBoss/experimentMenu.ts";
import type { ExperimentProcedure } from "../../src/domain/worldBoss/experimentProcedure.ts";
import type {
  ObservationEvent,
  ObservationLog,
} from "../../src/domain/worldBoss/observationEvent.ts";
import type { ObservationPoint } from "../../src/domain/worldBoss/observationPoint.ts";
import { haltReasonOfRun } from "../../src/domain/worldBoss/procedureHalt.ts";
import { rerunPlanOf } from "../../src/domain/worldBoss/rerunPlan.ts";
import type { TerminalDisplay } from "../../src/domain/worldBoss/terminalDisplay.ts";
import { terminalReadingOf } from "../../src/domain/worldBoss/terminalDisplayLog.ts";
import { EMULATOR_START_COMMAND } from "../../src/emulator/location.ts";
import { readExperimentRecord } from "../../src/runner/worldBoss/experimentRig.ts";
import { readNotificationStatus } from "../../src/runner/worldBoss/notificationHold.ts";
import { observeConfirmedState, runProcedure } from "../../src/runner/worldBoss/procedureRunner.ts";
import { rerunFrom } from "../../src/runner/worldBoss/rerun.ts";
import { startRun, type WorldBossDependencies } from "../../src/runner/worldBoss/runManager.ts";
import { pressFromTerminal } from "../../src/runner/worldBoss/terminalReflection.ts";
import { judged, recorded, type Observation } from "../worldBossSpike/observation.ts";

export const OUTAGE_INITIAL_HP = 3;
const SECOND_ATTACK_ORDINAL = 2;
const FIRST_VERSION_AFTER_START = INITIAL_STATE_VERSION + 1;

const attackOf = (playerId: "aoi" | "ren", attackId: AttackId): SubmitAttackRequest => ({
  attackId,
  playerId,
  damage: ATTACK_DAMAGE,
});

// 停止の前に流す入力。停止の時点で、HP が減り、アオイへの通知が溜まった（通知の構成）実行を残す
export const INPUT_BEFORE_OUTAGE: ExperimentProcedure = {
  initialHp: OUTAGE_INITIAL_HP,
  steps: [
    { action: "press", ...attackOf("aoi", AOI_FIRST_ATTACK_ID) },
    { action: "awaitObservation", attackId: AOI_FIRST_ATTACK_ID, point: "confirmed" },
    { action: "holdNotifications", playerId: "aoi" },
    { action: "press", ...attackOf("ren", REN_FIRST_ATTACK_ID) },
    { action: "awaitObservation", attackId: REN_FIRST_ATTACK_ID, point: "confirmed" },
    { action: "observe" },
  ],
};

export const ATTACK_DURING_OUTAGE = attackOf("aoi", attackIdOf("aoi", SECOND_ATTACK_ORDINAL));
export const ATTACK_ON_STALE_RUN = attackOf("ren", attackIdOf("ren", SECOND_ATTACK_ORDINAL));

// 停止の前から進行中の実行。sequenceBeforeOutage は、停止の前に記録済みだった最後の観測番号
export type OutageScene = {
  label: string;
  configuration: WorldBossConfiguration;
  runId: RunId;
  sequenceBeforeOutage: number;
};

type Response = { status: string };

const reasonOf = (response: Response): string =>
  "reason" in response && typeof response.reason === "string" ? `（${response.reason}）` : "";

const guideOf = (response: Response): string =>
  "retryCommand" in response && typeof response.retryCommand === "string"
    ? `、案内 ${response.retryCommand}`
    : "";

const describe = (response: Response): string =>
  `${response.status}${reasonOf(response)}${guideOf(response)}`;

const isUnreachableWithGuide = (response: Response): boolean =>
  response.status === "emulatorUnreachable" &&
  "retryCommand" in response &&
  response.retryCommand === EMULATOR_START_COMMAND;

const lastSequenceOf = (log: ObservationLog): number => log.at(-1)?.sequence ?? 0;

const logOf = ({ observations }: WorldBossDependencies, runId: RunId): ObservationLog =>
  observations.read(runId);

export const startSceneBeforeOutage = async (
  dependencies: WorldBossDependencies,
  label: string,
  configuration: WorldBossConfiguration,
): Promise<OutageScene> => {
  const started = await startRun(dependencies, { initialHp: OUTAGE_INITIAL_HP, configuration });
  if (started.status !== "started") {
    throw new Error(`停止の前の実行（${label}）を開始できません: ${describe(started)}`);
  }
  const { runId } = started.run;
  const flowed = await runProcedure(dependencies, runId, INPUT_BEFORE_OUTAGE);
  if (flowed.status !== "completed") {
    throw new Error(`停止の前の入力（${label}）を流せません: ${JSON.stringify(flowed)}`);
  }
  const sequenceBeforeOutage = lastSequenceOf(logOf(dependencies, runId));
  return { label, configuration, runId, sequenceBeforeOutage };
};

// 成功したときにだけ残る観測。失敗しているあいだに一つでも増えたら、成功を作ったことになる
const SUCCESS_ONLY_POINTS: ReadonlySet<ObservationPoint> = new Set([
  "confirmed",
  "enqueued",
  "confirmedStateRead",
  "notificationDelivered",
  "notificationHeld",
]);

const isSuccess = (event: ObservationEvent): boolean =>
  event.outcome.status === "observed" && SUCCESS_ONLY_POINTS.has(event.point);

const displaysOf = (log: ObservationLog): TerminalDisplay[] => [
  terminalReadingOf(OUTAGE_INITIAL_HP, log, "aoi").display,
  terminalReadingOf(OUTAGE_INITIAL_HP, log, "ren").display,
];

const shownStateOf = (log: ObservationLog): string =>
  displaysOf(log)
    .map(({ displayedHp, lastReceivedVersion }) => `${displayedHp}/${lastReceivedVersion}`)
    .join(" ");

const shownStatusOf = (log: ObservationLog, attack: SubmitAttackRequest): string | undefined =>
  displaysOf(log)
    .flatMap(({ attacks }) => attacks)
    .find(({ attackId }) => attackId === attack.attackId)?.status;

const failureReasonsOf = (events: ObservationEvent[]): string[] =>
  events.flatMap(({ point, outcome }) =>
    outcome.status === "failed" ? [`${point}: ${outcome.reason}`] : [],
  );

// 失敗した操作のあいだに、確定・登録・通知・読めた読出しが増えず、端末の HP と版が動かず、攻撃が「失敗」と見えている
const nothingFabricated = (
  log: ObservationLog,
  sinceSequence: number,
  attack: SubmitAttackRequest,
): Observation => {
  const before = log.filter(({ sequence }) => sequence <= sinceSequence);
  const fabricated = log.filter((event) => event.sequence > sinceSequence && isSuccess(event));
  const status = shownStatusOf(log, attack);
  return judged(
    "確定・登録・通知・命中確定が一つも生じず、端末の表示HP と版が動かない",
    `成功の観測 ${fabricated.length} 件、端末の攻撃の状態 ${status ?? "なし"}、表示 ${shownStateOf(log)}`,
    fabricated.length === 0 && status === "failed" && shownStateOf(before) === shownStateOf(log),
  );
};

const failuresRecorded = (log: ObservationLog, sinceSequence: number): Observation => {
  const reasons = failureReasonsOf(log.filter(({ sequence }) => sequence > sinceSequence));
  const points = new Set(reasons.map((reason) => reason.split(":")[0]));
  return judged(
    "攻撃の失敗と読出しの失敗が、理由つきで観測記録に残る",
    reasons.join(" / "),
    points.has("confirmedStateRead") && (points.has("confirmed") || points.has("enqueued")),
  );
};

// エミュレーターに届かないあいだの、進行中の実行への操作と、新しい実行の開始
export const observationsDuringOutage = async (
  dependencies: WorldBossDependencies,
  { runId, configuration, sequenceBeforeOutage }: OutageScene,
): Promise<Observation[]> => {
  const runCountBefore = dependencies.registry.list().length;
  const pressed = await pressFromTerminal(dependencies, runId, ATTACK_DURING_OUTAGE);
  const read = await observeConfirmedState(dependencies, runId);
  const started = await startRun(dependencies, { initialHp: OUTAGE_INITIAL_HP, configuration });
  const rerun = await rerunFrom(dependencies, runId, { configuration });
  const noRunAdded = dependencies.registry.list().length === runCountBefore;
  const stillRunning = dependencies.registry.find(runId)?.endedAt === null;
  const log = logOf(dependencies, runId);
  return [
    judged("進行中の実行への攻撃", describe(pressed), isUnreachableWithGuide(pressed)),
    judged("進行中の実行の確定状態の読出し", describe(read), isUnreachableWithGuide(read)),
    judged(
      "新しい実行の開始（実行は増えない）",
      describe(started),
      isUnreachableWithGuide(started) && noRunAdded,
    ),
    judged(
      "流し直し（元の実行は終了しない）",
      describe(rerun),
      isUnreachableWithGuide(rerun) && noRunAdded && stillRunning,
    ),
    failuresRecorded(log, sequenceBeforeOutage),
    nothingFabricated(log, sequenceBeforeOutage, ATTACK_DURING_OUTAGE),
  ];
};

const FAILURE_STATUSES: ReadonlySet<string> = new Set(["failed", "emulatorUnreachable"]);

// 復旧のあと。エミュレーターを起動し直すと、停止の前から進行中だった実行の項目とキューは消えている
export const observationsOnStaleRun = async (
  dependencies: WorldBossDependencies,
  { runId }: OutageScene,
): Promise<Observation[]> => {
  const sequenceBefore = lastSequenceOf(logOf(dependencies, runId));
  const pressed = await pressFromTerminal(dependencies, runId, ATTACK_ON_STALE_RUN);
  const read = await observeConfirmedState(dependencies, runId);
  return [
    judged(
      "資源が消えた実行への攻撃は、成功にならない",
      describe(pressed),
      FAILURE_STATUSES.has(pressed.status),
    ),
    judged(
      "資源が消えた実行の確定状態の読出しは、読めた形にならない",
      describe(read),
      FAILURE_STATUSES.has(read.status),
    ),
    nothingFabricated(logOf(dependencies, runId), sequenceBefore, ATTACK_ON_STALE_RUN),
  ];
};

type ConfirmedEvent = Extract<ObservationEvent, { point: "confirmed" }>;

const firstConfirmedOf = (log: ObservationLog): string =>
  log
    .flatMap((event): ConfirmedEvent[] => (event.point === "confirmed" ? [event] : []))
    .flatMap(({ outcome }) => (outcome.status === "observed" ? [outcome.response] : []))
    .map(({ confirmedHp, stateVersion }) => `確定HP ${confirmedHp}・版 ${stateVersion}`)
    .at(0) ?? "確定なし";

const CLEAN_FIRST_CONFIRMED = `確定HP ${OUTAGE_INITIAL_HP - ATTACK_DAMAGE}・版 ${FIRST_VERSION_AFTER_START}`;

const firstAoiNotificationOf = (log: ObservationLog): string =>
  log
    .filter(({ terminalPlayerId }) => terminalPlayerId === "aoi")
    .flatMap(({ point, outcome }) =>
      (point === "notificationDelivered" || point === "notificationHeld") &&
      outcome.status === "observed"
        ? [`${point}・版 ${outcome.response.stateVersion}`]
        : [],
    )
    .at(0) ?? "通知なし";

const CLEAN_FIRST_NOTIFICATION = `notificationDelivered・版 ${FIRST_VERSION_AFTER_START}`;

const pendingVersionsOf = (dependencies: WorldBossDependencies, runId: RunId): number[] => {
  const status = readNotificationStatus(dependencies, runId);
  return status.status === "read"
    ? status.terminals.flatMap(({ pendingUpdates }) =>
        pendingUpdates.map(({ stateVersion }) => stateVersion),
      )
    : [];
};

// 溜まっている通知は、この実行で保留を始めたあとの版だけで、同じ版が重なっていない
const pendingIsOwn = (versions: number[]): boolean =>
  versions.every((version) => version > FIRST_VERSION_AFTER_START) &&
  new Set(versions).size === versions.length;

const usesNotifications = (dependencies: WorldBossDependencies, runId: RunId): boolean =>
  readNotificationStatus(dependencies, runId).status === "read";

const notificationsAreOwn = (
  dependencies: WorldBossDependencies,
  runId: RunId,
  how: string,
): Observation => {
  const first = firstAoiNotificationOf(logOf(dependencies, runId));
  const pending = pendingVersionsOf(dependencies, runId);
  const expectedFirst = usesNotifications(dependencies, runId)
    ? CLEAN_FIRST_NOTIFICATION
    : "通知なし";
  return judged(
    `${how}：前の実行の通知の保留も、溜まった通知も持ち込まれていない`,
    `アオイへの最初の通知 ${first}、溜まっている版 [${pending.join(", ")}]`,
    first === expectedFirst && pendingIsOwn(pending),
  );
};

// 新しい実行に、前の実行の HP・観測・通知が混ざっていないこと
export const observationsOnFreshRun = (
  dependencies: WorldBossDependencies,
  staleRunId: RunId,
  freshRunId: RunId,
  how: string,
): Observation[] => {
  const log = logOf(dependencies, freshRunId);
  const foreign = log.filter(({ runId }) => runId !== freshRunId);
  const first = firstConfirmedOf(log);
  return [
    judged(
      `${how}：新しい実行ID で、観測記録はその実行のものだけ`,
      `観測 ${log.length} 件のうち他の実行のもの ${foreign.length} 件`,
      freshRunId !== staleRunId && log.length > 0 && foreign.length === 0,
    ),
    judged(`${how}：最初の確定は初期HP から始まる`, first, first === CLEAN_FIRST_CONFIRMED),
    notificationsAreOwn(dependencies, freshRunId, how),
  ];
};

const sameInputOf = (
  dependencies: WorldBossDependencies,
  staleRunId: RunId,
): ExperimentProcedure | string => {
  const record = readExperimentRecord(dependencies, staleRunId);
  if (record.status === "unknownRun") {
    return `実行 ${staleRunId} の記録がありません`;
  }
  const plan = rerunPlanOf(record);
  return plan.status === "reproducible" ? plan.procedure : plan.reasons.join("、");
};

const NEW_RUN = "新しい実行を始めて同じ入力を流す";

const flowSameInput = async (
  dependencies: WorldBossDependencies,
  scene: OutageScene,
  input: ExperimentProcedure,
): Promise<Observation[]> => {
  const { configuration } = scene;
  const started = await startRun(dependencies, { initialHp: input.initialHp, configuration });
  if (started.status !== "started") {
    return [judged(NEW_RUN, describe(started), false)];
  }
  const { boss } = started.confirmed;
  const flowed = await runProcedure(dependencies, started.run.runId, input);
  const halt = flowed.status === "completed" ? null : JSON.stringify(flowed);
  return [
    judged(
      `${NEW_RUN}：開始時に保存先から読んだ状態`,
      `確定HP ${boss.confirmedHp}・版 ${boss.stateVersion}、流した結果 ${halt ?? "最後まで流れた"}`,
      boss.confirmedHp === input.initialHp &&
        boss.stateVersion === INITIAL_STATE_VERSION &&
        halt === null,
    ),
    ...observationsOnFreshRun(dependencies, scene.runId, started.run.runId, NEW_RUN),
  ];
};

// 復旧のあとで、新しい実行を始め、停止の前から進行中だった実行と同じ入力を流す
export const observationsOnNewRun = async (
  dependencies: WorldBossDependencies,
  scene: OutageScene,
): Promise<Observation[]> => {
  const input = sameInputOf(dependencies, scene.runId);
  return typeof input === "string"
    ? [judged(NEW_RUN, `同じ入力を組み立てられません: ${input}`, false)]
    : flowSameInput(dependencies, scene, input);
};

// 停止の前から進行中だった実行を、画面の「流し直す」と同じ操作で流し直す。
// mustSucceed が false のときは、流し直せなくても記録だけにする（成功と応答したなら、混ざっていないことは確かめる）
export const observationsOnRerun = async (
  dependencies: WorldBossDependencies,
  { runId, configuration }: OutageScene,
  how: string,
  mustSucceed: boolean,
): Promise<Observation[]> => {
  const rerun = await rerunFrom(dependencies, runId, { configuration });
  if (rerun.status !== "rerun") {
    const observed = describe(rerun);
    return [mustSucceed ? judged(how, observed, false) : recorded(how, observed)];
  }
  const halt = haltReasonOfRun(rerun.outcome);
  return [
    judged(how, halt ?? "流し直せて、最後まで流れた", halt === null),
    ...observationsOnFreshRun(dependencies, runId, rerun.run.runId, how),
  ];
};

const RERUN_RIGHT_AFTER_RECOVERY = "復旧の直後に流し直す";
const RERUN_AFTER_NEW_RUN = "新しい実行を始めたあとで流し直す";

// 復旧のあとの一連。直後の流し直しは、保存先のテーブルがまだ無いと終了に失敗しうるので、記録だけにする
export const observationsAfterRecovery = async (
  dependencies: WorldBossDependencies,
  scene: OutageScene,
): Promise<Observation[]> => [
  ...(await observationsOnStaleRun(dependencies, scene)),
  ...(await observationsOnRerun(dependencies, scene, RERUN_RIGHT_AFTER_RECOVERY, false)),
  ...(await observationsOnNewRun(dependencies, scene)),
  ...(await observationsOnRerun(dependencies, scene, RERUN_AFTER_NEW_RUN, true)),
];
