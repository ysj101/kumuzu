import { serve } from "@hono/node-server";
import { RUNNER_HOST, RUNNER_ORIGIN, RUNNER_PORT } from "./address.ts";
import { createRunnerApp } from "./app.ts";

serve({ fetch: createRunnerApp().fetch, hostname: RUNNER_HOST, port: RUNNER_PORT }, () => {
  console.log(`kumuzu runner listening on ${RUNNER_ORIGIN}`);
});
