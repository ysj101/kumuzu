import { useWasm } from "./engine.ts";
import type { OpenDatabase } from "../runner/reservation/routes.ts";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { SNSClient } from "@aws-sdk/client-sns";
import { SQSClient } from "@aws-sdk/client-sqs";
import type { EmulatorHealth } from "../emulator/health.ts";
import { BROWSER_MOTO_BACKEND } from "../runner/awsBackend.ts";
import type { MessagingGateway } from "../runner/messagingGateway.ts";
import type { PrivateNetwork } from "../runner/privateDatabase/privateNetwork.ts";
import { createSdkGateway } from "../runner/sdkGateway.ts";
import { createSdkWorldBossStore } from "../runner/worldBoss/sdkWorldBossStore.ts";
import type { WorldBossStore } from "../runner/worldBoss/worldBossStore.ts";
import { STARTUP_STAGE_LABEL } from "./awsWorkerProtocol.ts";
import type { AwsWorkerClient, AwsWorkerState } from "./awsWorkerClient.ts";
import { createPermissionAwareGateway } from "./permissionAwareGateway.ts";
import { createPollingReceiveGateway } from "./pollingReceiveGateway.ts";
import { browserAwsClientConfig, type SendToAws } from "./sdkRequestHandler.ts";

export type BrowserAws = {
  checkHealth: () => Promise<EmulatorHealth>;
  gateway: MessagingGateway;
  store: WorldBossStore;
  openReservationDb?: OpenDatabase;
  privateNetwork: PrivateNetwork;
};

export const healthOfWorkerState = (state: AwsWorkerState): EmulatorHealth => {
  if (state.status === "ready") {
    return { reachable: true };
  }
  if (state.status === "starting") {
    const stage = state.stage === null ? "起動を始めています" : STARTUP_STAGE_LABEL[state.stage];
    return { reachable: false, reason: `準備中です（${stage}）` };
  }
  return { reachable: false, reason: state.status === "failed" ? state.reason : "止まっています" };
};

// 一つの Worker（その中の Moto）の上の窓口。許可と購読の記録はその Moto のもので、作り直した Moto には持ち込まない
const gatewayOnWorker = (client: AwsWorkerClient, checkHealth: BrowserAws["checkHealth"]) => {
  const send: SendToAws = (service, request, signal) => client.send(service, request, signal);
  const gateway = createSdkGateway({
    checkHealth,
    backend: BROWSER_MOTO_BACKEND,
    openClients: async () => ({
      sqs: new SQSClient(browserAwsClientConfig("sqs", send)),
      sns: new SNSClient(browserAwsClientConfig("sns", send)),
    }),
  });
  return createPollingReceiveGateway(useWasm ? gateway : createPermissionAwareGateway(gateway));
};

// 依頼のたびに、そのときの Worker の窓口へ渡す
const followingWorker = (gatewayOf: () => MessagingGateway): MessagingGateway => ({
  ensureQueue: (queueName, options) => gatewayOf().ensureQueue(queueName, options),
  ensureTopic: (topicName) => gatewayOf().ensureTopic(topicName),
  allowTopicsToSend: (queue, topicArns) => gatewayOf().allowTopicsToSend(queue, topicArns),
  subscribe: (topicArn, queueArn) => gatewayOf().subscribe(topicArn, queueArn),
  listSubscriptions: (topicArn) => gatewayOf().listSubscriptions(topicArn),
  unsubscribe: (subscriptionArn) => gatewayOf().unsubscribe(subscriptionArn),
  sendMessage: (queueUrl, body) => gatewayOf().sendMessage(queueUrl, body),
  publish: (topicArn, message) => gatewayOf().publish(topicArn, message),
  receiveAndDelete: (queueUrl) => gatewayOf().receiveAndDelete(queueUrl),
  receive: (queueUrl, options) => gatewayOf().receive(queueUrl, options),
  deleteMessage: (queueUrl, receiptHandle) => gatewayOf().deleteMessage(queueUrl, receiptHandle),
  deleteQueue: (queueUrl) => gatewayOf().deleteQueue(queueUrl),
});

