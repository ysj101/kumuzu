import { copyFile, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

const manifest = "asset-history.json";
const day = 24 * 60 * 60 * 1000;
const asset = z
  .string()
  .regex(/^(assets\/[\w.-]+-[\w-]{8}\.[\w]+|browser-aws\/[a-f0-9]{64}\.wasm)$/);
const historySchema = z.object({
  current: z.array(asset),
  previous: z.array(z.object({ retiredAt: z.number().int(), files: z.array(asset) })),
});

async function listAssets(root: string) {
  const names = await readdir(root, { recursive: true });
  return names.filter((name) => asset.safeParse(name).success).sort();
}

async function readHistory(root: string) {
  const file = path.join(root, manifest);
  if (!(await stat(file, { throwIfNoEntry: false }))) {
    // 導入前の配布物には履歴がない。
    return { current: await listAssets(root), previous: [] };
  }
  return historySchema.parse(JSON.parse(await readFile(file, "utf8")));
}

// 最新版は必ず残す。旧版は依存の一部だけを残さず、版ごとに新しい順に採用する。
export async function retainPagesAssets(
  dist: string,
  prior: string | undefined,
  now = Date.now(),
  limit = 512 * 1024 * 1024,
) {
  const current = await listAssets(dist);
  const kept = new Set(current);
  const previous: z.infer<typeof historySchema>["previous"] = [];
  let bytes = 0;
  for (const file of current) bytes += (await stat(path.join(dist, file))).size;
  if (prior) {
    const history = await readHistory(prior);
    for (const version of [{ retiredAt: now, files: history.current }, ...history.previous]) {
      if (version.retiredAt <= now - day || version.retiredAt > now) continue;
      const missing = version.files.filter((file) => !kept.has(file));
      if (!missing.length) continue;
      let extra = 0;
      for (const file of missing) extra += (await stat(path.join(prior, file))).size;
      if (bytes + extra > limit) {
        console.warn("容量上限のため、この版以前のファイルは引き継ぎません", version.retiredAt);
        break;
      }
      for (const file of missing) {
        const destination = path.join(dist, file);
        await mkdir(path.dirname(destination), { recursive: true });
        await copyFile(path.join(prior, file), destination);
        kept.add(file);
      }
      previous.push(version);
      bytes += extra;
    }
  }
  await writeFile(path.join(dist, manifest), JSON.stringify({ current, previous }));
  return { versions: previous.length, bytes };
}

if (import.meta.main) console.log(await retainPagesAssets("dist", process.argv[2]));
