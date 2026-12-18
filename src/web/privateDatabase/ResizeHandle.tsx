import type { KeyboardEvent } from "react";
import type { Point } from "../design/geometry.ts";
import type { DragHandlers } from "./useAreaDrag.ts";

const RESIZE_STEP_PX = 16;

const DELTA_BY_KEY = new Map<string, Point>([
  ["ArrowRight", { x: RESIZE_STEP_PX, y: 0 }],
  ["ArrowLeft", { x: -RESIZE_STEP_PX, y: 0 }],
  ["ArrowDown", { x: 0, y: RESIZE_STEP_PX }],
  ["ArrowUp", { x: 0, y: -RESIZE_STEP_PX }],
]);

type ResizeHandleProps = {
  name: string;
  dragHandlers: DragHandlers;
  onResize: (delta: Point) => void;
};

export const ResizeHandle = ({ name, dragHandlers, onResize }: ResizeHandleProps) => {
  const resizeByKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const delta = DELTA_BY_KEY.get(event.key);
    if (delta === undefined) return;
    // 矢印キーで構成図がスクロールしないようにする
    event.preventDefault();
    onResize(delta);
  };
  return (
    <button
      type="button"
      className="resize-handle"
      aria-label={`${name} の大きさを変える`}
      title="ドラッグするか、矢印キーで大きさを変えます"
      {...dragHandlers}
      onKeyDown={resizeByKey}
    />
  );
};
