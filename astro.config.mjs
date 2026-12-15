// @ts-check
import { defineConfig } from "astro/config";
import { playground } from "./src/dev/playground-integration.ts";

// https://astro.build/config
export default defineConfig({
  // 試し書きのページ（/playground/）。開発中だけ足される
  integrations: [playground({ file: "./src/content/pages.ag" })],
});
