import path from "node:path";
import { checkEmulatorHealth } from "../../src/emulator/health.ts";
import { emulatorFiles } from "../../src/emulator/location.ts";
import { LOCAL_EMULATOR_BACKEND } from "../../src/runner/awsBackend.ts";
import { readEmulatorClientConfig } from "../../src/runner/emulatorConnection.ts";
import { reportingUnreachable } from "../../src/runner/reportingUnreachable.ts";
import { describePrivateDatabaseApplyContract } from "../private_database_apply_contract.ts";
import { describePrivateDatabaseReadBackContract } from "../private_database_read_back_contract.ts";

const files = emulatorFiles(path.resolve(import.meta.dirname, "..", ".."));

const emulatorClientConfig = () =>
  reportingUnreachable(
    {
      backend: LOCAL_EMULATOR_BACKEND,
      checkHealth: () => checkEmulatorHealth(files.caCertificatePath),
    },
    () => readEmulatorClientConfig(files),
  );

describePrivateDatabaseApplyContract("AWS Emulator", emulatorClientConfig);
describePrivateDatabaseReadBackContract("AWS Emulator", emulatorClientConfig, "blackhole");
