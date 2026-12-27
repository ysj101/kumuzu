import { activeRuntime } from "./runtime/activeRuntime.ts";
import { createChallengeExecution } from "./runtime/challengeExecution.ts";

export const challengeExecution = (challengeId: string) =>
  createChallengeExecution(activeRuntime(), challengeId);
