import { evaluated, summarize, type Progress } from "../../domain/progress.ts";
import {
  assessWorldBoss,
  type WorldBossAssessmentKind,
} from "../../domain/worldBoss/assessment.ts";
import type { WorldBossConfigurationSnapshot } from "../../domain/worldBoss/configurationSnapshot.ts";
import type { ActiveRun } from "./useWorldBossRun.ts";
import type { Assessment } from "../../domain/assessment.ts";
import type { AssessmentRecord } from "../../domain/worldBoss/assessment.ts";
import { latestConfirmedObservationOf } from "../../domain/worldBoss/confirmedObservation.ts";
import { attackProgressesOf } from "../../domain/worldBoss/attackProgress.ts";
import {
  experimentGuideOf,
  notificationReleaseActionOf,
} from "../../domain/worldBoss/experimentGuide.ts";
import type { MenuExperiment } from "../../domain/worldBoss/experimentMenu.ts";
import { gameGoalsOf } from "../../domain/worldBoss/gameGoals.ts";
import { pendingNotificationsOf } from "../../domain/worldBoss/notificationLog.ts";
import { PLAYER_LABEL, type PlayerId } from "../../domain/worldBoss/player.ts";
import type { WorldBossRun } from "../../domain/worldBoss/run.ts";
import { executionOfRun } from "../../domain/worldBoss/stepApplicability.ts";

const shortTitle: Record<WorldBossAssessmentKind, string> = {
  free: "勝者とHPの一致",
  queued: "集計再開後に確定",
  race: "同時攻撃の勝者",
  E1: "全員のHPが2",
  E2: "レンが先に討伐",
  E3: "再開後にHPが2",
  E4: "通知後に全員HP 0",
};

type Props = {
  run: WorldBossRun;
  record: AssessmentRecord | null;
  experiment: MenuExperiment | null;
  result: Assessment;
};

function advice({ run, record, experiment, result }: Props, stale: PlayerId[], complete: boolean) {
  const success = result.status === "achieved";
  if (success && complete) return "この実験は成功です。配線の変更や追加の操作は不要です。";
  if (run.endedAt !== null) return "この実行は終了しました。続けるには新しく実験を始めてください。";
  if (!record) return "「観測記録を読み直す」を押してください。";
  const execution = executionOfRun(run.configuration);
  const events = record.observations;
  const read = latestConfirmedObservationOf(events);
  const latest = read.status === "observed" && read.laterObservationCount === 0;
  const retry = experiment
    ? `実験メニューで「${experiment.title}」を選び、「実験を始める」を押して最初からやり直してください。`
    : "「自由に試す」を選び、もう一度実験を始めてください。";
  if (experiment && !success) {
    const expected = experiment.procedure.steps.filter((s) => s.action === "press");
    const presses = events
      .filter((e) => e.point === "pressed" && e.outcome.status === "observed")
      .toSorted((a, b) => a.sequence - b.sequence);
    if (presses.some((e, i) => expected[i]?.attackId !== e.attackId))
      return "攻撃の順番か回数が手順と異なります。" + retry;
    if (experiment.id === "E2")
      return !latest && presses.length === 2
        ? "「DB を読み出す」を押して勝者を確認してください。"
        : retry;
    const guide = experimentGuideOf(experiment.procedure.steps, record, execution);
    const next = guide.nextStepIndex === null ? null : guide.steps[guide.nextStepIndex];
    if (presses.length && guide.nextStepIndex === 0) return "攻撃前の手順が抜けています。" + retry;
    if (next) return "次の操作 " + next.instruction;
  }
  if (!experiment) {
    const heldAttack = attackProgressesOf(events).find((attack) => attack.heldNow);
    if (heldAttack)
      return PLAYER_LABEL[heldAttack.playerId] + "の保留中の攻撃で「解放」を押してください。";
    const worker = events
      .filter(
        (e) =>
          e.outcome.status === "observed" &&
          (e.point === "workerStopped" || e.point === "workerResumed"),
      )
      .toSorted((a, b) => a.sequence - b.sequence)
      .at(-1);
    if (worker?.point === "workerStopped")
      return "「集計の停止・再開」で「集計ワーカーを再開」を押してください。";
  }
  if (!latest)
    return events.some((e) => e.point === "pressed")
      ? "「DB を読み出す」を押して、最新のHPと勝者を確認してください。"
      : "どちらかの端末で「攻撃する」を押してください。";
  if (stale.length && read.confirmed.boss.stateVersion > 0) {
    if (execution?.display.method === "reread")
      return (
        stale.map((id) => PLAYER_LABEL[id]).join("と") + "の端末で「表示を更新」を押してください。"
      );
    const held = stale.find((id) => pendingNotificationsOf(events, id).length);
    if (held) return `「${notificationReleaseActionOf(held)}」を押してください。`;
    return "「DB を読み出す」を押し、通知後のHPと比べてください。";
  }
  if (success)
    return read.confirmed.boss.confirmedHp > 0
      ? "この実験は成功です。勝者も確認するには「最後の一撃」を選んで実験を始めてください。"
      : "実験は成功です。未確認の項目は観測履歴で確認してください。";
  if (!experiment && read.confirmed.boss.confirmedHp > 0)
    return "端末で「攻撃する」を押し、「DB を読み出す」で残りHPを確認してください。";
  return retry;
}

export function battleProgress(
  active: ActiveRun,
  current: WorldBossConfigurationSnapshot,
  pending: boolean,
): Progress {
  const { run, record, experiment } = active;
  if (pending)
    return { state: "pending", attemptId: run.runId, message: "攻撃の結果を確認しています…" };
  const kind = (["E1", "E2", "E3", "E4"] as const).find((id) => id === experiment?.id) ?? "free";
  const result = assessWorldBoss(run, record, kind);
  const { goals, stalePlayers } = gameGoalsOf(run, record);
  const requirements = goals.map(({ title, detail, status }, i) => ({
    id: "boss-goal-" + i,
    title,
    status,
    reason: detail,
  }));
  const text = advice(
    { run, record, experiment, result },
    stalePlayers,
    summarize(requirements).complete,
  );
  return evaluated(
    {
      attemptId: run.runId,
      evaluatedFor: JSON.stringify(run.configuration),
      requirements,
      experiment: {
        ...result,
        title: (experiment?.title ?? "自由に試す") + "・" + shortTitle[kind],
        reason: result.title + "。\n\n" + result.reason,
      },
    },
    { text },
    JSON.stringify(current),
  );
}

export function lessonProgress(
  run: WorldBossRun,
  record: AssessmentRecord | null,
  kind: "queued" | "race",
): Progress {
  const result = assessWorldBoss(run, record, kind);
  const requirements = [
    { ...result, title: shortTitle[kind], reason: result.title + "。\n\n" + result.reason },
  ];
  return evaluated(
    { attemptId: run.runId, evaluatedFor: run.runId, requirements },
    result.status === "achieved"
      ? null
      : {
          text:
            kind === "race"
              ? "2人の攻撃を同時に送ってください。"
              : "集計を再開し、HPと勝者を確認してください。",
        },
  );
}
