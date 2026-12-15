import type { AwsActivity, AwsCallOutcome } from "./awsActivity.ts";
import { describeAwsCall, outcomeOfResponse } from "./awsCallDescription.ts";
import type { AwsWorkerClient } from "./awsWorkerClient.ts";

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

// Worker へ渡す呼び出しを、応答が来ても来なくても 1 件ずつ記録する
export const recordingCalls = (
  client: AwsWorkerClient,
  record: (activity: AwsActivity) => void,
  now: () => number = () => performance.now(),
): AwsWorkerClient => ({
  ...client,
  send: async (service, request, signal) => {
    const startedAt = now();
    const summary = describeAwsCall(request);
    const recordOutcome = (outcome: AwsCallOutcome) =>
      record({
        kind: "call",
        service,
        ...summary,
        outcome,
        durationMs: Math.round(now() - startedAt),
        count: 1,
      });
    try {
      const response = await client.send(service, request, signal);
      recordOutcome(outcomeOfResponse(summary.operation, response));
      return response;
    } catch (error) {
      recordOutcome({ kind: "unanswered", reason: describeError(error) });
      throw error;
    }
  },
});
