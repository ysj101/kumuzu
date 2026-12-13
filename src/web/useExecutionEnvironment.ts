import { useEffect, useState } from "react";
import { activeRuntime } from "./runtime/activeRuntime.ts";
import type { ExecutionEnvironment } from "./runtime/executionEnvironment.ts";

const POLL_INTERVAL_MS = 4000;

export const useExecutionEnvironment = (): ExecutionEnvironment => {
  const [environment, setEnvironment] = useState<ExecutionEnvironment>({ state: "checking" });

  useEffect(() => {
    const subscription = { active: true };
    const refresh = async () => {
      const latest = await activeRuntime().readEnvironment();
      if (subscription.active) {
        setEnvironment(latest);
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), POLL_INTERVAL_MS);
    const unsubscribe = activeRuntime().subscribe(() => void refresh());
    return () => {
      subscription.active = false;
      clearInterval(timer);
      unsubscribe();
    };
  }, []);

  return environment;
};
