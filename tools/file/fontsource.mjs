// A stand-in for Fontsource with two families, for Core's reference picture
// and for the browser. It reads the pinned font fixtures from `folder`.
import { readFile } from "node:fs/promises";

const families = {
  "roboto-mono": ["Roboto Mono", "latin", "RobotoMono-Latin-wght.woff2", "woff2"],
  "noto-sans-sc": ["Noto Sans SC", "chinese-simplified", "NotoSansCJK-Test.otf", "otf"],
};
const listing = id => ({ id, family: families[id][0], subsets: [families[id][1]], weights: [400], styles: ["normal"],
  defSubset: families[id][1], variable: false, category: "sans-serif", type: "google" });

export async function fontsource(url, folder) {
  const { hostname, pathname } = new URL(url), name = pathname.split("/").pop();
  if (hostname === "api.fontsource.org" && pathname === "/v1/fonts")
    return { type: "application/json", body: Buffer.from(JSON.stringify(Object.keys(families).map(listing))) };
  const id = hostname === "api.fontsource.org" ? name : Object.keys(families).find(id => families[id][2] === name);
  if (!families[id]) return null;
  const [, subset, file, format] = families[id];
  if (hostname === "cdn.jsdelivr.net") return { type: "font/" + format, body: await readFile(folder + "/" + file) };
  return { type: "application/json", body: Buffer.from(JSON.stringify({ ...listing(id), unicodeRange: {},
    variants: { 400: { normal: { [subset]: { url: { [format]: "https://cdn.jsdelivr.net/fontsource/fonts/" + id + "/" + file } } } } } })) };
}
