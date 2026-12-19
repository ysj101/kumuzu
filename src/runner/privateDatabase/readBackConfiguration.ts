import {
  isEc2Instance,
  type PrivateDatabaseConfiguration,
} from "../../domain/privateDatabase/configuration.ts";
import type {
  PrivateDatabaseReadBack,
  ServerReadBack,
} from "../../domain/privateDatabase/readBack.ts";
import { describeError } from "../describeError.ts";
import { applyConfiguration } from "./applyConfiguration.ts";
import type { PrivateNetwork } from "./privateNetwork.ts";
import { readBackServers, routeTableVpcsOf } from "./serverReadBack.ts";

const unreadServers = (
  configuration: PrivateDatabaseConfiguration,
  reason: string,
): Record<string, ServerReadBack> => {
  const unread: ServerReadBack = { status: "unread", reason };
  return Object.fromEntries(
    configuration.elements.filter(isEc2Instance).map((server) => [server.id, unread]),
  );
};

const readServers = async (
  network: PrivateNetwork,
  configuration: PrivateDatabaseConfiguration,
): Promise<Record<string, ServerReadBack>> => {
  try {
    const observed = await network.observe();
    const routeTables = await network.readRouteTables(routeTableVpcsOf(observed));
    return readBackServers(configuration, observed, routeTables);
  } catch (error) {
    return unreadServers(
      configuration,
      `エミュレーターから読み戻せませんでした: ${describeError(error)}`,
    );
  }
};

// 反映してから読み戻す。反映が終わらなければ、エミュレーターの中身は構成と違うので、その構成の結果として読まない
export const readBackConfiguration = async (
  network: PrivateNetwork,
  configuration: PrivateDatabaseConfiguration,
): Promise<PrivateDatabaseReadBack> => {
  const applied = await applyConfiguration(network, configuration);
  const applyFinished = Object.values(applied.elements).every(
    ({ status }) => status === "available",
  );
  return {
    applied,
    servers: applyFinished
      ? await readServers(network, configuration)
      : unreadServers(configuration, "反映が終わらなかったため、読み戻していません"),
  };
};
