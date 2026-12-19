import type { IpPermission } from "@aws-sdk/client-ec2";

// 受信の許可の送り元。送り元の EC2 のセキュリティグループか、インターネット（0.0.0.0/0）
export type IngressSource = { kind: "internet" } | { kind: "securityGroup"; resourceId: string };

// kumuzu が置く形の受信の許可。TCP の一つのポート
export type Ingress = { source: IngressSource; port: number };

export const INTERNET_SOURCE: IngressSource = { kind: "internet" };
export const TCP_PROTOCOL = "tcp";
export const INTERNET_CIDR_BLOCK = "0.0.0.0/0";

const keyOf = ({ source, port }: Ingress): string =>
  `${source.kind === "internet" ? source.kind : source.resourceId}:${port}`;

// 送り元のグループがまだ無いあいだは null。その許可は置かれていないので、足す側に入り、取り消す側には入らない
export const hasIngress = (observed: Ingress[], ingress: Ingress | null): boolean =>
  ingress !== null && observed.some((found) => keyOf(found) === keyOf(ingress));

export const extraIngress = (observed: Ingress[], desired: (Ingress | null)[]): Ingress[] => {
  const kept = new Set(desired.flatMap((ingress) => (ingress === null ? [] : [keyOf(ingress)])));
  return observed.filter((found) => !kept.has(keyOf(found)));
};

// kumuzu が置ける形の許可だけを読む。ポートの幅のある許可・TCP 以外・IPv6 の許可は読まないので、取り消しもしない
export const ingressOfPermissions = (permissions: IpPermission[] | undefined): Ingress[] =>
  (permissions ?? []).flatMap((permission) => {
    const { IpProtocol, FromPort, ToPort } = permission;
    if (IpProtocol !== TCP_PROTOCOL || FromPort === undefined || FromPort !== ToPort) {
      return [];
    }
    return [
      ...(permission.IpRanges ?? [])
        .filter(({ CidrIp }) => CidrIp === INTERNET_CIDR_BLOCK)
        .map((): Ingress => ({ source: INTERNET_SOURCE, port: FromPort })),
      ...(permission.UserIdGroupPairs ?? []).flatMap((pair): Ingress[] =>
        pair.GroupId === undefined
          ? []
          : [{ source: { kind: "securityGroup", resourceId: pair.GroupId }, port: FromPort }],
      ),
    ];
  });
