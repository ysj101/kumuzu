import type { ExecutionMode } from "./executionMode.ts";

export type ChallengeKind = "design" | "worldBoss" | "privateDatabase";

// ブラウザ内でまだ通していないお題。通したら、ここから外す
const NOT_YET_IN_BROWSER: Record<ChallengeKind, string | null> = {
  design: null,
  worldBoss: null,
  privateDatabase: null,
};

export const unsupportedReasonOf = (mode: ExecutionMode, kind: ChallengeKind): string | null =>
  mode === "local" ? null : NOT_YET_IN_BROWSER[kind];
