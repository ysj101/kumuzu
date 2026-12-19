import { describeNotificationScenarios } from "../world_boss_notification_scenarios.ts";
import { browserWasmGateway, wasmWorldBossDependencies } from "./node_wasm.ts";

describeNotificationScenarios("ブラウザ内の Wasm", {
  dependencies: () => wasmWorldBossDependencies(),
  gateway: browserWasmGateway,
});
