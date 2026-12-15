// ページの原稿（ag）の読み方と、それを白銀比の区画の HTML に組み上げる処理。
// ag そのものの書き方（字下げ、"…" で囲む複数行など）は Argentum の決まりで、ここでは扱わない。
// 名前の意味を決めるのがここ。誤りは判定しない：知らない名前は何も置かず、書いていないものは空になる
//
// ── 原稿の書き方 ──────────────────────────────────────────────
//
//   make-with-puppet:            # ページ。名前が URL になる（/make-with-puppet/）。書いた順に目次に並ぶ
//     title: Make with Puppet    # 題名
//     period: 2024.03~2024.08    # 期間。数字だけなら "2024.03" と囲む（囲まないと数として読まれる）
//     - md: "                    # 「- 」が紙。1つが1画面で、書いた順に縦に並ぶ
//       人形を操って物を作るゲームです。   # md は文章。Markdown で書ける
//       "
//       img: ![説明](./a.webp)    # 同じ深さに続けて書いたものが、同じ紙に並ぶ。img は画像
//         cover!                  # img の子に書くと、画像を切らずに全体を見せる
//       blank!                    # 何も置かない
//     - turn: 3                  # 紙の中の turn は、その紙の渦の向き（下の「割り方」を参照）
//       md: 説明
//       img: ![](./a.webp)
//     v:                         # v の中の紙は、縦長の画面のときに、上の紙の代わりに出す
//       - img: ![](./a.webp)
//         md: 説明
//     h:                         # h の中の紙は、横長の画面のときに、上の紙の代わりに出す
//       - md: 説明
//
// 画像の場所は、原稿からの相対パス（./a.webp）か、公開フォルダからの絶対パス（/a.webp）。
// md と img のほかの名前（blank! など）は、何も置かない区画になる。
//
// ── 割り方 ────────────────────────────────────────────────────
//
// 紙に並べたものは、書いた順に、紙の長い辺を半分ずつ取っていく。だからどの区画も 1 : √2 になる。
// 取る側は 左 → 上 → 右 → 下 と回る（縦長の画面では「上」から）。最後の1つは、残りを全部使う。
// turn は、1つ目の区画が来る角：1 左上（書かないときと同じ） / 2 右上 / 3 右下 / 4 左下

import type { AgObject, AgValue } from "@starlivia/argentum";
import { z } from "astro/zod";

// ── 形 ────────────────────────────────────────────────────────
// 小さいものから順に書く（上で決めたものを、下で使うため）

/** 種類の名前は、原稿に書く名前と同じ。html は、md を HTML にしたもの */
export const pieceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("md"), md: z.string(), html: z.string() }),
  z.object({ kind: z.literal("img"), src: z.string(), alt: z.string(), cover: z.boolean() }),
  z.object({ kind: z.literal("blank") }),
]);

/** turn は渦の向き。書いていないときは 1 */
export const sheetSchema = z.object({ pieces: z.array(pieceSchema), turn: z.number() });

/** 紙の並び（どの向きでも同じ）か、h（横長の画面用）と v（縦長の画面用）の並びの組 */
export const sheetsSchema = z.union([
  z.array(sheetSchema),
  z.object({ h: z.array(sheetSchema), v: z.array(sheetSchema) }),
]);

export const pageSchema = z.object({
  /** 原稿に書いた名前。URL になる */
  id: z.string(),
  title: z.string(),
  period: z.string(),
  /** 原稿に書いた順 */
  order: z.number(),
  sheets: sheetsSchema,
});

export type Piece = z.infer<typeof pieceSchema>;
export type Sheet = z.infer<typeof sheetSchema>;
export type Sheets = z.infer<typeof sheetsSchema>;
export type Page = z.infer<typeof pageSchema>;

// ── 原稿の読み方 ──────────────────────────────────────────────

/** md を HTML にする処理。読む側が渡す（Astro のものと、試し書きのものがある） */
export type ToHtml = (md: string) => Promise<string>;

