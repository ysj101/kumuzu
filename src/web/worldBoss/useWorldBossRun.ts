import { stepTrace } from "./stepTrace.ts";
import type { RunnerRequest } from "../runtime/challengeExecution.ts";
import { useCallback, useState } from "react";
import { runnerHealthSchema } from "../../domain/runnerHealth.ts";
import type { AttackId, RunId } from "../../domain/worldBoss/attack.ts";
import { nextAttackIdOf } from "../../domain/worldBoss/attackNaming.ts";
import type { SubmitAttackRequest } from "../../domain/worldBoss/attackSubmission.ts";
import { ATTACK_DAMAGE } from "../../domain/worldBoss/challenge.ts";
import type { WorldBossConfiguration } from "../../domain/worldBoss/configuration.ts";
import {
  procedurePathOf,
  procedureRunResponseSchema,
  holdAttackResponseSchema,
  holdsPathOf,
  pressAttackResponseSchema,
  pressesPathOf,
  releaseAttacksResponseSchema,
  releasesPathOf,
  type StepResult,
  type HoldAttackRequest,
  type ReleaseAttacksRequest,
} from "../../domain/worldBoss/experimentControl.ts";
import {
  AOI_FIRST_ATTACK_ID,
  REN_FIRST_ATTACK_ID,
  E2_LAST_HIT_EXPERIMENT,
  E3_WORKER_STOP_EXPERIMENT,
  type MenuExperiment,
} from "../../domain/worldBoss/experimentMenu.ts";
import {
  holdNotificationsResponseSchema,
  notificationHoldsPathOf,
  notificationReleasesPathOf,
  releaseNotificationsResponseSchema,
  type NotificationTargetRequest,
} from "../../domain/worldBoss/notificationControl.ts";
import type { PlayerId } from "../../domain/worldBoss/player.ts";
import type { ExperimentStep } from "../../domain/worldBoss/experimentProcedure.ts";
import { haltReasonOfRun } from "../../domain/worldBoss/procedureHalt.ts";
import {
  WORLD_BOSS_RUNS_PATH,
  endRunPathOf,
  endRunResponseSchema,
  startRunResponseSchema,
  type RunFailure,
  type StartRunRequest,
  type WorldBossRun,
} from "../../domain/worldBoss/run.ts";
import {
  rerunResponseSchema,
  rerunsPathOf,
  runRecordsResponseSchema,
  type RerunRequest,
  type RunRecord,
} from "../../domain/worldBoss/runRecords.ts";
import {
  confirmedStateReadsPathOf,
  readConfirmedStateResponseSchema,
  refreshTerminalsResponseSchema,
  terminalRefreshesPathOf,
  type RefreshTerminalsRequest,
} from "../../domain/worldBoss/terminalControl.ts";
import { execution } from "./execution.ts";
import { AWS_LABEL } from "../runtime/executionMode.ts";
import {
  troubleOfFailure,
  troubleOfRequestError,
  troubleOfUnresolved,
  type RunTrouble,
} from "./runTrouble.ts";

// 実行部が覚えている、実行した手順と観測記録。端末の表示も確定状態の読出しも、ここから読む
export type MatchRecord = Pick<RunRecord, "executedSteps" | "observations">;

// 流し直しの結果。notes は、元の実行と同じ並びになるとは限らない箇所の注意。
// haltReason は、手順が途中で止まった理由。最後まで流れていれば null
export type RerunReport = {
  runId: RunId;
  sourceRunId: RunId;
  notes: string[];
  haltReason: string | null;
};

// record は最後に読み出せた記録。最後の読出しに失敗していれば null（未観察）で、前に読んだ記録は残さない。
// experiment は、実験メニューから始めた実行で案内する実験
export type ActiveRun = {
  run: WorldBossRun;
  record: MatchRecord | null;
  experiment: MenuExperiment | null;
};

