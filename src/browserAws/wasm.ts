import { ConsoleStdout, File, OpenFile, WASI } from "@bjorn3/browser_wasi_shim";
import {
  createCachingFetch,
  distributionCacheName,
  staleCacheNames,
  sha256Hex,
} from "./distributionCache.ts";
import type { StartupStage } from "./awsWorkerProtocol.ts";

export const startWasm = async (stage: (stage: StartupStage) => void) => {
  stage("loadingWasm");
  const digest: string = import.meta.env.VITE_WASM_DIGEST;
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error("AWS Emulator の配布物がありません");
  const distributionVersion = "aws-813af480-" + digest.slice(0, 16);
  const url = new URL(
    import.meta.env.BASE_URL + "browser-aws/" + digest + ".wasm",
    globalThis.location.href,
  ).href;
  const cache = await caches.open(distributionCacheName(distributionVersion));
  const { cachingFetch, report } = createCachingFetch({
    cache,
    network: (input) => fetch(input, { cache: "no-store", redirect: "error" }),
    digestOf: sha256Hex,
    expectedDigests: new Map([[url, digest]]),
  });
  const bytes = await (await cachingFetch(url)).arrayBuffer();
  stage("startingWasm");
  const dispatch = await instantiateEmulator(bytes);
  // 起動が成功してから、自分の旧版だけを掃除する。削除の失敗で起動を妨げない。
  try {
    const stale = staleCacheNames(await caches.keys(), distributionVersion);
    await Promise.all(stale.map((name) => caches.delete(name)));
  } catch (error) {
    console.warn("旧版のキャッシュを削除できませんでした", error);
  }
  return {
    distribution: { distributionVersion, ...report },
    dispatch,
  };
};

export const instantiateEmulator = async (bytes: ArrayBuffer) => {
  const wasi = new WASI(
    [],
    [],
    [
      new OpenFile(new File([])),
      ConsoleStdout.lineBuffered(console.log),
      ConsoleStdout.lineBuffered(console.error),
    ],
  );
  const { instance } = await WebAssembly.instantiate(bytes, {
    wasi_snapshot_preview1: wasi.wasiImport,
  });
  const { memory, reserve, dispatch, response_size } = instance.exports;
  if (
    !(memory instanceof WebAssembly.Memory) ||
    typeof reserve !== "function" ||
    typeof dispatch !== "function" ||
    typeof response_size !== "function"
  )
    throw new Error("AWS Emulator の形式が違います");
  wasi.initialize({ exports: { memory } });
  return (_service: string, input: string): string => {
    const data = new TextEncoder().encode(input);
    const address = Number(reserve(data.length));
    new Uint8Array(memory.buffer, address, data.length).set(data);
    const result = Number(dispatch());
    return new TextDecoder().decode(new Uint8Array(memory.buffer, result, Number(response_size())));
  };
};
