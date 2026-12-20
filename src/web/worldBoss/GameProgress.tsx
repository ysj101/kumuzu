import { ASSESSMENT_LABEL, type Assessment } from "../../domain/assessment.ts";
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
    if (next) return "次の操作　" + next.instruction;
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
      return "Lambda（集計）で「集計ワーカーを再開」を押してください。";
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

export const GameProgress = (props: Props) => {
  const { goals, stalePlayers } = gameGoalsOf(props.run, props.record);
  const achieved = goals.filter((goal) => goal.status === "achieved").length;
  return (
    <section className="game-progress" aria-live="polite" aria-label="今回のゲームの要件">
      <h3>
        ゲームの要件 {achieved} / {goals.length} 達成
      </h3>
      <ul>
        {goals.map((goal) => (
          <li key={goal.title} data-goal={goal.status}>
            <strong>{ASSESSMENT_LABEL[goal.status]}</strong>
            <span>
              {goal.title}
              <span>{goal.detail}</span>
            </span>
          </li>
        ))}
      </ul>
      <p>{advice(props, stalePlayers, achieved === goals.length)}</p>
    </section>
  );
};
