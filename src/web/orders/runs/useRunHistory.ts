import { useCallback, useEffect, useState, useRef } from "react";
import type { Design } from "../../../domain/orders/design.ts";
import {
  runHistorySchema,
  runRecordSchema,
  type InputRequest,
  type ReceiveRequest,
  type RunRecord,
} from "../../../domain/orders/runRecord.ts";
import { messageSummary } from "./messageSummary.ts";
import { execution } from "../execution.ts";

export type RunHistoryState = {
  records: RunRecord[];
  busy: boolean;
  requestError: string | null;
  sendInput: (design: Design, nodeId: string, payload: string) => Promise<void>;
  receiveFrom: (design: Design, nodeId: string) => Promise<void>;
};

const loadHistory = (): Promise<RunRecord[]> => execution.read("/api/runs", runHistorySchema);

export const useRunHistory = (): RunHistoryState => {
  const [records, setRecords] = useState<RunRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);

  // 記録できなかった依頼だけを画面のエラーにする。実行の失敗は記録として履歴に残る
  const generation = useRef(0);
  const running = useRef(false);
  const perform = useCallback(async (path: string, request: InputRequest | ReceiveRequest) => {
    if (running.current) return;
    running.current = true;
    const epoch = ++generation.current;
    setBusy(true);
    setRequestError(null);
    try {
      await execution.request(
        "payload" in request ? "メッセージの送信" : "メッセージの受信",
        path,
        runRecordSchema,
        request,
        (record) => record.outcome.status === "failed",
        (record) => {
          const summary = messageSummary(record);
          if (record.kind !== "receive" || record.outcome.status !== "received") return summary;
          const counts = new Map<string, number>();
          for (const { deliveredBy } of record.outcome.messages) {
            const topic =
              deliveredBy?.connectionId &&
              record.configuration.nodes.find(
                (n) => n.resourceName === deliveredBy.topicArn.split(":").at(-1),
              );
            const source = topic ? "SNS " + topic.resourceName : "送信元を特定できず";
            counts.set(source, (counts.get(source) ?? 0) + 1);
          }
          return {
            summary,
            lines: Array.from(
              counts,
              ([source, count]) =>
                `${source} → SQS ${record.target.resourceName} · ${count}件を受信して削除`,
            ),
          };
        },
      );
      const loaded = await loadHistory();
      if (epoch === generation.current) setRecords(loaded);
    } catch (error) {
      if (epoch === generation.current)
        setRequestError(error instanceof Error ? error.message : String(error));
    } finally {
      running.current = false;
      if (epoch === generation.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    const epoch = generation.current;
    const load = async () => {
      try {
        const loaded = await loadHistory();
        if (epoch === generation.current) setRecords(loaded);
      } catch {
        if (epoch === generation.current) setRecords([]);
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