// records は、この画面から始めた実行の記録（開始した順）。最後の読出しに失敗していれば null（未観察）
export type WorldBossRunState = {
  lesson: (
    configuration: WorldBossConfiguration,
    action: LessonAction,
  ) => Promise<RunRecord | null>;
  busy: boolean;
  active: ActiveRun | null;
  trouble: RunTrouble | null;
  records: RunRecord[] | null;
  rerunReport: RerunReport | null;
  start: (
    initialHp: number,
    configuration: WorldBossConfiguration,
    experiment: MenuExperiment | null,
  ) => Promise<void>;
  // 流し直せたら、その結果。流し直せなければ null（理由は trouble）
  rerun: (sourceRunId: RunId, request: RerunRequest) => Promise<RerunReport | null>;
  endActive: () => Promise<void>;
  press: (playerId: PlayerId) => Promise<void>;
  armHold: (playerId: PlayerId) => Promise<void>;
  release: (attackIds: AttackId[]) => Promise<void>;
  holdNotifications: (playerId: PlayerId) => Promise<void>;
  releaseNotifications: (playerId: PlayerId) => Promise<void>;
  refreshTerminal: (playerId: PlayerId) => Promise<void>;
  readConfirmedState: () => Promise<void>;
  reloadRecord: () => Promise<void>;
};

type Outcome<Value> = ({ ok: true; value: Value } | { ok: false; trouble: RunTrouble }) & {
  lines?: string[];
};

const DONE: Outcome<null> = { ok: true, value: null };

const runnerResponds = async (): Promise<boolean> => {
  try {
    await execution.read("/api/health", runnerHealthSchema);
    return true;
  } catch {
    return false;
  }
};

const withRecovery = async <Value>(
  operation: string,
  request: () => Promise<Outcome<Value>>,
): Promise<Outcome<Value>> => {
  try {
    return await request();
  } catch (error) {
    return { ok: false, trouble: troubleOfRequestError(operation, error, await runnerResponds()) };
  }
};

const requested = <Value>(
  operation: string,
  request: (send: RunnerRequest) => Promise<Outcome<Value>>,
) =>
  withRecovery(operation, () =>
    execution.execute(
      operation,
      request,
      (result) => !result.ok,
      ({ lines }) => (lines ? { lines } : undefined),
    ),
  );
const isRunFailure = (response: { status: string }): response is RunFailure =>
  response.status === "emulatorUnreachable" || response.status === "failed";

const doneUnlessFailed = (response: { status: string }): Outcome<null> =>
  isRunFailure(response)
    ? { ok: false, trouble: troubleOfFailure(response, AWS_LABEL[execution.mode]) }
    : DONE;

const stepOutcome = (response: StepResult): Outcome<null> => ({
  ...doneUnlessFailed(response),
  lines: stepTrace(response),
});

const requestStart = (body: StartRunRequest): Promise<Outcome<WorldBossRun>> =>
  requested("実行の開始", async (requestRunner) => {
    const response = await requestRunner(WORLD_BOSS_RUNS_PATH, startRunResponseSchema, body);
    if (response.status === "started") {
      return { ok: true, value: response.run };
    }
    return response.status === "configurationUnresolved"
      ? { ok: false, trouble: troubleOfUnresolved(response.problems) }
      : { ok: false, trouble: troubleOfFailure(response, AWS_LABEL[execution.mode]) };
  });

const requestRecords = (): Promise<Outcome<RunRecord[]>> =>
  withRecovery("実行の記録の読出し", async () => {
    const { records } = await execution.read(WORLD_BOSS_RUNS_PATH, runRecordsResponseSchema);
    return { ok: true, value: records };
  });

const requestEnd = (runId: RunId): Promise<Outcome<null>> =>
  requested("実行の終了", async (requestRunner) =>
    doneUnlessFailed(await requestRunner(endRunPathOf(runId), endRunResponseSchema, {})),
  );

type Rerun = { run: WorldBossRun; report: RerunReport };

