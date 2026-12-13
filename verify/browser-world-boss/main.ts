import { z } from "zod";
import {
  confirmedStateResponseSchema,
  startRunResponseSchema,
} from "../../src/domain/worldBoss/run.ts";
import { observationLogSchema } from "../../src/domain/worldBoss/observationEvent.ts";
import { historyRowsOf } from "../../src/domain/worldBoss/observationHistory.ts";
import { createBrowserRuntime } from "../../src/web/runtime/browserRuntime.ts";
import { requestThrough } from "../../src/web/runtime/runnerRequest.ts";
import { E5_SIMULTANEOUS_AND_RESEND } from "../../test/world_boss_fixtures.ts";

const runtime = createBrowserRuntime();
const url = (path: string): string => new URL(path, window.location.origin).href;

const element = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (found === null) {
    throw new Error(`#${id} がありません`);
  }
  return found;
};

const whenReady = (): Promise<void> =>
  new Promise((resolve) => {
    const check = async () => {
      const environment = await runtime.readEnvironment();
      element("state").textContent =
        environment.state === "preparing" ? environment.stage : environment.state;
      if (environment.state === "ready") {
        resolve();
      }
    };
    runtime.subscribe(() => void check());
    void check();
  });

const procedureReportSchema = z.looseObject({
  status: z.string(),
  reports: z.array(
    z.looseObject({ step: z.looseObject({ action: z.string() }), result: z.unknown() }),
  ),
});

const cell = (text: string): HTMLTableCellElement => {
  const td = document.createElement("td");
  td.textContent = text;
  return td;
};

const run = async (): Promise<void> => {
  await whenReady();
  const { procedure } = E5_SIMULTANEOUS_AND_RESEND;
  const started = await requestThrough(
    runtime.transport,
    url("/api/world-boss/runs"),
    startRunResponseSchema,
    {
      initialHp: procedure.initialHp,
    },
  );
  if (started.status !== "started") {
    throw new Error(`開始できません: ${JSON.stringify(started)}`);
  }
  const runPath = `/api/world-boss/runs/${started.run.runId}`;
  const outcome = await requestThrough(
    runtime.transport,
    url(`${runPath}/experiment/procedure`),
    procedureReportSchema,
    procedure,
  );
  const confirmed = await requestThrough(
    runtime.transport,
    url(`${runPath}/confirmed`),
    confirmedStateResponseSchema,
  );
  const { observations } = await requestThrough(
    runtime.transport,
    url(`${runPath}/observations`),
    z.looseObject({ observations: observationLogSchema }),
  );
  const rows = historyRowsOf(observations);
  rows.forEach((row) => {
    const tr = document.createElement("tr");
    tr.append(
      cell(String(row.sequence)),
      cell(row.point),
      cell(row.provenance),
      cell(row.attackId ?? ""),
      cell(row.detail),
    );
    element("tbody-anchor").append(tr);
  });
  const resend = outcome.reports.find(({ step }) => step.action === "resendDecisive");
  const summary = {
    procedure: outcome.status,
    confirmed: confirmed.status === "read" ? confirmed.confirmed.boss : confirmed,
    attackResults: confirmed.status === "read" ? confirmed.confirmed.attackResults.length : null,
    resend: resend?.result,
    rowsPerAttack: Object.fromEntries(
      [...new Set(rows.map(({ attackId }) => attackId).filter((id) => id !== null))].map((id) => [
        id,
        rows.filter(({ attackId }) => attackId === id).map(({ point }) => point),
      ]),
    ),
  };
  element("summary").textContent = JSON.stringify(summary, null, 2);
  document.body.dataset.result = JSON.stringify(summary);
};

void run().catch((error: unknown) => {
  element("summary").textContent = String(error);
  document.body.dataset.error = "true";
});
