import type { RunRecord } from "../../../domain/orders/runRecord.ts";

export type RunHistory = {
  nextRecordHeader: () => Pick<RunRecord, "id" | "at">;
  append: (record: RunRecord) => void;
  list: () => RunRecord[];
};

// 履歴は実行部のメモリにだけ持つ。実行部を再起動すると消える
export const createRunHistory = (now: () => Date): RunHistory => {
  const records: RunRecord[] = [];
  const counter = { issued: 0 };
  return {
    nextRecordHeader: () => {
      counter.issued += 1;
      return { id: String(counter.issued), at: now().toISOString() };
    },
    append: (record) => {
      records.push(record);
    },
    list: () => [...records],
  };
};
