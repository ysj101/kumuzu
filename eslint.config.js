import js from "@eslint/js";
import tseslint from "typescript-eslint";

import { challengeBoundaries } from "./scripts/challengeBoundaries.js";

export default tseslint.config(
  { ignores: ["dist/", ".worktrees/", ".kumuzu/", "public/browser-aws/"] },
  js.configs.recommended,
  {
    files: ["src/**/*.{js,jsx,ts,tsx,mts,mjs}"],
    plugins: { kumuzu: { rules: { "challenge-boundaries": challengeBoundaries } } },
    rules: { "kumuzu/challenge-boundaries": "error" },
  },
  tseslint.configs.strict,
  {
    rules: {
      "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
    },
  },
);
