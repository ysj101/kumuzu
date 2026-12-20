import type { AssessmentStatus } from "../assessment.ts";
import { winnerMatches, type AssessmentRecord } from "./assessment.ts";
import { confirmedSnapshotSchema } from "./bossState.ts";
import { latestConfirmedObservationOf } from "./confirmedObservation.ts";
import { observationLogSchema } from "./observationEvent.ts";
import { playerIdSchema, PLAYER_LABEL } from "./player.ts";
import type { WorldBossRun } from "./run.ts";
import { terminalReadingOf } from "./terminalDisplayLog.ts";

export type Goal = { title: string; status: AssessmentStatus; detail: string };

const pending = (title: string, detail: string): Goal => ({ title, status: "unobserved", detail });
const checked = (title: string, ok: boolean, detail: string): Goal => ({
  title,
  status: ok ? "achieved" : "unmet",
  detail,
});

export function gameGoalsOf(run: WorldBossRun, record: AssessmentRecord | null) {
  const events = record?.observations ?? [];
  const valid =
    record &&
    observationLogSchema.safeParse(events).success &&
    events.every((e) => e.runId === run.runId);
  const read = latestConfirmedObservationOf(events);
  const snapshot =
    valid &&
    read.status === "observed" &&
    read.laterObservationCount === 0 &&
    confirmedSnapshotSchema.safeParse(read.confirmed).success
      ? read.confirmed
      : null;
  const presses = events.filter((e) => e.point === "pressed" && e.outcome.status === "observed");
  // 端末の再読込やHP通知を、個々の攻撃への応答に数えない。応答時間は記録されない。
  const replies = presses.filter((press) =>
    events.some(
      (e) =>
        e.point === "terminalReflected" &&
        e.attackId === press.attackId &&
        e.terminalPlayerId === press.terminalPlayerId &&
        e.sequence > press.sequence &&
        e.outcome.status === "observed" &&
        e.outcome.response.attacks.some(
          (a) => a.attackId === press.attackId && a.status !== "sending" && a.status !== "failed",
        ),
    ),
  );
  const response =
    valid && presses.length && replies.length === presses.length
      ? checked("攻撃への応答", true, `全${presses.length}件で端末が応答を受信`)
      : pending(
          "攻撃への応答",
          valid && presses.length
            ? `${presses.length}件中${replies.length}件で応答を確認`
            : "攻撃の記録待ち",
        );
  const hpTitle = "命中ごとにHPを1減らし、両端末で共有";
  const winnerTitle = "勝者を1人だけ記録";
  if (!snapshot)
    return {
      goals: [
        response,
        pending(hpTitle, "最新のDBを未確認"),
        pending(winnerTitle, "最新のDBを未確認"),
      ],
      stalePlayers: [],
    };
  const { boss, attackResults } = snapshot;
  const hits = attackResults
    .filter((r) => r.outcome === "hitConfirmed")
    .toSorted((a, b) => a.stateVersion - b.stateVersion);
  const decremented =
    hits.length === boss.stateVersion &&
    boss.confirmedHp === run.initialHp - hits.length &&
    hits.every(
      (hit, i) =>
        hit.damage === 1 && hit.stateVersion === i + 1 && hit.confirmedHp === run.initialHp - i - 1,
    );
  const readings = playerIdSchema.options.map((id) => terminalReadingOf(run.initialHp, events, id));
  const stalePlayers = readings
    .filter(
      (t) =>
        t.failedRefresh ||
        t.reflectedAtSequence === null ||
        t.display.lastReceivedVersion !== boss.stateVersion ||
        t.display.displayedHp !== boss.confirmedHp,
    )
    .map((t) => t.display.playerId);
  const hpDetail = [
    `DB ${boss.confirmedHp}`,
    ...readings.map(({ display }) => `${PLAYER_LABEL[display.playerId]} ${display.displayedHp}`),
  ].join("・");
  const hp = !hits.length
    ? pending(hpTitle, "命中の記録待ち")
    : checked(
        hpTitle,
        decremented && stalePlayers.length === 0,
        decremented ? hpDetail : "命中数とHPの変化が一致しません",
      );
  const winner =
    boss.confirmedHp > 0
      ? pending(winnerTitle, "討伐前")
      : checked(
          winnerTitle,
          winnerMatches(snapshot),
          boss.lastHit
            ? `最後の一撃は${PLAYER_LABEL[boss.lastHit.winnerPlayerId]}`
            : "勝者の記録がありません",
        );
  return { goals: [response, hp, winner], stalePlayers };
}
