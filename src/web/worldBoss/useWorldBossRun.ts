import { useCallback, useState } from "react";
import { runnerHealthSchema } from "../../domain/runnerHealth.ts";
import type { AttackId } from "../../domain/worldBoss/attack.ts";
import { nextAttackIdOf } from "../../domain/worldBoss/attackNaming.ts";
import type { SubmitAttackRequest } from "../../domain/worldBoss/attackSubmission.ts";
import { ATTACK_DAMAGE } from "../../domain/worldBoss/challenge.ts";
import type { WorldBossConfiguration } from "../../domain/worldBoss/configuration.ts";
import {
  experimentPathOf,
  experimentRecordResponseSchema,
  holdAttackResponseSchema,
  holdsPathOf,
  pressAttackResponseSchema,
  pressesPathOf,
  releaseAttacksResponseSchema,
  releasesPathOf,
  type ExperimentRecordResponse,
  type HoldAttackRequest,
  type ReleaseAttacksRequest,
} from "../../domain/worldBoss/experimentControl.ts";
import { setupStepsOf } from "../../domain/worldBoss/experimentGuide.ts";
import type { MenuExperiment } from "../../domain/worldBoss/experimentMenu.ts";
import {
  holdNotificationsResponseSchema,
  notificationHoldsPathOf,
  notificationReleasesPathOf,
  releaseNotificationsResponseSchema,
  type NotificationTargetRequest,
} from "../../domain/worldBoss/notificationControl.ts";
import type { PlayerId } from "../../domain/worldBoss/player.ts";
import {
  WORLD_BOSS_RUNS_PATH,
  startRunResponseSchema,
  type RunFailure,
  type StartRunRequest,
  type WorldBossRun,
} from "../../domain/worldBoss/run.ts";
import {
  confirmedStateReadsPathOf,
  readConfirmedStateResponseSchema,
  refreshTerminalsResponseSchema,
  terminalRefreshesPathOf,
  type RefreshTerminalsRequest,
} from "../../domain/worldBoss/terminalControl.ts";
import { requestRunner } from "../runnerClient.ts";
import {
  troubleOfFailure,
  troubleOfRequestError,
  troubleOfUnresolved,
  type RunTrouble,
} from "./runTrouble.ts";

// 実行部が覚えている、実行した手順と観測記録。端末の表示も確定状態の読出しも、ここから読む
export type MatchRecord = Pick<ExperimentRecordResponse, "executedSteps" | "observations">;

// record は最後に読み出せた記録。最後の読出しに失敗していれば null（未観察）で、前に読んだ記録は残さない。
// experiment は、実験メニューから始めた実行で案内する実験
export type ActiveRun = {
  run: WorldBossRun;
  record: MatchRecord | null;
  experiment: MenuExperiment | null;
};

export type WorldBossRunState = {
  busy: boolean;
  active: ActiveRun | null;
  trouble: RunTrouble | null;
  start: (
    initialHp: number,
    configuration: WorldBossConfiguration,
    experiment: MenuExperiment | null,
  ) => Promise<void>;
  press: (playerId: PlayerId) => Promise<void>;
  armHold: (playerId: PlayerId) => Promise<void>;
  release: (attackIds: AttackId[]) => Promise<void>;
  holdNotifications: (playerId: PlayerId) => Promise<void>;
  releaseNotifications: (playerId: PlayerId) => Promise<void>;
  refreshTerminal: (playerId: PlayerId) => Promise<void>;
  readConfirmedState: () => Promise<void>;
  reloadRecord: () => Promise<void>;
};

type Outcome<Value> = { ok: true; value: Value } | { ok: false; trouble: RunTrouble };

const DONE: Outcome<null> = { ok: true, value: null };

const runnerResponds = async (): Promise<boolean> => {
  try {
    await requestRunner("/api/health", runnerHealthSchema);
    return true;
  } catch {
    return false;
  }
};

const requested = async <Value>(
  operation: string,
  request: () => Promise<Outcome<Value>>,
): Promise<Outcome<Value>> => {
  try {
    return await request();
  } catch (error) {
    return { ok: false, trouble: troubleOfRequestError(operation, error, await runnerResponds()) };
  }
};

const isRunFailure = (response: { status: string }): response is RunFailure =>
  response.status === "emulatorUnreachable" || response.status === "failed";

const doneUnlessFailed = (response: { status: string }): Outcome<null> =>
  isRunFailure(response) ? { ok: false, trouble: troubleOfFailure(response) } : DONE;

const requestStart = (body: StartRunRequest): Promise<Outcome<WorldBossRun>> =>
  requested("実行の開始", async () => {
    const response = await requestRunner(WORLD_BOSS_RUNS_PATH, startRunResponseSchema, body);
    if (response.status === "started") {
      return { ok: true, value: response.run };
    }
    return response.status === "configurationUnresolved"
      ? { ok: false, trouble: troubleOfUnresolved(response.problems) }
      : { ok: false, trouble: troubleOfFailure(response) };
  });

