import { ResourceNotFoundException } from "@aws-sdk/client-dynamodb";

// 起動し直した直後のエミュレーターには、テーブルがまだ無い。無いテーブルには、どの実行の項目も無い
export const noItemsIfTableMissing = async <Item>(
  readItems: () => Promise<Item[]>,
): Promise<Item[]> => {
  try {
    return await readItems();
  } catch (error) {
    if (error instanceof ResourceNotFoundException) {
      return [];
    }
    throw error;
  }
};
