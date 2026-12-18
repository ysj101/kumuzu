import { z } from "zod";
import { attackIdSchema, damageSchema } from "./attack.ts";
import type { AttackId } from "./attack.ts";
import { initialHpSchema } from "./challenge.ts";
import { observationPointSchema } from "./observationPoint.ts";
import { PLAYER_LABEL, playerIdSchema } from "./player.ts";
import type { PlayerId } from "./player.ts";

const MIN_SIMULTANEOUS_RELEASE_COUNT = 2;

export const holdPointSchema = z.enum(["beforeAcceptance"]);
export type HoldPoint = z.infer<typeof holdPointSchema>;

export const HOLD_POINT_LABEL: Record<HoldPoint, string> = {
  beforeAcceptance: "受付に届く前",
};

// 同じ attackId をもう一度押す手順は、同じ攻撃の再送を表す
const pressStepSchema = z.object({
  action: z.literal("press"),
  attackId: attackIdSchema,
  playerId: playerIdSchema,
  damage: damageSchema,
});

// 保留は押下より前に仕掛ける。押下のあとで仕掛けると、受付に届く順が手の速さで決まってしまう
const holdStepSchema = z.object({
  action: z.literal("hold"),
  attackId: attackIdSchema,
  holdPoint: holdPointSchema,
});

const releaseStepSchema = z.object({ action: z.literal("release"), attackId: attackIdSchema });

const releaseTogetherStepSchema = z.object({
  action: z.literal("releaseTogether"),
  attackIds: z.array(attackIdSchema).min(MIN_SIMULTANEOUS_RELEASE_COUNT),
});

// 固定の待ち時間の代わりに、指定の観測点が記録されるまで次の手順へ進まない
const awaitObservationStepSchema = z.object({
  action: z.literal("awaitObservation"),
  attackId: attackIdSchema,
  point: observationPointSchema,
});

// 決定打は実行するまで決まらないので、攻撃ID を書かずに「決定打になった攻撃」の再送を表す
const resendDecisiveStepSchema = z.object({ action: z.literal("resendDecisive") });

// playerIds を省くと、すべての端末が確定状態を読み直す
const refreshTerminalsStepSchema = z.object({
  action: z.literal("refreshTerminals"),
  playerIds: z.array(playerIdSchema).min(1).optional(),
});

const observeStepSchema = z.object({ action: z.literal("observe") });

// 集計ワーカーを通らない構成では何も止めず、適用不能として結果に残る
const stopWorkerStepSchema = z.object({ action: z.literal("stopWorker") });

const resumeWorkerStepSchema = z.object({ action: z.literal("resumeWorker") });

// 保留を仕掛けた端末への通知は、解放するまで配送されずに溜まる。
// 通知で表示を作らない構成では何も止めず、適用不能として結果に残る
const holdNotificationsStepSchema = z.object({
  action: z.literal("holdNotifications"),
  playerId: playerIdSchema,
});

const releaseNotificationsStepSchema = z.object({
  action: z.literal("releaseNotifications"),
  playerId: playerIdSchema,
});

export const experimentStepSchema = z.discriminatedUnion("action", [
  pressStepSchema,
  holdStepSchema,
  releaseStepSchema,
  releaseTogetherStepSchema,
  awaitObservationStepSchema,
  resendDecisiveStepSchema,
  refreshTerminalsStepSchema,
  observeStepSchema,
  stopWorkerStepSchema,
  resumeWorkerStepSchema,
  holdNotificationsStepSchema,
  releaseNotificationsStepSchema,
]);
export type ExperimentStep = z.infer<typeof experimentStepSchema>;

export const EXPERIMENT_ACTION_LABEL: Record<ExperimentStep["action"], string> = {
  press: "押下",
  hold: "保留",
  release: "解放",
  releaseTogether: "同時解放",
  awaitObservation: "観測を待つ",
  resendDecisive: "決定打の再送",
  refreshTerminals: "端末表示の更新",
  observe: "確定状態の観察",
  stopWorker: "集計ワーカーの停止",
  resumeWorker: "集計ワーカーの再開",
  holdNotifications: "通知の保留",
  releaseNotifications: "通知の解放",
};

// heldAttackIds は、保留を仕掛けてあり、まだ解放していない攻撃。
// notificationHeldPlayerIds は、通知の保留を仕掛けてあり、まだ解放していない端末
export type ProcedureProgress = {
  pressedBy: ReadonlyMap<AttackId, PlayerId>;
  heldAttackIds: ReadonlySet<AttackId>;
  workerStopped: boolean;
  notificationHeldPlayerIds: ReadonlySet<PlayerId>;
  problems: readonly string[];
};
type Progress = ProcedureProgress;

const withProblems = (progress: Progress, problems: string[]): Progress => ({
  ...progress,
  problems: [...progress.problems, ...problems],
});

const afterPress = (progress: Progress, attackId: AttackId, playerId: PlayerId): Progress => {
  const firstPresser = progress.pressedBy.get(attackId);
  if (firstPresser !== undefined && firstPresser !== playerId) {
    return withProblems(progress, [`再送は同じプレイヤーの攻撃に限ります: ${attackId}`]);
  }
  return { ...progress, pressedBy: new Map([...progress.pressedBy, [attackId, playerId]]) };
};

