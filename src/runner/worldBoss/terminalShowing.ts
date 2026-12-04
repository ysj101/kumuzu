import type { AttackId, RunId } from "../../domain/worldBoss/attack.ts";
import type { UnnumberedObservation } from "../../domain/worldBoss/observationEvent.ts";
import type { PlayerId } from "../../domain/worldBoss/player.ts";
import type { TerminalDisplay } from "../../domain/worldBoss/terminalDisplay.ts";
import { terminalReadingOf } from "../../domain/worldBoss/terminalDisplayLog.ts";
import {
  advanceTerminalDisplay,
  type TerminalReception,
} from "../../domain/worldBoss/terminalDisplayProgress.ts";
import type { WorldBossDependencies } from "./runManager.ts";

export type ReflectionOutcome = Extract<
  UnnumberedObservation,
  { point: "terminalReflected" }
>["outcome"];

export const reflectionObservation = (
  playerId: PlayerId,
  attackId: AttackId | null,
  outcome: ReflectionOutcome,
): UnnumberedObservation => ({
  point: "terminalReflected",
  source: "terminal",
  attackId,
  terminalPlayerId: playerId,
  outcome,
});

// 確定状態の読み直しと通知は、特定の攻撃への応答ではない
const attackIdOfReception = (reception: TerminalReception): AttackId | null =>
  "attackId" in reception ? reception.attackId : null;

// 端末が受け取ったものでその端末の表示を進め、見せた内容を観測記録に残す。知らない実行なら undefined
export const reflectOnTerminal = (
  { registry, observations }: Pick<WorldBossDependencies, "registry" | "observations">,
  runId: RunId,
  playerId: PlayerId,
  reception: TerminalReception,
): TerminalDisplay | undefined => {
  const run = registry.find(runId);
  if (run === undefined) {
    return undefined;
  }
  const shown = terminalReadingOf(run.initialHp, observations.read(runId), playerId).display;
  const display = advanceTerminalDisplay(shown, reception);
  const outcome: ReflectionOutcome = { status: "observed", response: display };
  observations.record(
    runId,
    reflectionObservation(playerId, attackIdOfReception(reception), outcome),
  );
  return display;
};
