import { z } from "zod";
import { privateDatabaseConfigurationSchema } from "../../domain/privateDatabase/configuration.ts";

const key = "kumuzu:private-database:reload:v1";
const draft = z.object({
  configuration: privateDatabaseConfigurationSchema,
  followUp: z.boolean(),
  selectedRoles: z.object({
    webId: z.string().nullable().optional(),
    databaseId: z.string().nullable().optional(),
  }),
});

export function saveDiagram(value: z.infer<typeof draft>) {
  try {
    sessionStorage.setItem(key, JSON.stringify(draft.parse(value)));
    return true;
  } catch {
    return false;
  }
}

// StrictMode で初期化が二度走るため、読み取りでは消さず、画面がマウントされた後に消す。
export function readDiagram() {
  try {
    const saved = sessionStorage.getItem(key);
    if (saved === null) return null;
    return draft.parse(JSON.parse(saved));
  } catch {
    return null;
  }
}

export function clearDiagram() {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ストレージを禁止したブラウザでも編集は続けられる。
  }
}
