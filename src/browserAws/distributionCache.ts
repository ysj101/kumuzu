import type { DistributionManifest } from "./distribution/manifestSchema.ts";

const CACHE_NAME_PREFIX = "kumuzu-browser-aws-";

export const distributionCacheName = (distributionVersion: string): string =>
  `${CACHE_NAME_PREFIX}${distributionVersion}`;

// いまの版以外の、kumuzu が作った配布物のキャッシュ
export const staleCacheNames = (cacheNames: string[], distributionVersion: string): string[] =>
  cacheNames.filter(
    (name) =>
      name.startsWith(CACHE_NAME_PREFIX) && name !== distributionCacheName(distributionVersion),
  );

// 配布物の URL ごとの SHA-256。一覧に無い URL は対象外
export const expectedDigestsOf = (
  manifest: DistributionManifest,
  distributionUrl: string,
): Map<string, string> =>
  new Map(
    [...manifest.core, manifest.lockFile, ...manifest.packages].map(({ fileName, sha256 }) => [
      new URL(fileName, distributionUrl).href,
      sha256,
    ]),
  );

export type CacheLike = {
  match: (url: string) => Promise<Response | undefined>;
  put: (url: string, response: Response) => Promise<void>;
  delete: (url: string) => Promise<boolean>;
};

export type CacheReport = { fromCache: number; fetched: number; refetched: number };

export type CachingFetchDependencies = {
  cache: CacheLike;
  // 置き換える前の fetch。対象外の URL もこれで素通しする
  network: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  digestOf: (bytes: ArrayBuffer) => Promise<string>;
  expectedDigests: Map<string, string>;
};

const urlOf = (input: RequestInfo | URL): string =>
  input instanceof Request ? input.url : input instanceof URL ? input.href : input;

const responseOf = (bytes: ArrayBuffer, headers: Headers): Response =>
  new Response(bytes, { status: 200, headers });

// 配布物は版ごとのキャッシュから渡し、ハッシュが合わなければ取り直す。取得したものもハッシュを確かめる
export const createCachingFetch = ({
  cache,
  network,
  digestOf,
  expectedDigests,
}: CachingFetchDependencies) => {
  const report: CacheReport = { fromCache: 0, fetched: 0, refetched: 0 };

  const fromCache = async (url: string, expected: string): Promise<Response | undefined> => {
    const cached = await cache.match(url);
    if (cached === undefined) {
      return undefined;
    }
    const bytes = await cached.arrayBuffer();
    if ((await digestOf(bytes)) === expected) {
      report.fromCache += 1;
      return responseOf(bytes, cached.headers);
    }
    await cache.delete(url);
    report.refetched += 1;
    return undefined;
  };

  const fromNetwork = async (url: string, expected: string): Promise<Response> => {
    const response = await network(url);
    if (!response.ok) {
      throw new Error(`${url} の取得が ${response.status} で失敗しました`);
    }
    const bytes = await response.arrayBuffer();
    const actual = await digestOf(bytes);
    if (actual !== expected) {
      throw new Error(`${url} のハッシュが一覧と違います（期待 ${expected}、実際 ${actual}）`);
    }
    await cache.put(url, responseOf(bytes, response.headers));
    report.fetched += 1;
    return responseOf(bytes, response.headers);
  };

  const cachingFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = urlOf(input);
    const expected = expectedDigests.get(url);
    if (expected === undefined) {
      return network(input, init);
    }
    return (await fromCache(url, expected)) ?? fromNetwork(url, expected);
  };

  return { cachingFetch, report };
};

export const sha256Hex = async (bytes: ArrayBuffer): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
