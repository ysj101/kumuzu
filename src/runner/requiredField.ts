export const required = <Value>(value: Value | undefined, name: string): Value => {
  if (value === undefined) {
    throw new Error(`エミュレーターの応答に ${name} がありません`);
  }
  return value;
};
