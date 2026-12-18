import path from "node:path";
import { EC2Client } from "@aws-sdk/client-ec2";
import { checkEmulatorHealth } from "../../src/emulator/health.ts";
import { emulatorFiles } from "../../src/emulator/location.ts";
import { LOCAL_EMULATOR_BACKEND } from "../../src/runner/awsBackend.ts";
import { readEmulatorClientConfig } from "../../src/runner/emulatorConnection.ts";
import { reportingUnreachable } from "../../src/runner/reportingUnreachable.ts";
import { describeEc2Contract } from "../ec2_contract.ts";

const files = emulatorFiles(path.resolve(import.meta.dirname, "..", ".."));

describeEc2Contract("AWS Emulator", async () => {
  const config = await reportingUnreachable(
    {
      backend: LOCAL_EMULATOR_BACKEND,
      checkHealth: () => checkEmulatorHealth(files.caCertificatePath),
    },
    () => readEmulatorClientConfig(files),
  );
  return new EC2Client(config);
});
