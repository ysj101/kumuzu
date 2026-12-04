import type { AttackId } from "./attack.ts";
import { EXPERIMENT_ACTION_LABEL, type ExperimentStep } from "./experimentProcedure.ts";
import type { ObservationEvent } from "./observationEvent.ts";
import { PLAYER_LABEL, playerIdSchema, type PlayerId } from "./player.ts";

// 人が自分の手で進める手順の 1 行。automatic は、実験を選んだときに画面が済ませる準備
export type GuideStep = { instruction: string; automatic: boolean; done: boolean };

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

// その手順が済んだと言える観測。すべてが、前の手順より後に記録されていれば済み
const matchersOf = (step: Exclude<ExperimentStep, HoldStep>): Matcher[] => {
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
      return [stateReadShowing(null)];
    case "stopWorker":
      return [(event) => event.point === "workerStopped" && observed(event)];
    case "resumeWorker":
      return [(event) => event.point === "workerResumed" && observed(event)];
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
  step: ExperimentStep,
  { executedSteps, observations }: GuideRecord,
  afterSequence: number,
): number | undefined => {
  if (step.action === "hold") {
    const armed = executedSteps.some((done) => isHold(done) && done.attackId === step.attackId);
    return armed ? afterSequence : undefined;
  }
  const sequences = matchersOf(step).map((matches) =>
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

// 手順を、人が画面で進める案内にする。前の手順が済むまで、後ろの手順は済みにならない
export const experimentGuideOf = (
  procedureSteps: ExperimentStep[],
  record: GuideRecord,
): ExperimentGuide => {
  const setupStepCount = setupStepsOf(procedureSteps).length;
  const sortedRecord = sortedRecordOf(record);
  const walkStep = ({ steps, afterSequence }: Walk, step: ExperimentStep, index: number): Walk => {
    const doneAt =
      afterSequence === undefined ? undefined : doneSequenceOf(step, sortedRecord, afterSequence);
    const instruction = instructionOf(procedureSteps, step);
    const guideStep = {
      instruction,
      automatic: index < setupStepCount,
      done: doneAt !== undefined,
    };
    return { steps: [...steps, guideStep], afterSequence: doneAt };
  };
  const { steps } = procedureSteps
    .filter((_step, index) => !isCoveredByNextObserve(procedureSteps, index))
    .reduce(walkStep, START_OF_WALK);
  const nextStepIndex = steps.findIndex((step) => !step.done);
  return { steps, nextStepIndex: nextStepIndex < 0 ? null : nextStepIndex };
};
