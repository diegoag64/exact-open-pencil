import assert from "node:assert/strict";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { parseMarkdown } from "comark";
import { readSpecBundle, specBundle } from "./packages/comark/dist/index.js";

const card = '::instance{component="Card"}\n::';
const swappedCard = '::instance\n```yaml [props]\ncomponent: Card\noverrides:\n  Icon:component: Minus\n```\n::';
const markdown = '# Add item\n\n::instance{component="Badge" name="Add"}\n::\n\n' + card + '\n\n::instance{component="Missing"}\n::\n';
const key = '[["component","Badge"],["name","Add"]]';
const cardKey = '[["component","Card"]]';
const swappedKey = '[["component","Card"],["overrides",{"Icon:component":"Minus"}]]';
const { traces, control } = await Bun.stdin.json();
const ck = await getCanvasKit();

function expectedPixel(x, y, inset, swapped) {
  x -= inset;
  y -= inset;
  if (x < 0 || y < 0 || x >= 192 || y >= 128) return [204, 204, 255, 255];
  const horizontal = x >= 56 && x < 136 && y >= 52 && y < 76;
  const vertical = x >= 84 && x < 108 && y >= 24 && y < 104;
  if (horizontal || (!swapped && vertical)) return [255, 204, 51, 255];
  return swapped ? [204, 51, 51, 255] : [51, 51, 204, 255];
}

function checkImage(src, inset, swapped, corruptPixel) {
  assert.match(src, /^data:image\/png;base64,/);
  const image = ck.MakeImageFromEncoded(Buffer.from(src.split(",")[1], "base64"));
  assert(image, "Expected a decodable instance image");
  try {
    const width = image.width(), height = image.height();
    assert.deepEqual([width, height], [192 + 2 * inset, 128 + 2 * inset]);
    const rgba = image.readPixels(0, 0, { width, height, colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB });
    if (corruptPixel) rgba[0] = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const offset = 4 * (y * width + x);
        assert.deepEqual([...rgba.subarray(offset, offset + 4)],
          expectedPixel(x, y, inset, swapped), `Instance pixel ${x},${y}`);
      }
    }
  } finally {
    image.delete();
  }
}

async function checkBundle(file, source, swapped, mutation, originalImage) {
  assert.match(file.fileName, /\.spec\.json$/);
  const read = readSpecBundle(file.data);
  assert.ok(read.ok, read.error);
  const { bundle } = read;
  const images = bundle.instances;
  const expectedKey = swapped ? swappedKey : cardKey;
  if (mutation === "instance-key") {
    images.Badge = images[key];
    delete images[key];
  }
  if (mutation === "instance-missing") images['[["component","Missing"]]'] = images[key];
  if (mutation === "swap-key") {
    images[cardKey] = images[swappedKey];
    delete images[swappedKey];
  }
  if (mutation === "swap-image") images[swappedKey] = originalImage;
  assert.equal(bundle.markdown, source);
  assert.deepEqual(bundle.tokens, {});
  assert.deepEqual(bundle.tables, {});
  assert.deepEqual(Object.keys(images).sort(), [key, expectedKey].sort());
  const { nodes } = await parseMarkdown(bundle.markdown, { plugins: specBundle(bundle) });
  assert.deepEqual(nodes, [
    ["h1", { id: "add-item" }, "Add item"],
    ["img", { class: "op-spec-instance", src: images[key], width: 96, height: 64, alt: "Badge" }],
    ["img", { class: "op-spec-instance", src: images[expectedKey], width: 128, height: 96, alt: "Card" }],
    ["code", { class: "op-spec-missing" }, "Missing"],
  ]);
  checkImage(images[key], 0, false, mutation === "instance-pixel");
  checkImage(images[expectedKey], 32, swapped);
  return images[expectedKey];
}

const steps = ["placed", "swapped", "undo", "redo", "reopen"];
for (const [host, { phases, files }] of Object.entries(traces)) {
  assert.deepEqual(phases.map(entry => entry.phase), steps, host);
  assert.deepEqual(files.map(file => file.phase), steps, host);
  const { id, blockIds, component, card: [cardId], template: [templateId], minusId, iconId } = phases[0].data;
  const ids = [id, component[0], cardId, templateId, minusId, iconId, ...blockIds];
  assert.ok(ids.every(Boolean) && blockIds.length === 4);
  assert.equal(new Set(ids).size, ids.length);
  const plus = [[28, 26, 40, 12], [42, 12, 12, 40]];
  const iconBox = [16, 16, 96, 64];
  let originalImage;
  for (const [index, { phase, data, markdown: observed }] of phases.entries()) {
    const swapped = phase !== "placed" && phase !== "undo";
    const source = swapped ? markdown.replace(card, swappedCard) : markdown;
    const mutation = host === "AppKit" && phase === "reopen" ? control : null;
    if (mutation === "instance-binding") data.component[0] = "wrong";
    if (mutation === "swap-binding") data.icon[1] = component[0];
    if (host === "AppKit" && phase === "undo" && control === "swap-undo") data.icon[1] = minusId;
    assert.equal(mutation === "swap-markdown" ? markdown : observed, source, host + " " + phase);
    assert.deepEqual(data, {
      id, blockIds, component: [component[0], "COMPONENT", "Badge"],
      types: ["TEXT", "INSTANCE", "INSTANCE", "TEXT"],
      name: "Add", box: [56, 106, 96, 64], children: plus,
      card: [cardId, "Card", [56, 186, 128, 96]],
      template: [templateId, "Icon", component[0], iconBox],
      minusId, iconId, icon: ["INSTANCE", swapped ? minusId : component[0], iconBox],
      artwork: swapped ? [plus[0]] : plus,
      fallback: '::instance{component="Missing"}\n::',
    }, host + " " + phase);
    const image = await checkBundle(files[index], source, swapped, mutation, originalImage);
    if (phase === "placed") originalImage = image;
  }
  console.log(host + " Comark: Badge, Card and Missing through swap, undo, redo and FIG reopen");
}
