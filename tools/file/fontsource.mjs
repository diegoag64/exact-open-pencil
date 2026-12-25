// A stand-in for Fontsource with two families, for Core's reference picture
// and for the browser. It reads the pinned font fixtures from `folder`.
import { readFile } from "node:fs/promises";

// Fontsource splits a Chinese font into many files. Here each has one character.
export const split = Array.from("世中你好文日本界繁語體");
const basic = { "roboto-mono": "Roboto Mono", "noto-sans-sc": "Noto Sans SC" };

const code = character => "U+" + character.codePointAt(0).toString(16).toUpperCase();

export async function fontsource(url, folder, fallback = false) {
  const ids = fallback ? { ...basic, "noto-naskh-arabic": "Noto Naskh Arabic" } : basic;
  const listing = id => ({ id, family: ids[id], subsets: [id === "roboto-mono" ? "latin" :
    id === "noto-naskh-arabic" ? "arabic" : "chinese-simplified"], weights: [400],
    styles: ["normal"], defSubset: "latin", variable: true, category: "sans-serif", type: "google" });
  const { hostname, pathname } = new URL(url);
  if (hostname === "cdn.jsdelivr.net") return { type: "font/woff2", body: await readFile(folder + "/" +
    (pathname.includes("/noto-naskh-arabic:") ? "NotoNaskhArabic-Regular.ttf" : pathname.includes("/roboto-mono:") ? "RobotoMono-Latin-wght.woff2" : "NotoSansCJK-Test.otf")) };
  const [, , kind, id] = pathname.split("/");
  const answer = kind === "variable" ? { axes: { wght: { min: "100", max: "700", default: "400", step: "1" } } } :
    !id ? Object.keys(ids).map(listing) : { ...listing(id), variants: {}, unicodeRange: id === "noto-naskh-arabic" ? { arabic: "U+0600-06FF" } : id === "roboto-mono" ? { latin: "U+0-FF" } :
      Object.fromEntries(split.map((character, i) => ["[" + i + "]", code(character)])) };
  return id && !ids[id] ? null : { type: "application/json", body: Buffer.from(JSON.stringify(answer)) };
}
