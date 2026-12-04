const POLICY_VERSION = "2012-10-17";

// SNS はキューポリシーで許可されたトピックからの通知だけをキューに届ける
export const queuePolicyAllowingTopics = (queueArn: string, topicArns: string[]): string => {
  const uniqueTopicArns = [...new Set(topicArns)].sort();
  if (uniqueTopicArns.length === 0) {
    return "";
  }
  return JSON.stringify({
    Version: POLICY_VERSION,
    Statement: [
      {
        Effect: "Allow",
        Principal: { Service: "sns.amazonaws.com" },
        Action: "sqs:SendMessage",
        Resource: queueArn,
        Condition: { ArnEquals: { "aws:SourceArn": uniqueTopicArns } },
      },
    ],
  });
};
