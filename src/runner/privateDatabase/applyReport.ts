import type {
  ElementApplyState,
  PrivateDatabaseApplyResult,
  StepOutcome,
} from "../../domain/privateDatabase/applyResult.ts";
import type {
  ConfigurationElement,
  PrivateDatabaseConfiguration,
} from "../../domain/privateDatabase/configuration.ts";
import type { Ingress } from "../../domain/privateDatabase/ingress.ts";
import type { ApplyPlan, ApplyStep, ResourceIds, ResourceKind } from "./planApply.ts";

// outcomes は plan.steps と同じ並び。resources は実行のあとで分かっている AWS の ID
export type StepRun = { outcomes: StepOutcome[]; resources: ResourceIds };

const RESOURCE_KIND_OF: Record<ConfigurationElement["kind"], ResourceKind> = {
  vpc: "vpc",
  subnet: "subnet",
  ec2Instance: "instance",
};

const SKIPPED: StepOutcome = { outcome: "skipped" };

// 手順が失敗したとき、どの要素の失敗として示すか
export const elementOfStep = (step: ApplyStep): string => {
  switch (step.action) {
    case "terminateInstance":
    case "deleteSubnet":
    case "revokeIngress":
    case "deleteSecurityGroup":
      return step.elementId;
    case "disassociateRouteTable":
    case "createSubnet":
    case "associateRouteTable":
      return step.subnetId;
    case "runInstance":
    case "createSecurityGroup":
    case "authorizeIngress":
      return step.instanceId;
    default:
      return step.vpcId;
  }
};

const labelIn = (configuration: PrivateDatabaseConfiguration, elementId: string): string =>
  configuration.elements.find((element) => element.id === elementId)?.label ?? elementId;

const inConfiguration = (configuration: PrivateDatabaseConfiguration, elementId: string) =>
  configuration.elements.some((element) => element.id === elementId);

const describeIngress = ({ source, port }: Ingress): string =>
  source.kind === "internet"
    ? `インターネットから ${port} 番ポート`
    : `${source.resourceId} から ${port} 番ポート`;

export const describeStep = (
  step: ApplyStep,
  configuration: PrivateDatabaseConfiguration,
): string => {
  const label = (elementId: string) => `「${labelIn(configuration, elementId)}」`;
  switch (step.action) {
    case "revokeIngress":
      return `EC2 インスタンス${label(step.elementId)}のセキュリティグループから、${describeIngress(step.ingress)}への受信の許可を取り消す`;
    case "deleteSecurityGroup":
      return inConfiguration(configuration, step.elementId)
        ? `EC2 インスタンス${label(step.elementId)}の、図と所属の合わないセキュリティグループ ${step.resourceId} を消す`
        : `図から外した EC2 インスタンスのセキュリティグループ ${step.resourceId} を消す`;
    case "createSecurityGroup":
      return `EC2 インスタンス${label(step.instanceId)}のセキュリティグループを作る`;
    case "authorizeIngress":
      return `EC2 インスタンス${label(step.instanceId)}のセキュリティグループに、${
        step.from.kind === "internet" ? "インターネット" : `EC2 インスタンス${label(step.from.id)}`
      }から ${step.port} 番ポートへの受信を許す`;
    case "terminateInstance":
      return step.replacing
        ? `EC2 インスタンス${label(step.elementId)}はサブネットを移せないので、前のインスタンス ${step.resourceId} を終了する`
        : `図から外した EC2 インスタンス ${step.resourceId} を終了する`;
    case "disassociateRouteTable":
      return `サブネット${label(step.subnetId)}から、インターネットへの経路表を外す`;
    case "deleteSubnet":
      return inConfiguration(configuration, step.elementId)
        ? `サブネット${label(step.elementId)}の図と合わない ${step.resourceId}（${step.cidrBlock}）を消す`
        : `図から外したサブネット ${step.resourceId}（${step.cidrBlock}）を消す`;
    case "createVpc":
      return `VPC${label(step.vpcId)}を作る`;
    case "createSubnet":
      return `サブネット${label(step.subnetId)}（${step.cidrBlock}）を作る`;
    case "createInternetGateway":
      return `VPC${label(step.vpcId)}のインターネットゲートウェイを作る`;
    case "attachInternetGateway":
      return `インターネットゲートウェイを VPC${label(step.vpcId)}に付ける`;
    case "createRouteTable":
      return `VPC${label(step.vpcId)}に、インターネットへの経路表を作る`;
    case "addInternetRoute":
      return `VPC${label(step.vpcId)}の経路表に、0.0.0.0/0 からインターネットゲートウェイへの経路を足す`;
    case "replaceInternetRoute":
      return `VPC${label(step.vpcId)}の経路表の 0.0.0.0/0 の送り先を、前の ${step.previousInternetGatewayResourceId} からインターネットゲートウェイへ付け替える`;
    case "associateRouteTable":
      return `サブネット${label(step.subnetId)}に、インターネットへの経路表を関連付ける`;
    case "runInstance":
      return step.publicIp
        ? `EC2 インスタンス${label(step.instanceId)}を、パブリック IP を付けてサブネット${label(step.subnetId)}で起動する`
        : `EC2 インスタンス${label(step.instanceId)}をサブネット${label(step.subnetId)}で起動する`;
  }
};

type RanStep = { step: ApplyStep; outcome: StepOutcome; description: string };

const stateOf = (
  element: ConfigurationElement,
  ran: RanStep[],
  run: StepRun,
): ElementApplyState => {
  const own = ran.filter(({ step }) => elementOfStep(step) === element.id);
  const failure = own.flatMap(({ outcome }) => (outcome.outcome === "failed" ? [outcome] : []))[0];
  if (failure !== undefined) {
    return { status: "failed", reason: failure.reason };
  }
  const stoppedAt = ran.find(({ outcome }) => outcome.outcome === "failed");
  if (stoppedAt !== undefined && own.some(({ outcome }) => outcome.outcome === "skipped")) {
    return {
      status: "failed",
      reason: `「${stoppedAt.description}」で反映が止まったため、まだ反映していません`,
    };
  }
  const resourceId = run.resources[RESOURCE_KIND_OF[element.kind]].get(element.id);
  if (resourceId === undefined) {
    return { status: "failed", reason: "反映したリソースが見つかりません" };
  }
  return {
    status: "available",
    resourceId,
    replacedResourceIds: own.flatMap(({ step, outcome }) =>
      step.action === "terminateInstance" && outcome.outcome === "done" ? [step.resourceId] : [],
    ),
  };
};

export const applyReportOf = (
  configuration: PrivateDatabaseConfiguration,
  plan: ApplyPlan,
  run: StepRun,
): PrivateDatabaseApplyResult => {
  const ran = plan.steps.map((step, index) => ({
    step,
    outcome: run.outcomes[index] ?? SKIPPED,
    description: describeStep(step, configuration),
  }));
  return {
    elements: Object.fromEntries(
      configuration.elements.map((element) => [element.id, stateOf(element, ran, run)]),
    ),
    steps: ran.map(({ outcome, description }) => ({ description, ...outcome })),
  };
};

// 今の状態を読めなければ、手順を一つも実行していない
export const unreadReportOf = (
  configuration: PrivateDatabaseConfiguration,
  reason: string,
): PrivateDatabaseApplyResult => ({
  elements: Object.fromEntries(
    configuration.elements.map((element) => [
      element.id,
      { status: "failed", reason: `エミュレーターの今の状態を読めませんでした: ${reason}` },
    ]),
  ),
  steps: [],
});
