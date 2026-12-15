import { defineCollection } from "astro:content";
import { pagesLoader } from "./lib/pages-loader";

const pages = defineCollection({
  loader: pagesLoader({ file: "./src/content/pages.ag" }),
});

export const collections = { pages };
