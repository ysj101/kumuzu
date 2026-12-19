import { COMPONENT_KIND_LABEL } from "./component.ts";
import { z } from "zod";

export const observationPointSchema = z.enum([
  "pressed",
  "held",
  "released",
  "accepted",
  "enqueued",
  "confirmed",
  "terminalReflected",
  "confirmedStateRead",
  "workerStopped",
  "workerResumed",
  "notificationHoldArmed",
  "notificationHeld",
  "notificationReleased",
  "notificationDelivered",
]);
export type ObservationPoint = z.infer<typeof observationPointSchema>;

export const OBSERVATION_POINT_LABEL: Record<ObservationPoint, string> = {
  pressed: "押下",
  held: "保留",
  released: "解放",
  accepted: "受付",
  enqueued: "キューへの登録",
  confirmed: "確定",
  terminalReflected: "端末反映",
  confirmedStateRead: "確定状態の読出し",
  workerStopped: "集計ワーカーの停止",
  workerResumed: "集計ワーカーの再開",
  notificationHoldArmed: "通知の保留の開始",
  notificationHeld: "通知の保留",
  notificationReleased: "通知の解放",
  notificationDelivered: "通知の配送",
};

// 観測した事実の出所。実験装置の操作と、AWS の API が返した結果を混ぜて見せないために分ける
export const observationSourceSchema = z.enum([
  "terminal",
  "experimentRig",
  "reception",
  "worker",
  "notifier",
  "sqs",
  "database",
]);
export type ObservationSource = z.infer<typeof observationSourceSchema>;

export const OBSERVATION_SOURCE_LABEL: Record<ObservationSource, string> = {
  terminal: "端末",
  experimentRig: "実験装置",
  reception: COMPONENT_KIND_LABEL.reception,
  worker: COMPONENT_KIND_LABEL.tallyWorker,
  notifier: COMPONENT_KIND_LABEL.notifier,
  sqs: "SQS",
  database: "DB",
};
