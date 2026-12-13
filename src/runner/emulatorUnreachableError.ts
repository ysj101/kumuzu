import type { AwsBackend } from "./awsBackend.ts";

export class EmulatorUnreachableError extends Error {
  readonly reason: string;
  readonly retryCommand: string;

  constructor(reason: string, backend: AwsBackend) {
    super(
      `${backend.label} に接続できません（${reason}）。${backend.retryCommand} で起動してください`,
    );
    this.name = "EmulatorUnreachableError";
    this.reason = reason;
    this.retryCommand = backend.retryCommand;
  }
}
