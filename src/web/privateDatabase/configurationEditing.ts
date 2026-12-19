import {
  WITHOUT_CONNECTIONS,
  connectionRouteOf,
  isEc2Instance,
  type ConfigurationElement,
  type Connection,
  type ConnectionSource,
  type Ec2Instance,
  type PrivateDatabaseConfiguration,
  type Subnet,
  type Vpc,
} from "../../domain/privateDatabase/configuration.ts";
import { firstFreeLabel } from "../../domain/defaultLabel.ts";
import { nextSubnetCidrBlock } from "../../domain/privateDatabase/subnetCidrBlock.ts";
import type { Point } from "../design/geometry.ts";
import type { Bounds } from "../design/innermostFrame.ts";
import {
  boundsOf,
  centeredAt,
  clampedInto,
  clampedToCanvas,
  contentAreaOf,
  freeSlotIn,
  internetBoundsOf,
  INTERNET_MARK_SIZE,
  nextOutsideSlot,
  sizeOf,
  translated,
} from "./areaLayout.ts";
import { clampedSize, frameSizeLimitsOf } from "./frameSizeLimits.ts";
import {
  instancePlacementAt,
  internetPlacementAt,
  INTERNET_MARK_ID,
  isAreaFrame,
  refused,
  subnetMovePlacementAt,
  subnetPlacementAt,
  vpcPlacementAt,
  type AreaFrame,
  type ElementKind,
  type PaletteKind,
  type Refusal,
} from "./placement.ts";

type Configuration = PrivateDatabaseConfiguration;
export const EMPTY_CONFIGURATION: PrivateDatabaseConfiguration = {
  elements: [],
  ...WITHOUT_CONNECTIONS,
  internet: { position: { x: 16, y: 12 } },
};

export type PlacementEdit = { placed: true; configuration: Configuration } | Refusal;

const DEFAULT_LABEL_STEM: Record<ElementKind, string> = {
  vpc: "vpc",
  subnet: "subnet",
  ec2Instance: "server",
};

const defaultLabelOf = (configuration: Configuration, kind: ElementKind): string =>
  firstFreeLabel(
    DEFAULT_LABEL_STEM[kind],
    configuration.elements.map((element) => element.label),
  );

export const parentIdOf = (element: ConfigurationElement): string | null => {
  switch (element.kind) {
    case "vpc":
      return null;
    case "subnet":
      return element.vpcId;
    case "ec2Instance":
      return element.subnetId;
  }
};

const childrenOf = (configuration: Configuration, id: string): ConfigurationElement[] =>
  configuration.elements.filter((element) => parentIdOf(element) === id);

export const withDescendants = (configuration: Configuration, id: string): Set<string> =>
  new Set([
    id,
    ...childrenOf(configuration, id).flatMap((child) => [
      ...withDescendants(configuration, child.id),
    ]),
  ]);

const NOTHING_EXCLUDED: ReadonlySet<string> = new Set();

// 動かしている枠と、その中の枠は落とし先にならない
const framesOf = (configuration: Configuration, excluded = NOTHING_EXCLUDED): AreaFrame[] =>
  configuration.elements.filter(isAreaFrame).filter((frame) => !excluded.has(frame.id));

const withElements = (
  configuration: Configuration,
  elements: ConfigurationElement[],
): Configuration => ({ ...configuration, elements });

const placedWith = (
  configuration: Configuration,
  elements: ConfigurationElement[],
): PlacementEdit => ({
  placed: true,
  configuration: withElements(configuration, elements),
});

const added = (configuration: Configuration, element: ConfigurationElement): PlacementEdit =>
  placedWith(configuration, [...configuration.elements, element]);

