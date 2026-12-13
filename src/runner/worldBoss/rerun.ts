import type { RunId } from "../../domain/worldBoss/attack.ts";
import { resolveConfiguration } from "../../domain/worldBoss/configurationResolution.ts";
import { snapshotConfiguration } from "../../domain/worldBoss/configurationSnapshot.ts";
import type { ProcedureRunResponse } from "../../domain/worldBoss/experimentControl.ts";
import type { ExperimentProcedure } from "../../domain/worldBoss/experimentProcedure.ts";
import { rerunPlanOf } from "../../domain/worldBoss/rerunPlan.ts";
import type { WorldBossRun } from "../../domain/worldBoss/run.ts";
import type { RerunRequest, RerunResponse } from "../../domain/worldBoss/runRecords.ts";
import { readExperimentRecord } from "./experimentRig.ts";
import { runProcedure } from "./procedureRunner.ts";
import {
  endRun,
  startRun,
  unreachable,
  type UnknownRun,
  type WorldBossDependencies,
} from "./runManager.ts";

const flowInto = async (
  dependencies: WorldBossDependencies,
  run: WorldBossRun,
  procedure: ExperimentProcedure,
): Promise<ProcedureRunResponse> => {
  const outcome = await runProcedure(dependencies, run.runId, procedure);
  return outcome.status === "unknownRun" || outcome.status === "runEnded"
    ? { status: "refused", problems: [`実行 ${run.runId} は進行中ではありません`] }
    : outcome;
};

// 元の実行の入力と制御条件を、新しい実行ID・同じ初期HP・指定の構成で流し直す。
// 元の実行は先に終了して、キュー、集計ワーカー、保存先の項目を片付ける。観測記録と実行した手順は残る
export const rerunFrom = async (
  dependencies: WorldBossDependencies,
  sourceRunId: RunId,
  { configuration, declaration }: RerunRequest,
): Promise<RerunResponse | UnknownRun> => {
  const source = readExperimentRecord(dependencies, sourceRunId);
  if (source.status === "unknownRun") {
    return source;
  }
  const plan = rerunPlanOf(source);
  if (plan.status === "notReproducible") {
    return plan;
  }
  const resolution = resolveConfiguration(snapshotConfiguration(configuration));
  if (resolution.status === "unresolved") {
    return { status: "configurationUnresolved", problems: resolution.problems };
  }
  // 新しい実行を始められないときに、元の実行だけを終了させない
  const health = await dependencies.checkEmulatorHealth();
  if (!health.reachable) {
    return unreachable(health.reason, dependencies.backend.retryCommand);
  }
  const ended = await endRun(dependencies, sourceRunId);
  if (ended.status !== "ended") {
    return ended;
  }
  const { initialHp } = plan.procedure;
  const inherited = declaration ?? source.run.declaration;
  const started = await startRun(
    dependencies,
    { initialHp, configuration, declaration: inherited },
    sourceRunId,
  );
  if (started.status !== "started") {
    return started;
  }
  const outcome = await flowInto(dependencies, started.run, plan.procedure);
  return { status: "rerun", run: started.run, sourceRunId, notes: plan.notes, outcome };
};
