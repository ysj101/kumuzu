import { EmulatorUnreachableError } from "../src/runner/emulatorUnreachableError.ts";
import type { MessagingGateway } from "../src/runner/messagingGateway.ts";

const unreachable = async (): Promise<never> => {
  throw new EmulatorUnreachableError("起動していません");
};

export const UNREACHABLE_GATEWAY: MessagingGateway = {
  ensureQueue: unreachable,
  ensureTopic: unreachable,
  allowTopicsToSend: unreachable,
  subscribe: unreachable,
  listSubscriptions: unreachable,
  unsubscribe: unreachable,
  sendMessage: unreachable,
  publish: unreachable,
  receiveAndDelete: unreachable,
  receive: unreachable,
  deleteMessage: unreachable,
  deleteQueue: unreachable,
};
