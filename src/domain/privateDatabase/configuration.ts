import { z } from "zod";
import { elementIdSchema } from "../elementId.ts";

const OCTET_VALUE_COUNT = 256;
export const LOWEST_PORT = 1;
export const HIGHEST_PORT = 65535;

export const VPC_CIDR_BLOCK = "10.0.0.0/16";
export const SUBNET_CIDR_BLOCKS = Array.from(
  { length: OCTET_VALUE_COUNT },
  (_, thirdOctet) => `10.0.${thirdOctet}.0/24`,
);

// 参加者はアドレス範囲を選ばない。kumuzu が割り当てる VPC 内の区画だけを受け入れる
const subnetCidrBlockSchema = z
  .string()
  .refine((cidrBlock) => SUBNET_CIDR_BLOCKS.includes(cidrBlock), {
    message: `サブネットのアドレス範囲は、kumuzu が ${VPC_CIDR_BLOCK} から割り当てる区画にしてください`,
  });

const boundsSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
});

const vpcSchema = z.object({
  kind: z.literal("vpc"),
  id: elementIdSchema,
  label: z.string(),
  bounds: boundsSchema,
});
export type Vpc = z.infer<typeof vpcSchema>;

const subnetSchema = z.object({
  kind: z.literal("subnet"),
  id: elementIdSchema,
  label: z.string(),
  bounds: boundsSchema,
  vpcId: elementIdSchema,
  cidrBlock: subnetCidrBlockSchema,
  routesToInternet: z.boolean(),
});
export type Subnet = z.infer<typeof subnetSchema>;

const ec2InstanceSchema = z.object({
  kind: z.literal("ec2Instance"),
  id: elementIdSchema,
  label: z.string(),
  position: z.object({ x: z.number(), y: z.number() }),
  subnetId: elementIdSchema,
  // AWS では起動時にしか割り当てないので、切り替えるとインスタンスを作り直す
  publicIp: z.boolean().default(false),
});
export type Ec2Instance = z.infer<typeof ec2InstanceSchema>;

const configurationElementSchema = z.discriminatedUnion("kind", [
  vpcSchema,
  subnetSchema,
  ec2InstanceSchema,
]);
export type ConfigurationElement = z.infer<typeof configurationElementSchema>;

// 構成図に一つだけ置ける。インターネットからの接続の送り元になる
const internetSchema = z.object({ position: z.object({ x: z.number(), y: z.number() }) });
export type Internet = z.infer<typeof internetSchema>;

export const connectionSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("internet") }),
  z.object({ kind: z.literal("ec2Instance"), id: elementIdSchema }),
]);
export type ConnectionSource = z.infer<typeof connectionSourceSchema>;

export const portSchema = z.number().int().min(LOWEST_PORT).max(HIGHEST_PORT);

// 送り先のセキュリティグループが、送り元からこのポートへの TCP を受け入れる
const connectionSchema = z.object({
  id: elementIdSchema,
  from: connectionSourceSchema,
  to: elementIdSchema,
  port: portSchema,
});
export type Connection = z.infer<typeof connectionSchema>;

export const isVpc = (element: ConfigurationElement): element is Vpc => element.kind === "vpc";

export const isSubnet = (element: ConfigurationElement): element is Subnet =>
  element.kind === "subnet";

export const isEc2Instance = (element: ConfigurationElement): element is Ec2Instance =>
  element.kind === "ec2Instance";

const duplicatesOf = (values: string[]): string[] => [
  ...new Set(values.filter((value, index) => values.indexOf(value) !== index)),
];

const membershipProblemsOf = (elements: ConfigurationElement[]): string[] => {
  const idsOf = (kind: ConfigurationElement["kind"]) =>
    new Set(elements.filter((element) => element.kind === kind).map((element) => element.id));
  const vpcIds = idsOf("vpc");
  const subnetIds = idsOf("subnet");
  return elements.flatMap((element) => {
    if (element.kind === "subnet" && !vpcIds.has(element.vpcId)) {
      return [`サブネットの所属先の VPC がありません: ${element.id} → ${element.vpcId}`];
    }
    if (element.kind === "ec2Instance" && !subnetIds.has(element.subnetId)) {
      return [
        `EC2 インスタンスの所属先のサブネットがありません: ${element.id} → ${element.subnetId}`,
      ];
    }
    return [];
  });
};

export const connectionSourceKeyOf = (source: ConnectionSource): string =>
  source.kind === "internet" ? "internet" : source.id;

// 同じ経路の接続は一つだけ。検査と構成図の編集が、同じ鍵で重複を見分ける
export const connectionRouteOf = ({ from, to, port }: Connection): string =>
  `${connectionSourceKeyOf(from)} → ${to}:${port}`;

const connectionProblemsOf = (
  elements: ConfigurationElement[],
  internet: Internet | null,
  connections: Connection[],
): string[] => {
  const instanceIds = new Set(elements.filter(isEc2Instance).map((instance) => instance.id));
  const problemsOf = ({ id, from, to }: Connection): string[] => [
    ...(instanceIds.has(to) ? [] : [`接続の送り先の EC2 インスタンスがありません: ${id} → ${to}`]),
    ...(from.kind === "ec2Instance" && !instanceIds.has(from.id)
      ? [`接続の送り元の EC2 インスタンスがありません: ${id} ← ${from.id}`]
      : []),
    ...(from.kind === "ec2Instance" && from.id === to
      ? [`EC2 インスタンスから自分への接続は置けません: ${id}`]
      : []),
    ...(from.kind === "internet" && internet === null
      ? [`インターネットを置かずに、インターネットからの接続は置けません: ${id}`]
      : []),
  ];
  return [
    ...connections.flatMap(problemsOf),
    ...duplicatesOf(connections.map(connectionRouteOf)).map(
      (route) => `同じ接続が重複しています: ${route}`,
    ),
  ];
};

// 区画はどれも同じ大きさで境目が揃っているので、重なるのは同じ区画を指すときだけ
const overlapProblemsOf = (subnets: Subnet[]): string[] =>
  [...new Set(subnets.map((subnet) => subnet.vpcId))].flatMap((vpcId) =>
    duplicatesOf(
      subnets.filter((subnet) => subnet.vpcId === vpcId).map((subnet) => subnet.cidrBlock),
    ).map(
      (cidrBlock) =>
        `同じ VPC の中でサブネットのアドレス範囲が重なっています: ${vpcId} ${cidrBlock}`,
    ),
  );

// internet と connections の既定値は、接続を持たない構成をそのまま読むため
export const privateDatabaseConfigurationSchema = z
  .object({
    elements: z.array(configurationElementSchema),
    internet: internetSchema.nullable().default(null),
    connections: z.array(connectionSchema).default([]),
  })
  .superRefine(({ elements, internet, connections }, context) => {
    [
      ...duplicatesOf([...elements, ...connections].map((item) => item.id)).map(
        (id) => `要素の ID が重複しています: ${id}`,
      ),
      ...membershipProblemsOf(elements),
      ...overlapProblemsOf(elements.filter(isSubnet)),
      ...connectionProblemsOf(elements, internet, connections),
    ].forEach((message) => {
      context.addIssue({ code: "custom", message });
    });
  });
export type PrivateDatabaseConfiguration = z.infer<typeof privateDatabaseConfigurationSchema>;

// 接続を持たない構成。画面の最初の構成と、接続を試さない試験で使う
export const WITHOUT_CONNECTIONS: Pick<PrivateDatabaseConfiguration, "internet" | "connections"> = {
  internet: null,
  connections: [],
};
