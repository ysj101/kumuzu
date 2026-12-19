import { browserAwsClientConfig } from "../../src/browserAws/sdkRequestHandler.ts";
import { describePrivateDatabaseApplyContract } from "../private_database_apply_contract.ts";
import { describePrivateDatabaseReadBackContract } from "../private_database_read_back_contract.ts";
import { sendToWasm } from "./node_wasm.ts";

const wasmClientConfig = async () => browserAwsClientConfig("ec2", sendToWasm);

describePrivateDatabaseApplyContract("ブラウザ内の Wasm", wasmClientConfig);
describePrivateDatabaseReadBackContract("ブラウザ内の Wasm", wasmClientConfig);
