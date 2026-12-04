import type { AttackId } from "./attack.ts";
import {
  experimentProcedureSchema,
  procedureProblemsOf,
  procedureProgressOf,
  type ExperimentProcedure,
  type ExperimentStep,
} from "./experimentProcedure.ts";
import type { ObservationEvent } from "./observationEvent.ts";
import { OBSERVATION_POINT_LABEL, type ObservationPoint } from "./observationPoint.ts";
import type { RunRecord } from "./runRecords.ts";
import { executionOfRun } from "./stepApplicability.ts";
import { stepSummaryOf } from "./stepSummary.ts";

// notes は、元の実行と同じ並びになるとは限らない箇所の注意。流し直しは行える
export type RerunPlan =
  | { status: "reproducible"; procedure: ExperimentProcedure; notes: string[] }
  | { status: "notReproducible"; reasons: string[] };

type Action = ExperimentStep["action"];
type AttackMoment = { attackId: AttackId; sequence: number };

// workerControlApplies は、元の実行で集計ワーカーの停止と再開が効いていたか
type SourceFacts = {
  starts: number[];
  confirmations: AttackMoment[];
  acceptances: AttackMoment[];
  failedAttackIds: AttackId[];
  workerControlApplies: boolean;
};

// walked は、ここまでに読んだ元の手順。ensured は、組み立てた手順が確定を待つことにした攻撃
type Walk = {
  rebuilt: ExperimentStep[];
  walked: ExperimentStep[];
  ensured: AttackId[];
  notes: string[];
};

const STEPS_WITHOUT_WAIT: ReadonlySet<Action> = new Set(["hold", "awaitObservation"]);

// 確定の前か後かで、その手順が見せる結果が変わる手順
const STEPS_SHOWING_CONFIRMATION: ReadonlySet<Action> = new Set([
  "observe",
  "refreshTerminals",
  "release",
  "releaseTogether",
  "stopWorker",
]);

const FAILURE_POINTS: ReadonlySet<ObservationPoint> = new Set([
  "accepted",
  "enqueued",
  "confirmed",
]);

const NOTHING_EXECUTED_REASON =
  "この実行では、まだ何も操作していないので、流し直す入力がありません";
const MISALIGNED_RECORD_REASON =
  "実行した手順の数と、手順を始めた位置の記録の数が合わないので、確定を待つ箇所を決められません";
const UNRESOLVED_SOURCE_REASON =
  "元の実行の構成の記録から実行の形を解決できないので、確定を待つ箇所を決められません";
const ENQUEUE_WAIT_DROPPED_NOTE =
  "「キューへの登録」を待つ手順は、キューを通る構成でしか記録されないので省きました。別の構成でも止まらずに流せます";
const INEFFECTIVE_HALT_NOTE =
  "元の実行では集計ワーカーの停止が適用不能でした。停止から再開までのあいだは、元の実行で確定していた攻撃でも確定を待たずに進めます。集計ワーカーを通す構成では、その攻撃は再開まで確定しません";
const RESEND_NOTE =
  "決定打の再送は、再実行で決定打になった攻撃を送り直します。元の実行と同じ攻撃とは限りません";

const bySequence = (earlier: ObservationEvent, later: ObservationEvent): number =>
  earlier.sequence - later.sequence;

// 攻撃ごとに、その観測点で最初に観測した位置
const firstObservedAt = (events: ObservationEvent[], point: ObservationPoint): AttackMoment[] => {
  const moments = events
    .toSorted(bySequence)
    .flatMap(({ point: observedPoint, outcome, attackId, sequence }) =>
      observedPoint === point && outcome.status === "observed" && attackId !== null
        ? [{ attackId, sequence }]
        : [],
    );
  return moments.filter(
    (moment, index) => moments.findIndex((other) => other.attackId === moment.attackId) === index,
  );
};

const failureNotesOf = (events: ObservationEvent[]): string[] =>
  events
    .toSorted(bySequence)
    .flatMap(({ point, outcome, attackId }) =>
      outcome.status === "failed" && attackId !== null && FAILURE_POINTS.has(point)
        ? [
            `元の実行では、攻撃 ${attackId} の${OBSERVATION_POINT_LABEL[point]}が失敗していました（${outcome.reason}）。再実行でも同じ入力を流すので、今回は結果が変わりえます`,
          ]
        : [],
    );

const failedAttackIdsOf = (events: ObservationEvent[]): AttackId[] =>
  events.flatMap(({ point, outcome, attackId }) =>
    outcome.status === "failed" && attackId !== null && FAILURE_POINTS.has(point) ? [attackId] : [],
  );

const recordProblemsOf = ({ run, executedSteps, stepStartSequences }: RunRecord): string[] => [
  ...(executedSteps.length === 0 ? [NOTHING_EXECUTED_REASON] : []),
  ...(executedSteps.length === stepStartSequences.length ? [] : [MISALIGNED_RECORD_REASON]),
  ...(executionOfRun(run.configuration) === undefined ? [UNRESOLVED_SOURCE_REASON] : []),
  ...procedureProblemsOf(executedSteps),
];

