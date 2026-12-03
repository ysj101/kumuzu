import { z } from "zod";
import type { ServiceKind } from "./design.ts";

export const inputOperationSchema = z.enum(["sendMessage", "publish"]);
export type InputOperation = z.infer<typeof inputOperationSchema>;

const INPUT_OPERATION_BY_KIND: Record<ServiceKind, InputOperation> = {
  sqsQueue: "sendMessage",
  snsTopic: "publish",
};

export const INPUT_OPERATION_LABEL: Record<InputOperation, string> = {
  sendMessage: "キューへ送信",
  publish: "トピックへ発行",
};

export const inputOperationOf = (kind: ServiceKind): InputOperation =>
  INPUT_OPERATION_BY_KIND[kind];

// トピックはメッセージを保持しないので、届いたかどうかは購読しているキューでしか調べられない
export const canReceiveFrom = (kind: ServiceKind): boolean => kind === "sqsQueue";
