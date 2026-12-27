import assert from "node:assert/strict";
import { unzlibSync } from "fflate";

const decode = bytes => new TextDecoder("latin1").decode(bytes);

// Inspect the pages and streams written by the pinned Skia PDF backend.
export function readPDF(bytes) {
  const raw = decode(bytes);
  assert.match(raw, /^%PDF-\d\.\d/);
  const [, startXref] = raw.match(/startxref\s+(\d+)\s+%%EOF\s*$/) ?? [];
  assert.equal(raw.slice(Number(startXref), Number(startXref) + 4), "xref");
  const records = [...raw.matchAll(/^(\d+) 0 obj\r?\n([\s\S]*?)\r?\nendobj$/gm)];
  const objects = new Map(records.map(([, number, body]) => [number, body]));
  const root = objects.get(raw.slice(Number(startXref)).match(/\/Root\s+(\d+) 0 R/)?.[1]);
  assert.match(root, /\/Type\s*\/Catalog\b/);
  const tree = objects.get(root.match(/\/Pages\s+(\d+) 0 R/)?.[1]);
  assert.match(tree, /\/Type\s*\/Pages\b/);
  const kids = [...(tree.match(/\/Kids\s*\[([^\]]*)\]/)?.[1] ?? "").matchAll(/(\d+) 0 R/g)];
  assert.equal(kids.length, Number(tree.match(/\/Count\s+(\d+)/)?.[1]));
  assert(kids.length > 0, "PDF must contain a page");
  const streams = new Map();
  for (const record of records) {
    const [entry, id, body] = record;
    const marker = body.match(/\bstream\r?\n/);
    if (!marker) continue;
    const info = body.slice(0, marker.index);
    const length = Number(info.match(/\/Length\s+(\d+)\b/)?.[1]);
    const start = record.index + entry.indexOf("\n") + 1 + marker.index + marker[0].length;
    assert(Number.isInteger(length) && /^(?:\r?\n)?endstream/.test(raw.slice(start + length)), "invalid PDF stream length");
    const data = bytes.subarray(start, start + length);
    if (!info.includes("/Filter")) streams.set(id, decode(data));
    else if (info.includes("/FlateDecode")) streams.set(id, decode(unzlibSync(data)));
  }
  return {
    pages: kids.map(([, id]) => {
      const page = objects.get(id);
      assert.match(page, /\/Type\s*\/Page\b/);
      const box = page.match(/\/MediaBox\s*\[([^\]]+)\]/)?.[1].trim().split(/\s+/).map(Number);
      assert(box?.length === 4 && box.every(Number.isFinite), "PDF page must have a MediaBox");
      const content = streams.get(page.match(/\/Contents\s+(\d+) 0 R/)?.[1]);
      assert(content?.trim(), "PDF page must have a decoded content stream");
      return { box, content };
    }),
    objects: [...objects.values()].join("\n"),
    streams: [...streams.values()].join("\n"),
  };
}
