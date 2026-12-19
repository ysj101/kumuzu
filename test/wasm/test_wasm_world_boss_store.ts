import { describeWorldBossStoreContract } from "../world_boss_store_contract.ts";
import { wasmWorldBossStore } from "./node_wasm.ts";

describeWorldBossStoreContract("ブラウザ内の Wasm", wasmWorldBossStore);