const requestRerun = (sourceRunId: RunId, body: RerunRequest): Promise<Outcome<Rerun>> =>
  requested("入力の流し直し", async (requestRunner) => {
    const response = await requestRunner(rerunsPathOf(sourceRunId), rerunResponseSchema, body);
    switch (response.status) {
      case "rerun": {
        const { run, notes, outcome } = response;
        const report = {
          runId: run.runId,
          sourceRunId,
          notes,
          haltReason: haltReasonOfRun(outcome),
        };
        return { ok: true, value: { run, report } };
      }
      case "notReproducible":
        return { ok: false, trouble: { category: "failed", message: response.reasons.join("、") } };
      case "configurationUnresolved":
        return { ok: false, trouble: troubleOfUnresolved(response.problems) };
      default:
        return { ok: false, trouble: troubleOfFailure(response, AWS_LABEL[execution.mode]) };
    }
  });

const requestHold = (run: WorldBossRun, attackId: AttackId): Promise<Outcome<null>> =>
  requested("保留の仕掛け", async (requestRunner) => {
    const body: HoldAttackRequest = { attackId, holdPoint: "beforeAcceptance" };
    await requestRunner(holdsPathOf(run.runId), holdAttackResponseSchema, body);
    return DONE;
  });

const requestPress = (run: WorldBossRun, body: SubmitAttackRequest): Promise<Outcome<null>> =>
  requested("攻撃の送信", async (requestRunner) => {
    const response = await requestRunner(pressesPathOf(run.runId), pressAttackResponseSchema, body);
    return stepOutcome(response);
  });

const requestRelease = (run: WorldBossRun, attackIds: AttackId[]): Promise<Outcome<null>> =>
  requested("保留の解放", async (requestRunner) => {
    const body: ReleaseAttacksRequest = { attackIds };
    const response = await requestRunner(
      releasesPathOf(run.runId),
      releaseAttacksResponseSchema,
      body,
    );
    const deliveries = response.status === "released" ? response.deliveries : [];
    const failure = deliveries.map((delivery) => delivery.response).find(isRunFailure);
    const lines = stepTrace(response);
    return failure === undefined
      ? { ...DONE, lines }
      : { ok: false, trouble: troubleOfFailure(failure, AWS_LABEL[execution.mode]), lines };
  });

const requestNotificationHold = (run: WorldBossRun, playerId: PlayerId): Promise<Outcome<null>> =>
  requested("通知の保留", async (requestRunner) => {
    const body: NotificationTargetRequest = { playerId };
    return stepOutcome(
      await requestRunner(
        notificationHoldsPathOf(run.runId),
        holdNotificationsResponseSchema,
        body,
      ),
    );
  });

const requestNotificationRelease = (
  run: WorldBossRun,
  playerId: PlayerId,
): Promise<Outcome<null>> =>
  requested("通知の解放", async (requestRunner) => {
    const body: NotificationTargetRequest = { playerId };
    return stepOutcome(
      await requestRunner(
        notificationReleasesPathOf(run.runId),
        releaseNotificationsResponseSchema,
        body,
      ),
    );
  });

const requestRefresh = (run: WorldBossRun, playerId: PlayerId): Promise<Outcome<null>> =>
  requested("端末の表示の更新", async (requestRunner) => {
    const body: RefreshTerminalsRequest = { playerIds: [playerId] };
    return stepOutcome(
      await requestRunner(terminalRefreshesPathOf(run.runId), refreshTerminalsResponseSchema, body),
    );
  });

const requestConfirmedRead = (run: WorldBossRun): Promise<Outcome<null>> =>
  requested("確定状態の読出し", async (requestRunner) =>
    stepOutcome(
      await requestRunner(
        confirmedStateReadsPathOf(run.runId),
        readConfirmedStateResponseSchema,
        {},
      ),
    ),
  );

