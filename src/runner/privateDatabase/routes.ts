import { Hono } from "hono";
import { privateDatabaseConfigurationSchema } from "../../domain/privateDatabase/configuration.ts";
import { privateDatabaseReachabilityRequestSchema } from "../../domain/privateDatabase/reachability.ts";
import { parseRequestBody } from "../requestBody.ts";
import { applyConfiguration } from "./applyConfiguration.ts";
import type { PrivateNetwork } from "./privateNetwork.ts";
import { reachabilityOfConfiguration } from "./reachabilityOfConfiguration.ts";
import { readBackConfiguration } from "./readBackConfiguration.ts";

const HTTP_BAD_REQUEST = 400;

// 二つの反映が同時に「まだ無い」と読むと、両方が作ってしまう。前の反映が終わってから次を読む
const oneAtATime = () => {
  const queue: { tail: Promise<unknown> } = { tail: Promise.resolve() };
  return <Result>(operation: () => Promise<Result>): Promise<Result> => {
    const result = queue.tail.then(() => operation());
    queue.tail = result.catch(() => undefined);
    return result;
  };
};

export const createPrivateDatabaseRoutes = (network: PrivateNetwork): Hono => {
  const app = new Hono();
  const serialized = oneAtATime();
  app.post("/apply", async (context) => {
    const parsed = await parseRequestBody(context, privateDatabaseConfigurationSchema);
    return parsed.ok
      ? context.json(await serialized(() => applyConfiguration(network, parsed.body)))
      : context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
  });
  // 反映と読み戻しを同じ順番に入れる。間に別の反映が入ると、読んだ中身が送られた構成と食い違う
  app.post("/read-back", async (context) => {
    const parsed = await parseRequestBody(context, privateDatabaseConfigurationSchema);
    return parsed.ok
      ? context.json(await serialized(() => readBackConfiguration(network, parsed.body)))
      : context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
  });
  // 届くかどうかも、反映と読み戻しと同じ順番に入れる
  app.post("/reachability", async (context) => {
    const parsed = await parseRequestBody(context, privateDatabaseReachabilityRequestSchema);
    return parsed.ok
      ? context.json(await serialized(() => reachabilityOfConfiguration(network, parsed.body)))
      : context.json({ error: parsed.error }, HTTP_BAD_REQUEST);
  });
  return app;
};
