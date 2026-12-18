import type { ApplyResult } from "../../../domain/orders/applyResult.ts";

// 一部でも反映できていない構成では実行しない。記録に付ける構成と実際の配送経路が食い違うため
export const unappliedReason = (applied: ApplyResult): string | undefined => {
  const failureReasons = [
    ...Object.values(applied.nodes),
    ...Object.values(applied.connections),
  ].flatMap((state) => (state.status === "failed" ? [state.reason] : []));
  return failureReasons.length === 0
    ? undefined
    : `構成を反映できていないため実行しませんでした: ${[...new Set(failureReasons)].join(" / ")}`;
};