// EC2 の SDK は大きく、使うお題が限られるので、最初に反映するときに読み込む。ほかのお題の読み込みを重くしない
const loadedOnFirstUse = (load: () => Promise<PrivateNetwork>): PrivateNetwork => {
  const loading: { network: Promise<PrivateNetwork> | null } = { network: null };
  const loaded = () =>
    (loading.network ??= load().catch((error: unknown) => {
      loading.network = null;
      throw error;
    }));
  const forward =
    <Args extends unknown[], Result>(
      pick: (network: PrivateNetwork) => (...args: Args) => Promise<Result>,
    ) =>
    async (...args: Args): Promise<Result> =>
      pick(await loaded())(...args);
  return {
    observe: forward((network) => network.observe),
    readRouteTables: forward((network) => network.readRouteTables),
    createVpc: forward((network) => network.createVpc),
    createSubnet: forward((network) => network.createSubnet),
    createInternetGateway: forward((network) => network.createInternetGateway),
    attachInternetGateway: forward((network) => network.attachInternetGateway),
    createRouteTable: forward((network) => network.createRouteTable),
    addInternetRoute: forward((network) => network.addInternetRoute),
    replaceInternetRoute: forward((network) => network.replaceInternetRoute),
    associateRouteTable: forward((network) => network.associateRouteTable),
    disassociateRouteTable: forward((network) => network.disassociateRouteTable),
    terminateInstance: forward((network) => network.terminateInstance),
    deleteSubnet: forward((network) => network.deleteSubnet),
    createSecurityGroup: forward((network) => network.createSecurityGroup),
    authorizeIngress: forward((network) => network.authorizeIngress),
    revokeIngress: forward((network) => network.revokeIngress),
    deleteSecurityGroup: forward((network) => network.deleteSecurityGroup),
    runInstance: forward((network) => network.runInstance),
  };
};

const loadPrivateNetwork = async (
  checkHealth: BrowserAws["checkHealth"],
  send: SendToAws,
): Promise<PrivateNetwork> => {
  const { createSdkPrivateNetwork } =
    await import("../runner/privateDatabase/sdkPrivateNetwork.ts");
  return createSdkPrivateNetwork({
    checkHealth,
    backend: BROWSER_MOTO_BACKEND,
    clientConfig: async () => browserAwsClientConfig("ec2", send),
  });
};

// 再試行で Worker を作り直しても、実行部を組み立て直さずに済むよう、そのときの Worker へ渡す
export const createBrowserAws = (
  currentClient: () => AwsWorkerClient,
  pause: (durationMs: number) => Promise<void>,
): BrowserAws => {
  const checkHealth = async () => healthOfWorkerState(currentClient().state());
  const gateways = new WeakMap<AwsWorkerClient, MessagingGateway>();
  const gatewayOf = (): MessagingGateway => {
    const client = currentClient();
    const existing = gateways.get(client);
    if (existing !== undefined) {
      return existing;
    }
    const created = gatewayOnWorker(client, checkHealth);
    gateways.set(client, created);
    return created;
  };
  const send: SendToAws = (service, request, signal) =>
    currentClient().send(service, request, signal);
  return {
    checkHealth,
    openReservationDb: async () => new DynamoDBClient(browserAwsClientConfig("dynamodb", send)),
    gateway: followingWorker(gatewayOf),
    store: createSdkWorldBossStore({
      checkHealth,
      backend: BROWSER_MOTO_BACKEND,
      openClient: async () => new DynamoDBClient(browserAwsClientConfig("dynamodb", send)),
      pause,
    }),
    privateNetwork: loadedOnFirstUse(() => loadPrivateNetwork(checkHealth, send)),
  };
};
