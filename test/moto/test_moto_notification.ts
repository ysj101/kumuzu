import { describeNotificationScenarios } from "../world_boss_notification_scenarios.ts";
import { browserMotoGateway, motoWorldBossDependencies } from "./node_moto.ts";

describeNotificationScenarios("ブラウザ内の Moto", {
  dependencies: () => motoWorldBossDependencies(),
  gateway: browserMotoGateway,
});
