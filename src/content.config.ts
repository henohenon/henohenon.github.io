import { defineCollection } from "astro:content";
import { z } from "astro/zod";
import { pagesLoader } from "./lib/pages-loader";

// ページ。全部のページを、1つの ag（src/content/pages.ag）に書く。
// いちばん外の名前が URL になり（make-with-puppet: → /make-with-puppet/）、書いた順がトップの目次の順になる。
// 原稿の書き方と読み方は src/lib/page-syntax.ts を参照
const pages = defineCollection({
  loader: pagesLoader({ file: "./src/content/pages.ag" }),
  schema: z.object({
    title: z.string(),
    period: z.string().optional(),
    order: z.number(),
    sheets: z.array(z.any()),
    tall: z.array(z.any()).optional(),
  }),
});

export const collections = { pages };
