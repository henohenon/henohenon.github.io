// 原稿に書いた画像の場所を、実際に配信される URL に直す。
// ページ（[slug].astro）と、試し書きの表示（playground-integration.ts）の両方が使う

import type { ImageMetadata } from "astro";

// src/content/pages/ に置いた画像
const images = import.meta.glob<{ default: ImageMetadata }>(
  "../content/pages/**/*.{png,jpg,jpeg,webp,avif,gif,svg}",
  { eager: true },
);

export const imageUrl = (path: string): string => {
  // 公開フォルダからの絶対パスは、そのまま使う
  if (!path.startsWith("./")) return path;
  // 見つからない画像は、書かれたままにする（表示は欠ける）
  return images[`../content/pages/${path.slice(2)}`]?.default.src ?? path;
};
