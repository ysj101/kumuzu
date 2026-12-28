import type { ReactNode } from "react";
import { ConnectionArrowMarker } from "./ConnectionArrow.tsx";

type Props = {
  size: { width: number; height: number };
  strokes: ReactNode;
  children: ReactNode;
};

export function CanvasSurface({ size, strokes, children }: Props) {
  return (
    <div className="canvas-scroll">
      <div className="canvas" style={{ minWidth: size.width, minHeight: size.height }}>
        <svg
          className="connection-layer"
          width={size.width}
          height={size.height}
          aria-hidden="true"
        >
          <ConnectionArrowMarker />
          {strokes}
        </svg>
        {children}
      </div>
    </div>
  );
}
