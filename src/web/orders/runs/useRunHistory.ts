import { useCallback, useEffect, useState } from "react";
import type { Design } from "../../../domain/orders/design.ts";
import {
  runHistorySchema,
  runRecordSchema,
  type InputRequest,
  type ReceiveRequest,
  type RunRecord,
} from "../../../domain/orders/runRecord.ts";
import { requestRunner } from "../../runnerClient.ts";

export type RunHistoryState = {
  records: RunRecord[];
  busy: boolean;
  requestError: string | null;
  sendInput: (design: Design, nodeId: string, payload: string) => Promise<void>;
  receiveFrom: (design: Design, nodeId: string) => Promise<void>;
};

const loadHistory = (): Promise<RunRecord[]> => requestRunner("/api/runs", runHistorySchema);

export const useRunHistory = (): RunHistoryState => {
  const [records, setRecords] = useState<RunRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);

  // 記録できなかった依頼だけを画面のエラーにする。実行の失敗は記録として履歴に残る
  const perform = useCallback(async (path: string, request: InputRequest | ReceiveRequest) => {
    setBusy(true);
    setRequestError(null);
    try {
      await requestRunner(path, runRecordSchema, request);
      setRecords(await loadHistory());
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const load = async () => {
      try {
        setRecords(await loadHistory());
      } catch {
        setRecords([]);
      }
    };
    void load();
  }, []);

  return {
    records,
    busy,
    requestError,
    sendInput: (design, nodeId, payload) => perform("/api/runs/input", { design, nodeId, payload }),
    receiveFrom: (design, nodeId) => perform("/api/runs/receive", { design, nodeId }),
  };
};
