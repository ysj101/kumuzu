import type { AttributeValue } from "@aws-sdk/client-dynamodb";
import type { PlainItem, PlainValue } from "./storedItems.ts";

export type AttributeItem = Record<string, AttributeValue>;

const toAttribute = (value: PlainValue): AttributeValue => {
  if (typeof value === "string") {
    return { S: value };
  }
  return typeof value === "number" ? { N: String(value) } : { BOOL: value };
};

export const toAttributeItem = (plain: PlainItem): AttributeItem =>
  Object.fromEntries(Object.entries(plain).map(([name, value]) => [name, toAttribute(value)]));

const toPlainValue = (name: string, value: AttributeValue): PlainValue => {
  if (value.S !== undefined) {
    return value.S;
  }
  if (value.N !== undefined) {
    return Number(value.N);
  }
  if (value.BOOL !== undefined) {
    return value.BOOL;
  }
  throw new Error(`属性 ${name} は文字列・数値・真偽値のどれでもありません`);
};

export const toPlainItem = (item: AttributeItem): PlainItem =>
  Object.fromEntries(
    Object.entries(item).map(([name, value]) => [name, toPlainValue(name, value)]),
  );
