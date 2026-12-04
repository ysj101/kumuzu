const ELEMENT_ID_LENGTH = 8;

// 構成のスキーマが求める形（英小文字と数字）に合う ID
export const newElementId = (): string =>
  crypto.randomUUID().replaceAll("-", "").slice(0, ELEMENT_ID_LENGTH);
