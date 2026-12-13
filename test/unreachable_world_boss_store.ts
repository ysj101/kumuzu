import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";
import { unavailableWorldBossStore } from "./unavailable_aws.ts";

export const UNREACHABLE_REASON = "起動していません";

export const UNREACHABLE_WORLD_BOSS_STORE = unavailableWorldBossStore(
  UNREACHABLE_REASON,
  LOCAL_EMULATOR_BACKEND,
);
