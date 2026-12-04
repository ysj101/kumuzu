import assert from "node:assert/strict";
import type { AttackId, RunId } from "../src/domain/worldBoss/attack.ts";
import type { SubmitAttackRequest } from "../src/domain/worldBoss/attackSubmission.ts";
import type { ConfirmedSnapshot } from "../src/domain/worldBoss/bossState.ts";
import { ATTACK_DAMAGE } from "../src/domain/worldBoss/challenge.ts";
import type { WorldBossConfiguration } from "../src/domain/worldBoss/configuration.ts";
import type {
  ExperimentScenario,
  ReferenceConfiguration,
} from "../src/domain/worldBoss/experimentExpectation.ts";
import type { ExperimentStep } from "../src/domain/worldBoss/experimentProcedure.ts";
import type { ObservationLog } from "../src/domain/worldBoss/observationEvent.ts";
import { attackOrdersOf } from "../src/domain/worldBoss/observationOrder.ts";
import { REFERENCE_CONFIGURATIONS } from "../src/domain/worldBoss/referenceConfigurations.ts";
import { startRun, type WorldBossDependencies } from "../src/runner/worldBoss/runManager.ts";
import type { WorldBossStore } from "../src/runner/worldBoss/worldBossStore.ts";
import { matchingOutcomeOf } from "./world_boss_attack_harness.ts";
import { AOI_ATTACK_ID, REN_ATTACK_ID } from "./world_boss_fixtures.ts";
import { worldBossDependencies } from "./world_boss_run_harness.ts";

export const AOI_ATTACK: SubmitAttackRequest = {
  attackId: AOI_ATTACK_ID,
  playerId: "aoi",
  damage: ATTACK_DAMAGE,
};
export const REN_ATTACK: SubmitAttackRequest = {
  attackId: REN_ATTACK_ID,
  playerId: "ren",
  damage: ATTACK_DAMAGE,
};

export const HOLD_AOI: ExperimentStep = {
  action: "hold",
  attackId: AOI_ATTACK_ID,
  holdPoint: "beforeAcceptance",
};
export const HOLD_REN: ExperimentStep = { ...HOLD_AOI, attackId: REN_ATTACK_ID };
export const PRESS_AOI: ExperimentStep = { action: "press", ...AOI_ATTACK };
export const PRESS_REN: ExperimentStep = { action: "press", ...REN_ATTACK };

export type StartedExperiment = { dependencies: WorldBossDependencies; runId: RunId };

// drawn は、参照構成の名前か、図の構成そのもの
export const startedExperiment = async (
  initialHp: number,
  overrides: Partial<WorldBossDependencies> = {},
  drawn: ReferenceConfiguration | WorldBossConfiguration = "referenceSync",
): Promise<StartedExperiment> => {
  const dependencies = worldBossDependencies(overrides);
  const configuration = typeof drawn === "string" ? REFERENCE_CONFIGURATIONS[drawn] : drawn;
  const started = await startRun(dependencies, { initialHp, configuration });
  assert.equal(started.status, "started");
  return { dependencies, runId: started.run.runId };
};

export const storedSnapshot = async (
  { store }: WorldBossDependencies,
  runId: RunId,
): Promise<ConfirmedSnapshot> => {
  const snapshot = await store.readConfirmed(runId);
  assert.ok(snapshot, `実行 ${runId} の確定状態が保存先にありません`);
  return snapshot;
};

// SQS が返す MessageId は送信のたびに変わるので、登録できたかどうかだけを比べる
const comparableOutcomeOf = (event: ObservationLog[number]): unknown =>
  event.point === "enqueued" ? event.outcome.status : event.outcome;

// 観測番号と実行ID を除いた、観測の中身の並び
export const observedFactsOf = (log: ObservationLog): unknown[] =>
  log.map((event) => [
    event.point,
    event.source,
    event.attackId,
    event.terminalPlayerId,
    comparableOutcomeOf(event),
  ]);

// 端末表示はここでは作らないので、期待のうち確定状態と攻撃の順序だけを照らす
export const assertMatchesExpectation = (
  scenario: ExperimentScenario,
  confirmed: ConfirmedSnapshot,
  log: ObservationLog,
  configuration: ReferenceConfiguration = "referenceSync",
): void => {
  const outcome = matchingOutcomeOf(scenario, confirmed, configuration);
  const orders = attackOrdersOf(log);
  assert.deepEqual({ ...orders, ...outcome.attackOrders }, orders);
};

export type Gate = { opened: Promise<void>; open: () => void };

export const createGate = (): Gate => {
  const opener = { open: (): void => undefined };
  const opened = new Promise<void>((resolve) => {
    opener.open = resolve;
  });
  return { opened, open: () => opener.open() };
};

// 指定した攻撃の確定だけを、門が開くまで保存先の手前で止める
export const storeGatingCommitOf = (
  store: WorldBossStore,
  attackId: AttackId,
  gate: Gate,
): WorldBossStore => ({
  ...store,
  commitVerdict: async (runId, verdict) => {
    if (verdict.result.attackId === attackId) {
      await gate.opened;
    }
    return store.commitVerdict(runId, verdict);
  },
});
