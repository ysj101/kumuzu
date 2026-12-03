import { runnerHealthSchema, type RunnerHealth } from "../domain/runnerHealth.ts";

const REQUEST_TIMEOUT_MS = 5000;

export const fetchRunnerHealth = async (): Promise<RunnerHealth> => {
  const path = "/api/health";
  const response = await fetch(path, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`${path} が ${response.status} を返しました`);
  }
  return runnerHealthSchema.parse(await response.json());
};
