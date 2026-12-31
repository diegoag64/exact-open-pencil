import assert from "node:assert/strict";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { parseMarkdown } from "comark";
import { readSpecBundle, specBundle } from "./packages/comark/dist/index.js";

const markdown = '# Add item\n\n::instance{component="Badge" name="Add"}\n::\n\n::instance{component="Missing"}\n::\n';
const key = '[["component","Badge"],["name","Add"]]';
const { traces, control } = await Bun.stdin.json();
const ck = await getCanvasKit();

function checkBadge(src, corruptPixel) {
  assert.match(src, /^data:image\/png;base64,/);
  const image = ck.MakeImageFromEncoded(Buffer.from(src.split(",")[1], "base64"));
  assert(image, "Expected a decodable Badge image");
  try {
    const width = image.width(), height = image.height();
    assert.deepEqual([width, height], [192, 128]);
    const rgba = image.readPixels(0, 0, { width, height, colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB });
    if (corruptPixel) rgba[0] = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const horizontal = x >= 56 && x < 136 && y >= 52 && y < 76;
        const vertical = x >= 84 && x < 108 && y >= 24 && y < 104;
        const offset = 4 * (y * width + x);
        assert.deepEqual([...rgba.subarray(offset, offset + 4)],
          horizontal || vertical ? [255, 204, 51, 255] : [51, 51, 204, 255], `Badge pixel ${x},${y}`);
      }
    }
  } finally {
    image.delete();
  }
}

for (const [host, { phases, files }] of Object.entries(traces)) {
  const mutation = host === "AppKit" ? control : null;
  assert.deepEqual(phases.map(entry => entry.phase), ["placed", "reopen"], host);
  const [placed, reopened] = phases;
  if (mutation === "instance-binding") reopened.data.component[0] = "wrong";
  assert.equal(placed.markdown, markdown);
  assert.equal(reopened.markdown, markdown);
  assert.deepEqual(reopened.data, placed.data, host + " FIG reopen");
  const { id, blockIds, component, types, name, box, children, fallback } = reopened.data;
  assert.ok(id && component[0] && blockIds.length === 3 && blockIds.every(Boolean));
  assert.equal(new Set([id, component[0], ...blockIds]).size, 5);
  assert.deepEqual(component.slice(1), ["COMPONENT", "Badge"]);
  assert.deepEqual(types, ["TEXT", "INSTANCE", "TEXT"]);
  assert.equal(name, "Add");
  assert.deepEqual(box, [56, 106, 96, 64]);
  assert.deepEqual(children, [[28, 26, 40, 12], [42, 12, 12, 40]]);
  assert.equal(fallback, '::instance{component="Missing"}\n::');

  assert.equal(files.length, 1, host);
  assert.match(files[0].fileName, /\.spec\.json$/);
  const read = readSpecBundle(files[0].data);
  assert.ok(read.ok, read.error);
  const { bundle } = read;
  if (mutation === "instance-key") bundle.instances = { Badge: bundle.instances[key] };
  if (mutation === "instance-missing") bundle.instances['[["component","Missing"]]'] = bundle.instances[key];
  assert.equal(bundle.markdown, markdown);
  assert.deepEqual(bundle.tokens, {});
  assert.deepEqual(bundle.tables, {});
  const { nodes } = await parseMarkdown(bundle.markdown, { plugins: specBundle(bundle) });
  const src = bundle.instances[key];
  assert.deepEqual(nodes, [
    ["h1", { id: "add-item" }, "Add item"],
    ["img", { class: "op-spec-instance", src, width: 96, height: 64, alt: "Badge" }],
    ["code", { class: "op-spec-missing" }, "Missing"],
  ]);
  assert.deepEqual(Object.keys(bundle.instances), [key]);
  checkBadge(src, mutation === "instance-pixel");
  console.log(host + " Comark: Badge at 96×64, 24,576 matching PNG pixels, Missing as code");
}
