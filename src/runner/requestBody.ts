import type { Context } from "hono";
import { z } from "zod";

export type ParsedBody<Body> = { ok: true; body: Body } | { ok: false; error: string };

export const parseRequestBody = async <Schema extends z.ZodType>(
  context: Context,
  schema: Schema,
): Promise<ParsedBody<z.infer<Schema>>> => {
  const json: unknown = await context.req.json().catch(() => undefined);
  const parsed = schema.safeParse(json);
  return parsed.success
    ? { ok: true, body: parsed.data }
    : { ok: false, error: z.prettifyError(parsed.error) };
};
