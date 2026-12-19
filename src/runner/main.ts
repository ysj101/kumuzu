import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { readEmulatorClientConfig } from "./emulatorConnection.ts";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { serve } from "@hono/node-server";
import { checkEmulatorHealth } from "../emulator/health.ts";
import { emulatorFiles } from "../emulator/location.ts";
import { RUNNER_HOST, RUNNER_ORIGIN, RUNNER_PORT } from "./address.ts";
import { LOCAL_EMULATOR_BACKEND } from "./awsBackend.ts";
import { composeRunnerApp } from "./composeRunner.ts";
import { createEmulatorGateway } from "./emulatorGateway.ts";
import { createEmulatorPrivateNetwork } from "./privateDatabase/emulatorPrivateNetwork.ts";
import { createEmulatorWorldBossStore } from "./worldBoss/emulatorWorldBossStore.ts";

const repositoryRoot = path.resolve(import.meta.dirname, "..", "..");
const files = emulatorFiles(repositoryRoot);

const checkHealth = () => checkEmulatorHealth(files.caCertificatePath);

const app = composeRunnerApp({
  backend: LOCAL_EMULATOR_BACKEND,
  checkHealth,
  gateway: createEmulatorGateway({ files, checkHealth }),
  store: createEmulatorWorldBossStore({ files, checkHealth }),
  openReservationDb: async () => new DynamoDBClient(await readEmulatorClientConfig(files)),
  privateNetwork: createEmulatorPrivateNetwork({ files, checkHealth }),
  pause,
  issueRunId: randomUUID,
  now: () => new Date(),
});

serve({ fetch: app.fetch, hostname: RUNNER_HOST, port: RUNNER_PORT }, () => {
  console.log(`kumuzu runner listening on ${RUNNER_ORIGIN}`);
});
