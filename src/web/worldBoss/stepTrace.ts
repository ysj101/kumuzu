import type { StepResult } from "../../domain/worldBoss/experimentControl.ts";
import { PLAYER_LABEL } from "../../domain/worldBoss/player.ts";

export function stepTrace(result: StepResult): string[] {
  switch (result.status) {
    case "accepted":
      return ["攻撃受付 → SQS に登録（未確定）"];
    case "held":
      return ["受付前に攻撃を保留"];
    case "released":
      return result.deliveries.flatMap(({ response }) => stepTrace(response));
    case "confirmed": {
      const hit = result.result;
      const outcome =
        hit.outcome === "rejectedAfterDefeat"
          ? "討伐後のため不成立"
          : hit.decisive
            ? "決定打"
            : "命中";
      return [
        `${PLAYER_LABEL[hit.playerId]} → ${result.newlyConfirmed ? "確定" : "保存済みの結果を返却"} · ${outcome} · HP ${hit.confirmedHp}（版 ${hit.stateVersion}）`,
      ];
    }
    case "confirmedStateRead":
      return [
        `確定状態を読み取り · HP ${result.confirmed.boss.confirmedHp}（版 ${result.confirmed.boss.stateVersion}）`,
      ];
    case "terminalsRefreshed":
      return result.displays.map(
        (d) =>
          `${PLAYER_LABEL[d.playerId]}の端末を更新 · 表示 HP ${d.displayedHp}（版 ${d.lastReceivedVersion}）`,
      );
    case "notificationHoldArmed":
      return [`${PLAYER_LABEL[result.playerId]}への通知を保留`];
    case "notificationsReleased":
      return [
        `${PLAYER_LABEL[result.playerId]}に通知を${result.deliveredUpdates.length}件配信 · 表示 HP ${result.display.displayedHp}`,
      ];
    case "workerStopped":
      return ["集計ワーカーを停止"];
    case "workerResumed":
      return ["集計ワーカーを再開"];
    case "refused":
      return ["手順に合わないため実行せず"];
    default:
      return [];
  }
}
