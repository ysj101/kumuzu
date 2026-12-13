import { describeWorldBossStoreContract } from "../world_boss_store_contract.ts";
import { motoWorldBossStore } from "./node_moto.ts";

describeWorldBossStoreContract("ブラウザ内の Moto", motoWorldBossStore);
