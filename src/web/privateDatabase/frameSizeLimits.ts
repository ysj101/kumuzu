import type { Bounds } from "../design/innermostFrame.ts";
import { FRAME_LAYOUT, INSTANCE_CARD_SIZE, type Size } from "./areaLayout.ts";
import type { AreaFrame } from "./placement.ts";

export type SizeLimits = { min: Size; max: Size };

const NO_LIMIT: Size = { width: Infinity, height: Infinity };

const CHILD_SIZE: Record<AreaFrame["kind"], Size> = {
  vpc: FRAME_LAYOUT.subnet.size,
  subnet: INSTANCE_CARD_SIZE,
};

// 空いていても、見出しと新しく置く中身一つ分は残す。新しい中身が枠からはみ出すと、
// 子が親より大きくなり、面積で最も内側を決める判定が崩れる
const emptyMinimumOf = (kind: AreaFrame["kind"]): Size => {
  const { headerHeight, padding, minWidth } = FRAME_LAYOUT[kind];
  const child = CHILD_SIZE[kind];
  return {
    width: Math.max(minWidth, child.width + padding * 2),
    height: headerHeight + child.height + padding,
  };
};

// 大きさは右下の角で変えるので、左上は動かない。contents は枠の中に置いた枠とカード、
// parentArea は所属先の枠の中身を置ける範囲（VPC には無い）
export const frameSizeLimitsOf = (
  frame: AreaFrame,
  contents: readonly Bounds[],
  parentArea: Bounds | null,
): SizeLimits => {
  const { x, y } = frame.bounds;
  const { padding } = FRAME_LAYOUT[frame.kind];
  const empty = emptyMinimumOf(frame.kind);
  return {
    min: {
      width: Math.max(empty.width, ...contents.map((c) => c.x + c.width + padding - x)),
      height: Math.max(empty.height, ...contents.map((c) => c.y + c.height + padding - y)),
    },
    max:
      parentArea === null
        ? NO_LIMIT
        : {
            width: parentArea.x + parentArea.width - x,
            height: parentArea.y + parentArea.height - y,
          },
  };
};

// 上下限が食い違うときは親の上限を優先する。子が親からはみ出すと最も内側の判定が崩れる
export const clampedSize = (requested: Size, { min, max }: SizeLimits): Size => ({
  width: Math.min(max.width, Math.max(min.width, requested.width)),
  height: Math.min(max.height, Math.max(min.height, requested.height)),
});
