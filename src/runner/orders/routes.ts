import { Hono } from "hono";
import type { MessagingGateway } from "../messagingGateway.ts";
import { designSchema, findNode } from "../../domain/orders/design.ts";
import { canReceiveFrom } from "../../domain/orders/nodeOperations.ts";
import { inputRequestSchema, receiveRequestSchema } from "../../domain/orders/runRecord.ts";
import { applyDesign } from "./provisioning/applyDesign.ts";
import { parseRequestBody } from "../requestBody.ts";
import { executeInput, executeReceive } from "./runs/executeRun.ts";
import { createRunHistory } from "./runs/runHistory.ts";

const HTTP_BAD_REQUEST = 400;
const NODE_NOT_IN_DESIGN = "対象のノードが構成にありません";
const CANNOT_RECEIVE_FROM_NODE =
  "トピックはメッセージを保持しないので受信できません。購読しているキューを調べてください";

export const createOrderRoutes = (gateway: MessagingGateway, now: () => Date): Hono => {
  const app = new Hono();
  const history = createRunHistory(now);
  app.post("/design/apply", async (context) => {
    const parsed = await parseRequestBody(context, designSchema);
    return parsed.ok
      ? context.json(await applyDesign(gateway, parsed.body))
      : context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
  });
  app.get("/runs", (context) => context.json(history.list()));
  app.post("/runs/input", async (context) => {
    const parsed = await parseRequestBody(context, inputRequestSchema);
    if (!parsed.ok) {
      return context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
    }
    const { design, nodeId, payload } = parsed.body;
    const node = findNode(design, nodeId);
    return node === undefined
      ? context.json({ error: NODE_NOT_IN_DESIGN }, HTTP_BAD_REQUEST)
      : context.json(await executeInput({ gateway, history }, design, node, payload));
  });
  app.post("/runs/receive", async (context) => {
    const parsed = await parseRequestBody(context, receiveRequestSchema);
    if (!parsed.ok) {
      return context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
    }
    const { design, nodeId } = parsed.body;
    const node = findNode(design, nodeId);
    if (node === undefined) {
      return context.json({ error: NODE_NOT_IN_DESIGN }, HTTP_BAD_REQUEST);
    }
    return canReceiveFrom(node.kind)
      ? context.json(await executeReceive({ gateway, history }, design, node))
      : context.json({ error: CANNOT_RECEIVE_FROM_NODE }, HTTP_BAD_REQUEST);
  });
  return app;
};
