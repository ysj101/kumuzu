import type { QueueRef, TopicRef } from "../../messagingGateway.ts";

export type ProvisionedResource =
  | { kind: "sqsQueue"; resourceName: string; queue: QueueRef }
  | { kind: "snsTopic"; resourceName: string; topic: TopicRef };

export type NodeProvision =
  { status: "available"; resource: ProvisionedResource } | { status: "failed"; reason: string };

export type NodeProvisions = ReadonlyMap<string, NodeProvision>;

export const resourceArnOf = (resource: ProvisionedResource): string =>
  resource.kind === "sqsQueue" ? resource.queue.queueArn : resource.topic.topicArn;
