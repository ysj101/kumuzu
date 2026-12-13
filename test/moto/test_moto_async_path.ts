import { describeAsyncPathScenarios } from "../world_boss_async_path_scenarios.ts";
import { browserMotoGateway, motoWorldBossDependencies, motoWorldBossStore } from "./node_moto.ts";

describeAsyncPathScenarios("ブラウザ内の Moto", {
  dependencies: motoWorldBossDependencies,
  gateway: browserMotoGateway,
  store: motoWorldBossStore,
});
