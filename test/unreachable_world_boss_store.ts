import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";
import { unavailableWorldBossStore } from "../src/runner/unavailableAws.ts";

export const UNREACHABLE_REASON = "起動していません";

export const UNREACHABLE_WORLD_BOSS_STORE = unavailableWorldBossStore(
  UNREACHABLE_REASON,
  LOCAL_EMULATOR_BACKEND,
);
