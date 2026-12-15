// ページの原稿（ag）の読み方と、それを白銀比の区画の HTML に組み上げる処理。
// ag そのものの書き方（字下げ、"…" で囲む複数行など）は Argentum の決まりで、ここでは扱わない。
// 名前の意味を決めるのがここ。誤りは判定しない：知らない名前は何も置かず、書いていないものは空になる
//
// ── 原稿の書き方 ──────────────────────────────────────────────
//
//   make-with-puppet:            # ページ。名前が URL になる（/make-with-puppet/）。書いた順に目次に並ぶ
//     title: Make with Puppet    # 題名
//     period: 2024.03~2024.08    # 期間。数字だけなら "2024.03" と囲む（囲まないと数として読まれる）
//     draft: true                # 書くと、そのページを作らない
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
// 区画になるのは md（文章）と img（画像）。img は Markdown の画像と同じ ![説明](場所)。
// 場所は、原稿からの相対パス（./a.webp）か、公開フォルダからの絶対パス（/a.webp）。
// 画像は、区画いっぱいに敷いて、はみ出す分を切り落とす。cover! を付けると、切らずに全体を収める。
// そのほかの名前（blank! など）は、何も置かない区画になる。
// 紙の中は、並べるだけ。字下げで入れ子にはしない（深く書いた行は、cover! のほかは読まない）。
//
// ── 割り方 ────────────────────────────────────────────────────
//
// 紙に並べたものは、書いた順に、紙を半分ずつ取っていく。1つならいっぱい、2つなら半分ずつ。
// 割るのはいつも長い辺。だからどの区画も 1 : √2 になる。
// 半分を取る側は、左 → 上 → 右 → 下 と回るので、渦を巻く（縦長の画面では「上」から）。
// 最後の1つは、残りを全部使う。
// 紙の中に turn を書くと、その紙の渦を裏返せる。番号は、1つ目の区画が来る角。左上から時計回りに数える。
//   turn: 1 左上（書かないときと同じ） / 2 右上 / 3 右下 / 4 左下
// 2 と 3 は左右を、3 と 4 は上下を裏返した渦になる。

import type { AgObject, AgValue } from "@starlivia/argentum";

/** 区画ひとつ */
export type Piece =
  | { kind: "text"; text: string; html?: string }
  | { kind: "image"; src: string; alt: string; cover?: boolean }
  | { kind: "blank" };

/** 紙ひとつ。並べた区画と、渦の向き（書いたときだけ） */
export type Sheet = { pieces: Piece[]; turn?: number };

/** ページひとつ */
export type Page = {
  title: string;
  period?: string;
  draft?: boolean;
  /** 紙。tall があるときは、横長の画面のときの紙 */
  sheets: Sheet[];
  /** 縦長の画面のときの紙。横長のときと違うページにだけある */
  tall?: Sheet[];
};

// ── 原稿の読み方 ──────────────────────────────────────────────

/** 値を文字にする。数や true として読まれた値は、その文字にする */
const str = (value: AgValue | undefined): string =>
  Array.isArray(value) ? "" : String(value ?? "");

/** 区画ひとつぶんを読む */
function readPiece(object: AgObject): Piece {
  const image = /^!\[(.*)\]\((\S+)\)$/.exec(str(object.value));
  if (object.name === "md") return { kind: "text", text: str(object.value) };
  if (object.name !== "img" || !image) return { kind: "blank" };
  const piece: Piece = { kind: "image", src: image[2], alt: image[1] };
  if (object.children?.some((child) => child.name === "cover")) piece.cover = true;
  return piece;
}

/** 並びの中の「- 」を、紙として読む。紙の中の turn は渦の向きで、ほかが区画 */
const readSheets = (value: AgValue | undefined): Sheet[] =>
  (Array.isArray(value) ? value : [])
    .filter((object) => object.name === undefined)
    .map(({ value: lines }) => {
      const list = Array.isArray(lines) ? lines : [];
      const turn = list.find((object) => object.name === "turn");
      const sheet: Sheet = { pieces: list.filter((object) => object !== turn).map(readPiece) };
      if (turn) sheet.turn = Number(turn.value);
      return sheet;
    });

/** ag として読んだ原稿を、書いた順のページの並びにする。いちばん外の名前が、ページの名前（URL）になる */
export function parsePages(document: AgObject[]): { id: string; page: Page }[] {
  return document.flatMap(({ name: id, value }) => {
    if (id === undefined) return [];
    const of = (name: string) =>
      Array.isArray(value) ? value.find((object) => object.name === name)?.value : undefined;
    const [sheets, h, v] = [readSheets(value), readSheets(of("h")), readSheets(of("v"))];
    const page: Page = { title: str(of("title")), sheets: h.length ? h : sheets };
    if (of("period") !== undefined) page.period = str(of("period"));
    if (of("draft") === true) page.draft = true;
    if (v.length) page.tall = v;
    else if (h.length) page.tall = sheets;
    return [{ id, page }];
  });
}

// ── 割り方 ────────────────────────────────────────────────────

type Rect = { x: number; y: number; w: number; h: number };

