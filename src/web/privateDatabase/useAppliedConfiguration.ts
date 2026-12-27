import { useCallback, useEffect, useState } from "react";
import {
  PRIVATE_DATABASE_API_BASE,
  privateDatabaseApplyResultSchema,
} from "../../domain/privateDatabase/applyResult.ts";
import type { PrivateDatabaseConfiguration } from "../../domain/privateDatabase/configuration.ts";
import { execution } from "./execution.ts";
import { resourceKeyOf, type AppliedConfiguration, type ApplyOutcome } from "./applyStatus.ts";
import { applyFailed } from "./operationResult.ts";

const APPLY_DELAY_MS = 300;

const requestApply = async (configuration: PrivateDatabaseConfiguration): Promise<ApplyOutcome> => {
  try {
    return {
      applied: true,
      result: await execution.request(
        "ネットワーク構成の反映",
        `${PRIVATE_DATABASE_API_BASE}/apply`,
        privateDatabaseApplyResultSchema,
        configuration,
        applyFailed,
      ),
    };
  } catch (error) {
    return {
      applied: false,
      reason: `反映を依頼できませんでした: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
};

export type ConfigurationApplication = { applied: AppliedConfiguration | null; retry: () => void };

// リソースに関わる変更があるたびに、構成をエミュレーターへ反映する。名前や座標だけの変更では反映しない
export const useAppliedConfiguration = (
  configuration: PrivateDatabaseConfiguration,
  environmentReady: boolean,
): ConfigurationApplication => {
  const [applied, setApplied] = useState<AppliedConfiguration | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const resourceKey = resourceKeyOf(configuration);

  useEffect(() => {
    // 図に VPC が無ければ、反映が触れるリソースも無い
    if (configuration.elements.length === 0) return;
    const request = { current: true };
    const timer = setTimeout(async () => {
      const outcome = await requestApply(configuration);
      if (request.current) {
        setApplied({ configuration, outcome });
      }
    }, APPLY_DELAY_MS);
    return () => {
      request.current = false;
      clearTimeout(timer);
    };
    // 依存に configuration を入れない。名前や座標だけの変更で反映し直さないため
  }, [resourceKey, retryCount, environmentReady]);

  const retry = useCallback(() => {
    setApplied((previous) => (previous === null ? null : { ...previous, outcome: null }));
    setRetryCount((count) => count + 1);
  }, []);

  return { applied, retry };
};
