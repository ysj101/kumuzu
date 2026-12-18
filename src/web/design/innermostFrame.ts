import type { Point } from "./geometry.ts";

export type Bounds = { x: number; y: number; width: number; height: number };
export type Frame = { id: string; bounds: Bounds };

// 枠線は枠の一部として描かれているので、線の上の点も枠の中に数える
const containsPoint = ({ x, y, width, height }: Bounds, point: Point): boolean =>
  point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height;

const areaOf = ({ width, height }: Bounds): number => width * height;

// 入れ子の枠は外側より小さいので、面積の小さい方が内側になる。並び順に頼らない。
// 同じ面積で重なるときは、あとから描く（一覧の後ろの）枠が上に見えるので、そちらを選ぶ
export const innermostFrameAt = <F extends Frame>(
  frames: readonly F[],
  point: Point,
): F | undefined =>
  frames
    .filter((frame) => containsPoint(frame.bounds, point))
    .reduce<F | undefined>(
      (innermost, frame) =>
        innermost === undefined || areaOf(frame.bounds) <= areaOf(innermost.bounds)
          ? frame
          : innermost,
      undefined,
    );
