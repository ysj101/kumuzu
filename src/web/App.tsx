import { useEffect, useState } from "react";
import { fetchRunnerHealth } from "./runnerClient.ts";

type RunnerReachability = "checking" | "reachable" | "unreachable";

const REACHABILITY_LABEL: Record<RunnerReachability, string> = {
  checking: "ローカル実行部を確認中…",
  reachable: "ローカル実行部と疎通しています",
  unreachable: "ローカル実行部に接続できません。pnpm dev で起動してください",
};

export const App = () => {
  const [reachability, setReachability] = useState<RunnerReachability>("checking");

  useEffect(() => {
    const check = async () => {
      try {
        await fetchRunnerHealth();
        setReachability("reachable");
      } catch {
        setReachability("unreachable");
      }
    };
    void check();
  }, []);

  return (
    <main>
      <h1>kumuzu</h1>
      <p data-reachability={reachability}>{REACHABILITY_LABEL[reachability]}</p>
    </main>
  );
};
