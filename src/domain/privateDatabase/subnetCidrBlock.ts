import {
  isSubnet,
  SUBNET_CIDR_BLOCKS,
  type PrivateDatabaseConfiguration,
} from "./configuration.ts";

export type SubnetCidrBlockAssignment =
  { assigned: true; cidrBlock: string } | { assigned: false; reason: string };

export const nextSubnetCidrBlock = (
  configuration: Pick<PrivateDatabaseConfiguration, "elements">,
  vpcId: string,
): SubnetCidrBlockAssignment => {
  const usedCidrBlocks = new Set(
    configuration.elements
      .filter(isSubnet)
      .filter((subnet) => subnet.vpcId === vpcId)
      .map((subnet) => subnet.cidrBlock),
  );
  const cidrBlock = SUBNET_CIDR_BLOCKS.find((candidate) => !usedCidrBlocks.has(candidate));
  return cidrBlock === undefined
    ? { assigned: false, reason: "この VPC にはこれ以上サブネットを置けません" }
    : { assigned: true, cidrBlock };
};
