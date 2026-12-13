import type { z } from "zod";
import { activeRuntime } from "./runtime/activeRuntime.ts";
import { requestThrough } from "./runtime/runnerRequest.ts";

export const requestRunner = <Schema extends z.ZodType>(
  path: string,
  schema: Schema,
  body?: unknown,
): Promise<z.infer<Schema>> => requestThrough(activeRuntime().transport, path, schema, body);
