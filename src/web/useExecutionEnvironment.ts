import { useEffect, useState } from "react";
import { fetchEmulatorStatus } from "./runnerClient.ts";

const POLL_INTERVAL_MS = 4000;

export type ExecutionEnvironment =
  | { state: "checking" }
  | { state: "ready" }
  | { state: "emulatorDown"; reason: string; retryCommand: string }
  | { state: "runnerDown" };

const readEnvironment = async (): Promise<ExecutionEnvironment> => {
  try {
    const status = await fetchEmulatorStatus();
    return status.reachable
      ? { state: "ready" }
      : { state: "emulatorDown", reason: status.reason, retryCommand: status.retryCommand };
  } catch {
    return { state: "runnerDown" };
  }
};

export const useExecutionEnvironment = (): ExecutionEnvironment => {
  const [environment, setEnvironment] = useState<ExecutionEnvironment>({ state: "checking" });

  useEffect(() => {
    const subscription = { active: true };
    const refresh = async () => {
      const latest = await readEnvironment();
      if (subscription.active) {
        setEnvironment(latest);
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), POLL_INTERVAL_MS);
    return () => {
      subscription.active = false;
      clearInterval(timer);
    };
  }, []);

  return environment;
};
