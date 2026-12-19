import type { DatabaseRoles } from "../../domain/privateDatabase/roles.ts";
import type { PrivateDatabaseConfiguration } from "../../domain/privateDatabase/configuration.ts";
import {
  observationProblem,
  type DatabaseObservation,
} from "../../domain/privateDatabase/assessment.ts";
import { applyProgressOf, resourceKeyOf, type AppliedConfiguration } from "./applyStatus.ts";
import type { ReadBackHistory } from "./useReadBackHistory.ts";

export const databaseObservationOf = (
  configuration: PrivateDatabaseConfiguration,
  history: Pick<ReadBackHistory, "records" | "assessmentStart" | "pending" | "requestError">,
  applied: AppliedConfiguration | null,
  environmentReady: boolean,
  roles: DatabaseRoles,
): DatabaseObservation => {
  const unobserved = (reason: string): DatabaseObservation => ({ status: "unobserved", reason });
  if (!environmentReady) return unobserved("実行環境が準備できていません");
  if (history.pending !== null) return unobserved("現在の構成を読み戻しています");
  if (history.requestError !== null)
    return unobserved(`読み戻しに失敗しました：${history.requestError}`);
  const progress = applyProgressOf(applied, configuration);
  if (progress.state !== "applied") return unobserved("現在の構成の反映が完了していません");
  // Do not fall back to an earlier success after a later failure or a different configuration.
  const latest = history.records.at(-1);
  if (latest === undefined || history.records.length <= history.assessmentStart)
    return unobserved("現在の構成はまだ読み戻していません");
  if (resourceKeyOf(latest.configuration) !== resourceKeyOf(configuration))
    return unobserved("読み戻しは前の構成の結果です");
  const key = resourceKeyOf(configuration);
  let start = history.records.length;
  while (start > history.assessmentStart) {
    const record = history.records[start - 1];
    if (
      !record ||
      resourceKeyOf(record.configuration) !== key ||
      observationProblem(configuration, roles, record.result) !== null
    )
      break;
    const replaced = [roles.webId, roles.databaseId].some((id) => {
      if (id === null) return true;
      const previous = record.result.servers[id];
      const current = latest.result.servers[id];
      return (
        previous?.status !== "located" ||
        current?.status !== "located" ||
        previous.instanceResourceId !== current.instanceResourceId
      );
    });
    if (replaced) break;
    start--;
  }
  return {
    status: "observed",
    result: latest.result,
    verdicts: history.records.slice(start).flatMap((record) => record.verdicts),
  };
};
