import { describeEc2Contract } from "../ec2_contract.ts";
import { wasmEc2Client } from "./node_wasm.ts";

describeEc2Contract("ブラウザ内の Wasm", wasmEc2Client);
