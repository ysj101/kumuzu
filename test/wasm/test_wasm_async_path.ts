import { describeAsyncPathScenarios } from "../world_boss_async_path_scenarios.ts";
import { browserWasmGateway, wasmWorldBossDependencies, wasmWorldBossStore } from "./node_wasm.ts";

describeAsyncPathScenarios("ブラウザ内の Wasm", {
  dependencies: wasmWorldBossDependencies,
  gateway: browserWasmGateway,
  store: wasmWorldBossStore,
});
