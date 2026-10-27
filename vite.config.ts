import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cpSync } from "node:fs";
import { resolve } from "node:path";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "local-japanese-dictionary",
      configResolved(config) {
        cpSync(
          resolve(config.root, "node_modules/@sglkc/kuromoji/dict"),
          resolve(config.publicDir, "japanese-dict"),
          { recursive: true },
        );
      },
    },
  ],
  server: { port: 5173, strictPort: true },
  build: { sourcemap: false },
});
