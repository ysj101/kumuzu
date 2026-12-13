import { z } from "zod";

export const awsServiceSchema = z.enum(["sqs", "sns", "dynamodb"]);
export type AwsService = z.infer<typeof awsServiceSchema>;

export const startupStageSchema = z.enum(["loadingPython", "installingPackages", "startingMoto"]);
export type StartupStage = z.infer<typeof startupStageSchema>;

export const STARTUP_STAGE_LABEL: Record<StartupStage, string> = {
  loadingPython: "Python（Pyodide）を起動中",
  installingPackages: "Moto と依存を導入中",
  startingMoto: "Moto を初期化中",
};

export const serializedRequestSchema = z.object({
  method: z.string(),
  hostname: z.string(),
  path: z.string(),
  queryString: z.string(),
  headers: z.record(z.string(), z.string()),
  body: z.string(),
});
export type SerializedRequest = z.infer<typeof serializedRequestSchema>;

export const serializedResponseSchema = z.object({
  statusCode: z.number().int(),
  headers: z.record(z.string(), z.string()),
  body: z.string(),
});
export type SerializedResponse = z.infer<typeof serializedResponseSchema>;

export const toWorkerMessageSchema = z.object({
  type: z.literal("request"),
  requestId: z.number().int(),
  service: awsServiceSchema,
  request: serializedRequestSchema,
});
export type ToWorkerMessage = z.infer<typeof toWorkerMessageSchema>;

export const fromWorkerMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("stage"), stage: startupStageSchema }),
  z.object({ type: z.literal("ready") }),
  z.object({ type: z.literal("startFailed"), reason: z.string() }),
  z.object({
    type: z.literal("response"),
    requestId: z.number().int(),
    response: serializedResponseSchema,
  }),
  z.object({ type: z.literal("requestFailed"), requestId: z.number().int(), reason: z.string() }),
]);
export type FromWorkerMessage = z.infer<typeof fromWorkerMessageSchema>;
