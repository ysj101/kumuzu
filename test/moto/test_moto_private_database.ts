import { browserAwsClientConfig } from "../../src/browserAws/sdkRequestHandler.ts";
import { describePrivateDatabaseApplyContract } from "../private_database_apply_contract.ts";
import { sendToMoto } from "./node_moto.ts";

describePrivateDatabaseApplyContract("ブラウザ内の Moto", async () =>
  browserAwsClientConfig("ec2", sendToMoto),
);
