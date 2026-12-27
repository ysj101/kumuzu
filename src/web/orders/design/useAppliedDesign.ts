import { useCallback, useEffect, useState } from "react";
import { applyResultSchema } from "../../../domain/orders/applyResult.ts";
import type { Design } from "../../../domain/orders/design.ts";
import { execution } from "../execution.ts";
import { configurationKeyOf, type AppliedDesign, type ApplyOutcome } from "./elementStatus.ts";

const APPLY_DELAY_MS = 300;

const requestApply = async (design: Design): Promise<ApplyOutcome> => {
  if (!design.nodes.length) return { applied: true, result: { nodes: {}, connections: {} } };
  try {
    return {
      applied: true,
      result: await execution.request(
        "配送経路の反映",
        "/api/design/apply",
        applyResultSchema,
        design,
        (result) =>
          [...Object.values(result.nodes), ...Object.values(result.connections)].some(
            (item) => item.status === "failed",
          ),
      ),
    };
  } catch (error) {
    return {
      applied: false,
      reason: `反映を依頼できませんでした: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
};

export type DesignApplication = {
  applied: AppliedDesign | null;
  configurationKey: string;
  retry: () => void;
};

// 配送経路に関わる変更があるたびに、図をエミュレーターへ反映する。座標だけの変更では反映しない
export const useAppliedDesign = (design: Design, environmentReady: boolean): DesignApplication => {
  const [applied, setApplied] = useState<AppliedDesign | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const configurationKey = configurationKeyOf(design);

  useEffect(() => {
    const request = { current: true };
    const timer = setTimeout(async () => {
      const outcome = await requestApply(design);
      if (request.current) {
        setApplied({ configurationKey, outcome });
      }
    }, APPLY_DELAY_MS);
    return () => {
      request.current = false;
      clearTimeout(timer);
    };
    // 依存に design を入れない。座標だけの変更で反映し直さないため
  }, [configurationKey, retryCount, environmentReady]);

  const retry = useCallback(() => {
    setApplied(null);
    setRetryCount((count) => count + 1);
  }, []);

  return { applied, configurationKey, retry };
};
