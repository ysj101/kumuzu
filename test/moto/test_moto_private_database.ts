import { browserAwsClientConfig } from "../../src/browserAws/sdkRequestHandler.ts";
import { describePrivateDatabaseApplyContract } from "../private_database_apply_contract.ts";
import { describePrivateDatabaseReadBackContract } from "../private_database_read_back_contract.ts";
import { sendToMoto } from "./node_moto.ts";

const motoClientConfig = async () => browserAwsClientConfig("ec2", sendToMoto);

describePrivateDatabaseApplyContract("ブラウザ内の Moto", motoClientConfig);
describePrivateDatabaseReadBackContract(
  "ブラウザ内の Moto",
  motoClientConfig,
  process.env.VITE_BROWSER_AWS === "wasm" ? "blackhole" : "active",
);
