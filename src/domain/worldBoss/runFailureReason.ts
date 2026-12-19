import type { RunFailure } from "./run.ts";

// 観測記録に残す理由。ローカルのエミュレーターにもブラウザ内の Wasm にも使うので、どちらとも書かない
export const runFailureReasonOf = (failure: RunFailure): string =>
  failure.status === "emulatorUnreachable"
    ? `AWS に接続できません: ${failure.reason}`
    : failure.reason;
