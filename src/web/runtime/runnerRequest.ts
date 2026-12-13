import type { z } from "zod";
import type { RunnerTransport } from "./runtime.ts";

const REQUEST_TIMEOUT_MS = 30_000;

export const requestThrough = async <Schema extends z.ZodType>(
  transport: RunnerTransport,
  path: string,
  schema: Schema,
  body?: unknown,
): Promise<z.infer<Schema>> => {
  const request = new Request(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const response = await transport(request);
  if (!response.ok) {
    throw new Error(`${path} が ${response.status} を返しました: ${await response.text()}`);
  }
  return schema.parse(await response.json());
};
