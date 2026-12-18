import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Point } from "./geometry.ts";

export type Gesture = {
  id: number;
  source: HTMLElement;
  canvas: HTMLElement;
  start: Point;
  pointer: Point;
};

const edgeStep = (value: number, start: number, end: number) =>
  value < start + 32 ? -8 : value > end - 32 ? 8 : 0;

// パレットと接続の両方で、同じしきい値・中断・自動スクロールを使う。
export function useCanvasDrag(onDrop: (gesture: Gesture) => void, onClick: () => void) {
  const gesture = useRef<Gesture | null>(null);
  const [drag, setDrag] = useState<Gesture | null>(null);
  // ドロップ後にブラウザが発火する click で、接続待ちや二重配置が起きないようにする。
  const suppressClick = useRef(false);
  const cancel = () => {
    gesture.current = null;
    setDrag(null);
  };
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel();
    };
    window.addEventListener("keydown", escape);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("keydown", escape);
      window.removeEventListener("blur", cancel);
    };
  }, [dragging]);
  useEffect(() => {
    const current = gesture.current;
    if (!dragging || !current) return;
    const viewport = current.canvas.parentElement;
    if (!viewport) return;
    let frame: number;
    let last: Point | null = null;
    let lastBounds: DOMRect | null = null;
    const update = () => {
      if (gesture.current !== current) return;
      const { pointer, canvas } = current;
      const bounds = viewport.getBoundingClientRect();
      const rect = canvas.getBoundingClientRect();
      if (last !== pointer || lastBounds?.x !== rect.x || lastBounds.y !== rect.y) {
        setDrag({ ...current });
        last = pointer;
        lastBounds = rect;
      }
      if (
        pointer.x >= bounds.left &&
        pointer.x <= bounds.right &&
        pointer.y >= bounds.top &&
        pointer.y <= bounds.bottom
      ) {
        viewport.scrollBy(
          edgeStep(pointer.x, bounds.left, bounds.right),
          edgeStep(pointer.y, bounds.top, bounds.bottom),
        );
      }
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [dragging]);

  const begin = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !event.isPrimary || gesture.current) return;
    const handle = event.currentTarget;
    const canvas = handle.closest(".design-area")?.querySelector<HTMLElement>(".canvas");
    const source = handle.closest<HTMLElement>("[data-node-id]") ?? handle;
    if (!canvas) return;
    handle.setPointerCapture(event.pointerId);
    suppressClick.current = false;
    const start = { x: event.clientX, y: event.clientY };
    gesture.current = { id: event.pointerId, source, canvas, start, pointer: start };
  };
  const move = (event: PointerEvent<HTMLElement>) => {
    const current = gesture.current;
    if (current?.id !== event.pointerId) return;
    current.pointer = { x: event.clientX, y: event.clientY };
    if (
      !suppressClick.current &&
      Math.hypot(event.clientX - current.start.x, event.clientY - current.start.y) >= 6
    ) {
      suppressClick.current = true;
      setDrag({ ...current });
    }
  };
  const finish = (event: PointerEvent<HTMLElement>) => {
    const current = gesture.current;
    if (current?.id !== event.pointerId) return;
    cancel();
    if (!suppressClick.current) return;
    onDrop({ ...current, pointer: { x: event.clientX, y: event.clientY } });
  };
  const interrupt = (event: PointerEvent<HTMLElement>) => {
    if (gesture.current?.id === event.pointerId) cancel();
  };
  const handlers = {
    onPointerDown: begin,
    onPointerMove: move,
    onPointerUp: finish,
    onPointerCancel: interrupt,
    onLostPointerCapture: interrupt,
  };
  return {
    drag,
    handlers,
    activate: (event: React.MouseEvent) => {
      if (event.detail === 0 || !suppressClick.current) onClick();
    },
  };
}
