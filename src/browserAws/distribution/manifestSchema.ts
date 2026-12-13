import { z } from "zod";

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

export const distributionFileSchema = z.object({ fileName: z.string(), sha256: sha256Schema });

export const distributionPackageSchema = distributionFileSchema.extend({
  name: z.string(),
  version: z.string(),
  source: z.enum(["pyodide", "pypi"]),
  sourceUrl: z.url(),
  license: z.string(),
});

// ブラウザ内の AWS の配布物。版ごとに同じオリジンの browser-aws/<版>/ から配る
export const distributionManifestSchema = z.object({
  distributionVersion: z.string().regex(/^[0-9A-Za-z.+-]+$/),
  pyodideVersion: z.string(),
  core: z.array(distributionFileSchema),
  lockFile: distributionFileSchema,
  packages: z.array(distributionPackageSchema),
});

export type DistributionManifest = z.infer<typeof distributionManifestSchema>;