/**
 * 紙を n 個に割ったときの、それぞれの位置と大きさ（紙に対する割合、0〜1）。
 * landscape は、紙が横置きかどうか
 */
export function splitRects(n: number, landscape: boolean): Rect[] {
  const rects: Rect[] = [];
  // 紙の辺の長さ。長い辺を √2、短い辺を 1 とする
  let [x, y, w, h] = landscape ? [0, 0, Math.SQRT2, 1] : [0, 0, 1, Math.SQRT2];
  const [W, H] = [w, h];
  // 半分を取る側の順番：0 左、1 上、2 右、3 下。横置きは「左」から、縦置きは「上」から始める
  let side = landscape ? 0 : 1;
  for (let i = 0; i < n; i++) {
    if (i === n - 1) {
      // 最後のひとつは、残った場所を全部使う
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

const pct = (v: number) => `${+(v * 100).toFixed(4)}%`;

/**
 * n 個に割ったときの置き場所。紙が横置きのとき（h）と、縦置きのとき（v）の両方。
 * turn は、1つ目の区画が来る角（1 左上、2 右上、3 右下、4 左下）。2 と 3 は左右を、3 と 4 は上下を裏返す
 */
function places(n: number, turn = 1): { h: Rect[]; v: Rect[] } {
  const flip = (r: Rect): Rect => ({
    ...r,
    x: turn === 2 || turn === 3 ? 1 - r.x - r.w : r.x,
    y: turn === 3 || turn === 4 ? 1 - r.y - r.h : r.y,
  });
  return { h: splitRects(n, true).map(flip), v: splitRects(n, false).map(flip) };
}

/** 置き場所を、CSS の変数にする。紙が横置きのとき用（--h*）と、縦置きのとき用（--v*） */
function placeStyle(h: Rect, v: Rect): string {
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

// ── HTML への組み上げ ─────────────────────────────────────────

/** 組み上げるときに外から渡すもの */
export type RenderOptions = {
  /** 文章の区画を HTML にする */
  text: (piece: Extract<Piece, { kind: "text" }>) => string;
  /** 原稿に書いた画像の場所を、実際に表示できる URL にする */
  image: (path: string) => string;
};

const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * 区画ひとつを HTML にする。lead は題名のかたまりで、渡されたらこの区画の左上に置く。
 * 文章の区画なら文章の先頭に入れ、画像や blank の区画なら上に重ねる
 */
function pieceHtml(piece: Piece, style: string, options: RenderOptions, lead: string): string {
  const open = (kind: string) => `<div class="piece ${kind}" style="${style}">`;
  switch (piece.kind) {
    case "blank":
      return `${open("blank")}${lead}</div>`;
    case "text":
      // 文章は内側の箱に入れる。入りきらないときは、その箱の中でスクロールできる
      return `${open("text")}<div class="scroll">${lead}${options.text(piece)}</div></div>`;
    case "image": {
      const img = `<img src="${escape(options.image(piece.src))}" alt="${escape(piece.alt)}" loading="lazy">`;
      return `${open(piece.cover ? "image cover" : "image")}${img}${lead}</div>`;
    }
  }
}

/**
 * ページを HTML にする。紙は、1画面に1枚ずつ縦に並ぶ。
 * 題名と期間は、1枚目の紙の、左上の角にある区画に入る。渦の向き（turn）を変えても、左上のまま。
 * 左上に来る区画が、紙が横置きのときと縦置きのときで違うなら、両方に入れて印（when-h / when-v）を付ける。
 * h と v に分けて書いたページは、両方の紙を出して印（when-h / when-v）を付ける。
 * 画面の向きに合うほうだけを見せるのは sheets.css
 */
export function pageHtml(
  page: Pick<Page, "title" | "period" | "sheets" | "tall">,
  options: RenderOptions,
): string {
  const period = page.period ? `<p class="period">${escape(page.period)}</p>` : "";
  const lead = (shape: string) =>
    `<header class="lead ${shape}"><h1>${escape(page.title)}</h1>${period}</header>`;
  // 左上の角にある区画が、何番目か
  const corner = (rects: Rect[]) => rects.findIndex((r) => r.x < 0.001 && r.y < 0.001);
  const sheets = (list: Sheet[], shape: string) =>
    list.map(({ pieces, turn }, n) => {
      const { h, v } = places(pieces.length, turn);
      // 題名を入れる区画。横置きのときと、縦置きのとき。片方の向きにしか出ない紙は、その向きの分だけ
      const atH = n === 0 && shape !== "when-v " ? corner(h) : -1;
      const atV = n === 0 && shape !== "when-h " ? corner(v) : -1;
      const inner = pieces.map((piece, i) => {
        const both = shape || (atH === atV ? "" : i === atH ? "when-h" : "when-v");
        return pieceHtml(
          piece,
          placeStyle(h[i], v[i]),
          options,
          i === atH || i === atV ? lead(both.trim()) : "",
        );
      });
      return `<section class="sheet ${shape}">${inner.join("")}</section>`;
    });
  if (!page.tall) return sheets(page.sheets, "").join("\n");
  return [...sheets(page.sheets, "when-h "), ...sheets(page.tall, "when-v ")].join("\n");
}
