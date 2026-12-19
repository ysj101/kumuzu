import { startWasm } from "./wasm.ts";
import {
  serializedResponseSchema,
  toWorkerMessageSchema,
  type FromWorkerMessage,
  type SerializedResponse,
  type ToWorkerMessage,
} from "./awsWorkerProtocol.ts";
type Dispatch = (service: string, requestJson: string) => unknown;

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const post = (message: FromWorkerMessage): void => globalThis.postMessage(message);

const starting = startWasm((stage) => post({ type: "stage", stage }));
starting.then(
  ({ distribution }) => post({ type: "ready", distribution }),
  (error: unknown) => post({ type: "startFailed", reason: describe(error) }),
);

const respond = (dispatch: Dispatch, message: ToWorkerMessage): SerializedResponse => {
  const responseJson = dispatch(message.service, JSON.stringify(message.request));
  if (typeof responseJson !== "string") {
    throw new Error("AWS の応答を読めません");
  }
  return serializedResponseSchema.parse(JSON.parse(responseJson));
};

// 起動中に届いた依頼は、起動を待ってから順に答える。起動に失敗したら、その理由で断る
const answer = async (message: ToWorkerMessage): Promise<void> => {
  try {
    const { dispatch } = await starting;
    post({ type: "response", requestId: message.requestId, response: respond(dispatch, message) });
  } catch (error) {
    post({ type: "requestFailed", requestId: message.requestId, reason: describe(error) });
  }
};

globalThis.addEventListener("message", (event: MessageEvent) => {
  const parsed = toWorkerMessageSchema.safeParse(event.data);
  if (parsed.success) {
    void answer(parsed.data);
  }
});