const placeVpc = (configuration: Configuration, id: string, point: Point): PlacementEdit => {
  const placement = vpcPlacementAt(framesOf(configuration), point);
  if (!placement.placed) return placement;
  const bounds = clampedToCanvas(centeredAt(point, sizeOf("vpc")));
  if (configuration.internet) {
    const mark = internetBoundsOf(configuration.internet);
    if (
      bounds.x < mark.x + mark.width &&
      bounds.x + bounds.width > mark.x &&
      bounds.y < mark.y + mark.height &&
      bounds.y + bounds.height > mark.y
    )
      bounds.y = mark.y + mark.height + 16;
  }
  return added(configuration, {
    kind: "vpc",
    id,
    label: defaultLabelOf(configuration, "vpc"),
    bounds,
  });
};

const placeSubnet = (configuration: Configuration, id: string, point: Point): PlacementEdit => {
  const placement = subnetPlacementAt(framesOf(configuration), point);
  if (!placement.placed) return placement;
  const vpc = placement.parent;
  const assignment = nextSubnetCidrBlock(configuration, vpc.id);
  if (!assignment.assigned) return refused(assignment.reason);
  return added(configuration, {
    kind: "subnet",
    id,
    label: defaultLabelOf(configuration, "subnet"),
    bounds: clampedInto(centeredAt(point, sizeOf("subnet")), contentAreaOf(vpc)),
    vpcId: vpc.id,
    cidrBlock: assignment.cidrBlock,
    routesToInternet: false,
  });
};

const placeInstance = (configuration: Configuration, id: string, point: Point): PlacementEdit => {
  const placement = instancePlacementAt(framesOf(configuration), point);
  if (!placement.placed) return placement;
  const subnet = placement.parent;
  const { x, y } = clampedInto(centeredAt(point, sizeOf("ec2Instance")), contentAreaOf(subnet));
  return added(configuration, {
    kind: "ec2Instance",
    id,
    label: defaultLabelOf(configuration, "ec2Instance"),
    position: { x, y },
    subnetId: subnet.id,
    publicIp: false,
  });
};

const withInternetAt = (configuration: Configuration, bounds: Bounds): PlacementEdit => {
  const { x, y } = clampedToCanvas(bounds);
  return { placed: true, configuration: { ...configuration, internet: { position: { x, y } } } };
};

const placeInternet = (
  configuration: Configuration,
  _unusedId: string,
  point: Point,
): PlacementEdit => {
  if (configuration.internet !== null) {
    return refused("インターネットは構成図に一つだけ置けます");
  }
  const placement = internetPlacementAt(framesOf(configuration), point);
  if (!placement.placed) return placement;
  return withInternetAt(configuration, centeredAt(point, INTERNET_MARK_SIZE));
};

const PLACE_BY_KIND: Record<
  PaletteKind,
  (configuration: Configuration, id: string, point: Point) => PlacementEdit
> = {
  vpc: placeVpc,
  subnet: placeSubnet,
  ec2Instance: placeInstance,
  internet: placeInternet,
};

// 所属は落とした点で決めて書き込む。検査や反映が見るのは座標ではなく、この所属
export const placeElement = (
  configuration: Configuration,
  id: string,
  kind: PaletteKind,
  point: Point,
): PlacementEdit => PLACE_BY_KIND[kind](configuration, id, point);

// ドラッグを使わずに置くときの落とし先。親の中の空いている場所の中心
export const dropPointFor = (
  configuration: Configuration,
  kind: PaletteKind,
  parent: AreaFrame | null,
): Point => {
  const slot =
    parent === null
      ? nextOutsideSlot(configuration, sizeOf(kind))
      : freeSlotIn(
          contentAreaOf(parent),
          sizeOf(kind),
          childrenOf(configuration, parent.id).map(boundsOf),
        );
  return { x: slot.x + slot.width / 2, y: slot.y + slot.height / 2 };
};

const translatedElement = (element: ConfigurationElement, delta: Point): ConfigurationElement =>
  element.kind === "ec2Instance"
    ? {
        ...element,
        position: { x: element.position.x + delta.x, y: element.position.y + delta.y },
      }
    : { ...element, bounds: translated(element.bounds, delta) };

