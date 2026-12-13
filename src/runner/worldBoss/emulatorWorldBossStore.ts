import { setTimeout as sleep } from "node:timers/promises";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { LOCAL_EMULATOR_BACKEND } from "../awsBackend.ts";
import {
  readEmulatorClientConfig,
  type EmulatorConnectionDependencies,
} from "../emulatorConnection.ts";
import { createSdkWorldBossStore } from "./sdkWorldBossStore.ts";
import type { WorldBossStore } from "./worldBossStore.ts";

// 接続先はループバックのエミュレーターに固定する。引数でも環境変数でも変えられない
export const createEmulatorWorldBossStore = ({
  files,
  checkHealth,
}: EmulatorConnectionDependencies): WorldBossStore =>
  createSdkWorldBossStore({
    openClient: async () => new DynamoDBClient(await readEmulatorClientConfig(files)),
    pause: sleep,
    checkHealth,
    backend: LOCAL_EMULATOR_BACKEND,
  });
