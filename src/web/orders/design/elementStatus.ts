import type { ApplyResult } from "../../../domain/orders/applyResult.ts";
import type { Design } from "../../../domain/orders/design.ts";
import { snapshotDesign } from "../../../domain/orders/designSnapshot.ts";

export type ApplyOutcome =
  { applied: true; result: ApplyResult } | { applied: false; reason: string };

// どの構成に対する反映結果かを一緒に持つ。図が変わったあとの古い結果を、今の図の状態として見せないため
export type AppliedDesign = { configurationKey: string; outcome: ApplyOutcome };

export type ElementStatus =
  | { state: "pending" }
  | { state: "available"; resourceName: string | null }
  | { state: "failed"; reason: string };

const PENDING: ElementStatus = { state: "pending" };

export const configurationKeyOf = (design: Design): string =>
  JSON.stringify(snapshotDesign(design));

const currentOutcome = (
  applied: AppliedDesign | null,
  configurationKey: string,
): ApplyOutcome | undefined =>
  applied !== null && applied.configurationKey === configurationKey ? applied.outcome : undefined;

const statusFrom = (
  outcome: ApplyOutcome | undefined,
  statusIn: (result: ApplyResult) => ElementStatus,
): ElementStatus => {
  if (outcome === undefined) {
    return PENDING;
  }
  return outcome.applied ? statusIn(outcome.result) : { state: "failed", reason: outcome.reason };
};

export const nodeStatusOf = (
  applied: AppliedDesign | null,
  configurationKey: string,
  nodeId: string,
): ElementStatus =>
  statusFrom(currentOutcome(applied, configurationKey), (result) => {
    const state = Object.hasOwn(result.nodes, nodeId) ? result.nodes[nodeId] : undefined;
    if (state === undefined) {
      return PENDING;
    }
    return state.status === "failed"
      ? { state: "failed", reason: state.reason }
      : { state: "available", resourceName: state.resourceName };
  });

export const connectionStatusOf = (
  applied: AppliedDesign | null,
  configurationKey: string,
  connectionId: string,
): ElementStatus =>
  statusFrom(currentOutcome(applied, configurationKey), (result) => {
    const state = Object.hasOwn(result.connections, connectionId)
      ? result.connections[connectionId]
      : undefined;
    if (state === undefined) {
      return PENDING;
    }
    return state.status === "failed"
      ? { state: "failed", reason: state.reason }
      : { state: "available", resourceName: null };
  });
