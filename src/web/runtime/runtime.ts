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
};
