import { z } from "zod";
export const buyer = z.enum(["A", "B"]);
export type Buyer = z.infer<typeof buyer>;
export const slot = z.object({
  owner: z.enum(["A", "B", "-"]),
  revision: z.number(),
  state: z.enum(["free", "held", "paid"]),
  expires: z.number(),
  reservation: z.string(),
});
export type Slot = z.infer<typeof slot>;
export const empty: Slot = { owner: "-", revision: 0, state: "free", expires: 0, reservation: "-" };
export const guards = z.object({
  version: z.boolean(),
  identity: z.boolean(),
  active: z.boolean(),
  deadline: z.boolean(),
});
export type Guards = z.infer<typeof guards>;
export const unguarded: Guards = {
  version: false,
  identity: false,
  active: false,
  deadline: false,
};
export const reserve = (before: Slot, owner: Buyer, time: number): Slot => ({
  owner,
  state: "held",
  expires: time + 15,
  revision: before.revision + 1,
  reservation: owner + "-" + time,
});
