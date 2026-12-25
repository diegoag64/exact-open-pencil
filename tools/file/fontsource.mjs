// A stand-in for Fontsource with two families, for Core's reference picture
// and for the browser. It reads the pinned font fixtures from `folder`.
import { readFile } from "node:fs/promises";

// Fontsource splits a Chinese font into many files. Here each has one character.
export const split = Array.from("世中你好文日本界繁語體");
const basic = { "roboto-mono": "Roboto Mono", "noto-sans-sc": "Noto Sans SC" };

const code = character => "U+" + character.codePointAt(0).toString(16).toUpperCase();

export async function fontsource(url, folder, fallback = false) {
  const ids = fallback ? { ...basic, "noto-naskh-arabic": "Noto Naskh Arabic",
    "noto-sans-tc": "Noto Sans TC", "noto-sans-jp": "Noto Sans JP", "noto-sans-kr": "Noto Sans KR" } : basic;
  const subsets = { "roboto-mono": "latin", "noto-naskh-arabic": "arabic", "noto-sans-sc": "chinese-simplified",
    "noto-sans-tc": "chinese-traditional", "noto-sans-jp": "japanese", "noto-sans-kr": "korean" };
  const listing = id => ({ id, family: ids[id], subsets: [subsets[id]], weights: [400],
    styles: ["normal"], defSubset: "latin", variable: true, category: "sans-serif", type: "google" });
  const { hostname, pathname } = new URL(url);
  if (hostname === "cdn.jsdelivr.net") {
    const file = pathname.includes("/noto-naskh-arabic:") ? "NotoNaskhArabic-Regular.ttf" :
      pathname.includes("/roboto-mono:") ? "RobotoMono-Latin-wght.woff2" : "NotoSansCJK-Test.otf";
    return { type: "font/woff2", body: await readFile(folder + "/" + file) };
  }
  const [, , kind, id] = pathname.split("/");
  const unicodeRange = id === "noto-sans-sc" ? Object.fromEntries(split.map((character, i) => ["[" + i + "]", code(character)])) :
    { [subsets[id]]: { latin: "U+0-FF", arabic: "U+0600-06FF", japanese: "U+3040-30FF", korean: "U+AC00-D7AF",
      "chinese-traditional": "U+4E00-9FFF" }[subsets[id]] };
  const answer = kind === "variable" ? { axes: { wght: { min: "100", max: "700", default: "400", step: "1" } } } :
    !id ? Object.keys(ids).map(listing) : { ...listing(id), variants: {}, unicodeRange };
  return id && !ids[id] ? null : { type: "application/json", body: Buffer.from(JSON.stringify(answer)) };
}
