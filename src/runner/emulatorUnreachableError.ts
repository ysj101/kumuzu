import { EMULATOR_START_COMMAND } from "../emulator/location.ts";

export class EmulatorUnreachableError extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(
      `AWS Emulator に接続できません（${reason}）。${EMULATOR_START_COMMAND} で起動してください`,
    );
    this.name = "EmulatorUnreachableError";
    this.reason = reason;
  }
}
