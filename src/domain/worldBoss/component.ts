import { z } from "zod";
import { PLAYER_LABEL, type PlayerId } from "./player.ts";

// 端末と、アプリ内で動作を再現する Lambda・AppSync Events。各役割は1個まで。
export const localComponentKindSchema = z.enum([
  "aoiTerminal",
  "renTerminal",
  "reception",
  "tallyWorker",
  "notifier",
]);
export type LocalComponentKind = z.infer<typeof localComponentKindSchema>;

// パレットから置く。エミュレーター上のリソースに対応する
export const awsResourceKindSchema = z.enum(["dynamoDbTable", "sqsQueue"]);
export type AwsResourceKind = z.infer<typeof awsResourceKindSchema>;

export const componentKindSchema = z.enum([
  ...localComponentKindSchema.options,
  ...awsResourceKindSchema.options,
]);
export type ComponentKind = z.infer<typeof componentKindSchema>;

export const TERMINAL_KIND_OF_PLAYER: Record<PlayerId, LocalComponentKind> = {
  aoi: "aoiTerminal",
  ren: "renTerminal",
};

export const COMPONENT_KIND_LABEL: Record<ComponentKind, string> = {
  aoiTerminal: `${PLAYER_LABEL.aoi}の端末`,
  renTerminal: `${PLAYER_LABEL.ren}の端末`,
  reception: "Lambda（受付）",
  tallyWorker: "Lambda（集計）",
  notifier: "AppSync Events",
  dynamoDbTable: "DynamoDB テーブル",
  sqsQueue: "SQS キュー",
};

export const isLocalComponentKind = (kind: ComponentKind): kind is LocalComponentKind =>
  localComponentKindSchema.safeParse(kind).success;

export const isAwsResourceKind = (kind: ComponentKind): kind is AwsResourceKind =>
  awsResourceKindSchema.safeParse(kind).success;

export const connectionOperationSchema = z.enum([
  "sendAttack",
  "storeAcceptedAttack",
  "receiveStoredAttack",
  "updateHpConditionally",
  "handOverConfirmedState",
  "notifyConfirmedState",
  "readConfirmedState",
]);
export type ConnectionOperation = z.infer<typeof connectionOperationSchema>;

export const CONNECTION_OPERATION_LABEL: Record<ConnectionOperation, string> = {
  sendAttack: "攻撃を送る",
  storeAcceptedAttack: "受理した攻撃を格納",
  receiveStoredAttack: "格納された攻撃を受信",
  updateHpConditionally: "HP を条件付き更新",
  handOverConfirmedState: "確定状態の更新を渡す",
  notifyConfirmedState: "確定状態を通知",
  readConfirmedState: "確定状態を読み直す",
};