const shiftedFrame = (configuration: Configuration, frame: AreaFrame, next: Bounds) => {
  const delta = { x: next.x - frame.bounds.x, y: next.y - frame.bounds.y };
  const moving = withDescendants(configuration, frame.id);
  return placedWith(
    configuration,
    configuration.elements.map((element) =>
      moving.has(element.id) ? translatedElement(element, delta) : element,
    ),
  );
};

type Move<E> = (
  configuration: Configuration,
  element: E,
  delta: Point,
  point: Point,
) => PlacementEdit;

const moveVpc: Move<Vpc> = (configuration, vpc, delta, point) => {
  const placement = vpcPlacementAt(
    framesOf(configuration, withDescendants(configuration, vpc.id)),
    point,
  );
  if (!placement.placed) return placement;
  return shiftedFrame(configuration, vpc, clampedToCanvas(translated(vpc.bounds, delta)));
};

const moveSubnet: Move<Subnet> = (configuration, subnet, delta, point) => {
  const frames = framesOf(configuration, withDescendants(configuration, subnet.id));
  const placement = subnetMovePlacementAt(frames, point, subnet);
  if (!placement.placed) return placement;
  const area = contentAreaOf(placement.parent);
  return shiftedFrame(configuration, subnet, clampedInto(translated(subnet.bounds, delta), area));
};

const moveInstance: Move<Ec2Instance> = (configuration, instance, delta, point) => {
  const placement = instancePlacementAt(framesOf(configuration), point);
  if (!placement.placed) return placement;
  const subnet = placement.parent;
  const { x, y } = clampedInto(translated(boundsOf(instance), delta), contentAreaOf(subnet));
  return placedWith(
    configuration,
    configuration.elements.map((element) =>
      element.id === instance.id
        ? { ...instance, position: { x, y }, subnetId: subnet.id }
        : element,
    ),
  );
};

const moveInternet = (configuration: Configuration, delta: Point, point: Point): PlacementEdit => {
  const { internet } = configuration;
  if (internet === null) return { placed: true, configuration };
  const placement = internetPlacementAt(framesOf(configuration), point);
  if (!placement.placed) return placement;
  return withInternetAt(configuration, translated(internetBoundsOf(internet), delta));
};

// 落とした点で所属を決め直す。断ったときは構成を変えない
export const moveElement = (
  configuration: Configuration,
  id: string,
  delta: Point,
  point: Point,
): PlacementEdit => {
  if (id === INTERNET_MARK_ID) return moveInternet(configuration, delta, point);
  const element = configuration.elements.find((candidate) => candidate.id === id);
  switch (element?.kind) {
    case undefined:
      return { placed: true, configuration };
    case "vpc":
      return moveVpc(configuration, element, delta, point);
    case "subnet":
      return moveSubnet(configuration, element, delta, point);
    case "ec2Instance":
      return moveInstance(configuration, element, delta, point);
  }
};

// 右下の角を delta だけ動かす。中身の位置と所属は変えない
export const resizeFrameBy = (
  configuration: Configuration,
  id: string,
  delta: Point,
): Configuration => {
  const frames = framesOf(configuration);
  const frame = frames.find((candidate) => candidate.id === id);
  if (frame === undefined) return configuration;
  const parent = frames.find((candidate) => candidate.id === parentIdOf(frame));
  const limits = frameSizeLimitsOf(
    frame,
    childrenOf(configuration, id).map(boundsOf),
    parent === undefined ? null : contentAreaOf(parent),
  );
  const { width, height } = frame.bounds;
  const size = clampedSize({ width: width + delta.x, height: height + delta.y }, limits);
  return withElements(
    configuration,
    configuration.elements.map((element) =>
      element.id === id ? { ...frame, bounds: { ...frame.bounds, ...size } } : element,
    ),
  );
};

export const renameElement = (
  configuration: Configuration,
  id: string,
  label: string,
): Configuration =>
  withElements(
    configuration,
    configuration.elements.map((element) =>
      element.id === id ? { ...element, label: label.trim() } : element,
    ),
  );

