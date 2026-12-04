import { useRef, type PointerEvent } from "react";
import type { Point } from "./geometry.ts";

type Drag = { startX: number; startY: number; origin: Point };

type DragHandlers = {
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
};

// 持ち手に付けると、カードをドラッグで動かせる
export const useCardDrag = (position: Point, onMove: (position: Point) => void): DragHandlers => {
  const drag = useRef<Drag | null>(null);
  const endDrag = () => {
    drag.current = null;
  };
  return {
    onPointerDown: (event) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { startX: event.clientX, startY: event.clientY, origin: position };
    },
    onPointerMove: (event) => {
      if (drag.current !== null) {
        onMove({
          x: drag.current.origin.x + event.clientX - drag.current.startX,
          y: drag.current.origin.y + event.clientY - drag.current.startY,
        });
      }
    },
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
  };
};
