import type { AttackId } from "./attack.ts";
import type { ResolvedExecution } from "./configurationResolution.ts";
import { EXPERIMENT_ACTION_LABEL, type ExperimentStep } from "./experimentProcedure.ts";
import type { ObservationEvent } from "./observationEvent.ts";
import { PLAYER_LABEL, playerIdSchema, type PlayerId } from "./player.ts";
import { inapplicableReasonOf } from "./stepApplicability.ts";

// 人が自分の手で進める手順の 1 行。automatic は、実験を選んだときに画面が済ませる準備。
// inapplicableReason は、この実行の構成では適用できない手順の理由。行わずに次へ進む
export type GuideStep = {
  instruction: string;
  automatic: boolean;
  done: boolean;
  inapplicableReason: string | null;
};

// nextStepIndex は次に行う手順。すべて済んでいれば null
export type ExperimentGuide = { steps: GuideStep[]; nextStepIndex: number | null };

export type GuideRecord = { executedSteps: ExperimentStep[]; observations: ObservationEvent[] };

type HoldStep = Extract<ExperimentStep, { action: "hold" }>;

const isHold = (step: ExperimentStep): step is HoldStep => step.action === "hold";

// 手順の先頭に並ぶ保留。実験を選んだときに、実行の開始に続けて仕掛ける
export const setupStepsOf = (steps: ExperimentStep[]): HoldStep[] => {
  const firstOther = steps.findIndex((step) => !isHold(step));
  return steps.slice(0, firstOther < 0 ? steps.length : firstOther).filter(isHold);
};

// 人は観測を待つ代わりに確定状態を読み出す。すぐ後ろに観察の手順があれば、その読出しで足りる
const isCoveredByNextObserve = (steps: ExperimentStep[], index: number): boolean => {
  const next = steps.slice(index + 1).find((step) => step.action !== "awaitObservation");
  return steps[index]?.action === "awaitObservation" && next?.action === "observe";
};

const playerLabelOf = (steps: ExperimentStep[], attackId: AttackId): string => {
  const press = steps.find((step) => step.action === "press" && step.attackId === attackId);
  return press?.action === "press" ? PLAYER_LABEL[press.playerId] : `攻撃 ${attackId} のプレイヤー`;
};

const refreshedPlayersOf = (step: Extract<ExperimentStep, { action: "refreshTerminals" }>) =>
  step.playerIds ?? [...playerIdSchema.options];

export const notificationHoldActionOf = (playerId: PlayerId): string =>
  `${PLAYER_LABEL[playerId]}への通知を保留`;

export const notificationReleaseActionOf = (playerId: PlayerId): string =>
  `${PLAYER_LABEL[playerId]}への通知を解放`;

const READ_DATABASE = "観察パネルの「DB を読み出す」を押し、";

const instructionOf = (steps: ExperimentStep[], step: ExperimentStep): string => {
  switch (step.action) {
    case "hold":
      return `実験装置で、${playerLabelOf(steps, step.attackId)}の次の攻撃に保留を仕掛ける`;
    case "press":
      return `${PLAYER_LABEL[step.playerId]}の端末で「攻撃する」を押す`;
    case "release":
      return `実験装置の「解放」で、${playerLabelOf(steps, step.attackId)}の攻撃を受付へ届ける`;
    case "releaseTogether":
      return "実験装置の「保留中の攻撃を同時に解放」を押す";
    case "awaitObservation":
      return step.point === "confirmed"
        ? `${READ_DATABASE}${playerLabelOf(steps, step.attackId)}の攻撃が確定したかを見る`
        : `履歴で、${playerLabelOf(steps, step.attackId)}の攻撃が記録されたことを確かめる`;
    case "resendDecisive":
      return `${EXPERIMENT_ACTION_LABEL.resendDecisive}を行う`;
    case "refreshTerminals":
      return `${refreshedPlayersOf(step)
        .map((playerId) => PLAYER_LABEL[playerId])
        .join("と")}の端末で「表示を更新」を押す`;
    case "observe":
      return `${READ_DATABASE}DB の確定状態、二人の端末の表示、押した順と確定した順を見比べる`;
    case "stopWorker":
      return "集計ワーカーの区画で「集計ワーカーを停止」を押す";
    case "resumeWorker":
      return "集計ワーカーの区画で「集計ワーカーを再開」を押す";
    case "holdNotifications":
      return `実験装置の「${notificationHoldActionOf(step.playerId)}」を押す`;
    case "releaseNotifications":
      return `実験装置の「${notificationReleaseActionOf(step.playerId)}」を押す`;
  }
};

type Matcher = (event: ObservationEvent) => boolean;

const observed = (event: ObservationEvent): boolean => event.outcome.status === "observed";

const attackEventAt =
  (point: ObservationEvent["point"], attackId: AttackId): Matcher =>
  (event) =>
    event.point === point && event.attackId === attackId && observed(event);

const stateReadShowing =
  (attackId: AttackId | null): Matcher =>
  (event) =>
    event.point === "confirmedStateRead" &&
    event.outcome.status === "observed" &&
    (attackId === null ||
      event.outcome.response.attackResults.some((result) => result.attackId === attackId));

const refreshOf =
  (playerId: PlayerId): Matcher =>
  (event) =>
    event.point === "terminalReflected" &&
    event.attackId === null &&
    event.terminalPlayerId === playerId &&
    observed(event);

const terminalEventAt =
  (point: ObservationEvent["point"], playerId: PlayerId): Matcher =>
  (event) =>
    event.point === point && event.terminalPlayerId === playerId && observed(event);

