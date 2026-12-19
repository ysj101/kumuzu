import { browserEngine } from "../browserAws/engine.ts";
import { EMULATOR_ENDPOINT, EMULATOR_START_COMMAND } from "../emulator/emulatorAddress.ts";

// 実行部が操作する AWS の模倣。届かないときの案内は、それがどこで動いているかで変わる
export type AwsBackend = { label: string; endpoint: string; retryCommand: string };

export const LOCAL_EMULATOR_BACKEND: AwsBackend = {
  label: "AWS Emulator",
  endpoint: EMULATOR_ENDPOINT,
  retryCommand: EMULATOR_START_COMMAND,
};

export const BROWSER_MOTO_BACKEND: AwsBackend = {
  label: `ブラウザ内の AWS（${browserEngine}）`,
  endpoint: `ブラウザ内（${browserEngine}）`,
  retryCommand: "画面の「再試行」",
};
