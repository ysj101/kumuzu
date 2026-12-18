import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import type { Point } from "../design/geometry.ts";
import type { ElementKind } from "./placement.ts";

export type DragSubject =
  | { action: "place"; kind: ElementKind }
  | { action: "move"; id: string }
  | { action: "resize"; id: string };

// 座標は構成図の左上を原点にする。ドラッグ中に構成図がスクロールしても、ずれを含めて測れる
export type AreaDrag = { subject: DragSubject; start: Point; pointer: Point };

type Gesture = AreaDrag & { pointerId: number; startClient: Point; dragging: boolean };

export type DragHandlers = {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: PointerEvent<HTMLElement>) => void;
  onLostPointerCapture: (event: PointerEvent<HTMLElement>) => void;
};

// これより短い動きはクリックとして扱い、パレットの「押して置く」と区別する
const DRAG_THRESHOLD_PX = 6;

const clientPointOf = (event: PointerEvent<HTMLElement>): Point => ({
  x: event.clientX,
  y: event.clientY,
});

const isInside = (rect: DOMRect | undefined, { x, y }: Point): boolean =>
  rect !== undefined && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

export const useAreaDrag = (
  canvas: RefObject<HTMLDivElement | null>,
  onDrop: (drag: AreaDrag) => void,
) => {
  const gesture = useRef<Gesture | null>(null);
  const draggedSincePress = useRef(false);
  const [drag, setDrag] = useState<AreaDrag | null>(null);
  const cancel = () => {
    gesture.current = null;
    setDrag(null);
  };
  const toCanvas = (client: Point): Point => {
    const rect = canvas.current?.getBoundingClientRect();
    return rect ? { x: client.x - rect.left, y: client.y - rect.top } : client;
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

  const ownGesture = (event: PointerEvent<HTMLElement>): Gesture | null =>
    gesture.current?.pointerId === event.pointerId ? gesture.current : null;

  const handlersFor = (subject: DragSubject): DragHandlers => ({
    onPointerDown: (event) => {
      if (event.button !== 0 || !event.isPrimary || gesture.current) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      draggedSincePress.current = false;
      const startClient = clientPointOf(event);
      const start = toCanvas(startClient);
      gesture.current = {
        subject,
        start,
        pointer: start,
        pointerId: event.pointerId,
        startClient,
        dragging: false,
      };
    },
    onPointerMove: (event) => {
      const current = ownGesture(event);
      if (current === null) return;
      const client = clientPointOf(event);
      const moved = Math.hypot(client.x - current.startClient.x, client.y - current.startClient.y);
      if (!current.dragging && moved < DRAG_THRESHOLD_PX) return;
      current.dragging = true;
      draggedSincePress.current = true;
      setDrag({ subject, start: current.start, pointer: toCanvas(client) });
    },
    onPointerUp: (event) => {
      const current = ownGesture(event);
      if (current === null) return;
      cancel();
      const client = clientPointOf(event);
      // 置く・動かすは、構成図の外で離したときにやめたものとして扱う。
      // 大きさは上下限で止まるので、外まで引いて離しても、止まった大きさにする
      const viewport = canvas.current?.parentElement?.getBoundingClientRect();
      const kept = subject.action === "resize" || isInside(viewport, client);
      if (current.dragging && kept) {
        onDrop({ subject, start: current.start, pointer: toCanvas(client) });
      }
    },
    onPointerCancel: (event) => {
      if (ownGesture(event) !== null) cancel();
    },
    onLostPointerCapture: (event) => {
      if (ownGesture(event) !== null) cancel();
    },
  });

  return { drag, handlersFor, wasDragged: () => draggedSincePress.current };
};
