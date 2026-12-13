import { describeExperimentScenarios } from "../world_boss_experiment_scenarios.ts";
import { motoWorldBossDependencies } from "./node_moto.ts";

describeExperimentScenarios("ブラウザ内の Moto", () => motoWorldBossDependencies());