export const setPublicIp = (
  configuration: Configuration,
  instanceId: string,
  publicIp: boolean,
): Configuration =>
  withElements(
    configuration,
    configuration.elements.map((element) =>
      element.kind === "ec2Instance" && element.id === instanceId
        ? { ...element, publicIp }
        : element,
    ),
  );

export const setRoutesToInternet = (
  configuration: Configuration,
  subnetId: string,
  routesToInternet: boolean,
): Configuration =>
  withElements(
    configuration,
    configuration.elements.map((element) =>
      element.kind === "subnet" && element.id === subnetId
        ? { ...element, routesToInternet }
        : element,
    ),
  );

// 枠を外すと、中に置いた枠とカードも一緒に外れる。所属先の無い要素も、外した EC2 への接続も構成に残せない
export const removeElement = (configuration: Configuration, id: string): Configuration => {
  const removed = withDescendants(configuration, id);
  return {
    ...configuration,
    elements: configuration.elements.filter((element) => !removed.has(element.id)),
    connections: configuration.connections.filter(
      ({ from, to }) => !removed.has(to) && !(from.kind === "ec2Instance" && removed.has(from.id)),
    ),
  };
};

// インターネットを外すと、インターネットからの接続も外れる
export const removeInternet = (configuration: Configuration): Configuration => ({
  ...configuration,
  internet: null,
  connections: configuration.connections.filter(({ from }) => from.kind !== "internet"),
});

export const sourceNodeIdOf = (source: ConnectionSource): string =>
  source.kind === "internet" ? INTERNET_MARK_ID : source.id;

const INSTANCE_TARGET_ONLY = "矢印の先は EC2 インスタンスにします";

const isInstanceIn = (configuration: Configuration, nodeId: string): boolean =>
  configuration.elements.filter(isEc2Instance).some(({ id }) => id === nodeId);

type ArrowEnds = { from: ConnectionSource; to: string };
export type ArrowPlacement = { placed: true; ends: ArrowEnds } | Refusal;

// 構成図の中で指した端を、構成の送り元・送り先に直す。ポートを選ぶ前に断れるものはここで断る
export const arrowEndsOf = (
  configuration: Configuration,
  fromNodeId: string,
  toNodeId: string,
): ArrowPlacement => {
  if (!isInstanceIn(configuration, toNodeId)) {
    return refused(INSTANCE_TARGET_ONLY);
  }
  if (fromNodeId === INTERNET_MARK_ID) {
    return configuration.internet === null
      ? refused("インターネットを置いてから、インターネットからの矢印を引きます")
      : { placed: true, ends: { from: { kind: "internet" }, to: toNodeId } };
  }
  if (fromNodeId === toNodeId) {
    return refused("EC2 インスタンスから自分へは矢印を引けません");
  }
  if (!isInstanceIn(configuration, fromNodeId)) {
    return refused("矢印の元は EC2 インスタンスかインターネットにします");
  }
  return { placed: true, ends: { from: { kind: "ec2Instance", id: fromNodeId }, to: toNodeId } };
};

export const connectElements = (
  configuration: Configuration,
  id: string,
  fromNodeId: string,
  toNodeId: string,
  port: number,
): PlacementEdit => {
  const attempt = arrowEndsOf(configuration, fromNodeId, toNodeId);
  if (!attempt.placed) return attempt;
  const connection: Connection = { id, ...attempt.ends, port };
  if (
    configuration.connections.some(
      (other) => connectionRouteOf(other) === connectionRouteOf(connection),
    )
  ) {
    return refused(`同じ送り元・送り先で、ポート ${port} の矢印はすでにあります`);
  }
  return {
    placed: true,
    configuration: { ...configuration, connections: [...configuration.connections, connection] },
  };
};

export const removeConnection = (configuration: Configuration, id: string): Configuration => ({
  ...configuration,
  connections: configuration.connections.filter((connection) => connection.id !== id),
});
