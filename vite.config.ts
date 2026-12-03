import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { RUNNER_ORIGIN } from "./src/runner/address.ts";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    proxy: { "/api": RUNNER_ORIGIN },
  },
});
