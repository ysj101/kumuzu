import { LOCAL_EMULATOR_BACKEND } from "../awsBackend.ts";
import {
  readEmulatorClientConfig,
  type EmulatorConnectionDependencies,
} from "../emulatorConnection.ts";
import type { PrivateNetwork } from "./privateNetwork.ts";
import { createSdkPrivateNetwork } from "./sdkPrivateNetwork.ts";

// 接続先はループバックのエミュレーターに固定する。引数でも環境変数でも変えられない
export const createEmulatorPrivateNetwork = ({
  files,
  checkHealth,
}: EmulatorConnectionDependencies): PrivateNetwork =>
  createSdkPrivateNetwork({
    clientConfig: () => readEmulatorClientConfig(files),
    checkHealth,
    backend: LOCAL_EMULATOR_BACKEND,
  });
