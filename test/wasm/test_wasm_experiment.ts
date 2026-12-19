import { describeExperimentScenarios } from "../world_boss_experiment_scenarios.ts";
import { wasmWorldBossDependencies } from "./node_wasm.ts";

describeExperimentScenarios("ブラウザ内の Wasm", () => wasmWorldBossDependencies());
