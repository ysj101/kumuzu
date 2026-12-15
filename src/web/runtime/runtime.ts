import type { ActivityLog } from "../../browserAws/activityLog.ts";
import type { ExecutionEnvironment } from "./executionEnvironment.ts";
import type { ExecutionMode } from "./executionMode.ts";

// 画面から実行部への一往復。ローカルではネットワーク越し、ブラウザでは同じタブの中で完結する
export type RunnerTransport = (request: Request) => Promise<Response>;

// 実行環境ごとに、実行部への届け方・使えるかどうかの読み方・復旧の始め方を持つ
export type Runtime = {
  mode: ExecutionMode;
  transport: RunnerTransport;
  readEnvironment: () => Promise<ExecutionEnvironment>;
  retry: () => void;
  // 状態が変わったら知らせる。知らせない実行環境は、読み直しの間隔で追う
  subscribe: (listener: () => void) => () => void;
  // 障害を再現するために AWS の模倣を止める。止められない実行環境では null
  stopAws: (() => void) | null;
  // タブの中で動く AWS の出来事の記録。AWS の模倣がタブの外にある実行環境では null
  activity: ActivityLog | null;
};
