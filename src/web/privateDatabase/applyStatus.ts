import type {
  AppliedStep,
  PrivateDatabaseApplyResult,
} from "../../domain/privateDatabase/applyResult.ts";
import {
  connectionSourceKeyOf,
  type ConfigurationElement,
  type PrivateDatabaseConfiguration,
} from "../../domain/privateDatabase/configuration.ts";

export type ApplyOutcome =
  { applied: true; result: PrivateDatabaseApplyResult } | { applied: false; reason: string };

// どの構成に対する反映結果かを一緒に持つ。図が変わったあとの古い結果を、今の図の状態として見せないため。
// outcome が null なのは、同じ構成で反映し直している間
export type AppliedConfiguration = {
  configuration: PrivateDatabaseConfiguration;
  outcome: ApplyOutcome | null;
};

export type ElementStatus =
  | { state: "pending"; replacing: boolean }
  | { state: "available"; resourceId: string; replacedResourceIds: string[] }
  | { state: "failed"; reason: string };

// 反映が読む項目だけ。名前・座標・枠の大きさを変えても反映し直さない
const resourceShapeOf = (element: ConfigurationElement) => {
  switch (element.kind) {
    case "vpc":
      return [element.kind, element.id];
    case "subnet":
      return [element.kind, element.id, element.vpcId, element.cidrBlock, element.routesToInternet];
    case "ec2Instance":
      return [element.kind, element.id, element.subnetId, element.publicIp];
  }
};

// インターネットの印の位置はリソースに関わらないので、接続の送り元・送り先・ポートだけを読む
export const resourceKeyOf = (configuration: PrivateDatabaseConfiguration): string =>
  JSON.stringify([
    configuration.elements.map(resourceShapeOf),
    configuration.connections.map(({ from, to, port }) => [connectionSourceKeyOf(from), to, port]),
  ]);

const currentOutcome = (
  applied: AppliedConfiguration | null,
  configuration: PrivateDatabaseConfiguration,
): ApplyOutcome | undefined =>
  applied !== null && resourceKeyOf(applied.configuration) === resourceKeyOf(configuration)
    ? (applied.outcome ?? undefined)
    : undefined;

// 前に反映した構成と所属が違う EC2 は、終了して起動し直すことになる
const isBeingReplaced = (applied: AppliedConfiguration | null, element: ConfigurationElement) => {
  if (element.kind !== "ec2Instance" || applied === null) return false;
  const previous = applied.configuration.elements.find(({ id }) => id === element.id);
  return previous?.kind === "ec2Instance" && previous.subnetId !== element.subnetId;
};

export const elementStatusOf = (
  applied: AppliedConfiguration | null,
  configuration: PrivateDatabaseConfiguration,
  element: ConfigurationElement,
): ElementStatus => {
  const outcome = currentOutcome(applied, configuration);
  if (outcome === undefined) {
    return { state: "pending", replacing: isBeingReplaced(applied, element) };
  }
  if (!outcome.applied) {
    return { state: "failed", reason: outcome.reason };
  }
  const state = Object.hasOwn(outcome.result.elements, element.id)
    ? outcome.result.elements[element.id]
    : undefined;
  if (state === undefined) {
    return { state: "pending", replacing: false };
  }
  return state.status === "failed"
    ? { state: "failed", reason: state.reason }
    : {
        state: "available",
        resourceId: state.resourceId,
        replacedResourceIds: state.replacedResourceIds,
      };
};

export type ApplyProgress =
  | { state: "idle" }
  | { state: "applying"; replacing: string[] }
  | { state: "unrequested"; reason: string }
  | { state: "unread"; reason: string; moduleLoadFailed?: true }
  | { state: "applied"; steps: AppliedStep[] }
  | { state: "stopped"; steps: AppliedStep[]; doneCount: number; failedAt: number; reason: string };

// 反映の手順をどこまで実行できたか
export const applyProgressOf = (
  applied: AppliedConfiguration | null,
  configuration: PrivateDatabaseConfiguration,
): ApplyProgress => {
  if (configuration.elements.length === 0) return { state: "idle" };
  const outcome = currentOutcome(applied, configuration);
  if (outcome === undefined) {
    const replacing = configuration.elements.filter((element) => isBeingReplaced(applied, element));
    return { state: "applying", replacing: replacing.map(({ label }) => label) };
  }
  if (!outcome.applied) return { state: "unrequested", reason: outcome.reason };
  const { steps, elements } = outcome.result;
  const failedAt = steps.findIndex(({ outcome: stepOutcome }) => stepOutcome === "failed");
  const failedStep = steps[failedAt];
  if (failedStep?.outcome === "failed") {
    const doneCount = steps.filter(({ outcome: stepOutcome }) => stepOutcome === "done").length;
    return { state: "stopped", steps, doneCount, failedAt, reason: failedStep.reason };
  }
  const unread = Object.values(elements).find((state) => state.status === "failed");
  return unread?.status === "failed"
    ? {
        state: "unread",
        reason: unread.reason,
        ...(outcome.result.moduleLoadFailed && { moduleLoadFailed: true as const }),
      }
    : { state: "applied", steps };
};
