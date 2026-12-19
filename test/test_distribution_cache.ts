import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createCachingFetch,
  distributionCacheName,
  sha256Hex,
  staleCacheNames,
  type CacheLike,
} from "../src/browserAws/distributionCache.ts";

const BASE = "http://127.0.0.1:5173/browser-aws/v1/";
const WASM_URL = `${BASE}emulator.wasm`;
const WASM_BYTES = new TextEncoder().encode("WASM の中身");

const memoryCache = () => {
  const entries = new Map<string, Response>();
  const cache: CacheLike = {
    match: async (url) => entries.get(url)?.clone(),
    put: async (url, response) => {
      entries.set(url, response.clone());
    },
    delete: async (url) => entries.delete(url),
  };
  return { cache, entries };
};

const networkServing = (bodies: Map<string, Uint8Array<ArrayBuffer>>) => {
  const requested: string[] = [];
  const network = async (input: RequestInfo | URL): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input);
    requested.push(url);
    const body = bodies.get(url);
    return body === undefined
      ? new Response("not found", { status: 404 })
      : new Response(body, { headers: { "content-type": "application/octet-stream" } });
  };
  return { network, requested };
};

const fixture = async (bodies = new Map([[WASM_URL, WASM_BYTES]])) => {
  const { cache, entries } = memoryCache();
  const { network, requested } = networkServing(bodies);
  const expectedDigests = new Map([[WASM_URL, await sha256Hex(WASM_BYTES.slice().buffer)]]);
  const caching = createCachingFetch({ cache, network, digestOf: sha256Hex, expectedDigests });
  return { ...caching, entries, requested };
};

test("SHA-256 を 16 進の小文字で返す", async () => {
  assert.equal(
    await sha256Hex(new TextEncoder().encode("abc").buffer),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});

test("版ごとにキャッシュを分け、kumuzu が作った別の版だけを古いものとする", () => {
  assert.equal(distributionCacheName("r2"), "kumuzu-browser-aws-r2");
  assert.deepEqual(
    staleCacheNames(
      ["kumuzu-browser-aws-r1", "kumuzu-browser-aws-r2", "other-app", "kumuzu-browser-aws-r10"],
      "r2",
    ),
    ["kumuzu-browser-aws-r1", "kumuzu-browser-aws-r10"],
  );
  assert.deepEqual(staleCacheNames([], "r2"), []);
  assert.deepEqual(staleCacheNames(["kumuzu-browser-aws-r2"], "r2"), []);
});

test("初回は取得してハッシュを確かめてから保存し、次からはキャッシュから渡す", async () => {
  const { cachingFetch, report, requested, entries } = await fixture();

  const first = await cachingFetch(WASM_URL);
  const second = await cachingFetch(new URL(WASM_URL));

  assert.deepEqual(new Uint8Array(await first.arrayBuffer()), WASM_BYTES);
  assert.deepEqual(new Uint8Array(await second.arrayBuffer()), WASM_BYTES);
  assert.equal(second.headers.get("content-type"), "application/octet-stream");
  assert.deepEqual(requested, [WASM_URL]);
  assert.deepEqual(report, { fromCache: 1, fetched: 1, refetched: 0 });
  assert.equal(entries.size, 1);
});

test("キャッシュの中身が壊れていたら捨てて取り直す", async () => {
  const { cachingFetch, report, requested, entries } = await fixture();
  entries.set(WASM_URL, new Response("壊れた中身"));

  const response = await cachingFetch(WASM_URL);

  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), WASM_BYTES);
  assert.deepEqual(requested, [WASM_URL]);
  assert.deepEqual(report, { fromCache: 0, fetched: 1, refetched: 1 });
  const stored = await entries.get(WASM_URL)?.arrayBuffer();
  assert.deepEqual(new Uint8Array(stored ?? new ArrayBuffer(0)), WASM_BYTES);
});

test("取得したものがハッシュと違う、または取得に失敗したら、保存せずに失敗する", async () => {
  const tampered = await fixture(new Map([[WASM_URL, new TextEncoder().encode("差し替え")]]));
  await assert.rejects(tampered.cachingFetch(WASM_URL), /ハッシュが一覧と違います/);
  assert.equal(tampered.entries.size, 0);

  const missing = await fixture(new Map());
  await assert.rejects(missing.cachingFetch(WASM_URL), /404 で失敗しました/);
  assert.equal(missing.entries.size, 0);
});

test("一覧に無い URL は、置き換える前の fetch にそのまま渡し、保存しない", async () => {
  const other = `${BASE}unknown.whl`;
  const { cachingFetch, report, requested, entries } = await fixture(
    new Map([[other, new Uint8Array([1])]]),
  );

  const response = await cachingFetch(other, { method: "GET" });

  assert.equal(response.status, 200);
  assert.deepEqual(requested, [other]);
  assert.deepEqual(report, { fromCache: 0, fetched: 0, refetched: 0 });
  assert.equal(entries.size, 0);
});
