import { useCallback, useState } from "react";
import { PRIVATE_DATABASE_API_BASE } from "../../domain/privateDatabase/applyResult.ts";
import type { PrivateDatabaseConfiguration } from "../../domain/privateDatabase/configuration.ts";
import {
  privateDatabaseReachabilitySchema,
  type ReachabilityQuery,
} from "../../domain/privateDatabase/reachability.ts";
import { privateDatabaseReadBackSchema } from "../../domain/privateDatabase/readBack.ts";
import { requestRunner } from "../runnerClient.ts";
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
export const useReadBackHistory = (): ReadBackHistory => {
  const [records, setRecords] = useState<ReadBackRecord[]>([]);
  const [assessmentStart, setAssessmentStart] = useState(0);
  const [pending, setPending] = useState<PendingRequest | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);

  const request = useCallback(
    async (
      kind: PendingRequest,
      ask: () => Promise<(previous: ReadBackRecord[]) => ReadBackRecord[]>,
    ) => {
      setPending(kind);
      setRequestError(null);
      try {
        setRecords(await ask());
      } catch (error) {
        setAssessmentStart(records.length);
        setRequestError(error instanceof Error ? error.message : String(error));
      } finally {
        setPending(null);
      }
    },
    [records.length],
  );

  const readBack = useCallback(
    (configuration: PrivateDatabaseConfiguration) =>
      request("readBack", async () => {
        const result = await requestRunner(
          `${PRIVATE_DATABASE_API_BASE}/read-back`,
          privateDatabaseReadBackSchema,
          configuration,
        );
        return (previous) => withReadBack(previous, configuration, result);
      }),
    [request],
  );

  const checkReachability = useCallback(
    (configuration: PrivateDatabaseConfiguration, query: ReachabilityQuery) =>
      request("reachability", async () => {
        const result = await requestRunner(
          `${PRIVATE_DATABASE_API_BASE}/reachability`,
          privateDatabaseReachabilitySchema,
          { configuration, queries: [query] },
        );
        return (previous) => withReachability(previous, configuration, result);
      }),
    [request],
  );

  // A pending response still belongs in the log, but not in the new assessment.
  const invalidateAssessment = () =>
    setAssessmentStart(records.length + (pending === null ? 0 : 1));
  return {
    assessmentStart,
    invalidateAssessment,
    records,
    pending,
    requestError,
    readBack,
    checkReachability,
  };
};
