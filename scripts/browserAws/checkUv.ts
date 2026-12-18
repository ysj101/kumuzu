import manifestJson from "../../src/browserAws/distribution/manifest.json" with { type: "json" };
import { distributionManifestSchema } from "../../src/browserAws/distribution/manifestSchema.ts";
import { compileRequirements, verifyRequirements } from "./uv.ts";

const manifest = distributionManifestSchema.parse(manifestJson);
verifyRequirements(compileRequirements(manifest, true), manifest);
