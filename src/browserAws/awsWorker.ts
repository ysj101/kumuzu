import { useWasm } from "./engine.ts";
import { loadPyodide } from "pyodide";
import bridge from "./bridge.py?raw";
import {
  serializedResponseSchema,
  toWorkerMessageSchema,
  type DistributionReport,
  type FromWorkerMessage,
  type SerializedResponse,
  type ToWorkerMessage,
} from "./awsWorkerProtocol.ts";
import manifestJson from "./distribution/manifest.json";
import { distributionManifestSchema } from "./distribution/manifestSchema.ts";
import {
  createCachingFetch,
  distributionCacheName,
  expectedDigestsOf,
  sha256Hex,
  staleCacheNames,
  type CacheReport,
} from "./distributionCache.ts";

type Dispatch = (service: string, requestJson: string) => unknown;

const manifest = distributionManifestSchema.parse(manifestJson);
// 同じオリジンの browser-aws/<配布物の版>/ から、Pyodide・標準ライブラリ・lock・wheel を読む
const distributionUrl = new URL(
  `${import.meta.env.BASE_URL}browser-aws/${manifest.distributionVersion}/`,
  globalThis.location.href,
).href;

const isDispatch = (value: unknown): value is Dispatch => typeof value === "function";

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const post = (message: FromWorkerMessage): void => globalThis.postMessage(message);

// Pyodide が配布物を取りに行く fetch を、版ごとのキャッシュで包む。古い版のキャッシュは消す
const cacheDistribution = async (): Promise<CacheReport> => {
  const version = manifest.distributionVersion;
  await Promise.all(
    staleCacheNames(await caches.keys(), version).map((name) => caches.delete(name)),
  );
  const cache = await caches.open(distributionCacheName(version));
  const { cachingFetch, report } = createCachingFetch({
    cache: {
      match: (url) => cache.match(url),
      put: (url, response) => cache.put(url, response),
      delete: (url) => cache.delete(url),
    },
    network: globalThis.fetch.bind(globalThis),
    digestOf: sha256Hex,
    expectedDigests: expectedDigestsOf(manifest, distributionUrl),
  });
  globalThis.fetch = cachingFetch;
  return report;
};

const startMoto = async (): Promise<{ dispatch: Dispatch; distribution: DistributionReport }> => {
  post({ type: "stage", stage: "loadingPython" });
  const report = await cacheDistribution();
  const python = await loadPyodide({ indexURL: distributionUrl });
  post({ type: "stage", stage: "installingPackages" });
  await python.loadPackage(
    manifest.packages.map(({ name }) => name),
    { checkIntegrity: true },
  );
  post({ type: "stage", stage: "startingMoto" });
  python.runPython(bridge);
  const dispatch: unknown = python.globals.get("dispatch");
  if (!isDispatch(dispatch)) {
    throw new Error("Moto への受け渡し口を用意できません");
  }
  return {
    dispatch,
    distribution: { distributionVersion: manifest.distributionVersion, ...report },
  };
};

const starting = useWasm
  ? import("./wasm.ts").then(({ startWasm }) =>
      startWasm((stage) => post({ type: "stage", stage })),
    )
  : startMoto();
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
