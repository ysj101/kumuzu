import { roleChoice } from "../roleChoice.ts";
import type { Design } from "./design.ts";

export type OrderRoles = { delivery: string | null; audit: string | null };

export function orderChoices(
  design: Design,
  targetId: string | null,
  selected: Partial<OrderRoles>,
  followUp: boolean,
) {
  const target = design.nodes.find((n) => n.id === targetId);
  const queues = design.nodes.filter(
    (n) =>
      n.kind === "sqsQueue" &&
      (target?.kind === "snsTopic"
        ? design.connections.some((c) => c.sourceNodeId === target.id && c.targetNodeId === n.id)
        : target?.id === n.id),
  );
  const delivery = roleChoice(queues, selected.delivery);
  const audit = roleChoice(
    followUp && delivery.id ? queues.filter((n) => n.id !== delivery.id) : [],
    selected.audit,
  );
  return { delivery, audit };
}
