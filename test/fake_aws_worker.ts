import type { ToWorkerMessage } from "../src/browserAws/awsWorkerProtocol.ts";
import { createAwsWorkerClient, type AwsWorkerState } from "../src/browserAws/awsWorkerClient.ts";

export const DISTRIBUTION = { distributionVersion: "v1", fromCache: 30, fetched: 4, refetched: 0 };
export const READY = { type: "ready", distribution: DISTRIBUTION };

// Web Worker の代わりに、送られた依頼を記録し、知らせと異常終了をこちらから起こせる口
export const fakeAwsWorker = () => {
  const sent: ToWorkerMessage[] = [];
  const terminated = { count: 0 };
  const events: { receive: (data: unknown) => void; crash: (reason: string) => void } = {
    receive: () => undefined,
    crash: () => undefined,
  };
  const client = createAwsWorkerClient((given) => {
    events.receive = given.receive;
    events.crash = given.crash;
    return {
      send: (message) => sent.push(message),
      terminate: () => {
        terminated.count += 1;
      },
    };
  });
  const states: AwsWorkerState[] = [];
  client.subscribe((state) => states.push(state));
  return { client, sent, terminated, states, events };
};
