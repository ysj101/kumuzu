// 画面から見える購読（参加者が線でつないだもの）。activeArn は Moto に実際に張った購読で、張っていなければ null
export type SubscriptionRecord = {
  subscriptionArn: string;
  topicArn: string;
  queueArn: string;
  activeArn: string | null;
};

// キューの ARN ごとの、送信を許可したトピックの ARN
export type Allowances = ReadonlyMap<string, ReadonlySet<string>>;

export const isDelivering = (
  { topicArn, queueArn }: Pick<SubscriptionRecord, "topicArn" | "queueArn">,
  allowances: Allowances,
): boolean => allowances.get(queueArn)?.has(topicArn) === true;

// Moto は許可を取り消しても購読があれば届けるので、届けてよい組（購読あり・許可あり）だけを Moto に張る
export const reconciliationOf = (
  records: SubscriptionRecord[],
  allowances: Allowances,
): { activate: SubscriptionRecord[]; deactivate: SubscriptionRecord[] } => ({
  activate: records.filter(
    (record) => record.activeArn === null && isDelivering(record, allowances),
  ),
  deactivate: records.filter(
    (record) => record.activeArn !== null && !isDelivering(record, allowances),
  ),
});
