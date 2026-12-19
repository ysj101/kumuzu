import type { MessagingGateway } from "../runner/messagingGateway.ts";

// 一度の受信で待たない間隔。待ち受けの上限に比べて短く、Worker を塞ぎ続けない長さにする
export const RECEIVE_POLL_INTERVAL_MS = 200;
const MILLISECONDS_PER_SECOND = 1000;

export type Clock = {
  now: () => number;
  // 中断されたら、待ち終わる前に失敗する
  pause: (durationMs: number, signal?: AbortSignal) => Promise<void>;
};

const abortError = (): DOMException => new DOMException("待ち受けを中断しました", "AbortError");

export const pauseUnlessAborted = (durationMs: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(abortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, durationMs);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });

export const BROWSER_CLOCK: Clock = { now: () => Date.now(), pause: pauseUnlessAborted };

// 単一スレッドの実行環境は待ち受けつきの受信のあいだ Worker を塞ぎ、ほかの送信も中断も通らない。
// 待たない受信を、期限まで間隔を空けて繰り返す。中断されたら、次の受信を送らずに失敗する
export const createPollingReceiveGateway = (
  inner: MessagingGateway,
  clock: Clock = BROWSER_CLOCK,
): MessagingGateway => {
  const receive: MessagingGateway["receive"] = async (queueUrl, { waitSeconds, signal }) => {
    const deadline = clock.now() + waitSeconds * MILLISECONDS_PER_SECOND;
    while (true) {
      if (signal?.aborted === true) {
        throw abortError();
      }
      const messages = await inner.receive(queueUrl, { waitSeconds: 0, signal });
      const remainingMs = deadline - clock.now();
      if (messages.length > 0 || remainingMs <= 0) {
        return messages;
      }
      await clock.pause(Math.min(RECEIVE_POLL_INTERVAL_MS, remainingMs), signal);
    }
  };
  return {
    ...inner,
    receive,
    receiveAndDelete: async (queueUrl) => {
      const messages = await receive(queueUrl, { waitSeconds: 1 });
      await Promise.all(
        messages.map(({ receiptHandle }) => inner.deleteMessage(queueUrl, receiptHandle)),
      );
      return messages.map(({ messageId, body }) => ({ messageId, body }));
    },
  };
};
