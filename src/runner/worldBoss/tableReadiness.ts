export const TABLE_ACTIVE = "ACTIVE";
export const TABLE_POLL_INTERVAL_MS = 50;
export const TABLE_POLL_ATTEMPTS = 400;
const FIRST_POLL = 1;

export type TableReadinessProbe = {
  tableName: string;
  readStatus: () => Promise<string | undefined>;
  pause: (durationMs: number) => Promise<unknown>;
};

// 作成の応答の直後はまだ書き込めないので、状態を短い間隔で問い合わせて待つ
export const waitUntilTableActive = async (
  probe: TableReadinessProbe,
  pollNumber = FIRST_POLL,
): Promise<void> => {
  const status = await probe.readStatus();
  if (status === TABLE_ACTIVE) {
    return;
  }
  if (pollNumber >= TABLE_POLL_ATTEMPTS) {
    throw new Error(
      `テーブル ${probe.tableName} が ${TABLE_ACTIVE} になりません（現在 ${String(status)}）`,
    );
  }
  await probe.pause(TABLE_POLL_INTERVAL_MS);
  return waitUntilTableActive(probe, pollNumber + 1);
};