/** いちばん外に、名前を付けて書いたものがページ */
export function readPages(document: AgObject[], toHtml: ToHtml): Promise<Page[]> {
  const named = document.filter((object) => object.name !== undefined);
  return Promise.all(named.map((object, order) => readPage(object, order, toHtml)));
}

async function readPage({ name, value }: AgObject, order: number, toHtml: ToHtml): Promise<Page> {
  return {
    id: name ?? "",
    title: str(field(value, "title")),
    period: str(field(value, "period")),
    order,
    sheets: await readPageSheets(value, toHtml),
  };
}

async function readPageSheets(value: AgValue | undefined, toHtml: ToHtml): Promise<Sheets> {
  const plain = await readSheets(value, toHtml);
  const h = await readSheets(field(value, "h"), toHtml);
  const v = await readSheets(field(value, "v"), toHtml);
  if (!h.length && !v.length) return plain;
  // h か v の片方だけ書いたときは、もう片方に、そのまま書いた紙を使う
  return { h: h.length ? h : plain, v: v.length ? v : plain };
}

/** 並びの中の「- 」が紙 */
function readSheets(value: AgValue | undefined, toHtml: ToHtml): Promise<Sheet[]> {
  const sheets = (Array.isArray(value) ? value : []).filter((object) => object.name === undefined);
  return Promise.all(sheets.map((sheet) => readSheet(sheet.value, toHtml)));
}

/** 紙の中の turn は渦の向きで、ほかが区画。数として読めない向きは、書いていないのと同じ（1）にする */
async function readSheet(value: AgValue | undefined, toHtml: ToHtml): Promise<Sheet> {
  const lines = Array.isArray(value) ? value : [];
  const turn = Number(field(lines, "turn"));
  return {
    pieces: await Promise.all(
      lines.filter((object) => object.name !== "turn").map((object) => readPiece(object, toHtml)),
    ),
    turn: Number.isFinite(turn) ? turn : 1,
  };
}

async function readPiece({ name, value, children }: AgObject, toHtml: ToHtml): Promise<Piece> {
  if (name === "md") return { kind: "md", md: str(value), html: await toHtml(str(value)) };
  const image = /^!\[(.*)\]\((\S+)\)$/.exec(str(value));
  if (name !== "img" || !image) return { kind: "blank" };
  const cover = children?.some((child) => child.name === "cover") ?? false;
  return { kind: "img", src: image[2], alt: image[1], cover };
}

/** 並びの中から、その名前で書いた値を取り出す */
function field(value: AgValue | undefined, name: string): AgValue | undefined {
  return Array.isArray(value) ? value.find((object) => object.name === name)?.value : undefined;
}

/** 数や true として読まれた値も、文字にする */
function str(value: AgValue | undefined): string {
  return Array.isArray(value) ? "" : String(value ?? "");
}

// ── HTML への組み上げ ─────────────────────────────────────────

/** 原稿に書いた画像の場所を、実際に表示できる URL にする処理 */
export type ImageUrl = (path: string) => string;

/**
 * 題名と期間は、1枚目の紙の、左上の角にある区画に入る。
 * 向きで出し分けるものは両方を出して、印（when-h / when-v）を付ける。合うほうだけを見せるのは sheets.css
 */
export function pageHtml(
  page: Pick<Page, "title" | "period" | "sheets">,
  imageUrl: ImageUrl,
): string {
  const period = page.period ? `<p class="period">${escape(page.period)}</p>` : "";
  const lead = (shape: string) =>
    `<header class="lead ${shape}"><h1>${escape(page.title)}</h1>${period}</header>`;
  const corner = (rects: Rect[]) => rects.findIndex((r) => r.x < 0.001 && r.y < 0.001);
  const sheets = (list: Sheet[], shape: string) =>
    list.map(({ pieces, turn }, n) => {
      const { h, v } = places(pieces.length, turn);
      // 題名を入れる区画。片方の向きにしか出ない紙は、その向きの分だけ
      const atH = n === 0 && shape !== "when-v " ? corner(h) : -1;
      const atV = n === 0 && shape !== "when-h " ? corner(v) : -1;
      const inner = pieces.map((piece, i) => {
        const both = shape || (atH === atV ? "" : i === atH ? "when-h" : "when-v");
        return pieceHtml(
          piece,
          placeStyle(h[i], v[i]),
          imageUrl,
          i === atH || i === atV ? lead(both.trim()) : "",
        );
      });
      return `<section class="sheet ${shape}">${inner.join("")}</section>`;
    });
  if (Array.isArray(page.sheets)) return sheets(page.sheets, "").join("\n");
  return [...sheets(page.sheets.h, "when-h "), ...sheets(page.sheets.v, "when-v ")].join("\n");
}

