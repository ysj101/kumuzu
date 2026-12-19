import { portSchema } from "../../domain/privateDatabase/configuration.ts";
import { refused, type Refusal } from "./placement.ts";

export type CommonPort = { port: number; label: string };

// お題で使う Web とデータベースを先に出す
export const COMMON_PORTS: CommonPort[] = [
  { port: 80, label: "HTTP 80" },
  { port: 443, label: "HTTPS 443" },
  { port: 3306, label: "MySQL 3306" },
  { port: 5432, label: "PostgreSQL 5432" },
  { port: 22, label: "SSH 22" },
];

export type PortChoice = { placed: true; port: number } | Refusal;

export const portFromText = (text: string): PortChoice => {
  const port = Number(text.trim());
  return text.trim() !== "" && portSchema.safeParse(port).success
    ? { placed: true, port }
    : refused("ポートは 1 から 65535 までの整数で指定します");
};
