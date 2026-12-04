import { z } from "zod";
import { attackSchema, type Attack, type RunId } from "./attack.ts";

// 攻撃の同一性は本文の攻撃ID で運ぶ。SQS の MessageId は端末の送り直しで変わるので、重複の判定には使わない
export const attackMessageBodyOf = (attack: Attack): string => JSON.stringify(attack);

export type AttackMessageReading =
  { readable: true; attack: Attack } | { readable: false; reason: string };

const parsedJsonOf = (body: string): { parsed: true; value: unknown } | { parsed: false } => {
  try {
    const value: unknown = JSON.parse(body);
    return { parsed: true, value };
  } catch {
    return { parsed: false };
  }
};

// キューは実行ごとに分かれているので、別の実行の攻撃が入っていたら、その実行では確定させない
export const attackOfMessageBody = (body: string, runId: RunId): AttackMessageReading => {
  const json = parsedJsonOf(body);
  if (!json.parsed) {
    return { readable: false, reason: "本文が JSON ではありません" };
  }
  const attack = attackSchema.safeParse(json.value);
  if (!attack.success) {
    const reason = `本文が攻撃の形ではありません: ${z.prettifyError(attack.error)}`;
    return { readable: false, reason };
  }
  return attack.data.runId === runId
    ? { readable: true, attack: attack.data }
    : { readable: false, reason: `別の実行 ${attack.data.runId} の攻撃です` };
};
