import { midpointOf, type Point } from "./geometry.ts";

const CONNECTION_ARROW_ID = "connection-arrow";

export const ConnectionArrowMarker = () => (
  <defs>
    <marker
      id={CONNECTION_ARROW_ID}
      viewBox="0 0 10 10"
      refX="5"
      refY="5"
      markerWidth="7"
      markerHeight="7"
      orient="auto"
    >
      <path d="M0 0L10 5L0 10z" fill="context-stroke" />
    </marker>
  </defs>
);

type ArrowStrokeProps = { from: Point; to: Point; state?: string };

// 線の中ほどに、向きを示す矢印を置く
export const ArrowStroke = ({ from, to, state }: ArrowStrokeProps) => {
  const middle = midpointOf(from, to);
  return (
    <polyline
      className="connection-stroke"
      data-state={state}
      points={`${from.x},${from.y} ${middle.x},${middle.y} ${to.x},${to.y}`}
      markerMid={`url(#${CONNECTION_ARROW_ID})`}
    />
  );
};
