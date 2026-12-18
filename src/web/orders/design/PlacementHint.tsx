import { useLayoutEffect, useRef, useState } from "react";
import { NODE_WIDTH, type Point } from "../../design/geometry.ts";
import { ServiceGlyph } from "../../design/ServiceGlyph.tsx";
import type { ServiceKind } from "../../../domain/orders/design.ts";

export function usePlacement(kind?: ServiceKind) {
  const ref = useRef<HTMLElement>(null);
  const [bounds, setBounds] = useState({ width: 0, start: 0 });
  useLayoutEffect(() => {
    const area = ref.current;
    const surface = area?.querySelector(".canvas-scroll");
    const source = area?.querySelector(".palette-item[data-highlight=true]");
    if (!kind || !source || !surface) return;
    surface.scrollTo(0, 0);
    const measure = () => {
      const button = source.getBoundingClientRect();
      setBounds({
        width: surface.clientWidth,
        start: button.left + button.width / 2 - surface.getBoundingClientRect().left,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(surface);
    observer.observe(source);
    return () => observer.disconnect();
  }, [kind]);
  const { width, start } = bounds;
  const stacked = width < 790;
  const queue = kind === "sqsQueue";
  const position = {
    x:
      queue && !stacked
        ? Math.min(520, width - NODE_WIDTH - 64)
        : Math.max(8, Math.min(32, width - NODE_WIDTH - 64)),
    y: queue && stacked ? 430 : 104,
  };
  return { ref, position, start, width };
}

type Props = {
  kind: ServiceKind;
  position: Point;
  start: number;
  width: number;
  onPlace: () => void;
};
export function PlacementHint({ kind, position, start, width, onPlace }: Props) {
  const { x, y } = position;
  const end = x + NODE_WIDTH / 2;
  const path =
    y > 104
      ? `M ${start} 8 Q ${start} 60 ${width - 26} 60 L ${width - 26} ${y - 105} C ${width - 26} ${y - 42} ${end} ${y - 90} ${end} ${y - 13}`
      : `M ${start} 8 C ${start} 78 ${end} ${y - 88} ${end} ${y - 13}`;
  return (
    <>
      <svg className="guide-arrow" width={width} height={y} aria-hidden="true">
        <path d={path} />
        <path d={`M ${end - 12} ${y - 26} L ${end} ${y - 12} L ${end + 12} ${y - 26}`} />
      </svg>
      <button
        type="button"
        className="guide-placement"
        style={{ left: x, top: y, width: NODE_WIDTH }}
        onClick={onPlace}
      >
        <ServiceGlyph kind={kind} sizePx={40} />
        <strong>ここに配置</strong>
        <span>{kind === "snsTopic" ? "注文の発信元" : "配送担当の受け取り箱"}</span>
      </button>
    </>
  );
}
