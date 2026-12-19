import { EMULATOR_CONTAINER, EMULATOR_ENDPOINT } from "../../src/emulator/emulatorAddress.ts";

export const OUTAGE_COMMAND = "pnpm emulator:verify-world-boss-outage";
export const CONFIRM_FLAG = "--stop-shared-emulator";

export const isConfirmed = (commandArguments: string[]): boolean =>
  commandArguments.includes(CONFIRM_FLAG);

const ANNOUNCEMENT = [
  "「最後の一撃は誰のもの？」 E6（環境障害・再実行）の通しの確認",
  "",
  `この確認は、共用の AWS Emulator（コンテナ ${EMULATOR_CONTAINER}、${EMULATOR_ENDPOINT}）を止めて、起動し直します。`,
  "- エミュレーター上のテーブル、キュー、トピックは、ほかの作業のものも含めてすべて消えます",
  "- 証明書と認証情報は作り直されます",
  "- 起動中の実行部（pnpm dev）で進行中の実行は、項目とキューを失います",
  "- イメージは作り直しません。同じイメージから起動し直し、版が変わっていないことを確かめます",
];

const HOW_TO_CONFIRM = [
  "",
  "何も止めていません。実行するには、止めてよいことを確かめてから次を実行してください:",
  `  ${OUTAGE_COMMAND} ${CONFIRM_FLAG}`,
];

export const announcementOf = (confirmed: boolean): string =>
  [...ANNOUNCEMENT, ...(confirmed ? [] : HOW_TO_CONFIRM), ""].join("\n");
