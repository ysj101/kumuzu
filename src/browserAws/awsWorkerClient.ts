import {
  fromWorkerMessageSchema,
  type AwsService,
  type DistributionReport,
  type FromWorkerMessage,
  type SerializedRequest,
  type SerializedResponse,
  type StartupStage,
  type ToWorkerMessage,
} from "./awsWorkerProtocol.ts";

export type AwsWorkerState =
  | { status: "starting"; stage: StartupStage | null }
  | { status: "ready"; distribution: DistributionReport }
  | { status: "failed"; reason: string }
  | { status: "terminated" };

// Worker との間の口。本物は Web Worker、試験では Worker 無しの偽物を渡す
export type WorkerConnection = { send: (message: ToWorkerMessage) => void; terminate: () => void };
export type ConnectWorker = (events: {
  receive: (data: unknown) => void;
  crash: (reason: string) => void;
}) => WorkerConnection;

export type AwsWorkerClient = {
  state: () => AwsWorkerState;
  subscribe: (listener: (state: AwsWorkerState) => void) => () => void;
  send: (
    service: AwsService,
    request: SerializedRequest,
    signal?: AbortSignal,
  ) => Promise<SerializedResponse>;
  // 応答を待っている依頼は、破棄した理由で失敗させる。破棄のあとの依頼は送らずに断る
  terminate: () => void;
};

type Pending = { resolve: (response: SerializedResponse) => void; reject: (error: Error) => void };

export const TERMINATED_REASON = "ブラウザ内の AWS を止めました";

const isOver = (state: AwsWorkerState): boolean =>
  state.status === "failed" || state.status === "terminated";

const reasonOf = (state: AwsWorkerState): string =>
  state.status === "failed" ? state.reason : TERMINATED_REASON;

const abortError = (): Error => new DOMException("依頼を取り消しました", "AbortError");

export const createAwsWorkerClient = (connect: ConnectWorker): AwsWorkerClient => {
  const pending = new Map<number, Pending>();
  const listeners = new Set<(state: AwsWorkerState) => void>();
  const current: { state: AwsWorkerState; nextRequestId: number } = {
    state: { status: "starting", stage: null },
    nextRequestId: 1,
  };

  const change = (state: AwsWorkerState): void => {
    if (isOver(current.state)) {
      return;
    }
    current.state = state;
    if (isOver(state)) {
      const error = new Error(reasonOf(state));
      pending.forEach(({ reject }) => reject(error));
      pending.clear();
    }
    listeners.forEach((listener) => listener(state));
  };

  const settle = (requestId: number, outcome: (entry: Pending) => void): void => {
    const entry = pending.get(requestId);
    if (entry !== undefined) {
      pending.delete(requestId);
      outcome(entry);
    }
  };

  const handle = (message: FromWorkerMessage): void => {
    if (message.type === "stage") {
      change({ status: "starting", stage: message.stage });
    } else if (message.type === "ready") {
      change({ status: "ready", distribution: message.distribution });
    } else if (message.type === "startFailed") {
      change({ status: "failed", reason: `起動できませんでした: ${message.reason}` });
    } else if (message.type === "response") {
      settle(message.requestId, ({ resolve }) => resolve(message.response));
    } else {
      settle(message.requestId, ({ reject }) => reject(new Error(message.reason)));
    }
  };

  const connection = connect({
    receive: (data) => {
      const parsed = fromWorkerMessageSchema.safeParse(data);
      if (parsed.success) {
        handle(parsed.data);
      }
    },
    crash: (reason) => change({ status: "failed", reason: `異常終了しました: ${reason}` }),
  });

  const send = (
    service: AwsService,
    request: SerializedRequest,
    signal?: AbortSignal,
  ): Promise<SerializedResponse> =>
    new Promise((resolve, reject) => {
      if (isOver(current.state)) {
        reject(new Error(reasonOf(current.state)));
        return;
      }
      if (signal?.aborted === true) {
        reject(abortError());
        return;
      }
      const requestId = current.nextRequestId;
      current.nextRequestId += 1;
      pending.set(requestId, { resolve, reject });
      signal?.addEventListener("abort", () =>
        settle(requestId, (entry) => entry.reject(abortError())),
      );
      connection.send({ type: "request", requestId, service, request });
    });

  return {
    state: () => current.state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send,
    terminate: () => {
      change({ status: "terminated" });
      connection.terminate();
    },
  };
};

export const startAwsWorker = (): AwsWorkerClient =>
  createAwsWorkerClient(({ receive, crash }) => {
    const worker = new Worker(new URL("./awsWorker.ts", import.meta.url), { type: "module" });
    worker.addEventListener("message", (event) => receive(event.data));
    worker.addEventListener("error", (event) => crash(event.message || "理由は不明です"));
    worker.addEventListener("messageerror", () => crash("応答を読めませんでした"));
    return { send: (message) => worker.postMessage(message), terminate: () => worker.terminate() };
  });
