// 試し書きのページ（playground.html）の動き。開発中だけ使う。
// このページには Vite の自動再読み込みを入れていない。原稿が変わるたびにページごと読み直されると、
// 書いている途中のカーソルが失われるため。中に入れた本物のページは、自分で読み直す

import { type AgDiagnostic, parse, renderError } from "@starlivia/argentum";
import { fitLeads } from "../lib/fit-title";
import { createEditor } from "./playground-editor";

const ENDPOINT = "/__playground/pages.ag";
const source = document.querySelector<HTMLElement>("#source");
const preview = document.querySelector<HTMLElement>("#preview");
const frame = preview?.querySelector("iframe");
const error = document.querySelector<HTMLElement>("#error");
const open = document.querySelector<HTMLAnchorElement>("#open");
const conflict = document.querySelector<HTMLElement>("#conflict");
if (source && preview && frame && error && open && conflict) {
  type Disk = { text: string; version: string };
  // 原稿ファイルの今の中身と、その印（最後に読んだか、書き込んだもの）
  let disk: Disk = await (await fetch(ENDPOINT)).json();
  // 書いている途中に、原稿がほかで書き換わったときの、ほかの側の中身。どちらを残すか選ぶまで書き込まない
  let theirs: Disk | null = null;

  // ── 原稿へ書き込む ──
  // 打つ手が止まって少ししたら書き込み、Ctrl+S ならすぐ書き込む。誤りがあっても、書いたとおりに書き込む
  let timer = 0;
  // 最後に書き込みへ出した中身。自分の書き込みの知らせを、ほかの書き換えと取り違えないため
  let sent = "";
  const write = async () => {
    clearTimeout(timer);
    if (theirs) return;
    const text = editor.get();
    if (text === disk.text) return;
    sent = text;
    const response = await fetch(ENDPOINT, {
      method: "PUT",
      headers: { "x-base": disk.version },
      body: text,
    });
    const body = await response.json();
    if (response.status === 409) return clash(body);
    if (!response.ok) {
      error.textContent = `書き込めませんでした：${body.message}`;
      return;
    }
    disk = body;
  };

  // 原稿がほかで書き換わった。こちらに書きかけがなければそのまま入れ、あれば選んでもらう
  const clash = (now: Disk) => {
    if (now.version === disk.version) return;
    if (now.text === sent) {
      disk = now;
      return;
    }
    if (now.text === editor.get() || editor.get() === disk.text) {
      disk = now;
      editor.set(now.text);
      return;
    }
    clearTimeout(timer);
    theirs = now;
    conflict.hidden = false;
  };
  // 選んだほうを残す。mine なら、ここで書いたものでほかの側を上書きする
  const settle = (mine: boolean) => {
    if (!theirs) return;
    disk = theirs;
    theirs = null;
    conflict.hidden = true;
    if (mine) write();
    else editor.set(disk.text);
  };
  conflict.querySelector("[data-keep=mine]")?.addEventListener("click", () => settle(true));
  conflict.querySelector("[data-keep=theirs]")?.addEventListener("click", () => settle(false));

  new EventSource(`${ENDPOINT}?watch`).addEventListener("message", (event) =>
    clash(JSON.parse(event.data)),
  );

  // ── 誤り ──
  // ag として読めない誤りは、Argentum の文面をそのまま出し、その場所に印を付ける（欄を押すとそこへ飛ぶ）。
  // 誤りがあるあいだ、右の表示は最後に読めたときのまま。それが分かるように薄くする
  let broken: AgDiagnostic | null = null;
  // 日本語の変換の途中（composing）は、右の表示だけを合わせる。印を付けたり書き込んだりは、変換が終わってから
  const check = (text: string, composing = false) => {
    const read = parse(text);
    if (composing) {
      if (read.ok) draw();
      return;
    }
    broken = read.ok ? null : read.error;
    const message = read.ok ? "" : renderError(read.error, text, { path: "pages.ag" });
    editor.mark(broken);
    error.textContent = message;
    error.classList.toggle("jump", broken !== null);
    preview.classList.toggle("stale", message !== "");
    if (read.ok) draw();
    clearTimeout(timer);
    if (text === disk.text) return;
    timer = window.setTimeout(write, 300);
  };
  error.addEventListener("click", () => {
    if (broken) editor.reveal(broken);
  });

  addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      write();
    }
  });

  // ── 見せるページ ──
  // 見せるページは、上のボタンとショートカットで切り替える。カーソルの位置には合わせない
  let shown = "";
  // 原稿にあるページの名前。いちばん外の「名前:」の行
  const names = () =>
    editor
      .get()
      .split("\n")
      .flatMap((text) => /^([a-z0-9-]+)\s*:/.exec(text)?.[1] ?? []);
  // step だけ先のページへ移る。最後の次は最初に戻る。見せていたページがなくなっていたら、最初のページ
  const turnPage = (step: number) => {
    const all = names();
    const name = all[(Math.max(all.indexOf(shown), 0) + step + all.length) % all.length];
    if (!name || name === shown) return;
    shown = name;
    open.href = `/${name}/`;
    open.textContent = `/${name}/ ↗`;
    load();
  };
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-step]")) {
    button.addEventListener("click", () => turnPage(Number(button.dataset.step)));
  }

  // 外枠は、本物のページを取ってきて入れる（ページを切り替えたときだけ）。スクリプトは外して入れるので、
  // ページごとの読み直しは起きない。
  // 中の紙は、いま書いてあるものをサーバーに送って作ってもらう（本物のページと同じ処理。打つたびに行う）。
  // 変わった紙だけを入れ替えるので、送った位置も、変わらない紙の画像もそのまま残る
  let turn = 0;
  // いま入っている紙の HTML（受け取ったときのまま）。次に受け取ったものと比べる
  let sheets: string[] = [];
  // 文章が区画に入りきっていないとき、その区画に警告の印を付ける
  const warn = () => {
    // 題名を区画に合わせてから調べる。題名の大きさで、文章の入り方が変わる
    if (frame.contentDocument) fitLeads(frame.contentDocument);
    for (const box of frame.contentDocument?.querySelectorAll(".piece.text > .scroll") ?? []) {
      box.parentElement?.classList.toggle("over", box.scrollHeight > box.clientHeight + 1);
    }
  };
  const load = async () => {
    const mine = ++turn;
    const html = await (await fetch(`/${shown}/`)).text();
    if (mine !== turn) return;
    const next = new DOMParser().parseFromString(html, "text/html");
    for (const script of next.querySelectorAll("script")) script.remove();
    frame.srcdoc = `<!doctype html>${next.documentElement.outerHTML}`;
  };
  // 外枠が入ったら、中の紙を、いま書いてあるものに合わせる
  frame.addEventListener("load", () => {
    sheets = [];
    draw();
  });
  const draw = async () => {
    const mine = ++turn;
    const response = await fetch(`/__playground/render?page=${shown}`, {
      method: "POST",
      body: editor.get(),
    });
    const main = frame.contentDocument?.querySelector("main");
    if (mine !== turn || !response.ok || !main) return;
    const holder = main.ownerDocument.createElement("main");
    holder.innerHTML = await response.text();
    const fresh = [...holder.children];
    const texts = fresh.map((sheet) => sheet.outerHTML);
    const old = [...main.children];
    fresh.forEach((sheet, n) => {
      if (!old[n]) main.append(sheet);
      else if (sheets[n] !== texts[n]) {
        // 同じ画像は、いま出ているものをそのまま使う。読み直すと、一瞬だけ抜けて見える
        for (const img of sheet.querySelectorAll("img")) {
          const same = [...old[n].querySelectorAll("img")].find((had) => had.src === img.src);
          if (same) img.replaceWith(same);
        }
        old[n].replaceWith(sheet);
      }
    });
    for (const sheet of old.slice(fresh.length)) sheet.remove();
    sheets = texts;
    warn();
  };

  const editor = createEditor(source, disk.text, check);
  check(disk.text);
  turnPage(0);

  // ── 表示の大きさ ──
  // 中のページは、実物の画面と同じ大きさ（横置き 1131×800、縦置き 800×1131）で作り、欄に収まるように縮める。
  // だから文字と区画の釣り合いは、実物と同じになる
  const fit = () => {
    const [w, h] = preview.classList.contains("portrait") ? [800, 1131] : [1131, 800];
    const scale = Math.min(preview.clientWidth / w, preview.clientHeight / h);
    frame.style.width = `${w}px`;
    frame.style.height = `${h}px`;
    frame.style.transform = `scale(${scale})`;
    frame.style.left = `${(preview.clientWidth - w * scale) / 2}px`;
    warn();
  };
  new ResizeObserver(fit).observe(preview);
  fit();

  // 紙の向きの切り替え
  const shapes = [...document.querySelectorAll<HTMLButtonElement>("[data-shape]")];
  for (const button of shapes) {
    button.addEventListener("click", () => {
      preview.classList.toggle("portrait", button.dataset.shape === "portrait");
      for (const b of shapes) b.setAttribute("aria-pressed", String(b === button));
      fit();
    });
  }

  // ── ショートカット ──
  // 書く欄の中でも効くように、エディタより先に受け取る。
  //   Ctrl+↓ / Ctrl+↑   次のページ / 前のページ
  //   Ctrl+.            横置きと縦置きを切り替える
  addEventListener(
    "keydown",
    (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
      if (step) turnPage(step);
      else if (event.code === "Period") {
        shapes.find((button) => button.getAttribute("aria-pressed") === "false")?.click();
      } else return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );
}