const afterHold = (progress: Progress, attackId: AttackId): Progress => {
  if (progress.pressedBy.has(attackId)) {
    return withProblems(progress, [`押下より後には保留を仕掛けられません: ${attackId}`]);
  }
  if (progress.heldAttackIds.has(attackId)) {
    return withProblems(progress, [`すでに保留を仕掛けています: ${attackId}`]);
  }
  return { ...progress, heldAttackIds: new Set([...progress.heldAttackIds, attackId]) };
};

const afterRelease = (progress: Progress, attackIds: AttackId[]): Progress => {
  const releasable = (attackId: AttackId): boolean =>
    progress.heldAttackIds.has(attackId) && progress.pressedBy.has(attackId);
  const problems = [
    ...attackIds
      .filter((attackId) => !releasable(attackId))
      .map((attackId) => `保留中で押下済みの攻撃だけを解放できます: ${attackId}`),
    ...(new Set(attackIds).size === attackIds.length
      ? []
      : ["同時解放に同じ攻撃を重ねて指定できません"]),
  ];
  const stillHeld = [...progress.heldAttackIds].filter((held) => !attackIds.includes(held));
  return withProblems({ ...progress, heldAttackIds: new Set(stillHeld) }, problems);
};

const afterAwait = (progress: Progress, attackId: AttackId): Progress =>
  progress.pressedBy.has(attackId)
    ? progress
    : withProblems(progress, [`押下していない攻撃の観測は待てません: ${attackId}`]);

const afterResendDecisive = (progress: Progress): Progress =>
  progress.pressedBy.size > 0
    ? progress
    : withProblems(progress, ["押下より前には決定打を再送できません"]);

const afterStopWorker = (progress: Progress): Progress =>
  progress.workerStopped
    ? withProblems(progress, ["集計ワーカーはすでに停止しています"])
    : { ...progress, workerStopped: true };

const afterResumeWorker = (progress: Progress): Progress =>
  progress.workerStopped
    ? { ...progress, workerStopped: false }
    : withProblems(progress, ["停止していない集計ワーカーは再開できません"]);

const afterHoldNotifications = (progress: Progress, playerId: PlayerId): Progress =>
  progress.notificationHeldPlayerIds.has(playerId)
    ? withProblems(progress, [`${PLAYER_LABEL[playerId]}への通知は、すでに保留しています`])
    : {
        ...progress,
        notificationHeldPlayerIds: new Set([...progress.notificationHeldPlayerIds, playerId]),
      };

const afterReleaseNotifications = (progress: Progress, playerId: PlayerId): Progress => {
  if (!progress.notificationHeldPlayerIds.has(playerId)) {
    return withProblems(progress, [
      `${PLAYER_LABEL[playerId]}への通知は保留していないので、解放できません`,
    ]);
  }
  const stillHeld = [...progress.notificationHeldPlayerIds].filter((held) => held !== playerId);
  return { ...progress, notificationHeldPlayerIds: new Set(stillHeld) };
};

const afterStep = (progress: Progress, step: ExperimentStep): Progress => {
  switch (step.action) {
    case "press":
      return afterPress(progress, step.attackId, step.playerId);
    case "hold":
      return afterHold(progress, step.attackId);
    case "release":
      return afterRelease(progress, [step.attackId]);
    case "releaseTogether":
      return afterRelease(progress, step.attackIds);
    case "awaitObservation":
      return afterAwait(progress, step.attackId);
    case "resendDecisive":
      return afterResendDecisive(progress);
    case "stopWorker":
      return afterStopWorker(progress);
    case "resumeWorker":
      return afterResumeWorker(progress);
    case "holdNotifications":
      return afterHoldNotifications(progress, step.playerId);
    case "releaseNotifications":
      return afterReleaseNotifications(progress, step.playerId);
    case "refreshTerminals":
    case "observe":
      return progress;
  }
};

const NOT_STARTED: Progress = {
  pressedBy: new Map(),
  heldAttackIds: new Set(),
  workerStopped: false,
  notificationHeldPlayerIds: new Set(),
  problems: [],
};

export const procedureProgressOf = (steps: ExperimentStep[]): ProcedureProgress =>
  steps.reduce(afterStep, NOT_STARTED);

export const procedureProblemsOf = (steps: ExperimentStep[]): string[] => [
  ...procedureProgressOf(steps).problems,
];

// 入力と制御条件だけを持つ。実行ID と構成は含めないので、別の構成でそのまま流し直せる
const batchSchema = z.object({
  initialHp: initialHpSchema,
  steps: z.array(experimentStepSchema).min(1),
});
export const experimentProcedureSchema = batchSchema.superRefine((procedure, context) => {
  procedureProblemsOf(procedure.steps).forEach((message) => {
    context.addIssue({ code: "custom", message });
  });
});
// 続きの操作は単独では検証できない。runProcedure が実行済みの手順と合わせて検証する。
export const procedureRequestSchema = z.union([
  experimentProcedureSchema,
  batchSchema.extend({ continuation: z.literal(true) }),
]);
export type ExperimentProcedure = z.infer<typeof experimentProcedureSchema>;
