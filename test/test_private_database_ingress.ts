import assert from "node:assert/strict";
import { test } from "node:test";
import { INTERNET_SOURCE, type Ingress } from "../src/domain/privateDatabase/ingress.ts";
import {
  extraIngress,
  hasIngress,
  ingressOfPermissions,
  INTERNET_CIDR_BLOCK,
  TCP_PROTOCOL,
} from "../src/runner/privateDatabase/ingress.ts";

const WEB_PORT = 80;
const DATABASE_PORT = 5432;
const WIDE_PORT_RANGE_END = 443;
const WEB_GROUP = "sg-web";

const fromInternet = (port: number): Ingress => ({ source: INTERNET_SOURCE, port });
const fromGroup = (resourceId: string, port: number): Ingress => ({
  source: { kind: "securityGroup", resourceId },
  port,
});

test("同じ送り元と同じポートの許可は、置かれていると分かる", () => {
  const observed = [fromInternet(WEB_PORT), fromGroup(WEB_GROUP, DATABASE_PORT)];

  assert.equal(hasIngress(observed, fromInternet(WEB_PORT)), true);
  assert.equal(hasIngress(observed, fromGroup(WEB_GROUP, DATABASE_PORT)), true);
  assert.equal(hasIngress(observed, fromInternet(DATABASE_PORT)), false);
  assert.equal(hasIngress(observed, fromGroup("sg-other", DATABASE_PORT)), false);
  assert.equal(hasIngress([], fromInternet(WEB_PORT)), false);
});

test("送り元のグループがまだ無い許可は、置かれていないものとして扱う", () => {
  const observed = [fromInternet(WEB_PORT)];

  assert.equal(hasIngress(observed, null), false);
  assert.deepEqual(extraIngress(observed, [null]), observed);
});

test("図が求めない許可だけを、取り消す許可として返す", () => {
  const observed = [fromInternet(WEB_PORT), fromGroup(WEB_GROUP, DATABASE_PORT)];

  assert.deepEqual(extraIngress(observed, [fromInternet(WEB_PORT)]), [
    fromGroup(WEB_GROUP, DATABASE_PORT),
  ]);
  assert.deepEqual(extraIngress(observed, observed), []);
  assert.deepEqual(extraIngress([], [fromInternet(WEB_PORT)]), []);
  assert.deepEqual(extraIngress(observed, []), observed);
});

test("AWS の許可のうち、kumuzu が置ける形のものだけを読む", () => {
  const permissions = [
    {
      IpProtocol: TCP_PROTOCOL,
      FromPort: WEB_PORT,
      ToPort: WEB_PORT,
      IpRanges: [{ CidrIp: INTERNET_CIDR_BLOCK }, { CidrIp: "10.0.0.0/16" }],
      UserIdGroupPairs: [{ GroupId: WEB_GROUP, UserId: "000000000000" }],
    },
  ];

  assert.deepEqual(ingressOfPermissions(permissions), [
    fromInternet(WEB_PORT),
    fromGroup(WEB_GROUP, WEB_PORT),
  ]);
});

test("ポートの幅・TCP 以外・IPv6・ポートの無い許可は読まない", () => {
  const internetRange = [{ CidrIp: INTERNET_CIDR_BLOCK }];
  const ignored = [
    {
      IpProtocol: TCP_PROTOCOL,
      FromPort: WEB_PORT,
      ToPort: WIDE_PORT_RANGE_END,
      IpRanges: internetRange,
    },
    { IpProtocol: "udp", FromPort: WEB_PORT, ToPort: WEB_PORT, IpRanges: internetRange },
    { IpProtocol: "-1", IpRanges: internetRange },
    {
      IpProtocol: TCP_PROTOCOL,
      FromPort: WEB_PORT,
      ToPort: WEB_PORT,
      Ipv6Ranges: [{ CidrIpv6: "::/0" }],
    },
    { IpProtocol: TCP_PROTOCOL, FromPort: WEB_PORT, ToPort: WEB_PORT, UserIdGroupPairs: [{}] },
    { IpProtocol: TCP_PROTOCOL, FromPort: WEB_PORT, ToPort: WEB_PORT },
  ];

  ignored.forEach((permission) => {
    assert.deepEqual(ingressOfPermissions([permission]), [], JSON.stringify(permission));
  });
  assert.deepEqual(ingressOfPermissions(undefined), []);
  assert.deepEqual(ingressOfPermissions([]), []);
});
