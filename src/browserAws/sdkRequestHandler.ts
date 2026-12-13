import type { AwsService, SerializedRequest, SerializedResponse } from "./awsWorkerProtocol.ts";

type QueryValue = string | (string | null)[] | null | undefined;

// AWS SDK が requestHandler に渡す要求のうち、ブラウザ内の AWS に渡す部分
export type SdkHttpRequest = {
  method: string;
  hostname: string;
  path: string;
  query?: Record<string, QueryValue>;
  headers: Record<string, string>;
  body?: unknown;
};

export const BROWSER_AWS_REGION = "us-east-1";

export const queryStringOf = (query: Record<string, QueryValue> = {}): string => {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    const values = Array.isArray(value) ? value : [value];
    values.forEach((each) => params.append(key, each ?? ""));
  });
  return params.toString();
};

export const bodyTextOf = (body: unknown): string => {
  if (body === undefined || body === null) {
    return "";
  }
  if (typeof body === "string") {
    return body;
  }
  if (body instanceof Uint8Array) {
    return new TextDecoder().decode(body);
  }
  throw new Error("ブラウザ内の AWS へ渡せない形の本文です");
};

export const serializeRequest = (request: SdkHttpRequest): SerializedRequest => ({
  method: request.method,
  hostname: request.hostname,
  path: request.path,
  queryString: queryStringOf(request.query),
  headers: request.headers,
  body: bodyTextOf(request.body),
});

export const toSdkResponse = ({ statusCode, headers, body }: SerializedResponse) => ({
  response: { statusCode, headers, body: new TextEncoder().encode(body) },
});

export type SendToAws = (
  service: AwsService,
  request: SerializedRequest,
  signal?: AbortSignal,
) => Promise<SerializedResponse>;

const signalOf = (options: { abortSignal?: unknown } | undefined): AbortSignal | undefined =>
  options?.abortSignal instanceof AbortSignal ? options.abortSignal : undefined;

// SDK の送信をブラウザ内の AWS へ渡す。認証情報は署名を作るためだけの架空の値で、ネットワークへは出ない
export const browserAwsClientConfig = (service: AwsService, sendToAws: SendToAws) => ({
  region: BROWSER_AWS_REGION,
  endpoint: `https://${service}.${BROWSER_AWS_REGION}.amazonaws.com`,
  credentials: { accessKeyId: "KUMUZUBROWSERONLY", secretAccessKey: "kumuzu-browser-only" },
  maxAttempts: 1,
  disableHostPrefix: true,
  requestHandler: {
    handle: async (request: SdkHttpRequest, options?: { abortSignal?: unknown }) =>
      toSdkResponse(await sendToAws(service, serializeRequest(request), signalOf(options))),
  },
});
