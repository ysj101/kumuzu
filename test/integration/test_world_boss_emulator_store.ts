import path from "node:path";
import { checkEmulatorHealth } from "../../src/emulator/health.ts";
import { emulatorFiles } from "../../src/emulator/location.ts";
import { createEmulatorWorldBossStore } from "../../src/runner/worldBoss/emulatorWorldBossStore.ts";
import { describeWorldBossStoreContract } from "../world_boss_store_contract.ts";

const files = emulatorFiles(path.resolve(import.meta.dirname, "..", ".."));

describeWorldBossStoreContract("AWS Emulator", () =>
  createEmulatorWorldBossStore({
    files,
    checkHealth: () => checkEmulatorHealth(files.caCertificatePath),
  }),
);
