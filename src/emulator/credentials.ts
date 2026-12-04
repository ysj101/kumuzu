export type EmulatorCredentials = { accessKeyId: string; secretAccessKey: string };

const ACCESS_KEY_ID_KEY = "aws_access_key_id";
const SECRET_ACCESS_KEY_KEY = "aws_secret_access_key";

const valueOf = (lines: string[], key: string): string | undefined => {
  const line = lines.find((candidate) => candidate.split("=")[0]?.trim() === key);
  const value = line?.slice(line.indexOf("=") + 1).trim();
  return value === undefined || value === "" ? undefined : value;
};

export const parseEmulatorCredentials = (fileText: string): EmulatorCredentials => {
  const lines = fileText.split(/\r?\n/);
  const accessKeyId = valueOf(lines, ACCESS_KEY_ID_KEY);
  const secretAccessKey = valueOf(lines, SECRET_ACCESS_KEY_KEY);
  if (accessKeyId === undefined || secretAccessKey === undefined) {
    throw new Error("エミュレーターの認証情報ファイルにアクセスキーがありません");
  }
  return { accessKeyId, secretAccessKey };
};
