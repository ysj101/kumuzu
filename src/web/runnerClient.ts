import type { z } from "zod";
import { emulatorStatusSchema, type EmulatorStatus } from "../domain/emulatorStatus.ts";

const REQUEST_TIMEOUT_MS = 30_000;

export const requestRunner = async <Schema extends z.ZodType>(
  path: string,
  schema: Schema,
  body?: unknown,
): Promise<z.infer<Schema>> => {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`${path} が ${response.status} を返しました: ${await response.text()}`);
  }
  return schema.parse(await response.json());
};

export const fetchEmulatorStatus = (): Promise<EmulatorStatus> =>
  requestRunner("/api/emulator", emulatorStatusSchema);
