import path from "node:path";
import { checkEmulatorHealth } from "../../src/emulator/health.ts";
import { emulatorFiles } from "../../src/emulator/location.ts";
import { createEmulatorGateway } from "../../src/runner/emulatorGateway.ts";
import { describeGatewayContract } from "../gateway_contract.ts";

const files = emulatorFiles(path.resolve(import.meta.dirname, "..", ".."));

describeGatewayContract("AWS Emulator", () =>
  createEmulatorGateway({
    files,
    checkHealth: () => checkEmulatorHealth(files.caCertificatePath),
  }),
);
