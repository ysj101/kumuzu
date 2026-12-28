// 固定コミットを更新して記述が変わったとき、書き換え漏れのままビルドを続けない
export const replaceOnce = (source: string, target: string, replacement: string): string => {
  const count = source.split(target).length - 1;
  if (count !== 1) {
    throw new Error(`書き換える記述がちょうど 1 か所ではありません（${count} か所）: ${target}`);
  }
  return source.replace(target, () => replacement);
};
