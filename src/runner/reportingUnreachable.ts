import type { EmulatorHealth } from "../emulator/health.ts";
import type { AwsBackend } from "./awsBackend.ts";
import { EmulatorUnreachableError } from "./emulatorUnreachableError.ts";

export type BackendConnection = {
  backend: AwsBackend;
  checkHealth: () => Promise<EmulatorHealth>;
};

// 失敗したら届くかどうかを確かめ、届かないことが原因なら案内つきの失敗に置き換える
export const reportingUnreachable = async <Result>(
  { backend, checkHealth }: BackendConnection,
  operation: () => Promise<Result>,
): Promise<Result> => {
  try {
    return await operation();
  } catch (error) {
    const health = await checkHealth();
    if (!health.reachable) {
      throw new EmulatorUnreachableError(health.reason, backend);
    }
    throw error;
  }
};
