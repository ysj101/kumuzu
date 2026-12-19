import assert from "node:assert/strict";
import { test } from "node:test";
import {
  WITHOUT_CONNECTIONS,
  isSubnet,
  privateDatabaseConfigurationSchema,
  VPC_CIDR_BLOCK,
  type PrivateDatabaseConfiguration,
} from "../src/domain/privateDatabase/configuration.ts";
import { nextSubnetCidrBlock } from "../src/domain/privateDatabase/subnetCidrBlock.ts";
import { MAIN_VPC, subnetOf, vpcOf } from "./private_database_fixtures.ts";

const IPV4_BIT_COUNT = 32;
const OCTET_VALUE_COUNT = 256;
const VPC_PREFIX_LENGTH = 16;
const SUBNET_PREFIX_LENGTH = 24;
const SUBNETS_PER_VPC = 2 ** (SUBNET_PREFIX_LENGTH - VPC_PREFIX_LENGTH);

const EMPTY_VPC: PrivateDatabaseConfiguration = { elements: [MAIN_VPC], ...WITHOUT_CONNECTIONS };

const withAssignedSubnet = (
  configuration: PrivateDatabaseConfiguration,
  vpcId: string,
  subnetId: string,
): PrivateDatabaseConfiguration => {
  const assignment = nextSubnetCidrBlock(configuration, vpcId);
  assert.ok(assignment.assigned, `${subnetId} に範囲を割り当てられません`);
  return {
    elements: [...configuration.elements, subnetOf(subnetId, vpcId, assignment.cidrBlock)],
    ...WITHOUT_CONNECTIONS,
  };
};

const cidrBlocksIn = (configuration: PrivateDatabaseConfiguration, vpcId: string): string[] =>
  configuration.elements
    .filter(isSubnet)
    .filter((subnet) => subnet.vpcId === vpcId)
    .map((subnet) => subnet.cidrBlock);

// エミュレーターが範囲外や重なりを断るときと同じく、アドレスを数に直して比べる
const addressRangeOf = (cidrBlock: string): { first: number; last: number } => {
  const [address = "", prefixLength = ""] = cidrBlock.split("/");
  const first = address
    .split(".")
    .reduce((value, octet) => value * OCTET_VALUE_COUNT + Number(octet), 0);
  const size = 2 ** (IPV4_BIT_COUNT - Number(prefixLength));
  assert.equal(first % size, 0, `${cidrBlock} の境目が範囲の大きさに揃っていません`);
  return { first, last: first + size - 1 };
};

test("空の VPC には最初の区画から順に割り当てる", () => {
  const first = nextSubnetCidrBlock(EMPTY_VPC, MAIN_VPC.id);
  const afterThree = ["subnet01", "subnet02", "subnet03"].reduce(
    (configuration, subnetId) => withAssignedSubnet(configuration, MAIN_VPC.id, subnetId),
    EMPTY_VPC,
  );

  assert.deepEqual(first, { assigned: true, cidrBlock: "10.0.0.0/24" });
  assert.deepEqual(cidrBlocksIn(afterThree, MAIN_VPC.id), [
    "10.0.0.0/24",
    "10.0.1.0/24",
    "10.0.2.0/24",
  ]);
  assert.ok(privateDatabaseConfigurationSchema.safeParse(afterThree).success);
});

test("サブネットを外しても残りの範囲は変わらず、次は空いた区画を使う", () => {
  const afterThree = ["subnet01", "subnet02", "subnet03"].reduce(
    (configuration, subnetId) => withAssignedSubnet(configuration, MAIN_VPC.id, subnetId),
    EMPTY_VPC,
  );
  const withoutMiddle: PrivateDatabaseConfiguration = {
    ...WITHOUT_CONNECTIONS,
    elements: afterThree.elements.filter((element) => element.id !== "subnet02"),
  };
  const refilled = withAssignedSubnet(withoutMiddle, MAIN_VPC.id, "subnet04");

  assert.deepEqual(cidrBlocksIn(withoutMiddle, MAIN_VPC.id), ["10.0.0.0/24", "10.0.2.0/24"]);
  assert.deepEqual(cidrBlocksIn(refilled, MAIN_VPC.id), [
    "10.0.0.0/24",
    "10.0.2.0/24",
    "10.0.1.0/24",
  ]);
  assert.ok(privateDatabaseConfigurationSchema.safeParse(refilled).success);
});

test("別の VPC のサブネットは割り当てに影響しない", () => {
  const otherVpc = vpcOf("vpc00002");
  const busyMainVpc = ["subnet01", "subnet02"].reduce<PrivateDatabaseConfiguration>(
    (configuration, subnetId) => withAssignedSubnet(configuration, MAIN_VPC.id, subnetId),
    { elements: [MAIN_VPC, otherVpc], ...WITHOUT_CONNECTIONS },
  );
  const withOther = withAssignedSubnet(busyMainVpc, otherVpc.id, "other001");

  assert.deepEqual(cidrBlocksIn(withOther, otherVpc.id), ["10.0.0.0/24"]);
  assert.deepEqual(nextSubnetCidrBlock(withOther, MAIN_VPC.id), {
    assigned: true,
    cidrBlock: "10.0.2.0/24",
  });
  assert.ok(privateDatabaseConfigurationSchema.safeParse(withOther).success);
});

test("使い切るまで割り当てた範囲は VPC の範囲に収まって重ならず、使い切ると理由を返す", () => {
  const otherVpc = vpcOf("vpc00002");
  const subnetIds = Array.from({ length: SUBNETS_PER_VPC }, (_, index) => `sub${index}`);
  const fullVpc = subnetIds.reduce<PrivateDatabaseConfiguration>(
    (configuration, subnetId) => withAssignedSubnet(configuration, MAIN_VPC.id, subnetId),
    { elements: [MAIN_VPC, otherVpc], ...WITHOUT_CONNECTIONS },
  );
  const vpcRange = addressRangeOf(VPC_CIDR_BLOCK);
  const subnetRanges = cidrBlocksIn(fullVpc, MAIN_VPC.id)
    .map(addressRangeOf)
    .toSorted((left, right) => left.first - right.first);
  const refusal = nextSubnetCidrBlock(fullVpc, MAIN_VPC.id);

  subnetRanges.forEach((range, index) => {
    assert.ok(range.first >= vpcRange.first && range.last <= vpcRange.last);
    const previous = subnetRanges[index - 1];
    assert.ok(previous === undefined || previous.last < range.first);
  });
  assert.equal(subnetRanges.length, SUBNETS_PER_VPC);
  assert.ok(privateDatabaseConfigurationSchema.safeParse(fullVpc).success);
  assert.ok(
    !refusal.assigned && refusal.reason !== "",
    "使い切った VPC で理由つきで断られていません",
  );
  assert.deepEqual(nextSubnetCidrBlock(fullVpc, otherVpc.id), {
    assigned: true,
    cidrBlock: "10.0.0.0/24",
  });
});
