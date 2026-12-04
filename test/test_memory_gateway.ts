import { describeGatewayContract } from "./gateway_contract.ts";
import { createMemoryGateway } from "./memory_gateway.ts";

describeGatewayContract("メモリ内実装", createMemoryGateway, (gateway, queueUrl) =>
  gateway.expireVisibility(queueUrl),
);
