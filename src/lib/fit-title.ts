// 題名が箱に入りきらないとき、入る大きさまで下げる。
// 大きさは √2 の階段（本文の 4 倍から 1 倍まで）から選ぶ。
// 目次（index.astro）と、ページの左上の題名（[slug].astro、試し書きの表示）が使う

/** title を、box に入る大きさにする。右の余白は、左の余白と同じだけ空ける */
export function fitTitle(title: HTMLElement, box: Element): void {
  for (const size of ["4rem", "2.828rem", "2rem", "1.414rem", "1rem"]) {
    title.style.fontSize = size;
    const [inner, outer] = [title.getBoundingClientRect(), box.getBoundingClientRect()];
    if (inner.right + (inner.left - outer.left) <= outer.right + 0.5) break;
  }
}

/** ページの左上の題名を、入っている区画に合わせる */
export function fitLeads(document: Document): void {
  for (const title of document.querySelectorAll<HTMLElement>(".lead h1")) {
    const piece = title.closest(".piece");
    if (piece) fitTitle(title, piece);
  }
}

/**
 * ページにそのまま埋め込むスクリプト。titles に合う題名を、それぞれを囲む box に合わせる。
 * 題名のすぐ後ろに埋め込むと、画面に最初に描かれる前に大きさが決まる。あとから縮んで見えることがない。
 * 窓の大きさが変わったときも、選び直す
 */
export const fitScript = (titles: string, box: string): string =>
  `{const fit=${fitTitle};const run=()=>{for(const title of document.querySelectorAll(${JSON.stringify(titles)})){` +
  `const box=title.closest(${JSON.stringify(box)});if(box)fit(title,box)}};` +
  `run();document.fonts.ready.then(run);addEventListener("resize",run)}`;
