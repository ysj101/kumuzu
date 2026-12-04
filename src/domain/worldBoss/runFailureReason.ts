import type { RunFailure } from "./run.ts";

export const runFailureReasonOf = (failure: RunFailure): string =>
  failure.status === "emulatorUnreachable"
    ? `AWS Emulator に接続できません: ${failure.reason}`
    : failure.reason;
