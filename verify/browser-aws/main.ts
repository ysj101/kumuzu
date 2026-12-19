import { useWasm } from "../../src/browserAws/engine.ts";
import { z } from "zod";
import {
  CreateQueueCommand,
  GetQueueUrlCommand,
  ListQueuesCommand,
  SQSClient,
} from "@aws-sdk/client-sqs";
import { probe } from "./probe.ts";
import { STARTUP_STAGE_LABEL, type AwsService } from "../../src/browserAws/awsWorkerProtocol.ts";
import {
  startAwsWorker,
  type AwsWorkerClient,
  type AwsWorkerState,
} from "../../src/browserAws/awsWorkerClient.ts";
import manifestJson from "../../src/browserAws/distribution/manifest.json";
import { distributionManifestSchema } from "../../src/browserAws/distribution/manifestSchema.ts";
import { distributionCacheName } from "../../src/browserAws/distributionCache.ts";
import { createBrowserAws } from "../../src/browserAws/browserAws.ts";
import { browserAwsClientConfig } from "../../src/browserAws/sdkRequestHandler.ts";
import { pauseFor } from "../../src/runner/browserRunner.ts";
import type { QueueRef } from "../../src/runner/messagingGateway.ts";

const LEFTOVER_QUEUE = "kumuzu-leftover";
const notificationSchema = z.object({ Message: z.string() });
const CORRUPTED_PACKAGE = "botocore";
const manifest = distributionManifestSchema.parse(manifestJson);

const element = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (found === null) {
    throw new Error(`#${id} がありません`);
  }
  return found;
};

const startedAt = performance.now();
const log = (line: string): void => {
  element("log").append(`${Math.round(performance.now() - startedAt)} ms  ${line}\n`);
};

const describeState = (state: AwsWorkerState): string => {
  if (state.status === "starting") {
    return state.stage === null ? "起動中" : STARTUP_STAGE_LABEL[state.stage];
  }
  return {
    ready: "準備完了",
    failed: `失敗（${"reason" in state ? state.reason : ""}）`,
    terminated: "破棄済み",
  }[state.status];
};

const whenReady = (client: AwsWorkerClient): Promise<void> =>
  new Promise((resolve, reject) => {
    const check = (state: AwsWorkerState) => {
      if (state.status === "ready") {
        resolve();
      } else if (state.status === "failed" || state.status === "terminated") {
        reject(new Error(describeState(state)));
      }
    };
    check(client.state());
    client.subscribe(check);
  });

const watch = (client: AwsWorkerClient): void => {
  const show = (state: AwsWorkerState) => {
    element("state").textContent = describeState(state);
    document.body.dataset.state = state.status;
    if (state.status === "ready") {
      document.body.dataset.readyAtMs ??= String(Math.round(performance.now()));
      const { distributionVersion, fromCache, fetched, refetched } = state.distribution;
      element("distribution").textContent =
        `${distributionVersion}（キャッシュから ${fromCache} 件、取得 ${fetched} 件、壊れていて取り直し ${refetched} 件）`;
      document.body.dataset.distribution = JSON.stringify(state.distribution);
    }
    log(`状態: ${describeState(state)}`);
  };
  show(client.state());
  client.subscribe(show);
};

const configFor = (client: AwsWorkerClient) => (service: string) => {
  const known: AwsService[] = ["sqs", "sns", "dynamodb"];
  const matched = known.find((each) => each === service);
  if (matched === undefined) {
    throw new Error(`未対応のサービスです: ${service}`);
  }
  return browserAwsClientConfig(matched, client.send);
};

const current = { client: startAwsWorker() };
watch(current.client);

element("tap").addEventListener("click", () => {
  const taps = element("taps");
  taps.textContent = String(Number(taps.textContent) + 1);
  log(`押した（状態: ${describeState(current.client.state())}）`);
});

const runProbe = async (): Promise<void> => {
  const results: { name: string; ok: boolean }[] = [];
  const notes: string[] = [];
  await probe(
    configFor(current.client),
    (name, ok) => {
      results.push({ name, ok });
      log(`${ok ? "PASS" : "FAIL"}  ${name}`);
    },
    (note) => {
      notes.push(note);
      log(note);
    },
  );
  const passed = results.filter(({ ok }) => ok).length;
  log(`${passed}/${results.length} 件合格`);
  document.body.dataset.probe = JSON.stringify({ passed, count: results.length, notes });
};

