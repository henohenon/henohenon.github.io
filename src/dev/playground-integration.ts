// 試し書きのページ（/playground/）を、開発中だけ出す。
// このページは原稿（src/content/pages.ag）そのものを書き換えるので、公開するサイトには入れない。
//   - /playground/                  書く欄と、本物のページの表示（playground.html）
//   - /__playground/pages.ag         原稿を読む（GET）・書く（PUT）
//   - /__playground/pages.ag?watch   原稿が書き換わるたびに、中身を送り続ける（Zed などで書いた分を届ける）
//   - /__playground/render?page=名前  送られた原稿（POST）から、そのページの紙の HTML を作って返す
//
// 紙の HTML は、本物のページと同じ処理で作る（同じ読み方、同じ Markdown の処理、同じ組み上げ、同じ画像の URL）。
// 本物のページは、原稿を保存してから Astro が読み直すまで 0.5 秒ほどかかる。ここはそれを待たないので、打つたびに返せる。
// 文章を HTML にした結果は覚えておき、書き換えていない文章には使い回す
//
// 書くときは、もとにした中身の印（version）を一緒に受け取る。
// 原稿がそのあとにほかで書き換わっていたら、書き込まずに今の中身を返す（409）。Zed と消し合わないため。
// 書き込みは write-file-atomic に任せる。書きかけのファイルが残らない

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "@starlivia/argentum";
import type { AstroConfig, AstroIntegration } from "astro";
import writeFileAtomic from "write-file-atomic";
import { pageHtml, parsePages } from "../lib/page-syntax";

/** 送られてきた本文を、全部受け取る */
async function body(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

export function playground({ file }: { file: string }): AstroIntegration {
  let config: AstroConfig;
  return {
    name: "playground",
    hooks: {
      "astro:config:done": (done) => {
        config = done.config;
      },
      "astro:server:setup": ({ server }) => {
        const path = resolve(server.config.root, file);
        // 原稿の中身と、その印。改行は LF に揃えて扱う。改行の違いだけで「変わった」としないため
        const read = async () => {
          const text = (await readFile(path, "utf-8")).replace(/\r\n?/g, "\n");
          return { text, version: createHash("sha1").update(text).digest("hex") };
        };
        const watchers = new Set<ServerResponse>();

        server.middlewares.use("/playground", async (request, response, next) => {
          if (request.url !== "/" && request.url !== "") return next();
          response.setHeader("Content-Type", "text/html; charset=utf-8");
          response.end(
            await readFile(fileURLToPath(new URL("./playground.html", import.meta.url))),
          );
        });

        server.middlewares.use("/__playground/pages.ag", async (request, response) => {
          const json = (status: number, body: unknown) => {
            response.statusCode = status;
            response.setHeader("Content-Type", "application/json; charset=utf-8");
            response.setHeader("Cache-Control", "no-store");
            response.end(JSON.stringify(body));
          };
          try {
            if (request.method === "PUT") {
              const text = await body(request);
              const now = await read();
              // ほかで書き換わっていたら、書き込まない
              if (now.version !== request.headers["x-base"]) return json(409, now);
              await writeFileAtomic(path, text);
              json(200, await read());
            } else if (request.url?.includes("watch")) {
              response.setHeader("Content-Type", "text/event-stream");
              response.setHeader("Cache-Control", "no-store");
              response.write("\n");
              watchers.add(response);
              request.on("close", () => watchers.delete(response));
            } else {
              json(200, await read());
            }
          } catch (error) {
            json(500, { message: (error as Error).message });
          }
        });

        // 文章（Markdown）を HTML にする処理。Astro が原稿を読み込むときと同じ設定で作る
        const { markdown, image } = config;
        const renderer = markdown.processor.createRenderer({
          image,
          syntaxHighlight: markdown.syntaxHighlight,
          shikiConfig: markdown.shikiConfig,
          gfm: markdown.gfm,
          smartypants: markdown.smartypants,
        });
        // 前に HTML にした文章と、その結果
        let rendered = new Map<string, string>();

        server.middlewares.use("/__playground/render", async (request, response) => {
          try {
            const id = new URL(request.url ?? "", "http://localhost").searchParams.get("page");
            const read = parse((await body(request)).toString("utf-8"));
            const page = read.ok
              ? parsePages(read.value).find((found) => found.id === id)?.page
              : undefined;
            // ag として読めない原稿と、ない名前のページは、作らない
            if (!page) {
              response.statusCode = 404;
              return response.end();
            }
            const used = new Map<string, string>();
            for (const piece of [...page.sheets, ...(page.tall ?? [])].flatMap(
              (sheet) => sheet.pieces,
            )) {
              if (piece.kind !== "text") continue;
              piece.html =
                rendered.get(piece.text) ??
                (await (await renderer).render(piece.text, { frontmatter: {} })).code;
              used.set(piece.text, piece.html);
            }
            rendered = used;
            // 画像の URL は、本物のページと同じモジュールに決めさせる
            const { imageUrl } = await server.ssrLoadModule("/src/lib/page-image.ts");
            response.setHeader("Content-Type", "text/html; charset=utf-8");
            response.setHeader("Cache-Control", "no-store");
            response.end(pageHtml(page, { text: (piece) => piece.html ?? "", image: imageUrl }));
          } catch (error) {
            response.statusCode = 500;
            response.end((error as Error).message);
          }
        });

        // 書き換え（change）のほか、いったん消して作り直す保存（add）でも送る
        const send = async (changed: string) => {
          if (resolve(changed) !== path || watchers.size === 0) return;
          const data = JSON.stringify(await read());
          for (const response of watchers) response.write(`data: ${data}\n\n`);
        };
        server.watcher.on("change", send);
        server.watcher.on("add", send);
      },
    },
  };
}
