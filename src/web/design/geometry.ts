import type { Bounds } from "./innermostFrame.ts";

export const NODE_WIDTH = 232;
const ANCHOR_OFFSET_Y = 30;
export const NODE_HEIGHT_ALLOWANCE = 190;
const CANVAS_MARGIN = 64;

export type Point = { x: number; y: number };
type Positioned = { position: Point };

// 線はカードの見出しの中央どうしを結ぶ。カードの高さは状態で変わるので、下端は基準にしない
export const anchorOf = (node: Positioned): Point => ({
  x: node.position.x + NODE_WIDTH / 2,
  y: node.position.y + ANCHOR_OFFSET_Y,
});

export const centerOf = ({ x, y, width, height }: Bounds): Point => ({
  x: x + width / 2,
  y: y + height / 2,
});

// 中心から相手へ引いた直線と箱の縁の交点。線をカードの文字に重ねない
export const edgePointOf = (box: Bounds, toward: Point): Point => {
  const center = centerOf(box);
  const dx = toward.x - center.x;
  const dy = toward.y - center.y;
  const scale = Math.max(1, (Math.abs(dx) * 2) / box.width, (Math.abs(dy) * 2) / box.height);
  return { x: center.x + dx / scale, y: center.y + dy / scale };
};

export const midpointOf = (from: Point, to: Point): Point => ({
  x: (from.x + to.x) / 2,
  y: (from.y + to.y) / 2,
});

export const canvasSizeOf = (design: {
  nodes: Positioned[];
}): { width: number; height: number } => ({
  width: Math.max(0, ...design.nodes.map((node) => node.position.x + NODE_WIDTH)) + CANVAS_MARGIN,
  height:
    Math.max(0, ...design.nodes.map((node) => node.position.y + NODE_HEIGHT_ALLOWANCE)) +
    CANVAS_MARGIN,
});
