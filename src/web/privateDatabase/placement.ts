import type {
  ConfigurationElement,
  Ec2Instance,
  Subnet,
  Vpc,
} from "../../domain/privateDatabase/configuration.ts";
import type { Point } from "../design/geometry.ts";
import { innermostFrameAt } from "../design/innermostFrame.ts";

export type ElementKind = ConfigurationElement["kind"];
export type AreaFrame = Vpc | Subnet;

export const ELEMENT_KINDS: ElementKind[] = ["vpc", "subnet", "ec2Instance"];

export const ELEMENT_KIND_LABEL: Record<ElementKind, string> = {
  vpc: "VPC",
  subnet: "サブネット",
  ec2Instance: "EC2 インスタンス",
};

export type Refusal = { placed: false; reason: string };
export type Placement<Parent> = { placed: true; parent: Parent } | Refusal;

export const refused = (reason: string): Refusal => ({ placed: false, reason });

export type ChildKind = Exclude<ElementKind, "vpc">;
export const PARENT_KIND: Record<ChildKind, AreaFrame["kind"]> = {
  subnet: "vpc",
  ec2Instance: "subnet",
};

export const isAreaFrame = (element: ConfigurationElement): element is AreaFrame =>
  element.kind !== "ec2Instance";

export const isVpc = (element: ConfigurationElement): element is Vpc => element.kind === "vpc";

export const isInstance = (element: ConfigurationElement): element is Ec2Instance =>
  element.kind === "ec2Instance";

export const vpcPlacementAt = (frames: readonly AreaFrame[], point: Point): Placement<null> =>
  innermostFrameAt(frames, point) === undefined
    ? { placed: true, parent: null }
    : refused("VPC はほかの VPC の外に置きます");

export const subnetPlacementAt = (frames: readonly AreaFrame[], point: Point): Placement<Vpc> => {
  const frame = innermostFrameAt(frames, point);
  if (frame?.kind === "vpc") {
    return { placed: true, parent: frame };
  }
  return refused(
    frame?.kind === "subnet"
      ? "サブネットはほかのサブネットの中には置けません"
      : "サブネットは VPC の中に置きます",
  );
};

export const instancePlacementAt = (
  frames: readonly AreaFrame[],
  point: Point,
): Placement<Subnet> => {
  const frame = innermostFrameAt(frames, point);
  return frame?.kind === "subnet"
    ? { placed: true, parent: frame }
    : refused("EC2 インスタンスはサブネットの中に置きます");
};

// アドレス範囲は置いた VPC の中で割り当てたので、別の VPC へは移せない
export const subnetMovePlacementAt = (
  frames: readonly AreaFrame[],
  point: Point,
  subnet: Subnet,
): Placement<Vpc> => {
  const placement = subnetPlacementAt(frames, point);
  if (placement.placed && placement.parent.id !== subnet.vpcId) {
    return refused("サブネットは、置いた VPC の中でだけ動かせます");
  }
  return placement;
};