const requestRecord = (run: WorldBossRun): Promise<Outcome<MatchRecord>> =>
  requested("観測記録の読出し", async () => {
    const { executedSteps, observations } = await requestRunner(
      experimentPathOf(run.runId),
      experimentRecordResponseSchema,
    );
    return { ok: true, value: { executedSteps, observations } };
  });

const requestHold = (run: WorldBossRun, attackId: AttackId): Promise<Outcome<null>> =>
  requested("保留の仕掛け", async () => {
    const body: HoldAttackRequest = { attackId, holdPoint: "beforeAcceptance" };
    await requestRunner(holdsPathOf(run.runId), holdAttackResponseSchema, body);
    return DONE;
  });

const requestHolds = async (run: WorldBossRun, attackIds: AttackId[]): Promise<Outcome<null>> => {
  const [attackId, ...laterAttackIds] = attackIds;
  if (attackId === undefined) {
    return DONE;
  }
  const armed = await requestHold(run, attackId);
  return armed.ok ? requestHolds(run, laterAttackIds) : armed;
};

const requestPress = (run: WorldBossRun, body: SubmitAttackRequest): Promise<Outcome<null>> =>
  requested("攻撃の送信", async () =>
    doneUnlessFailed(
      await requestRunner(pressesPathOf(run.runId), pressAttackResponseSchema, body),
    ),
  );

const requestRelease = (run: WorldBossRun, attackIds: AttackId[]): Promise<Outcome<null>> =>
  requested("保留の解放", async () => {
    const body: ReleaseAttacksRequest = { attackIds };
    const response = await requestRunner(
      releasesPathOf(run.runId),
      releaseAttacksResponseSchema,
      body,
    );
    const deliveries = response.status === "released" ? response.deliveries : [];
    const failure = deliveries.map((delivery) => delivery.response).find(isRunFailure);
    return failure === undefined ? DONE : { ok: false, trouble: troubleOfFailure(failure) };
  });

const requestNotificationHold = (run: WorldBossRun, playerId: PlayerId): Promise<Outcome<null>> =>
  requested("通知の保留", async () => {
    const body: NotificationTargetRequest = { playerId };
    await requestRunner(notificationHoldsPathOf(run.runId), holdNotificationsResponseSchema, body);
    return DONE;
  });

const requestNotificationRelease = (
  run: WorldBossRun,
  playerId: PlayerId,
): Promise<Outcome<null>> =>
  requested("通知の解放", async () => {
    const body: NotificationTargetRequest = { playerId };
    await requestRunner(
      notificationReleasesPathOf(run.runId),
      releaseNotificationsResponseSchema,
      body,
    );
    return DONE;
  });

const requestRefresh = (run: WorldBossRun, playerId: PlayerId): Promise<Outcome<null>> =>
  requested("端末の表示の更新", async () => {
    const body: RefreshTerminalsRequest = { playerIds: [playerId] };
    return doneUnlessFailed(
      await requestRunner(terminalRefreshesPathOf(run.runId), refreshTerminalsResponseSchema, body),
    );
  });

const requestConfirmedRead = (run: WorldBossRun): Promise<Outcome<null>> =>
  requested("確定状態の読出し", async () =>
    doneUnlessFailed(
      await requestRunner(
        confirmedStateReadsPathOf(run.runId),
        readConfirmedStateResponseSchema,
        {},
      ),
    ),
  );

type Operation = (active: ActiveRun, record: MatchRecord) => Promise<Outcome<null>>;

export const useWorldBossRun = (): WorldBossRunState => {
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<ActiveRun | null>(null);
  const [trouble, setTrouble] = useState<RunTrouble | null>(null);

  // 操作のたびに記録を読み直す。読めなければ、前に読んだ記録を今の状態として残さない
  const settle = useCallback(async (settled: ActiveRun, operated: Outcome<null>) => {
    const read = await requestRecord(settled.run);
    setTrouble(operated.ok ? (read.ok ? null : read.trouble) : operated.trouble);
    setActive({ ...settled, record: read.ok ? read.value : null });
    setBusy(false);
  }, []);

  const start = useCallback<WorldBossRunState["start"]>(
    async (initialHp, configuration, experiment) => {
      setBusy(true);
      const started = await requestStart({ initialHp, configuration });
      if (!started.ok) {
        setTrouble(started.trouble);
        setBusy(false);
        return;
      }
      const setupSteps = experiment === null ? [] : setupStepsOf(experiment.procedure.steps);
      const armed = await requestHolds(
        started.value,
        setupSteps.map((step) => step.attackId),
      );
      await settle({ run: started.value, record: null, experiment }, armed);
    },
    [settle],
  );

  const operate = useCallback(
    async (operation: Operation) => {
      if (active === null || active.record === null) {
        return;
      }
      setBusy(true);
      await settle(active, await operation(active, active.record));
    },
    [active, settle],
  );

  const reloadRecord = useCallback(async () => {
    if (active !== null) {
      setBusy(true);
      await settle(active, DONE);
    }
  }, [active, settle]);

  return {
    busy,
    active,
    trouble,
    start,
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
