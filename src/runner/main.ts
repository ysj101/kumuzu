import path from "node:path";
import { serve } from "@hono/node-server";
import { checkEmulatorHealth } from "../emulator/health.ts";
import { emulatorFiles } from "../emulator/location.ts";
import { RUNNER_HOST, RUNNER_ORIGIN, RUNNER_PORT } from "./address.ts";
import { createRunnerApp } from "./app.ts";
import { createEmulatorGateway } from "./emulatorGateway.ts";
import { createRunHistory } from "./runs/runHistory.ts";

const repositoryRoot = path.resolve(import.meta.dirname, "..", "..");
const files = emulatorFiles(repositoryRoot);

const checkHealth = () => checkEmulatorHealth(files.caCertificatePath);

const app = createRunnerApp({
  checkEmulatorHealth: checkHealth,
  gateway: createEmulatorGateway({ files, checkHealth }),
  history: createRunHistory(() => new Date()),
});

serve({ fetch: app.fetch, hostname: RUNNER_HOST, port: RUNNER_PORT }, () => {
  console.log(`kumuzu runner listening on ${RUNNER_ORIGIN}`);
});
