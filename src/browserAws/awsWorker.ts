import type { loadPyodide } from "pyodide";
import bridge from "./bridge.py?raw";
import {
  serializedResponseSchema,
  toWorkerMessageSchema,
  type FromWorkerMessage,
  type SerializedResponse,
  type ToWorkerMessage,
} from "./awsWorkerProtocol.ts";

const PYODIDE_BASE_URL = "https://cdn.jsdelivr.net/pyodide/v0.29.3/full/";
// cryptography などの拡張は Pyodide が配布する WASM 版を使い、残りを PyPI から入れる
const PYODIDE_PACKAGES = ["micropip", "cryptography", "pyyaml", "markupsafe", "ssl"];
const PYPI_PACKAGES = ["moto==5.2.7", "flask", "flask-cors", "py-partiql-parser==0.6.3", "docker"];

type PyodideLoader = { loadPyodide: typeof loadPyodide };
type Dispatch = (service: string, requestJson: string) => unknown;

const isPyodideLoader = (value: unknown): value is PyodideLoader =>
  typeof value === "object" &&
  value !== null &&
  "loadPyodide" in value &&
  typeof value.loadPyodide === "function";

const isDispatch = (value: unknown): value is Dispatch => typeof value === "function";

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const post = (message: FromWorkerMessage): void => globalThis.postMessage(message);

const startMoto = async (): Promise<Dispatch> => {
  post({ type: "stage", stage: "loadingPython" });
  const loader: unknown = await import(/* @vite-ignore */ `${PYODIDE_BASE_URL}pyodide.mjs`);
  if (!isPyodideLoader(loader)) {
    throw new Error("Pyodide のローダーを読み込めません");
  }
  const python = await loader.loadPyodide({ indexURL: PYODIDE_BASE_URL });
  post({ type: "stage", stage: "installingPackages" });
  await python.loadPackage(PYODIDE_PACKAGES);
  await python.runPythonAsync(
    `import micropip\nawait micropip.install(${JSON.stringify(PYPI_PACKAGES)})`,
  );
  post({ type: "stage", stage: "startingMoto" });
  python.runPython(bridge);
  const dispatch: unknown = python.globals.get("dispatch");
  if (!isDispatch(dispatch)) {
    throw new Error("Moto への受け渡し口を用意できません");
  }
  return dispatch;
};

const starting = startMoto();
starting.then(
  () => post({ type: "ready" }),
  (error: unknown) => post({ type: "startFailed", reason: describe(error) }),
);

const respond = (dispatch: Dispatch, message: ToWorkerMessage): SerializedResponse => {
  const responseJson = dispatch(message.service, JSON.stringify(message.request));
  if (typeof responseJson !== "string") {
    throw new Error("Moto の応答を読めません");
  }
  return serializedResponseSchema.parse(JSON.parse(responseJson));
};

// 起動中に届いた依頼は、起動を待ってから順に答える。起動に失敗したら、その理由で断る
const answer = async (message: ToWorkerMessage): Promise<void> => {
  try {
    const response = respond(await starting, message);
    post({ type: "response", requestId: message.requestId, response });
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
