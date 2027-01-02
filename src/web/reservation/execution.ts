import { challengeExecution } from "../runnerClient.ts";

import {
  actions,
  apiPath,
  choices,
  recordSchema,
  type Action,
  type Buyer,
  type Diagram,
  type Trial,
} from "../../domain/reservation/model.ts";

export const execution = challengeExecution("reservation");

export function requestStep(
  id: string,
  design: Diagram,
  first: Buyer,
  action: Action,
  version: number,
) {
  return execution.request(
    actions[action],
    new URL(apiPath, window.location.origin).href,
    recordSchema,
    { id, version, design, first, action },
    undefined,
    ({ history }) => {
      const step = history.at(-1);
      if (!step) return;
      const role = step.paymentId ? "決済通知" : step.action === "expire" ? "期限切れ" : "予約受付";
      return {
        lines: step.notes.map(
          (note) => `${step.time}秒 ${role} · DynamoDB ${step.table} · ${note}`,
        ),
      };
    },
  );
}

// 別の予約枠で試し、操作中の予約と実行履歴を保つ。
export async function sample(design: Diagram, first: Buyer, steps: Action[]): Promise<Trial> {
  const id = crypto.randomUUID();
  let trial: Trial | null = null;
  for (const action of steps) {
    if (!choices(trial?.history ?? [], design).includes(action)) break;
    trial = await requestStep(id, design, first, action, trial?.history.length ?? 0);
  }
  if (!trial) throw new Error("申込の記録がありません");
  return trial;
}
export const deadlineSteps: Action[] = ["race", "boundary"];
export const identitySteps: Action[] = ["race", "expire", "next", "early"];