const firstSteps = (action: LessonAction): ExperimentStep[] => {
  const press: ExperimentStep = {
    action: "press",
    attackId: AOI_FIRST_ATTACK_ID,
    playerId: "aoi",
    damage: ATTACK_DAMAGE,
  };
  switch (action) {
    case "direct":
      return [press, { action: "observe" }];
    case "queue":
    case "resume": {
      // E3 の初期HPだけを変え、集計再開の直前で参加者の操作を待つ。
      const { steps } = E3_WORKER_STOP_EXPERIMENT.procedure;
      const split = steps.findIndex((step) => step.action === "resumeWorker");
      return action === "queue" ? steps.slice(0, split) : steps.slice(split);
    }
    case "race":
      return [
        { action: "hold", attackId: AOI_FIRST_ATTACK_ID, holdPoint: "beforeAcceptance" },
        { action: "hold", attackId: REN_FIRST_ATTACK_ID, holdPoint: "beforeAcceptance" },
        press,
        { ...press, attackId: REN_FIRST_ATTACK_ID, playerId: "ren" },
        { action: "releaseTogether", attackIds: [AOI_FIRST_ATTACK_ID, REN_FIRST_ATTACK_ID] },
        { action: "awaitObservation", attackId: AOI_FIRST_ATTACK_ID, point: "confirmed" },
        { action: "awaitObservation", attackId: REN_FIRST_ATTACK_ID, point: "confirmed" },
        { action: "observe" },
      ];
  }
};

export type LessonAction = "direct" | "queue" | "resume" | "race";

const runSteps = (run: WorldBossRun, steps: ExperimentStep[], continuation = false) =>
  requested<null>("攻撃の実験", async (requestRunner) => {
    const response = await requestRunner(procedurePathOf(run.runId), procedureRunResponseSchema, {
      initialHp: run.initialHp,
      steps,
      continuation,
    });
    const reason = haltReasonOfRun(response);
    const lines =
      response.status === "refused"
        ? stepTrace(response)
        : response.reports.flatMap(({ result }) => stepTrace(result));
    return reason === null
      ? { ...DONE, lines }
      : { ok: false, trouble: { category: "failed", message: reason }, lines };
  });

type Operation = (active: ActiveRun, record: MatchRecord) => Promise<Outcome<null>>;