const reopen = async (): Promise<void> => {
  const before = new SQSClient(configFor(current.client)("sqs"));
  await before.send(new CreateQueueCommand({ QueueName: LEFTOVER_QUEUE }));
  log(`キュー ${LEFTOVER_QUEUE} を作った`);
  current.client.terminate();
  current.client = startAwsWorker();
  watch(current.client);
  await whenReady(current.client);
  const after = new SQSClient(configFor(current.client)("sqs"));
  const listed = await after.send(new ListQueuesCommand({}));
  const queueUrls = listed.QueueUrls ?? [];
  const lookup = await after
    .send(new GetQueueUrlCommand({ QueueName: LEFTOVER_QUEUE }))
    .then(() => "見つかった")
    .catch((error: unknown) => (error instanceof Error ? error.name : String(error)));
  log(`開き直した後のキュー: ${queueUrls.length} 件、${LEFTOVER_QUEUE} の検索: ${lookup}`);
  document.body.dataset.reopen = JSON.stringify({ queues: queueUrls.length, lookup });
};

// 同じオリジンのページから、Worker が使う版のキャッシュにある wheel を書き換えてから開き直す
const corruptAndReopen = async (): Promise<void> => {
  const target = manifest.packages.find(({ name }) => name === CORRUPTED_PACKAGE);
  if (target === undefined) {
    throw new Error(`${CORRUPTED_PACKAGE} が配布物の一覧にありません`);
  }
  const state = current.client.state();
  if (state.status !== "ready") throw new Error("起動前です");
  const cache = await caches.open(distributionCacheName(state.distribution.distributionVersion));
  const url = new URL(
    useWasm
      ? import.meta.env.BASE_URL + "browser-aws/" + import.meta.env.VITE_WASM_DIGEST + ".wasm"
      : `${import.meta.env.BASE_URL}browser-aws/${manifest.distributionVersion}/${target.fileName}`,
    window.location.href,
  ).href;
  await cache.put(url, new Response("壊れた中身"));
  log(`キャッシュの ${url} を壊した`);
  delete document.body.dataset.distribution;
  current.client.terminate();
  current.client = startAwsWorker();
  watch(current.client);
  await whenReady(current.client);
};

// 製品と同じ組み立ての窓口で、二つのキューを購読し、片方の許可を外して戻す
const revokeAndReallow = async (): Promise<void> => {
  const { gateway } = createBrowserAws(() => current.client, pauseFor);
  const { topicArn } = await gateway.ensureTopic("orders");
  const shipping = await gateway.ensureQueue("shipping");
  const audit = await gateway.ensureQueue("audit");
  const delivered = async (queue: QueueRef) =>
    (await gateway.receiveAndDelete(queue.queueUrl)).map(
      ({ body }) => notificationSchema.parse(JSON.parse(body)).Message,
    );
  const subscriptionsOf = async () =>
    (await gateway.listSubscriptions(topicArn)).map(({ queueArn }) => queueArn.split(":").pop());
  await gateway.allowTopicsToSend(shipping, [topicArn]);
  await gateway.allowTopicsToSend(audit, [topicArn]);
  await gateway.subscribe(topicArn, shipping.queueArn);
  await gateway.subscribe(topicArn, audit.queueArn);
  log(`購読: ${(await subscriptionsOf()).join(", ")}`);
  await gateway.allowTopicsToSend(audit, []);
  log("audit の許可を外した");
  await gateway.publish(topicArn, "order-1");
  const whileRevoked = {
    subscriptions: await subscriptionsOf(),
    shipping: await delivered(shipping),
    audit: await delivered(audit),
  };
  log(`注文 order-1 を発行: ${JSON.stringify(whileRevoked)}`);
  await gateway.allowTopicsToSend(audit, [topicArn]);
  log("audit を許可し直した");
  await gateway.publish(topicArn, "order-2");
  const afterReallow = {
    subscriptions: await subscriptionsOf(),
    shipping: await delivered(shipping),
    audit: await delivered(audit),
  };
  log(`注文 order-2 を発行: ${JSON.stringify(afterReallow)}`);
  document.body.dataset.revoke = JSON.stringify({ whileRevoked, afterReallow });
};

const button = (id: string): HTMLElement => element(id);

void whenReady(current.client).then(() => {
  button("probe").removeAttribute("disabled");
  button("reopen").removeAttribute("disabled");
  button("corrupt").removeAttribute("disabled");
  button("revoke").removeAttribute("disabled");
});
button("revoke").addEventListener("click", () => void revokeAndReallow());
button("corrupt").addEventListener("click", () => void corruptAndReopen());
button("probe").addEventListener("click", () => void runProbe());
button("reopen").addEventListener("click", () => void reopen());
