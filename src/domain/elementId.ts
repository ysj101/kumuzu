import { z } from "zod";

// リソース名にそのまま埋め込むので、AWS の命名規則に収まる文字と長さに限る
export const elementIdSchema = z.string().regex(/^[a-z0-9]{4,16}$/);
