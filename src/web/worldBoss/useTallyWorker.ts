import { useCallback, useEffect, useState } from "react";
import type { RunId } from "../../domain/worldBoss/attack.ts";
import {
  workerControlResponseSchema,
  workerPathOf,
  workerResumePathOf,
  workerStatusResponseSchema,
  workerStopPathOf,
  type WorkerStatusResponse,
} from "../../domain/worldBoss/experimentControl.ts";
import { execution } from "./execution.ts";

// status は実行部から読んだ集計ワーカーの状態。読めていなければ null（未観察）
type WorkerView = { runId: RunId; status: WorkerStatusResponse | null; failure: string | null };

export type TallyWorkerControl = {
  status: WorkerStatusResponse | null;
  failure: string | null;
  busy: boolean;
  stop: () => Promise<void>;
  resume: () => Promise<void>;
};

const failureOf = async (request: () => Promise<unknown>): Promise<string | null> => {
  try {
    await request();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

const readView = async (runId: RunId, operationFailure: string | null): Promise<WorkerView> => {
  try {
    const status = await execution.read(workerPathOf(runId), workerStatusResponseSchema);
    return { runId, status, failure: operationFailure };
  } catch (error) {
    const readFailure = error instanceof Error ? error.message : String(error);
    return { runId, status: null, failure: operationFailure ?? readFailure };
  }
};

// onOperated は、停止や再開のあとで呼ぶ。観測記録が増えるので、呼び出し側が読み直す
export const useTallyWorker = (runId: RunId, onOperated: () => void): TallyWorkerControl => {
  const [view, setView] = useState<WorkerView>({ runId, status: null, failure: null });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void readView(runId, null).then(setView);
  }, [runId]);

  const operate = useCallback(
    async (operation: string, path: string) => {
      setBusy(true);
      const failure = await failureOf(() =>
        execution.request(
          operation,
          path,
          workerControlResponseSchema,
          {},
          (r) => r.status === "refused" || r.status === "notApplicable",
        ),
      );
      setView(await readView(runId, failure));
      setBusy(false);
      onOperated();
    },
    [runId, onOperated],
  );

  // 前の実行について読んだ状態を、今の実行の状態として見せない
  const current = view.runId === runId ? view : { status: null, failure: null };
  return {
    status: current.status,
    failure: current.failure,
    busy,
    stop: () => operate("集計の停止", workerStopPathOf(runId)),
    resume: () => operate("集計の再開", workerResumePathOf(runId)),
  };
};
