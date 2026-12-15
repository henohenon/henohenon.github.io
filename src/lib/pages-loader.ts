import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import type { Loader, LoaderContext } from "astro/loaders";
import { parse, renderError } from "@starlivia/argentum";
import { pageSchema, readPages } from "./page-syntax";

export function pagesLoader({ file }: { file: string }) {
  return {
    name: "pages-loader",
    schema: pageSchema,
    load: async (context) => {
      const filePath = fileURLToPath(new URL(file, context.config.root));
      await sync(context, filePath).catch((error: Error) => {
        throw new Error(`Failed to load pages from ${file}\n  ${error.message}`);
      });
      watch(context, filePath);
    },
  } satisfies Loader;
}

async function sync(context: LoaderContext, filePath: string) {
  const pages = await loadPages(context, filePath);
  context.store.clear();
  for (const page of pages) context.store.set({ id: page.id, data: page });
}

function watch(context: LoaderContext, filePath: string) {
  const reload = (path: string) => {
    if (path !== filePath) return;
    sync(context, filePath).catch((error: Error) => context.logger.error(error.message));
  };
  context.watcher?.on("add", reload);
  context.watcher?.on("change", reload);
}

async function loadPages(context: LoaderContext, filePath: string) {
  const toHtml = async (md: string) => (await context.renderMarkdown(md)).html;
  return readPages(await readAg(filePath), toHtml);
}

/** ag のファイルを読む。ag として読めないときは、行を添えた誤りの文面を投げる */
async function readAg(filePath: string) {
  const source = await readFile(filePath, "utf-8");
  const parsed = parse(source);
  if (parsed.ok) return parsed.value;
  throw new Error(`\n${renderError(parsed.error, source, { path: basename(filePath) })}`);
}
