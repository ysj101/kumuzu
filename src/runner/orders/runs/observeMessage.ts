import { z } from "zod";
import type { ReceivedObservation } from "../../../domain/orders/runRecord.ts";
import type { ReceivedMessage } from "../../messagingGateway.ts";

const notificationSchema = z.object({
  Type: z.literal("Notification"),
  MessageId: z.string(),
  TopicArn: z.string(),
  Message: z.string(),
});

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

// SNS はキューに届ける本文を通知の形式で包む。包まれていれば発行された内容を取り出す
export const observeMessage = (received: ReceivedMessage): ReceivedObservation => {
  const notification = notificationSchema.safeParse(parseJson(received.body));
  return notification.success
    ? {
        messageId: received.messageId,
        payload: notification.data.Message,
        deliveredBy: {
          topicArn: notification.data.TopicArn,
          publishedMessageId: notification.data.MessageId,
        },
      }
    : { messageId: received.messageId, payload: received.body, deliveredBy: null };
};