export const useWorldBossRun = (): WorldBossRunState => {
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<ActiveRun | null>(null);
  const [trouble, setTrouble] = useState<RunTrouble | null>(null);
  const [ownRunIds, setOwnRunIds] = useState<RunId[]>([]);
  const [records, setRecords] = useState<RunRecord[] | null>([]);
  const [rerunReport, setRerunReport] = useState<RerunReport | null>(null);

  // 操作のたびに記録を読み直す。読めなければ、前に読んだ記録を今の状態として残さない
  const settle = useCallback(
    async (settled: ActiveRun | null, operated: Outcome<null>, runIds: RunId[]) => {
      const read = await requestRecords();
      const own = read.ok ? read.value.filter(({ run }) => runIds.includes(run.runId)) : null;
      const current = own?.find(({ run }) => run.runId === settled?.run.runId);
      setTrouble(operated.ok ? (read.ok ? null : read.trouble) : operated.trouble);
      setRecords(own);
      setOwnRunIds(runIds);
      setActive(
        settled === null
          ? null
          : { ...settled, run: current?.run ?? settled.run, record: current ?? null },
      );
      setBusy(false);
      return operated.ok ? (current ?? null) : null;
    },
    [],
  );

  // 新しい実行を始める前に、進行中の実行を終了して、キュー、集計ワーカー、保存先の項目を片付ける
  const endRunning = useCallback(
    async (exceptRunId: RunId | null): Promise<Outcome<null>> =>
      active === null || active.run.endedAt !== null || active.run.runId === exceptRunId
        ? DONE
        : requestEnd(active.run.runId),
    [active],
  );

  const lesson: WorldBossRunState["lesson"] = async (configuration, action) => {
    setBusy(true);
    if (action === "resume" && active !== null) {
      return settle(active, await runSteps(active.run, firstSteps(action), true), ownRunIds);
    }
    const ended = await endRunning(null);
    if (!ended.ok) return settle(active, ended, ownRunIds);
    const started = await requestStart({ initialHp: 1, configuration, declaration: {} });
    if (!started.ok) return settle(null, started, ownRunIds);
    const run = started.value;
    return settle(
      { run, record: null, experiment: null },
      await runSteps(run, firstSteps(action)),
      [...ownRunIds, run.runId],
    );
  };

  const start = useCallback<WorldBossRunState["start"]>(
    async (initialHp, configuration, experiment) => {
      setBusy(true);
      setRerunReport(null);
      // 前の実行を終了できなくても、新しい実行は始める。終了できなかったことは、問題として残す
      const ended = await endRunning(null);
      const started = await requestStart({ initialHp, configuration, declaration: {} });
      if (!started.ok) {
        await settle(active, started, ownRunIds);
        return;
      }
      const next = { run: started.value, record: null, experiment };
      const automatic = experiment?.id === E2_LAST_HIT_EXPERIMENT.id;
      // 自動実験も、開始から判定までを同じ実行IDで表示する。
      if (automatic) setActive(next);
      const outcome = automatic ? await runSteps(started.value, experiment.procedure.steps) : DONE;
      const runIds = [...ownRunIds, started.value.runId];
      const operated = outcome.ok ? ended : outcome;
      await settle(next, operated, runIds);
    },
    [active, endRunning, ownRunIds, settle],
  );

  const rerun = useCallback<WorldBossRunState["rerun"]>(
    async (sourceRunId, request) => {
      setBusy(true);
      setRerunReport(null);
      const ended = await endRunning(sourceRunId);
      const flowed = await requestRerun(sourceRunId, request);
      if (!flowed.ok) {
        await settle(active, flowed, ownRunIds);
        return null;
      }
      const { run, report } = flowed.value;
      setRerunReport(report);
      await settle({ run, record: null, experiment: null }, ended, [...ownRunIds, run.runId]);
      return report;
    },
    [active, endRunning, ownRunIds, settle],
  );

  const endActive = useCallback(async () => {
    if (active !== null) {
      setBusy(true);
      await settle(active, await requestEnd(active.run.runId), ownRunIds);
    }
  }, [active, ownRunIds, settle]);

  const operate = useCallback(
    async (operation: Operation) => {
      if (active === null || active.record === null) {
        return;
      }
      setBusy(true);
      await settle(active, await operation(active, active.record), ownRunIds);
    },
    [active, ownRunIds, settle],
  );

  const reloadRecord = useCallback(async () => {
    setBusy(true);
    await settle(active, DONE, ownRunIds);
  }, [active, ownRunIds, settle]);

  return {
    busy,
    lesson,
    active,
    trouble,
    records,
    rerunReport,
    start,
    rerun,
    endActive,
    press: (playerId) =>
      operate(({ run }, { executedSteps }) =>
        requestPress(run, {
          attackId: nextAttackIdOf(executedSteps, playerId),
          playerId,
          damage: ATTACK_DAMAGE,
        }),
      ),
    armHold: (playerId) =>
      operate(({ run }, { executedSteps }) =>
        requestHold(run, nextAttackIdOf(executedSteps, playerId)),
      ),
    release: (attackIds) => operate(({ run }) => requestRelease(run, attackIds)),
    holdNotifications: (playerId) => operate(({ run }) => requestNotificationHold(run, playerId)),
    releaseNotifications: (playerId) =>
      operate(({ run }) => requestNotificationRelease(run, playerId)),
    refreshTerminal: (playerId) => operate(({ run }) => requestRefresh(run, playerId)),
    readConfirmedState: () => operate(({ run }) => requestConfirmedRead(run)),
    reloadRecord,
  };
};
