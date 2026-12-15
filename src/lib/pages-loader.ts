// ページの原稿（ag）を読み込む。文章は HTML にしておく。
// 原稿の書き方と読み方は page-syntax.ts を参照。誤りになるのは、ag として読めないときだけ

import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import type { Loader } from "astro/loaders";
import { parse, renderError } from "@starlivia/argentum";
import { parsePages } from "./page-syntax";

/**
 * file（1つの ag）に書いた全部のページを読み込む。いちばん外の名前が id になる。
 */
export function pagesLoader({ file }: { file: string }): Loader {
  return {
    name: "pages-loader",
    load: async ({ config, store, parseData, renderMarkdown, generateDigest, watcher, logger }) => {
      const fileURL = new URL(file, config.root);
      const filePath = fileURLToPath(fileURL);

      const sync = async () => {
        const source = await readFile(fileURL, "utf-8");
        // ag として読めないときは、行を添えた誤りの文面をそのまま出す
        const read = parse(source);
        if (!read.ok) {
          throw new Error(`\n${renderError(read.error, source, { path: basename(filePath) })}`);
        }
        const seen = new Set<string>();
        for (const [order, { id, page }] of parsePages(read.value).entries()) {
          // 下書きは読み込まない。ページも作られず、目次にも出ない
          if (page.draft) continue;
          for (const piece of [...page.sheets, ...(page.tall ?? [])].flatMap(
            (sheet) => sheet.pieces,
          )) {
            if (piece.kind === "text") {
              // 文章は Markdown として HTML にしておく
              piece.html = (await renderMarkdown(piece.text)).html;
            }
          }
          // order は書いた順。トップの目次は、この順に並べる
          const data = await parseData({ id, data: { ...page, order }, filePath });
          store.set({ id, data, digest: generateDigest(JSON.stringify(data)) });
          seen.add(id);
        }
        // なくなったページと、下書きにしたページの分は消す
        for (const id of store.keys()) if (!seen.has(id)) store.delete(id);
      };

      // ag として読めない原稿は、ビルドを止める
      try {
        await sync();
      } catch (error) {
        throw new Error(`ページの原稿に誤りがあります\n  ${(error as Error).message}`);
      }

      // 開発中は、原稿を書き換えたら読み込み直す。書きかけで読めないあいだは、理由を知らせるだけにする
      for (const event of ["add", "change"] as const) {
        watcher?.on(event, async (path) => {
          if (path !== filePath) return;
          try {
            await sync();
          } catch (error) {
            logger.error((error as Error).message);
          }
        });
      }
    },
  };
}
