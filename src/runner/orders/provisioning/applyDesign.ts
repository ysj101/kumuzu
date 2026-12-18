import type {
  ApplyResult,
  ConnectionState,
  NodeState,
} from "../../../domain/orders/applyResult.ts";
import type { Design, DesignNode } from "../../../domain/orders/design.ts";
import { resourceNameOf } from "../../../domain/orders/resourceName.ts";
import { describeError } from "../../describeError.ts";
import type { MessagingGateway } from "../../messagingGateway.ts";
import {
  resourceArnOf,
  type NodeProvision,
  type NodeProvisions,
  type ProvisionedResource,
} from "./nodeProvision.ts";
import {
  planConnections,
  staleSubscriptions,
  topicArnsAllowedOn,
  type ConnectionPlan,
} from "./planConnections.ts";

type FailureReasons = ReadonlyMap<string, string>;

const reasonsOf = (entries: (readonly [string, string] | undefined)[]): FailureReasons =>
  new Map(entries.filter((entry) => entry !== undefined));

const createResource = async (
  gateway: MessagingGateway,
  node: DesignNode,
): Promise<ProvisionedResource> => {
  const resourceName = resourceNameOf(node);
  return node.kind === "sqsQueue"
    ? { kind: "sqsQueue", resourceName, queue: await gateway.ensureQueue(resourceName) }
    : { kind: "snsTopic", resourceName, topic: await gateway.ensureTopic(resourceName) };
};

const provisionNode = async (
  gateway: MessagingGateway,
  node: DesignNode,
): Promise<NodeProvision> => {
  try {
    return { status: "available", resource: await createResource(gateway, node) };
  } catch (error) {
    return { status: "failed", reason: describeError(error) };
  }
};

export const provisionNodes = async (
  gateway: MessagingGateway,
  nodes: DesignNode[],
): Promise<NodeProvisions> =>
  new Map(
    await Promise.all(
      nodes.map(async (node) => [node.id, await provisionNode(gateway, node)] as const),
    ),
  );

const availableResources = (provisions: NodeProvisions): [string, ProvisionedResource][] =>
  [...provisions].flatMap(([nodeId, provision]) =>
    provision.status === "available" ? [[nodeId, provision.resource]] : [],
  );

// 戻り値のキーはキューの ARN
const applyQueuePolicies = async (
  gateway: MessagingGateway,
  provisions: NodeProvisions,
  plans: ConnectionPlan[],
): Promise<FailureReasons> =>
  reasonsOf(
    await Promise.all(
      availableResources(provisions).map(async ([, resource]) => {
        if (resource.kind !== "sqsQueue") {
          return undefined;
        }
        const { queue } = resource;
        try {
          await gateway.allowTopicsToSend(queue, topicArnsAllowedOn(plans, queue.queueArn));
          return undefined;
        } catch (error) {
          return [queue.queueArn, describeError(error)] as const;
        }
      }),
    ),
  );

const applyConnection = async (
  gateway: MessagingGateway,
  plan: ConnectionPlan,
  policyFailures: FailureReasons,
): Promise<ConnectionState> => {
  if (plan.action === "refuse") {
    return { status: "failed", reason: plan.reason };
  }
  const policyFailure = policyFailures.get(plan.queue.queueArn);
  if (policyFailure !== undefined) {
    return { status: "failed", reason: `キューポリシーを設定できませんでした: ${policyFailure}` };
  }
  try {
    const { subscriptionArn } = await gateway.subscribe(plan.topicArn, plan.queue.queueArn);
    return { status: "available", subscriptionArn };
  } catch (error) {
    return { status: "failed", reason: describeError(error) };
  }
};

// 戻り値のキーはトピックのノードの ID
const removeStaleSubscriptions = async (
  gateway: MessagingGateway,
  provisions: NodeProvisions,
  plans: ConnectionPlan[],
): Promise<FailureReasons> =>
  reasonsOf(
    await Promise.all(
      availableResources(provisions).map(async ([nodeId, resource]) => {
        if (resource.kind !== "snsTopic") {
          return undefined;
        }
        const { topicArn } = resource.topic;
        try {
          const existing = await gateway.listSubscriptions(topicArn);
          await Promise.all(
            staleSubscriptions(existing, plans, topicArn).map((subscription) =>
              gateway.unsubscribe(subscription.subscriptionArn),
            ),
          );
          return undefined;
        } catch (error) {
          return [
            nodeId,
            `外した接続の購読を解除できませんでした: ${describeError(error)}`,
          ] as const;
        }
      }),
    ),
  );

const toNodeState = (
  provision: NodeProvision,
  unsubscribeFailure: string | undefined,
): NodeState => {
  if (provision.status === "failed") {
    return provision;
  }
  if (unsubscribeFailure !== undefined) {
    return { status: "failed", reason: unsubscribeFailure };
  }
  return {
    status: "available",
    resourceName: provision.resource.resourceName,
    resourceArn: resourceArnOf(provision.resource),
  };
};

export const applyDesign = async (
  gateway: MessagingGateway,
  design: Design,
): Promise<ApplyResult> => {
  const provisions = await provisionNodes(gateway, design.nodes);
  const plans = planConnections(design, provisions);
  const policyFailures = await applyQueuePolicies(gateway, provisions, plans);
  const connectionStates = await Promise.all(
    plans.map(
      async (plan) =>
        [plan.connectionId, await applyConnection(gateway, plan, policyFailures)] as const,
    ),
  );
  const unsubscribeFailures = await removeStaleSubscriptions(gateway, provisions, plans);
  return {
    nodes: Object.fromEntries(
      [...provisions].map(([nodeId, provision]) => [
        nodeId,
        toNodeState(provision, unsubscribeFailures.get(nodeId)),
      ]),
    ),
    connections: Object.fromEntries(connectionStates),
  };
};
