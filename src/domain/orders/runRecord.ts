import { elementIdSchema } from "../elementId.ts";
import { z } from "zod";
import { designSchema, serviceKindSchema } from "./design.ts";
import { designSnapshotSchema } from "./designSnapshot.ts";
import { inputOperationSchema } from "./nodeOperations.ts";

const failedOutcomeSchema = z.object({ status: z.literal("failed"), reason: z.string() });

// SNS 経由で届いたメッセージは、発行時の ID とトピックを持つ
export const receivedMessageSchema = z.object({
  messageId: z.string(),
  payload: z.string(),
  deliveredBy: z
    .object({
      topicArn: z.string(),
      publishedMessageId: z.string(),
      // 受信時に構成図にあった購読。接続を外した後にキューに残っていた注文を受信する場合は付かない。
      connectionId: elementIdSchema.optional(),
    })
    .nullable(),
});
export type ReceivedObservation = z.infer<typeof receivedMessageSchema>;

const recordBaseSchema = z.object({
  id: z.string(),
  at: z.iso.datetime(),
  target: z.object({
    nodeId: elementIdSchema,
    kind: serviceKindSchema,
    label: z.string(),
    resourceName: z.string(),
  }),
  configuration: designSnapshotSchema,
});

// accepted は「API が受け付けた」事実だけを表す。下流に届いたかどうかは受信の記録でしか分からない
export const inputRecordSchema = recordBaseSchema.extend({
  kind: z.literal("input"),
  operation: inputOperationSchema,
  payload: z.string(),
  outcome: z.discriminatedUnion("status", [
    z.object({ status: z.literal("accepted"), messageId: z.string() }),
    failedOutcomeSchema,
  ]),
});
export type InputRecord = z.infer<typeof inputRecordSchema>;

export const receiveRecordSchema = recordBaseSchema.extend({
  kind: z.literal("receive"),
  outcome: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("received"),
      messages: z.array(receivedMessageSchema),
      // 受信したメッセージはキューから取り除かれ、同じキューをもう一度調べても現れない
      effect: z.literal("removedFromQueue"),
    }),
    failedOutcomeSchema,
  ]),
});
export type ReceiveRecord = z.infer<typeof receiveRecordSchema>;

export const runRecordSchema = z.discriminatedUnion("kind", [
  inputRecordSchema,
  receiveRecordSchema,
]);
export type RunRecord = z.infer<typeof runRecordSchema>;

export const runHistorySchema = z.array(runRecordSchema);

export const inputRequestSchema = z.object({
  design: designSchema,
  nodeId: elementIdSchema,
  payload: z.string().min(1),
});
export type InputRequest = z.infer<typeof inputRequestSchema>;

export const receiveRequestSchema = z.object({ design: designSchema, nodeId: elementIdSchema });
export type ReceiveRequest = z.infer<typeof receiveRequestSchema>;
