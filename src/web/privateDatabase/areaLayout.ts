import type {
  ConfigurationElement,
  PrivateDatabaseConfiguration,
} from "../../domain/privateDatabase/configuration.ts";
import type { Point } from "../design/geometry.ts";
import type { Bounds } from "../design/innermostFrame.ts";
import type { AreaFrame, ElementKind } from "./placement.ts";

export type Size = { width: number; height: number };
type FrameLayout = { size: Size; headerHeight: number; padding: number; minWidth: number };

export const INSTANCE_CARD_SIZE: Size = { width: 192, height: 128 };

// size は中に置く枠やカードが二つ横に並び、見出しの下に収まる大きさ。
// minWidth は「ここに置く」まで出た見出しが折り返さず、名前の欄も読める幅
export const FRAME_LAYOUT: Record<AreaFrame["kind"], FrameLayout> = {
  vpc: { size: { width: 896, height: 340 }, headerHeight: 56, padding: 16, minWidth: 448 },
  subnet: { size: { width: 424, height: 252 }, headerHeight: 84, padding: 12, minWidth: 320 },
};

const SLOT_GAP = 16;
const CANVAS_PADDING = 24;
const CANVAS_MARGIN = 64;

export const sizeOf = (kind: ElementKind): Size =>
  kind === "ec2Instance" ? INSTANCE_CARD_SIZE : FRAME_LAYOUT[kind].size;

export const boundsOf = (element: ConfigurationElement): Bounds =>
  element.kind === "ec2Instance" ? { ...element.position, ...INSTANCE_CARD_SIZE } : element.bounds;

// 中身は見出しに重ねない。見出しには名前や切り替えがあり、隠すと操作できなくなる
export const contentAreaOf = ({ kind, bounds }: AreaFrame): Bounds => {
  const { headerHeight, padding } = FRAME_LAYOUT[kind];
  return {
    x: bounds.x + padding,
    y: bounds.y + headerHeight,
    width: bounds.width - padding * 2,
    height: bounds.height - headerHeight - padding,
  };
};

export const centeredAt = (point: Point, { width, height }: Size): Bounds => ({
  x: point.x - width / 2,
  y: point.y - height / 2,
  width,
  height,
});

export const translated = (bounds: Bounds, delta: Point): Bounds => ({
  ...bounds,
  x: bounds.x + delta.x,
  y: bounds.y + delta.y,
});

const clampAxis = (start: number, length: number, areaStart: number, areaLength: number) =>
  Math.max(areaStart, Math.min(start, areaStart + areaLength - length));

export const clampedInto = (bounds: Bounds, area: Bounds): Bounds => ({
  ...bounds,
  x: clampAxis(bounds.x, bounds.width, area.x, area.width),
  y: clampAxis(bounds.y, bounds.height, area.y, area.height),
});

export const clampedToCanvas = (bounds: Bounds): Bounds => ({
  ...bounds,
  x: Math.max(0, bounds.x),
  y: Math.max(0, bounds.y),
});

const overlaps = (a: Bounds, b: Bounds): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const slotCount = (areaLength: number, length: number): number =>
  Math.max(1, Math.floor((areaLength + SLOT_GAP) / (length + SLOT_GAP)));

// 枠の中を左上から詰めて、既存の中身と重ならない最初の場所。空きがなければ先頭に重ねる
export const freeSlotIn = (area: Bounds, size: Size, taken: readonly Bounds[]): Bounds => {
  const columns = slotCount(area.width, size.width);
  const slots = Array.from({ length: columns * slotCount(area.height, size.height) }, (_, i) => ({
    x: area.x + (i % columns) * (size.width + SLOT_GAP),
    y: area.y + Math.floor(i / columns) * (size.height + SLOT_GAP),
    ...size,
  }));
  return (
    slots.find((slot) => !taken.some((other) => overlaps(slot, other))) ?? {
      x: area.x,
      y: area.y,
      ...size,
    }
  );
};

// VPC はいちばん下の枠のさらに下に置く。上に積むと既存の枠と重なる
export const nextVpcSlot = (configuration: PrivateDatabaseConfiguration): Bounds => {
  const bottoms = configuration.elements.map((element) => {
    const { y, height } = boundsOf(element);
    return y + height + SLOT_GAP;
  });
  return {
    x: CANVAS_PADDING,
    y: Math.max(CANVAS_PADDING, ...bottoms),
    ...FRAME_LAYOUT.vpc.size,
  };
};

export const canvasSizeOf = (configuration: PrivateDatabaseConfiguration): Size => {
  const all = configuration.elements.map(boundsOf);
  return {
    width: Math.max(0, ...all.map(({ x, width }) => x + width)) + CANVAS_MARGIN,
    height: Math.max(0, ...all.map(({ y, height }) => y + height)) + CANVAS_MARGIN,
  };
};
