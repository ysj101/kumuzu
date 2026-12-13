import type { AwsBackend } from "../src/runner/awsBackend.ts";
import { EmulatorUnreachableError } from "../src/runner/emulatorUnreachableError.ts";
import type { MessagingGateway } from "../src/runner/messagingGateway.ts";
import type { WorldBossStore } from "../src/runner/worldBoss/worldBossStore.ts";

const failing = (reason: string, backend: AwsBackend) => async (): Promise<never> => {
  throw new EmulatorUnreachableError(reason, backend);
};

// どの操作も、届かない失敗として断る。成功の結果は作らない
export const unavailableGateway = (reason: string, backend: AwsBackend): MessagingGateway => {
  const fail = failing(reason, backend);
  return {
    ensureQueue: fail,
    ensureTopic: fail,
    allowTopicsToSend: fail,
    subscribe: fail,
    listSubscriptions: fail,
    unsubscribe: fail,
    sendMessage: fail,
    publish: fail,
    receiveAndDelete: fail,
    receive: fail,
    deleteMessage: fail,
    deleteQueue: fail,
  };
};

export const unavailableWorldBossStore = (reason: string, backend: AwsBackend): WorldBossStore => {
  const fail = failing(reason, backend);
  return {
    ensureTable: fail,
    initializeBoss: fail,
    readConfirmed: fail,
    readBoss: fail,
    readAttackResult: fail,
    commitVerdict: fail,
    deleteRun: fail,
  };
};
