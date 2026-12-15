// 試し書きのページ（playground）の、原稿を書く欄。開発中だけ使う。
// Argentum の playground（https://github.com/Project-Starlivia/argentum の playground/）を手本にしている。
//   - 欄そのものは CodeMirror
//   - 色は Argentum の tree-sitter 文法（argentum/ に置いた wasm と highlights.scm）を、ページの中で動かして付ける
//   - ag として読めないところには、その場に印を付ける

import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { indentService, indentUnit } from "@codemirror/language";
import { type Diagnostic as Mark, setDiagnostics } from "@codemirror/lint";
import { EditorState, type Extension, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightWhitespace,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import type { AgDiagnostic, AgPosition } from "@starlivia/argentum";
import { Language, Parser, Query } from "web-tree-sitter";
import runtimeUrl from "web-tree-sitter/web-tree-sitter.wasm?url";
import highlights from "./argentum/highlights.scm?raw";
import grammarUrl from "./argentum/tree-sitter-argentum.wasm?url";

// ── 色 ────────────────────────────────────────────────────────
// 文法の問い合わせ（highlights.scm）が付けた名前を、そのままクラスにする。
// string.special なら ts-string ts-string-special

const setColours = StateEffect.define<DecorationSet>();

const colours = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setColours)) return effect.value;
    }
    // 読み直すまでは、文字と一緒に動かしておく
    return value.map(transaction.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

const classes = (capture: string) =>
  capture
    .split(".")
    .map((_, i, parts) => `ts-${parts.slice(0, i + 1).join("-")}`)
    .join(" ");

/** 文法を読み込み、欄に色を付ける。文法が読めなければ、色のないまま使える */
async function startColours(
  view: EditorView,
  onReady: (colour: (view: EditorView) => void) => void,
) {
  await Parser.init({ locateFile: () => runtimeUrl });
  const language = await Language.load(grammarUrl);
  const parser = new Parser();
  parser.setLanguage(language);
  const query = new Query(language, highlights);
  const colour = (view: EditorView) => {
    // 毎回、全部を読み直す。ここで書く原稿は小さい
    const tree = parser.parse(view.state.doc.toString());
    if (!tree) return;
    // 同じ場所に2つ名前が付いたら、問い合わせの後ろのほうを使う
    const byPlace = new Map<string, { from: number; to: number; name: string }>();
    for (const { name, node } of query.captures(tree.rootNode)) {
      if (node.endIndex > node.startIndex) {
        byPlace.set(`${node.startIndex}:${node.endIndex}`, {
          from: node.startIndex,
          to: node.endIndex,
          name,
        });
      }
    }
    tree.delete();
    const set = Decoration.set(
      [...byPlace.values()].map(({ from, to, name }) =>
        Decoration.mark({ class: classes(name) }).range(from, to),
      ),
      true,
    );
    view.dispatch({ effects: setColours.of(set) });
  };
  onReady(colour);
  colour(view);
}

// ── 字下げ ────────────────────────────────────────────────────
// 字下げはスペース2つ。改行したら、前の行と同じ深さから始める。
// 前の行が「- 」で始まるなら、そのあとの名前に揃える。
// 前の行が「名前:」か、複数行の始まり（: "）なら、さらに1つ深くする。
// 深さは桁で数え、タブは2桁（Argentum の読み方と同じ）

const indent = indentService.of((context, pos) => {
  const before = context.lineAt(pos, -1).text;
  const lead = /^[ \t]*/.exec(before)?.[0] ?? "";
  const rest = before.slice(lead.length);
  const column = [...lead].reduce((n, c) => (c === "\t" ? n - (n % 2) + 2 : n + 1), 0);
  const opens = /:\s*"?\s*$/.test(rest) && !rest.startsWith("#");
  return column + (rest.startsWith("- ") ? 2 : 0) + (opens ? context.unit : 0);
});

// ── 見た目 ────────────────────────────────────────────────────
// 色は足さず、文字の色の濃淡だけで分ける。明るい画面でも暗い画面でも同じ決まりで済む

const tone = (percent: number) => `color-mix(in srgb, currentColor ${percent}%, transparent)`;

const theme = EditorView.theme({
  "&": { height: "100%", color: "inherit", backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: 'ui-monospace, "Cascadia Mono", Consolas, monospace',
    fontSize: "0.875rem",
    lineHeight: "1.41421356",
  },
  ".cm-content": { padding: "1rem 0", caretColor: "currentColor" },
  ".cm-line": { padding: "0 1rem 0 0.707rem" },
  ".cm-gutters": {
    color: tone(40),
    backgroundColor: "transparent",
    border: "none",
    borderRight: `1px solid ${tone(20)}`,
  },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 0.5rem 0 0.707rem", minWidth: "1.414rem" },
  ".cm-activeLine": { backgroundColor: tone(5) },
  ".cm-activeLineGutter": { color: "inherit", backgroundColor: "transparent" },
  ".cm-cursor": { borderLeftColor: "currentColor" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground":
    {
      backgroundColor: tone(18),
    },
  // タブ1つごとに、薄い縦線を引く。字下げの深さが見える
  ".cm-highlightTab": {
    backgroundImage: `linear-gradient(to right, ${tone(18)} 1px, transparent 1px)`,
    backgroundSize: "auto",
    backgroundPosition: "left",
  },
  ".cm-highlightSpace": { backgroundImage: "none" },
  ".ts-comment": { color: tone(45) },
  ".ts-property": { fontWeight: "700" },
  ".ts-punctuation": { color: tone(45) },
  ".ts-string-special": { color: tone(60) },
  ".ts-number, .ts-constant": { fontStyle: "italic" },
  ".cm-lintRange-error": {
    backgroundImage: "none",
    textDecoration: "underline wavy #c00",
    textUnderlineOffset: "0.25em",
  },
  ".cm-tooltip": {
    color: "CanvasText",
    backgroundColor: "Canvas",
    border: "1px solid currentColor",
    borderRadius: "0",
    fontSize: "0.707rem",
  },
});

// ── 欄 ────────────────────────────────────────────────────────

export function createEditor(
  parent: HTMLElement,
  source: string,
  /** 原稿が変わったとき。composing は、日本語の変換の途中かどうか */
  onChange: (source: string, composing: boolean) => void,
) {
  let colour: ((view: EditorView) => void) | null = null;
  let changed = false;
  const settle = (view: EditorView) => {
    if (!changed || view.composing) return;
    changed = false;
    colour?.(view);
    onChange(view.state.doc.toString(), false);
  };
  const extensions: Extension[] = [
    lineNumbers(),
    highlightActiveLine(),
    highlightActiveLineGutter(),
    history(),
    drawSelection(),
    // 長い行は折り返す。タブには印を付ける（見た目は下の theme）
    EditorView.lineWrapping,
    highlightWhitespace(),
    // 字下げはスペース2つ。タブは2桁に見せる
    EditorState.tabSize.of(2),
    indentUnit.of("  "),
    indent,
    keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
    colours,
    theme,
    EditorView.domEventHandlers({
      compositionend: (_, view) => void setTimeout(() => settle(view), 100),
    }),
    EditorView.contentAttributes.of({ "aria-label": "ページの原稿（ag）", spellcheck: "false" }),
    // 日本語の変換中は、色付けをしない。変換中の文字のまわりを描き直すと、入力が引っかかる。
    // 変換が終わったところで、まとめて行う。変わったことだけは、変換の途中でも知らせる
    EditorView.updateListener.of((update) => {
      if (update.docChanged) changed = true;
      if (update.docChanged && update.view.composing) onChange(update.state.doc.toString(), true);
      settle(update.view);
    }),
  ];
  const view = new EditorView({ parent, doc: source, extensions });
  startColours(view, (ready) => {
    colour = ready;
  }).catch((error) => console.error(error));

  /** 誤りの位置が、原稿の何文字目か */
  const offset = (position: AgPosition) => {
    const doc = view.state.doc;
    const line = doc.line(Math.min(position.line, doc.lines));
    // 先頭の U+FEFF は、桁に数えられていない
    const bom = position.line === 1 && line.text.startsWith("﻿") ? 1 : 0;
    return Math.min(line.from + position.column - 1 + bom, line.to);
  };

  return {
    /** 今の原稿 */
    get: () => view.state.doc.toString(),
    /** 原稿を入れ替える。違うところだけを書き換えるので、カーソルと「元に戻す」は残る */
    set(text: string) {
      const old = view.state.doc.toString();
      let from = 0;
      while (from < old.length && from < text.length && old[from] === text[from]) from++;
      let cut = 0;
      while (
        cut < old.length - from &&
        cut < text.length - from &&
        old[old.length - 1 - cut] === text[text.length - 1 - cut]
      ) {
        cut++;
      }
      view.dispatch({
        changes: { from, to: old.length - cut, insert: text.slice(from, text.length - cut) },
      });
    },
    /** 誤りの場所に印を付ける。null なら印を消す */
    mark(error: AgDiagnostic | null) {
      const marks: Mark[] = [];
      if (error) {
        const from = offset(error.span.start);
        marks.push({
          from,
          to: Math.max(offset(error.span.end), from),
          severity: "error",
          source: error.code,
          message: error.help ? `${error.message}\nhelp: ${error.help}` : error.message,
        });
      }
      view.dispatch(setDiagnostics(view.state, marks));
    },
    /** 誤りの場所へ、カーソルを動かす */
    reveal(error: AgDiagnostic) {
      view.dispatch({ selection: { anchor: offset(error.span.start) }, scrollIntoView: true });
      view.focus();
    },
  };
}
