import { judgeConnection } from "../../../domain/orders/connectionRules.ts";
import { findNode, type Design, type DesignConnection } from "../../../domain/orders/design.ts";
import type { QueueRef, SubscriptionRef } from "../../messagingGateway.ts";
import type { NodeProvisions, ProvisionedResource } from "./nodeProvision.ts";

export type ConnectionPlan =
  | { connectionId: string; action: "subscribe"; topicArn: string; queue: QueueRef }
  | { connectionId: string; action: "refuse"; reason: string };

const availableResource = (
  provisions: NodeProvisions,
  nodeId: string,
): ProvisionedResource | undefined => {
  const provision = provisions.get(nodeId);
  return provision?.status === "available" ? provision.resource : undefined;
};

const unavailableReason = (design: Design, nodeId: string): string =>
  `「${findNode(design, nodeId)?.label ?? nodeId}」を利用できないため、接続を反映できません`;

const planConnection = (
  design: Design,
  provisions: NodeProvisions,
  connection: DesignConnection,
): ConnectionPlan => {
  const refuse = (reason: string): ConnectionPlan => ({
    connectionId: connection.id,
    action: "refuse",
    reason,
  });
  const judgement = judgeConnection(design, connection.sourceNodeId, connection.targetNodeId);
  if (!judgement.allowed) {
    return refuse(judgement.reason);
  }
  const source = availableResource(provisions, connection.sourceNodeId);
  const target = availableResource(provisions, connection.targetNodeId);
  if (source?.kind !== "snsTopic") {
    return refuse(unavailableReason(design, connection.sourceNodeId));
  }
  if (target?.kind !== "sqsQueue") {
    return refuse(unavailableReason(design, connection.targetNodeId));
  }
  return {
    connectionId: connection.id,
    action: "subscribe",
    topicArn: source.topic.topicArn,
    queue: target.queue,
  };
};

export const planConnections = (design: Design, provisions: NodeProvisions): ConnectionPlan[] =>
  design.connections.map((connection) => planConnection(design, provisions, connection));

export const topicArnsAllowedOn = (plans: ConnectionPlan[], queueArn: string): string[] =>
  plans.flatMap((plan) =>
    plan.action === "subscribe" && plan.queue.queueArn === queueArn ? [plan.topicArn] : [],
  );

// 図から外された接続の購読。残すと、線が無いのに配信され続ける
export const staleSubscriptions = (
  existing: SubscriptionRef[],
  plans: ConnectionPlan[],
  topicArn: string,
): SubscriptionRef[] => {
  const wantedQueueArns = plans.flatMap((plan) =>
    plan.action === "subscribe" && plan.topicArn === topicArn ? [plan.queue.queueArn] : [],
  );
  return existing.filter((subscription) => !wantedQueueArns.includes(subscription.queueArn));
};