/** lead は題名のかたまり。md の区画なら文章の先頭に入れ、img や blank の区画なら上に重ねる */
function pieceHtml(piece: Piece, style: string, imageUrl: ImageUrl, lead: string): string {
  const open = (kind: string) => `<div class="piece ${kind}" style="${style}">`;
  switch (piece.kind) {
    case "blank":
      return `${open("blank")}${lead}</div>`;
    case "md":
      return `${open("md")}<div class="scroll">${lead}${piece.html}</div></div>`;
    case "img": {
      const img = `<img src="${escape(imageUrl(piece.src))}" alt="${escape(piece.alt)}" loading="lazy">`;
      return `${open(piece.cover ? "img cover" : "img")}${img}${lead}</div>`;
    }
  }
}

function escape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ── 割り方 ────────────────────────────────────────────────────

type Rect = { x: number; y: number; w: number; h: number };

/** 紙が横置きのとき（h）と、縦置きのとき（v）の置き場所。turn の 2 と 3 は左右を、3 と 4 は上下を裏返す */
function places(n: number, turn = 1): { h: Rect[]; v: Rect[] } {
  const flip = (r: Rect): Rect => ({
    ...r,
    x: turn === 2 || turn === 3 ? 1 - r.x - r.w : r.x,
    y: turn === 3 || turn === 4 ? 1 - r.y - r.h : r.y,
  });
  return { h: splitRects(n, true).map(flip), v: splitRects(n, false).map(flip) };
}

/** 紙を n 個に割ったときの、それぞれの位置と大きさ（紙に対する割合、0〜1） */
export function splitRects(n: number, landscape: boolean): Rect[] {
  const rects: Rect[] = [];
  let [x, y, w, h] = landscape ? [0, 0, Math.SQRT2, 1] : [0, 0, 1, Math.SQRT2];
  const [W, H] = [w, h];
  // 半分を取る側：0 左、1 上、2 右、3 下
  let side = landscape ? 0 : 1;
  for (let i = 0; i < n; i++) {
    if (i === n - 1) {
      rects.push({ x, y, w, h });
    } else if (side % 4 === 0) {
      rects.push({ x, y, w: w / 2, h });
      [x, w] = [x + w / 2, w / 2];
    } else if (side % 4 === 1) {
      rects.push({ x, y, w, h: h / 2 });
      [y, h] = [y + h / 2, h / 2];
    } else if (side % 4 === 2) {
      rects.push({ x: x + w / 2, y, w: w / 2, h });
      w /= 2;
    } else {
      rects.push({ x, y: y + h / 2, w, h: h / 2 });
      h /= 2;
    }
    side++;
  }
  return rects.map((r) => ({ x: r.x / W, y: r.y / H, w: r.w / W, h: r.h / H }));
}

function placeStyle(h: Rect, v: Rect): string {
  const pct = (value: number) => `${+(value * 100).toFixed(4)}%`;
  return [
    `--hx:${pct(h.x)}`,
    `--hy:${pct(h.y)}`,
    `--hw:${pct(h.w)}`,
    `--hh:${pct(h.h)}`,
    `--vx:${pct(v.x)}`,
    `--vy:${pct(v.y)}`,
    `--vw:${pct(v.w)}`,
    `--vh:${pct(v.h)}`,
  ].join(";");
}