// awaitedAttackIds は、直前の「確定を待つ」手順をこの観察で兼ねる攻撃。読出しに、その結果が現れている必要がある
type GuideEntry = { step: ExperimentStep; awaitedAttackIds: AttackId[] };

const NO_AWAITED_ATTACKS: AttackId[] = [];

const entriesOf = (steps: ExperimentStep[]): GuideEntry[] =>
  steps.reduce<{ entries: GuideEntry[]; awaited: AttackId[] }>(
    ({ entries, awaited }, step, index) => {
      if (isCoveredByNextObserve(steps, index)) {
        const confirmedAwait = step.action === "awaitObservation" && step.point === "confirmed";
        return { entries, awaited: confirmedAwait ? [...awaited, step.attackId] : awaited };
      }
      const awaitedAttackIds = step.action === "observe" ? awaited : NO_AWAITED_ATTACKS;
      return { entries: [...entries, { step, awaitedAttackIds }], awaited: NO_AWAITED_ATTACKS };
    },
    { entries: [], awaited: NO_AWAITED_ATTACKS },
  ).entries;

// その手順が済んだと言える観測。すべてが、前の手順より後に記録されていれば済み
const matchersOf = (
  step: Exclude<ExperimentStep, HoldStep>,
  awaitedAttackIds: AttackId[],
): Matcher[] => {
  switch (step.action) {
    case "press":
      return [attackEventAt("pressed", step.attackId)];
    case "release":
      return [attackEventAt("released", step.attackId)];
    case "releaseTogether":
      return step.attackIds.map((attackId) => attackEventAt("released", attackId));
    case "awaitObservation":
      return [
        step.point === "confirmed"
          ? stateReadShowing(step.attackId)
          : attackEventAt(step.point, step.attackId),
      ];
    case "resendDecisive":
      return [(event) => event.point === "pressed" && observed(event)];
    case "refreshTerminals":
      return refreshedPlayersOf(step).map(refreshOf);
    case "observe":
      return awaitedAttackIds.length === 0
        ? [stateReadShowing(null)]
        : awaitedAttackIds.map(stateReadShowing);
    case "stopWorker":
      return [(event) => event.point === "workerStopped" && observed(event)];
    case "resumeWorker":
      return [(event) => event.point === "workerResumed" && observed(event)];
    case "holdNotifications":
      return [terminalEventAt("notificationHoldArmed", step.playerId)];
    case "releaseNotifications":
      return [terminalEventAt("notificationReleased", step.playerId)];
  }
};

const firstSequenceAfter = (
  events: ObservationEvent[],
  afterSequence: number,
  matches: Matcher,
): number | undefined =>
  events.find((event) => event.sequence > afterSequence && matches(event))?.sequence;

// 済んでいれば、済んだ時点の観測番号。済んでいなければ undefined
const doneSequenceOf = (
  { step, awaitedAttackIds }: GuideEntry,
  { executedSteps, observations }: GuideRecord,
  afterSequence: number,
): number | undefined => {
  if (step.action === "hold") {
    const armed = executedSteps.some((done) => isHold(done) && done.attackId === step.attackId);
    return armed ? afterSequence : undefined;
  }
  const sequences = matchersOf(step, awaitedAttackIds).map((matches) =>
    firstSequenceAfter(observations, afterSequence, matches),
  );
  return sequences.reduce<number | undefined>(
    (latest, sequence) =>
      latest === undefined || sequence === undefined ? undefined : Math.max(latest, sequence),
    afterSequence,
  );
};

const BEFORE_FIRST_SEQUENCE = 0;

type Walk = { steps: GuideStep[]; afterSequence: number | undefined };

const START_OF_WALK: Walk = { steps: [], afterSequence: BEFORE_FIRST_SEQUENCE };

const sortedRecordOf = ({ executedSteps, observations }: GuideRecord): GuideRecord => ({
  executedSteps,
  observations: observations.toSorted((earlier, later) => earlier.sequence - later.sequence),
});

// 適用できない手順は、前の手順が済んだら、行わずに済みとして次へ進む
const walkEntry = (
  { steps, afterSequence }: Walk,
  entry: GuideEntry,
  guideStep: Pick<GuideStep, "instruction" | "automatic" | "inapplicableReason">,
  record: GuideRecord,
): Walk => {
  if (guideStep.inapplicableReason !== null) {
    return {
      steps: [...steps, { ...guideStep, done: afterSequence !== undefined }],
      afterSequence,
    };
  }
  const doneAt =
    afterSequence === undefined ? undefined : doneSequenceOf(entry, record, afterSequence);
  return { steps: [...steps, { ...guideStep, done: doneAt !== undefined }], afterSequence: doneAt };
};

// 手順を、人が画面で進める案内にする。前の手順が済むまで、後ろの手順は済みにならない。
// execution は、その実行の形。渡すと、その形では適用できない手順を、理由を添えて飛ばす
export const experimentGuideOf = (
  procedureSteps: ExperimentStep[],
  record: GuideRecord,
  execution?: ResolvedExecution,
): ExperimentGuide => {
  const setupStepCount = setupStepsOf(procedureSteps).length;
  const sortedRecord = sortedRecordOf(record);
  const { steps } = entriesOf(procedureSteps).reduce((walk, entry, index) => {
    const guideStep = {
      instruction: instructionOf(procedureSteps, entry.step),
      automatic: index < setupStepCount,
      inapplicableReason:
        execution === undefined ? null : inapplicableReasonOf(entry.step, execution),
    };
    return walkEntry(walk, entry, guideStep, sortedRecord);
  }, START_OF_WALK);
  const nextStepIndex = steps.findIndex((step) => !step.done);
  return { steps, nextStepIndex: nextStepIndex < 0 ? null : nextStepIndex };
};
