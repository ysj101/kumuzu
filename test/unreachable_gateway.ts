import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";
import { unavailableGateway } from "../src/runner/unavailableAws.ts";

export const UNREACHABLE_GATEWAY = unavailableGateway("起動していません", LOCAL_EMULATOR_BACKEND);
