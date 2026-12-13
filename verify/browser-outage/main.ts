import { verifyAcrossOutage } from "../../scripts/worldBossOutage/outageFlow.ts";
import { formatSections, hasUnexpected } from "../../scripts/worldBossSpike/observation.ts";
import { startAwsWorker, type AwsWorkerClient } from "../../src/browserAws/awsWorkerClient.ts";
import { createBrowserAws } from "../../src/browserAws/browserAws.ts";
import { browserRunnerHost, pauseFor } from "../../src/runner/browserRunner.ts";
import { composeWorldBossDependencies } from "../../src/runner/composeRunner.ts";

const element = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (found === null) {
    throw new Error(`#${id} がありません`);
  }
  return found;
};

const whenReady = (client: AwsWorkerClient): Promise<void> =>
  new Promise((resolve, reject) => {
    const check = () => {
      const state = client.state();
      element("state").textContent = state.status;
      if (state.status === "ready") {
        resolve();
      } else if (state.status === "failed") {
        reject(new Error(state.reason));
      }
    };
    client.subscribe(check);
    check();
  });

// 製品のブラウザ内の実行部と同じ組み立て。止めると Worker を破棄し、起こすと新しい Worker で準備完了まで待つ
const current = { client: startAwsWorker() };
const dependencies = composeWorldBossDependencies(
  browserRunnerHost(createBrowserAws(() => current.client, pauseFor)),
);

const run = async (): Promise<void> => {
  await whenReady(current.client);
  const { sections, cleanup } = await verifyAcrossOutage(dependencies, {
    stop: async () => current.client.terminate(),
    start: async () => {
      current.client = startAwsWorker();
      await whenReady(current.client);
    },
  });
  const all = [...sections, cleanup];
  element("result").textContent = formatSections(all);
  document.body.dataset.result = JSON.stringify({ unexpected: hasUnexpected(all) });
};

void run().catch((error: unknown) => {
  element("result").textContent =
    error instanceof Error ? `${error.message}\n${String(error.cause)}` : String(error);
  document.body.dataset.error = "true";
});
