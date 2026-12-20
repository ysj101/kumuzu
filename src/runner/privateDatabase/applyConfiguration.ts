import type {
  PrivateDatabaseApplyResult,
  StepOutcome,
} from "../../domain/privateDatabase/applyResult.ts";
import {
  VPC_CIDR_BLOCK,
  type PrivateDatabaseConfiguration,
} from "../../domain/privateDatabase/configuration.ts";
import { describeError } from "../describeError.ts";
import { applyReportOf, unreadReportOf, type StepRun } from "./applyReport.ts";
import { INTERNET_SOURCE } from "../../domain/privateDatabase/ingress.ts";
import { planApply, type ApplyPlan, type ApplyStep, type ResourceKind } from "./planApply.ts";
import {
  NetworkModuleLoadError,
  type ObservedNetwork,
  type PrivateNetwork,
} from "./privateNetwork.ts";

type Reading = { read: true; state: ObservedNetwork } | { read: false; error: unknown };
type KnownResources = Record<ResourceKind, Map<string, string>>;

const RESOURCE_LABEL: Record<ResourceKind, string> = {
  vpc: "VPC",
  subnet: "サブネット",
  instance: "EC2 インスタンス",
  internetGateway: "インターネットゲートウェイ",
  routeTable: "経路表",
  securityGroup: "セキュリティグループ",
};

const knownFrom = (plan: ApplyPlan): KnownResources => ({
  vpc: new Map(plan.existing.vpc),
  subnet: new Map(plan.existing.subnet),
  instance: new Map(plan.existing.instance),
  internetGateway: new Map(plan.existing.internetGateway),
  routeTable: new Map(plan.existing.routeTable),
  securityGroup: new Map(plan.existing.securityGroup),
});

// 計画は使うものを先に作る順に並べるので、ここで見つからないのは手順の並びの誤り
const resourceIdOf = (known: KnownResources, kind: ResourceKind, elementId: string): string => {
  const resourceId = known[kind].get(elementId);
  if (resourceId === undefined) {
    throw new Error(`${RESOURCE_LABEL[kind]}（${elementId}）がまだありません`);
  }
  return resourceId;
};

const perform = async (
  network: PrivateNetwork,
  step: ApplyStep,
  known: KnownResources,
): Promise<void> => {
  const need = (kind: ResourceKind, elementId: string) => resourceIdOf(known, kind, elementId);
  switch (step.action) {
    case "revokeIngress":
      return network.revokeIngress(step.securityGroupResourceId, step.ingress);
    case "deleteSecurityGroup":
      return network.deleteSecurityGroup(step.resourceId);
    case "terminateInstance":
      return network.terminateInstance(step.resourceId);
    case "disassociateRouteTable":
      return network.disassociateRouteTable(step.associationId);
    case "deleteSubnet":
      return network.deleteSubnet(step.resourceId);
    case "createVpc":
      known.vpc.set(step.vpcId, await network.createVpc(step.vpcId, VPC_CIDR_BLOCK));
      return;
    case "createSubnet":
      known.subnet.set(
        step.subnetId,
        await network.createSubnet(step.subnetId, need("vpc", step.vpcId), step.cidrBlock),
      );
      return;
    case "createInternetGateway":
      known.internetGateway.set(step.vpcId, await network.createInternetGateway(step.vpcId));
      return;
    case "attachInternetGateway":
      return network.attachInternetGateway(
        need("internetGateway", step.vpcId),
        need("vpc", step.vpcId),
      );
    case "createRouteTable":
      known.routeTable.set(
        step.vpcId,
        await network.createRouteTable(step.vpcId, need("vpc", step.vpcId)),
      );
      return;
    case "addInternetRoute":
      return network.addInternetRoute(
        need("routeTable", step.vpcId),
        need("internetGateway", step.vpcId),
      );
    case "replaceInternetRoute":
      return network.replaceInternetRoute(
        need("routeTable", step.vpcId),
        need("internetGateway", step.vpcId),
      );
    case "associateRouteTable":
      return network.associateRouteTable(
        need("routeTable", step.vpcId),
        need("subnet", step.subnetId),
      );
    case "createSecurityGroup":
      known.securityGroup.set(
        step.instanceId,
        await network.createSecurityGroup(step.instanceId, need("vpc", step.vpcId)),
      );
      return;
    case "authorizeIngress":
      return network.authorizeIngress(need("securityGroup", step.instanceId), {
        source:
          step.from.kind === "internet"
            ? INTERNET_SOURCE
            : { kind: "securityGroup", resourceId: need("securityGroup", step.from.id) },
        port: step.port,
      });
    case "runInstance":
      known.instance.set(
        step.instanceId,
        await network.runInstance({
          elementId: step.instanceId,
          subnetResourceId: need("subnet", step.subnetId),
          securityGroupResourceId: need("securityGroup", step.instanceId),
          publicIp: step.publicIp,
        }),
      );
      return;
  }
};

const attempt = async (
  network: PrivateNetwork,
  step: ApplyStep,
  known: KnownResources,
): Promise<StepOutcome> => {
  try {
    await perform(network, step, known);
    return { outcome: "done" };
  } catch (error) {
    return { outcome: "failed", reason: describeError(error) };
  }
};

// 失敗した手順の後ろは実行しない。後ろの手順は前の手順で作るものを使うことが多く、続けても失敗を重ねるだけになる
const runSteps = async (network: PrivateNetwork, plan: ApplyPlan): Promise<StepRun> => {
  const known = knownFrom(plan);
  const outcomes: StepOutcome[] = [];
  for (const step of plan.steps) {
    const stopped = outcomes.some(({ outcome }) => outcome === "failed");
    outcomes.push(stopped ? { outcome: "skipped" } : await attempt(network, step, known));
  }
  return { outcomes, resources: known };
};

// 前回の反映を覚えず、毎回いまの状態を読んで差だけを実行する。途中で止まっても、反映し直せば図のとおりに収まる
export const applyConfiguration = async (
  network: PrivateNetwork,
  configuration: PrivateDatabaseConfiguration,
): Promise<PrivateDatabaseApplyResult> => {
  const observed = await network.observe().then(
    (state): Reading => ({ read: true, state }),
    (error: unknown): Reading => ({ read: false, error }),
  );
  if (!observed.read) {
    const report = unreadReportOf(configuration, describeError(observed.error));
    return observed.error instanceof NetworkModuleLoadError
      ? { ...report, moduleLoadFailed: true }
      : report;
  }
  const plan = planApply(configuration, observed.state);
  return applyReportOf(configuration, plan, await runSteps(network, plan));
};
