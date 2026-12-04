import type { AttackId } from "./attack.ts";
import { attackProgressesOf } from "./attackProgress.ts";
import { procedureProgressOf, type ExperimentStep } from "./experimentProcedure.ts";
import type { ObservationEvent } from "./observationEvent.ts";
import { PLAYER_LABEL, type PlayerId } from "./player.ts";

const FIRST_ATTACK_ORDINAL = 1;

// 画面と実験メニューが使う攻撃ID。同じプレイヤーの何回目の攻撃かで決まる
export const attackIdOf = (playerId: PlayerId, ordinal: number): AttackId =>
  `attack-${playerId}-${ordinal}`;

export const attackLabelOf = (playerId: PlayerId, ordinal: number): string =>
  `${PLAYER_LABEL[playerId]}の攻撃${ordinal}`;

// そのプレイヤーが次に押す攻撃の ID。押下済みの攻撃ID は選ばないので、押すと新しい攻撃になる
export const nextAttackIdOf = (executedSteps: ExperimentStep[], playerId: PlayerId): AttackId => {
  const { pressedBy } = procedureProgressOf(executedSteps);
  const ordinals = Array.from(
    { length: pressedBy.size + FIRST_ATTACK_ORDINAL },
    (_unused, index) => FIRST_ATTACK_ORDINAL + index,
  );
  const free = ordinals.find((ordinal) => !pressedBy.has(attackIdOf(playerId, ordinal)));
  return attackIdOf(playerId, free ?? pressedBy.size + FIRST_ATTACK_ORDINAL);
};

// 次に押す攻撃に、保留が仕掛けてあるか
export const isHoldArmedForNextAttack = (
  executedSteps: ExperimentStep[],
  playerId: PlayerId,
): boolean =>
  procedureProgressOf(executedSteps).heldAttackIds.has(nextAttackIdOf(executedSteps, playerId));

// 攻撃の呼び名。同じプレイヤーの攻撃を、最初に観測した順に数える
export const attackLabelsOf = (events: ObservationEvent[]): ReadonlyMap<AttackId, string> => {
  const progresses = attackProgressesOf(events);
  return new Map(
    progresses.map(({ attackId, playerId }, index) => {
      const earlier = progresses.slice(0, index).filter((other) => other.playerId === playerId);
      return [attackId, attackLabelOf(playerId, earlier.length + FIRST_ATTACK_ORDINAL)];
    }),
  );
};