// 集計ワーカーを止める手順は、止め終わるまでに確定した攻撃を、止める前に待つ。
// 止めたあとでは、再開するまで確定しないため
const settledSequenceOf = (facts: SourceFacts, step: ExperimentStep, index: number): number => {
  const start = facts.starts[index] ?? Number.POSITIVE_INFINITY;
  const nextStart = facts.starts[index + 1] ?? Number.POSITIVE_INFINITY;
  return step.action === "stopWorker" && facts.workerControlApplies ? nextStart : start;
};

const confirmedBy = (facts: SourceFacts, sequence: number): AttackId[] =>
  facts.confirmations
    .filter((moment) => moment.sequence <= sequence)
    .map(({ attackId }) => attackId);

const timingNotesOf = (
  facts: SourceFacts,
  walk: Walk,
  step: ExperimentStep,
  settledSequence: number,
): string[] => {
  const haltedByControl =
    facts.workerControlApplies && procedureProgressOf(walk.walked).workerStopped;
  if (!STEPS_SHOWING_CONFIRMATION.has(step.action) || haltedByControl) {
    return [];
  }
  const confirmed = confirmedBy(facts, settledSequence);
  return facts.acceptances
    .filter(
      ({ attackId, sequence }) => sequence <= settledSequence && !confirmed.includes(attackId),
    )
    .filter(({ attackId }) => !facts.failedAttackIds.includes(attackId))
    .map(
      ({ attackId }) =>
        `元の実行では、「${stepSummaryOf(step)}」を攻撃 ${attackId} の確定より前に行っていますが、確定を遅らせる制御（入力の保留、集計ワーカーの停止）は効いていませんでした。この前後は処理の速さで決まったので、再実行で同じになるとは限りません`,
    );
};

const waitStepOf = (attackId: AttackId): ExperimentStep => ({
  action: "awaitObservation",
  attackId,
  point: "confirmed",
});

const withDerivedWaits = (
  facts: SourceFacts,
  walk: Walk,
  step: ExperimentStep,
  index: number,
): Walk => {
  const settledSequence = settledSequenceOf(facts, step, index);
  const pending = confirmedBy(facts, settledSequence).filter(
    (attackId) => !walk.ensured.includes(attackId),
  );
  const notes = [...walk.notes, ...timingNotesOf(facts, walk, step, settledSequence)];
  const haltIneffective =
    !facts.workerControlApplies && procedureProgressOf(walk.walked).workerStopped;
  if (pending.length > 0 && haltIneffective) {
    return { ...walk, notes: [...notes, INEFFECTIVE_HALT_NOTE] };
  }
  return {
    ...walk,
    rebuilt: [...walk.rebuilt, ...pending.map(waitStepOf)],
    ensured: [...walk.ensured, ...pending],
    notes,
  };
};

const withSourceStep = (walk: Walk, step: ExperimentStep): Walk => {
  const walked = [...walk.walked, step];
  if (step.action === "awaitObservation" && step.point === "enqueued") {
    return { ...walk, walked, notes: [...walk.notes, ENQUEUE_WAIT_DROPPED_NOTE] };
  }
  const ensuresConfirmation = step.action === "awaitObservation" && step.point === "confirmed";
  return {
    ...walk,
    walked,
    rebuilt: [...walk.rebuilt, step],
    ensured: ensuresConfirmation ? [...walk.ensured, step.attackId] : walk.ensured,
    notes: step.action === "resendDecisive" ? [...walk.notes, RESEND_NOTE] : walk.notes,
  };
};

const walkStep =
  (facts: SourceFacts) =>
  (walk: Walk, step: ExperimentStep, index: number): Walk =>
    withSourceStep(
      STEPS_WITHOUT_WAIT.has(step.action) ? walk : withDerivedWaits(facts, walk, step, index),
      step,
    );

const factsOf = ({ run, stepStartSequences, observations }: RunRecord): SourceFacts => ({
  starts: stepStartSequences,
  confirmations: firstObservedAt(observations, "confirmed"),
  acceptances: firstObservedAt(observations, "accepted"),
  failedAttackIds: failedAttackIdsOf(observations),
  workerControlApplies: executionOfRun(run.configuration)?.mode === "async",
});

const NOT_WALKED: Walk = { rebuilt: [], walked: [], ensured: [], notes: [] };

// 実行の記録から、別の実行に流し直す手順（入力と制御条件）を組み立てる。
// 手で操作した実行には待ちの手順が無いので、元の実行で各手順より前に確定していた攻撃の確定を、その手順の前で待つ
export const rerunPlanOf = (source: RunRecord): RerunPlan => {
  const reasons = recordProblemsOf(source);
  if (reasons.length > 0) {
    return { status: "notReproducible", reasons };
  }
  const walk = source.executedSteps.reduce(walkStep(factsOf(source)), NOT_WALKED);
  const parsed = experimentProcedureSchema.safeParse({
    initialHp: source.run.initialHp,
    steps: walk.rebuilt,
  });
  if (!parsed.success) {
    return {
      status: "notReproducible",
      reasons: parsed.error.issues.map(({ message }) => message),
    };
  }
  const notes = [...new Set([...failureNotesOf(source.observations), ...walk.notes])];
  return { status: "reproducible", procedure: parsed.data, notes };
};
