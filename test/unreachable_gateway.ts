import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";
import { unavailableGateway } from "./unavailable_aws.ts";

export const UNREACHABLE_GATEWAY = unavailableGateway("起動していません", LOCAL_EMULATOR_BACKEND);
