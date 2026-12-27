import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { emulatorFiles } from "../../src/emulator/location.ts";
import { readEmulatorClientConfig } from "../../src/runner/emulatorConnection.ts";
import { reservationContract } from "../reservation_contract.ts";
reservationContract(
  async () => new DynamoDBClient(await readEmulatorClientConfig(emulatorFiles(process.cwd()))),
);
