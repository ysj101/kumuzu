import { SNSClient } from "@aws-sdk/client-sns";
import { SQSClient } from "@aws-sdk/client-sqs";
import type { EmulatorFiles } from "../emulator/location.ts";
import { LOCAL_EMULATOR_BACKEND } from "./awsBackend.ts";
import {
  readEmulatorClientConfig,
  type EmulatorConnectionDependencies,
} from "./emulatorConnection.ts";
import type { MessagingGateway } from "./messagingGateway.ts";
import { createSdkGateway, type MessagingClients } from "./sdkGateway.ts";

const openClients = async (files: EmulatorFiles): Promise<MessagingClients> => {
  const config = await readEmulatorClientConfig(files);
  return { sqs: new SQSClient(config), sns: new SNSClient(config) };
};

export type EmulatorGatewayDependencies = EmulatorConnectionDependencies;

// 接続先はループバックのエミュレーターに固定する。引数でも環境変数でも変えられない
export const createEmulatorGateway = ({
  files,
  checkHealth,
}: EmulatorGatewayDependencies): MessagingGateway =>
  createSdkGateway({
    openClients: () => openClients(files),
    checkHealth,
    backend: LOCAL_EMULATOR_BACKEND,
  });
