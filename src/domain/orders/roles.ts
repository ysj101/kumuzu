import type { Design } from "./design.ts";

export type OrderRoles = { delivery: string | null; audit: string | null };

export const defaultOrderRoles = (design: Design): OrderRoles => {
  const queues = design.nodes.filter((node) => node.kind === "sqsQueue");
  return { delivery: queues[0]?.id ?? null, audit: queues[1]?.id ?? null };
};

export const retainOrderRoles = (
  design: Design,
  selected: Partial<OrderRoles>,
): Partial<OrderRoles> => {
  const defaults = defaultOrderRoles(design);
  return {
    delivery:
      selected.delivery === undefined ? (defaults.delivery ?? undefined) : selected.delivery,
    audit: selected.audit === undefined ? (defaults.audit ?? undefined) : selected.audit,
  };
};
