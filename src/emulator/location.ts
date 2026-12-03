import path from "node:path";

export const EMULATOR_HOST = "127.0.0.1";
export const EMULATOR_PORT = 9297;
export const EMULATOR_ENDPOINT = `https://${EMULATOR_HOST}:${EMULATOR_PORT}`;
export const EMULATOR_HEALTH_PATH = "/__admin/health";
export const EMULATOR_REGION = "us-east-1";
export const EMULATOR_IMAGE = "kumuzu-aws-emulator";
export const EMULATOR_CONTAINER = "kumuzu-aws-emulator";
export const EMULATOR_START_COMMAND = "pnpm emulator:start";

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
