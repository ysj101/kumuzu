import { describeEc2Contract } from "../ec2_contract.ts";
import { motoEc2Client } from "./node_moto.ts";

describeEc2Contract("ブラウザ内の Moto", motoEc2Client);
