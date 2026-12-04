import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { checkEmulatorHealth } from "../../src/emulator/health.ts";
import { emulatorFiles } from "../../src/emulator/location.ts";
import { createEmulatorGateway } from "../../src/runner/emulatorGateway.ts";
import type { MessagingGateway } from "../../src/runner/messagingGateway.ts";
import {
  createAsyncPath,
  repeatingCycles,
  type AsyncPath,
} from "../../src/runner/worldBoss/asyncPath.ts";

const files = emulatorFiles(path.resolve(import.meta.dirname, "..", ".."));

export const emulatorGateway = (): MessagingGateway =>
  createEmulatorGateway({
    files,
    checkHealth: () => checkEmulatorHealth(files.caCertificatePath),
  });

// 実行部と同じ組み立て。本物の SQS を、待ち受けつきの受信の繰り返しで読む
export const emulatorAsyncPath = (): AsyncPath =>
  createAsyncPath(emulatorGateway(), { repeat: repeatingCycles(pause) });
