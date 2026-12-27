import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { browserAwsClientConfig } from "../../src/browserAws/sdkRequestHandler.ts";
import { sendToWasm } from "./node_wasm.ts";
import { reservationContract } from "../reservation_contract.ts";
reservationContract(async () => new DynamoDBClient(browserAwsClientConfig("dynamodb", sendToWasm)));
