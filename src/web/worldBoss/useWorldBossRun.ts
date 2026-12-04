import { useCallback, useState } from "react";
import { runnerHealthSchema } from "../../domain/runnerHealth.ts";
import {
  attacksPathOf,
  submitAttackResponseSchema,
  type SubmitAttackRequest,
  type SubmitAttackResponse,
} from "../../domain/worldBoss/attackSubmission.ts";
import type { ConfirmedSnapshot } from "../../domain/worldBoss/bossState.ts";
import { ATTACK_DAMAGE } from "../../domain/worldBoss/challenge.ts";
import type { WorldBossConfiguration } from "../../domain/worldBoss/configuration.ts";
import type { PlayerId } from "../../domain/worldBoss/player.ts";
import {
  WORLD_BOSS_RUNS_PATH,
  confirmedStatePathOf,
  confirmedStateResponseSchema,
  startRunResponseSchema,
  type RunFailure,
  type StartRunRequest,
  type WorldBossRun,
} from "../../domain/worldBoss/run.ts";
import { requestRunner } from "../runnerClient.ts";
import {
  troubleOfFailure,
  troubleOfRequestError,
  troubleOfUnresolved,
  type RunTrouble,
} from "./runTrouble.ts";

// 受付の応答。確定の result は保存先で確定した結果で、画面で組み立てたものではない
export type AttackResponse = Exclude<SubmitAttackResponse, RunFailure>;

// confirmed は保存先を読み出した時点の確定状態。最後の読出しに失敗していれば null（未観察）
export type ActiveRun = {
  run: WorldBossRun;
  confirmed: ConfirmedSnapshot | null;
  lastAttackResponse: AttackResponse | null;
};

export type WorldBossRunState = {
  busy: boolean;
  active: ActiveRun | null;
  trouble: RunTrouble | null;
  start: (initialHp: number, configuration: WorldBossConfiguration) => Promise<void>;
  attack: (playerId: PlayerId) => Promise<void>;
};

type Outcome<Value> = { ok: true; value: Value } | { ok: false; trouble: RunTrouble };

const runnerResponds = async (): Promise<boolean> => {
  try {
    await requestRunner("/api/health", runnerHealthSchema);
    return true;
  } catch {
    return false;
  }
};

const requested = async <Value>(
  operation: string,
  request: () => Promise<Outcome<Value>>,
): Promise<Outcome<Value>> => {
  try {
    return await request();
  } catch (error) {
    return { ok: false, trouble: troubleOfRequestError(operation, error, await runnerResponds()) };
  }
};

const requestStart = (body: StartRunRequest): Promise<Outcome<ActiveRun>> =>
  requested("実行の開始", async () => {
    const response = await requestRunner(WORLD_BOSS_RUNS_PATH, startRunResponseSchema, body);
    if (response.status === "started") {
      const { run, confirmed } = response;
      return { ok: true, value: { run, confirmed, lastAttackResponse: null } };
    }
    return response.status === "configurationUnresolved"
      ? { ok: false, trouble: troubleOfUnresolved(response.problems) }
      : { ok: false, trouble: troubleOfFailure(response) };
  });

const requestAttack = (run: WorldBossRun, playerId: PlayerId): Promise<Outcome<AttackResponse>> =>
  requested("攻撃の送信", async () => {
    const body: SubmitAttackRequest = {
      attackId: crypto.randomUUID(),
      playerId,
      damage: ATTACK_DAMAGE,
    };
    const response = await requestRunner(
      attacksPathOf(run.runId),
      submitAttackResponseSchema,
      body,
    );
    return response.status === "confirmed" || response.status === "accepted"
      ? { ok: true, value: response }
      : { ok: false, trouble: troubleOfFailure(response) };
  });

const requestConfirmed = (run: WorldBossRun): Promise<Outcome<ConfirmedSnapshot>> =>
  requested("確定状態の読出し", async () => {
    const response = await requestRunner(
      confirmedStatePathOf(run.runId),
      confirmedStateResponseSchema,
    );
    return response.status === "read"
      ? { ok: true, value: response.confirmed }
      : { ok: false, trouble: troubleOfFailure(response) };
  });

export const useWorldBossRun = (): WorldBossRunState => {
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<ActiveRun | null>(null);
  const [trouble, setTrouble] = useState<RunTrouble | null>(null);

  const start = useCallback(async (initialHp: number, configuration: WorldBossConfiguration) => {
    setBusy(true);
    const started = await requestStart({ initialHp, configuration });
    setTrouble(started.ok ? null : started.trouble);
    if (started.ok) {
      setActive(started.value);
    }
    setBusy(false);
  }, []);

  const attack = useCallback(
    async (playerId: PlayerId) => {
      if (active === null) {
        return;
      }
      setBusy(true);
      const attacked = await requestAttack(active.run, playerId);
      // 攻撃が失敗しても確定状態は読み直す。読めなければ、前に読んだ状態を今の状態として残さない
      const read = await requestConfirmed(active.run);
      setTrouble(attacked.ok ? (read.ok ? null : read.trouble) : attacked.trouble);
      setActive({
        run: active.run,
        confirmed: read.ok ? read.value : null,
        lastAttackResponse: attacked.ok ? attacked.value : null,
      });
      setBusy(false);
    },
    [active],
  );

  return { busy, active, trouble, start, attack };
};
