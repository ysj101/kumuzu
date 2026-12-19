import { useCallback, useState } from "react";
import { PRIVATE_DATABASE_API_BASE } from "../../domain/privateDatabase/applyResult.ts";
import type { PrivateDatabaseConfiguration } from "../../domain/privateDatabase/configuration.ts";
import { privateDatabaseReadBackSchema } from "../../domain/privateDatabase/readBack.ts";
import { requestRunner } from "../runnerClient.ts";
import { withReadBack, type ReadBackRecord } from "./readBackHistory.ts";

export type ReadBackHistory = {
  records: ReadBackRecord[];
  reading: boolean;
  requestError: string | null;
  readBack: (configuration: PrivateDatabaseConfiguration) => Promise<void>;
};

// 調べた結果は画面のメモリにだけ持つ。依頼が届かなかったときだけ画面のエラーにし、結果には残さない
export const useReadBackHistory = (): ReadBackHistory => {
  const [records, setRecords] = useState<ReadBackRecord[]>([]);
  const [reading, setReading] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);

  const readBack = useCallback(async (configuration: PrivateDatabaseConfiguration) => {
    setReading(true);
    setRequestError(null);
    try {
      const result = await requestRunner(
        `${PRIVATE_DATABASE_API_BASE}/read-back`,
        privateDatabaseReadBackSchema,
        configuration,
      );
      setRecords((previous) => withReadBack(previous, configuration, result));
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : String(error));
    } finally {
      setReading(false);
    }
  }, []);

  return { records, reading, requestError, readBack };
};
