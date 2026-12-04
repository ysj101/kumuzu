import {
  EXPERIMENT_ACTION_LABEL,
  HOLD_POINT_LABEL,
  type ExperimentStep,
} from "./experimentProcedure.ts";
import { OBSERVATION_POINT_LABEL } from "./observationPoint.ts";
import { PLAYER_LABEL, playerIdSchema } from "./player.ts";

const targetOf = (step: ExperimentStep): string | null => {
  switch (step.action) {
    case "press":
      return `${PLAYER_LABEL[step.playerId]}、攻撃ID ${step.attackId}、ダメージ ${step.damage}`;
    case "hold":
      return `攻撃ID ${step.attackId}、${HOLD_POINT_LABEL[step.holdPoint]}`;
    case "release":
      return `攻撃ID ${step.attackId}`;
    case "releaseTogether":
      return `攻撃ID ${step.attackIds.join("、")}`;
    case "awaitObservation":
      return `攻撃ID ${step.attackId} の${OBSERVATION_POINT_LABEL[step.point]}`;
    case "refreshTerminals":
      return (step.playerIds ?? playerIdSchema.options)
        .map((playerId) => PLAYER_LABEL[playerId])
        .join("、");
    case "holdNotifications":
    case "releaseNotifications":
      return PLAYER_LABEL[step.playerId];
    default:
      return null;
  }
};

// 手順を、操作名と対象の一文にする
export const stepSummaryOf = (step: ExperimentStep): string => {
  const target = targetOf(step);
  const label = EXPERIMENT_ACTION_LABEL[step.action];
  return target === null ? label : `${label}（${target}）`;
};
