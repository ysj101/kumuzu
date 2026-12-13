import { readFile } from "node:fs/promises";
import https from "node:https";
import { EMULATOR_HEALTH_PATH, EMULATOR_HOST, EMULATOR_PORT } from "./emulatorAddress.ts";

const HEALTH_TIMEOUT_MS = 2000;
const HTTP_OK = 200;

export type EmulatorHealth = { reachable: true } | { reachable: false; reason: string };

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const requestHealth = (caCertificate: Buffer): Promise<EmulatorHealth> =>
  new Promise((resolve) => {
    const request = https.get(
      {
        host: EMULATOR_HOST,
        port: EMULATOR_PORT,
        path: EMULATOR_HEALTH_PATH,
        ca: caCertificate,
        timeout: HEALTH_TIMEOUT_MS,
      },
      (response) => {
        response.resume();
        resolve(
          response.statusCode === HTTP_OK
            ? { reachable: true }
            : { reachable: false, reason: `ヘルスチェックが ${response.statusCode} を返しました` },
        );
      },
    );
    request.on("timeout", () => request.destroy(new Error("ヘルスチェックが時間切れになりました")));
    request.on("error", (error) => resolve({ reachable: false, reason: errorMessage(error) }));
  });

export const checkEmulatorHealth = async (caCertificatePath: string): Promise<EmulatorHealth> => {
  const caCertificate = await readFile(caCertificatePath).catch(() => undefined);
  // 証明書はエミュレーターが起動時に書き出し、正常に止まると消える
  return caCertificate === undefined
    ? { reachable: false, reason: "起動していません" }
    : requestHealth(caCertificate);
};
