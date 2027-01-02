import { readFailed } from "./operationResult.ts";
import { useCallback, useEffect, useRef, useState } from "react";
import { PRIVATE_DATABASE_API_BASE } from "../../domain/privateDatabase/applyResult.ts";
import type { PrivateDatabaseConfiguration } from "../../domain/privateDatabase/configuration.ts";
import {
  privateDatabaseReachabilitySchema,
  type ReachabilityQuery,
} from "../../domain/privateDatabase/reachability.ts";
import { privateDatabaseReadBackSchema } from "../../domain/privateDatabase/readBack.ts";
import { databaseQueries } from "../../domain/privateDatabase/assessment.ts";
import type { DatabaseRoles } from "../../domain/privateDatabase/roles.ts";
import { resourceKeyOf } from "./applyStatus.ts";
import { execution } from "./execution.ts";
import { withReachability, withReadBack, type ReadBackRecord } from "./readBackHistory.ts";

// 依頼は一つずつ。実行部が反映と読み戻しを同じ順番に入れるので、画面も重ねて押させない
export type PendingRequest = "readBack" | "reachability";

export type ReadBackHistory = {
  records: ReadBackRecord[];
  assessmentStart: number;
  invalidateAssessment: () => void;
  pending: PendingRequest | null;
  requestError: string | null;
  readBack: (configuration: PrivateDatabaseConfiguration) => Promise<void>;
  checkReachability: (
    configuration: PrivateDatabaseConfiguration,
    query: ReachabilityQuery,
  ) => Promise<void>;
};

// 調べた結果は画面のメモリにだけ持つ。依頼が届かなかったときだけ画面のエラーにし、結果には残さない
export const useReadBackHistory = (
  configuration: PrivateDatabaseConfiguration,
  roles: DatabaseRoles,
  ready: boolean,
): ReadBackHistory => {
  const running = useRef(false);
  const generation = useRef(0);
  const checked = useRef<string | null>(null);
  const queries = databaseQueries(roles);
  const key =
    ready && queries.length ? JSON.stringify([resourceKeyOf(configuration), queries]) : null;
  const [records, setRecords] = useState<ReadBackRecord[]>([]);
  const [assessmentStart, setAssessmentStart] = useState(0);
  const [pending, setPending] = useState<PendingRequest | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);

  const request = useCallback(
    async (
      kind: PendingRequest,
      ask: () => Promise<(previous: ReadBackRecord[]) => ReadBackRecord[]>,
    ) => {
      if (running.current) return;
      const started = generation.current;
      running.current = true;
      setPending(kind);
      setRequestError(null);
      try {
        const append = await ask();
        setRecords(append);
        // 構成を元に戻していても、変更前に依頼した結果は履歴にだけ残す。
        if (started !== generation.current) setAssessmentStart(records.length + 1);
      } catch (error) {
        setAssessmentStart(records.length);
        if (started === generation.current)
          setRequestError(error instanceof Error ? error.message : String(error));
      } finally {
        running.current = false;
        setPending(null);
      }
    },
    [records.length],
  );

  const check = useCallback(
    (configuration: PrivateDatabaseConfiguration, queries: ReachabilityQuery[]) =>
      request("reachability", async () => {
        const result = await execution.request(
          "通信経路の確認",
          `${PRIVATE_DATABASE_API_BASE}/reachability`,
          privateDatabaseReachabilitySchema,
          { configuration, queries },
          (result) =>
            readFailed(result.readBack) ||
            result.verdicts.some((v) => v.reachability.status === "unread"),
          ({ verdicts }) => ({
            lines: verdicts.map(({ query, reachability }) => {
              const name = (id: string) =>
                id === roles.webId ? "Web" : id === roles.databaseId ? "DB" : id;
              const from = query.from.kind === "internet" ? "インターネット" : name(query.from.id);
              const status = { reachable: "到達可能", unreachable: "到達不可", unread: "判定保留" }[
                reachability.status
              ];
              const checks = {
                internetRoute: "インターネット経路",
                publicIp: "パブリック IP",
                sameVpc: "同一 VPC",
                ingress: "受信許可",
              };
              const missing =
                reachability.status === "unreachable"
                  ? reachability.stages.filter((s) => !s.met).map((s) => checks[s.check])
                  : [];
              return `EC2 設定から判定 · ${from} → ${name(query.to)} TCP/${query.port} · ${status}${missing.length ? "（満たさない条件：" + missing.join("、") + "）" : ""}`;
            }),
          }),
        );
        return (previous) => withReachability(previous, configuration, result);
      }),
    [request, roles.webId, roles.databaseId],
  );

  // 手動の依頼と重なったときは完了を待つ。履歴の追加や図形の移動では再送しない。
  useEffect(() => {
    if (key === null) {
      checked.current = null;
      return;
    }
    if (pending !== null || running.current || checked.current === key) return;
    checked.current = key;
    void check(configuration, queries);
  }, [key, pending, check, configuration, queries]);

  const readBack = (current: PrivateDatabaseConfiguration) => {
    if (queries.length) {
      if (!running.current) checked.current = key;
      return check(current, queries);
    }
    return request("readBack", async () => {
      const result = await execution.request(
        "ネットワーク構成の読み取り",
        `${PRIVATE_DATABASE_API_BASE}/read-back`,
        privateDatabaseReadBackSchema,
        current,
        readFailed,
      );
      return (previous) => withReadBack(previous, current, result);
    });
  };

  const invalidateAssessment = () => {
    checked.current = null;
    generation.current++;
    setRequestError(null);
    setAssessmentStart(records.length);
  };
  return {
    assessmentStart,
    invalidateAssessment,
    records,
    pending,
    requestError,
    readBack,
    checkReachability: (current, query) => check(current, [query]),
  };
};
