import type {
  ConfigurationElement,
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

// インターネットの印は要素ではないので ID を持たない。矢印の端や、届くかを確かめる送り元として指すために使う。
// 要素の ID は英小文字と数字だけなので、この ID とは重ならない
export const INTERNET_MARK_ID = "internet-mark";

export type PaletteKind = ElementKind | "internet";

export const PALETTE_KINDS: PaletteKind[] = [...ELEMENT_KINDS, "internet"];

export const PALETTE_KIND_LABEL: Record<PaletteKind, string> = {
  ...ELEMENT_KIND_LABEL,
  internet: "インターネット",
};

export type Refusal = { placed: false; reason: string };
export type Placement<Parent> = { placed: true; parent: Parent } | Refusal;

export const refused = (reason: string): Refusal => ({ placed: false, reason });

export type ChildKind = Exclude<ElementKind, "vpc">;
export const PARENT_KIND: Record<ChildKind, AreaFrame["kind"]> = {
  subnet: "vpc",
  ec2Instance: "subnet",
};

export const isChildKind = (kind: PaletteKind): kind is ChildKind => kind in PARENT_KIND;

export const isAreaFrame = (element: ConfigurationElement): element is AreaFrame =>
  element.kind !== "ec2Instance";

const outsideFramesAt = (
  frames: readonly AreaFrame[],
  point: Point,
  reason: string,
): Placement<null> =>
  innermostFrameAt(frames, point) === undefined ? { placed: true, parent: null } : refused(reason);

export const vpcPlacementAt = (frames: readonly AreaFrame[], point: Point): Placement<null> =>
  outsideFramesAt(frames, point, "VPC はほかの VPC の外に置きます");

export const internetPlacementAt = (frames: readonly AreaFrame[], point: Point): Placement<null> =>
  outsideFramesAt(frames, point, "インターネットは VPC の外に置きます");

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
