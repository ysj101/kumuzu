import type { MessagingGateway, SubscriptionRef } from "../runner/messagingGateway.ts";
import { reconciliationOf, type SubscriptionRecord } from "./subscriptionReconciliation.ts";

// 許可と購読を変える操作は一つずつ進め、同じ組を二重に張ったり外したりしない
const serialized = () => {
  const queue = { tail: Promise.resolve() };
  return <Result>(operation: () => Promise<Result>): Promise<Result> => {
    const run = queue.tail.then(operation);
    queue.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
};

const refOf = ({ subscriptionArn, queueArn }: SubscriptionRecord): SubscriptionRef => ({
  subscriptionArn,
  queueArn,
});

// 許可（キューポリシー）と購読を別々に覚え、Docker の AWS Emulator と同じく「両方ある組にだけ届く」ようにする。
// 購読の一覧と ARN は参加者がつないだものを返し、許可の有無では変わらない
export const createPermissionAwareGateway = (
  inner: MessagingGateway,
  issueId: () => string = () => crypto.randomUUID(),
): MessagingGateway => {
  const records = new Map<string, SubscriptionRecord>();
  const allowances = new Map<string, ReadonlySet<string>>();
  const serial = serialized();

  const reconcile = async (targets: SubscriptionRecord[]): Promise<void> => {
    const { activate, deactivate } = reconciliationOf(targets, allowances);
    for (const record of deactivate) {
      if (record.activeArn !== null) {
        await inner.unsubscribe(record.activeArn);
      }
      records.set(record.subscriptionArn, { ...record, activeArn: null });
    }
    for (const record of activate) {
      const { subscriptionArn } = await inner.subscribe(record.topicArn, record.queueArn);
      records.set(record.subscriptionArn, { ...record, activeArn: subscriptionArn });
    }
  };

  const recordsOn = (queueArn: string): SubscriptionRecord[] =>
    [...records.values()].filter((record) => record.queueArn === queueArn);

  const pairOf = (topicArn: string, queueArn: string): SubscriptionRecord | undefined =>
    recordsOn(queueArn).find((record) => record.topicArn === topicArn);

  return {
    ...inner,
    allowTopicsToSend: (queue, topicArns) =>
      serial(async () => {
        await inner.allowTopicsToSend(queue, topicArns);
        allowances.set(queue.queueArn, new Set(topicArns));
        await reconcile(recordsOn(queue.queueArn));
      }),
    subscribe: (topicArn, queueArn) =>
      serial(async () => {
        const record = pairOf(topicArn, queueArn) ?? {
          subscriptionArn: `${topicArn}:${issueId()}`,
          topicArn,
          queueArn,
          activeArn: null,
        };
        records.set(record.subscriptionArn, record);
        await reconcile([record]);
        return refOf(record);
      }),
    listSubscriptions: async (topicArn) =>
      [...records.values()].filter((record) => record.topicArn === topicArn).map(refOf),
    unsubscribe: (subscriptionArn) =>
      serial(async () => {
        const record = records.get(subscriptionArn);
        if (record === undefined) {
          await inner.unsubscribe(subscriptionArn);
          return;
        }
        if (record.activeArn !== null) {
          await inner.unsubscribe(record.activeArn);
        }
        records.delete(subscriptionArn);
      }),
  };
};
