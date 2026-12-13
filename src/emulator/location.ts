import path from "node:path";
import { EMULATOR_PORT } from "./emulatorAddress.ts";

const STATE_DIRECTORY_IN_REPOSITORY = path.join(".kumuzu", "emulator");

export type EmulatorFiles = {
  stateDirectory: string;
  caCertificatePath: string;
  credentialsPath: string;
};

export const emulatorFiles = (repositoryRoot: string): EmulatorFiles => {
  const stateDirectory = path.join(repositoryRoot, STATE_DIRECTORY_IN_REPOSITORY);
  const portDirectory = path.join(stateDirectory, String(EMULATOR_PORT));
  return {
    stateDirectory,
    caCertificatePath: path.join(portDirectory, "ca.pem"),
    credentialsPath: path.join(portDirectory, "emulator_credentials"),
  };
};
