import type {
  PrivateDatabaseReachability,
  PrivateDatabaseReachabilityRequest,
} from "../../domain/privateDatabase/reachability.ts";
import type { PrivateNetwork } from "./privateNetwork.ts";
import { reachabilityOf } from "./reachability.ts";
import { readBackConfiguration } from "./readBackConfiguration.ts";

// 読み戻しと同じく、反映してから読む。判断は読み戻した設定だけから決める
export const reachabilityOfConfiguration = async (
  network: PrivateNetwork,
  { configuration, queries }: PrivateDatabaseReachabilityRequest,
): Promise<PrivateDatabaseReachability> => {
  const readBack = await readBackConfiguration(network, configuration);
  return {
    readBack,
    verdicts: queries.map((query) => ({
      query,
      reachability: reachabilityOf(query, readBack.servers),
    })),
  };
};
