import { z } from "zod";
import type { AwsJsonResponse } from "./awsJson.ts";

const TRANSACTION_CANCELED = "TransactionCanceledException";
const SUCCESS_LABEL = "成功";

const textAttribute = z.object({ S: z.string() });
const numericAttribute = z.object({ N: z.string() });
const storedItemSchema = z.record(z.string(), z.unknown());

export const bossItemSchema = z.object({
  hp: numericAttribute,
  version: numericAttribute,
  finishingAttackId: textAttribute.optional(),
  winnerPlayerId: textAttribute.optional(),
});

export const attackResultItemSchema = z.object({
  itemId: textAttribute,
  playerId: textAttribute,
  outcome: textAttribute,
  hpAfter: numericAttribute,
  versionAfter: numericAttribute,
});

export const getItemSchema = z.object({ Item: storedItemSchema.optional() });
export const updateItemSchema = z.object({ Attributes: storedItemSchema.optional() });
export const querySchema = z.object({ Items: z.array(storedItemSchema) });
export const createTableSchema = z.object({
  TableDescription: z.object({ TableStatus: z.string() }),
});
export const describeTableSchema = z.object({ Table: z.object({ TableStatus: z.string() }) });

export const cancellationSchema = z.object({
  CancellationReasons: z.array(z.object({ Code: z.string(), Item: storedItemSchema.optional() })),
});

export const createQueueSchema = z.object({ QueueUrl: z.string() });
export const sendMessageSchema = z.object({ MessageId: z.string() });
export const queueAttributesSchema = z.object({ Attributes: z.record(z.string(), z.string()) });

const receivedMessageSchema = z.object({
  MessageId: z.string(),
  ReceiptHandle: z.string(),
  Body: z.string(),
  Attributes: z.record(z.string(), z.string()).optional(),
  MessageAttributes: z
    .record(z.string(), z.object({ StringValue: z.string().optional() }))
    .optional(),
});
export const receiveMessageSchema = z.object({
  Messages: z.array(receivedMessageSchema).optional(),
});
export type ReceivedMessage = z.infer<typeof receivedMessageSchema>;

export const parseBody = <Schema extends z.ZodType>(
  schema: Schema,
  body: unknown,
  context: string,
): z.infer<Schema> => {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new Error(
      `${context} の応答が想定した形ではありません: ${z.prettifyError(parsed.error)}`,
    );
  }
  return parsed.data;
};

export type BossRecord = {
  hp: number;
  version: number;
  finishingAttackId: string | undefined;
  winnerPlayerId: string | undefined;
};

export const toBossRecord = (item: unknown, context: string): BossRecord => {
  const boss = parseBody(bossItemSchema, item, context);
  return {
    hp: Number(boss.hp.N),
    version: Number(boss.version.N),
    finishingAttackId: boss.finishingAttackId?.S,
    winnerPlayerId: boss.winnerPlayerId?.S,
  };
};

export const describeBoss = (boss: BossRecord | undefined): string =>
  boss === undefined
    ? "項目なし"
    : [
        `hp=${boss.hp}`,
        `version=${boss.version}`,
        ...(boss.finishingAttackId === undefined ? [] : [`決定打=${boss.finishingAttackId}`]),
        ...(boss.winnerPlayerId === undefined ? [] : [`勝者=${boss.winnerPlayerId}`]),
      ].join(" ");

export const cancellationCodes = (response: AwsJsonResponse): string[] => {
  const parsed = cancellationSchema.safeParse(response.body);
  return parsed.success ? parsed.data.CancellationReasons.map((reason) => reason.Code) : [];
};

export const cancellationItem = (response: AwsJsonResponse, reasonIndex: number): unknown => {
  const parsed = cancellationSchema.safeParse(response.body);
  return parsed.success ? parsed.data.CancellationReasons[reasonIndex]?.Item : undefined;
};

export const describeResponse = (response: AwsJsonResponse): string => {
  if (response.errorType === undefined) {
    return SUCCESS_LABEL;
  }
  return response.errorType === TRANSACTION_CANCELED
    ? `${response.errorType} [${cancellationCodes(response).join(", ")}]`
    : response.errorType;
};
