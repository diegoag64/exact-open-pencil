import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderJSX } from "@open-pencil/core/design-jsx";
import { SceneGraph } from "@open-pencil/scene-graph";
import { easingPreset } from "@open-pencil/scene-graph/variables";
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import { compile } from "tailwindcss";
import { exportJSX, projectExportSettings } from "../../engine/export.mjs";

const paint = (r, g, b) => ({ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true });

async function renderTailwind(code, { names, text, textRoot, motionName, visualOut }) {
  const { outputFiles: [script] } = await build({
    bundle: true, write: false, jsx: "automatic",
    stdin: {
      loader: "jsx", resolveDir: process.cwd(),
      contents: `import { createRoot } from "react-dom/client";
        createRoot(document.querySelector("main")).render(<>\n${code}\n</>);`,
    },
  });
  const stylesheet = fileURLToPath(import.meta.resolve("tailwindcss/index.css"));
  const utilities = await compile(await readFile(stylesheet, "utf8"), {
    base: dirname(stylesheet),
    async loadStylesheet(id, base) {
      const path = resolve(base, id);
      return { path, base: dirname(path), content: await readFile(path, "utf8") };
    },
  });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 688, height: 188 }, deviceScaleFactor: 2 });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.context().route("**/*", route => route.abort());
    await page.setContent(`<!doctype html><html lang="en"><style>
      body { margin: 0; background: #e2e8f0; }
      main { display: flex; gap: 16px; padding: 16px; }
      main * { animation-play-state: paused !important; }
    </style><main></main></html>`);
    await page.addScriptTag({ content: script.text });
    await page.waitForSelector("main > [data-name]");
    const roots = page.locator("main > [data-name]");
    assert.deepEqual(await roots.evaluateAll(nodes => nodes.map(node => node.dataset.name)), names,
      "rendered Tailwind JSX must preserve every selected root in selection order");
    if (names.includes(textRoot))
      assert.equal(await roots.nth(names.indexOf(textRoot)).locator("p").nth(1).textContent(), text);
    assert.equal(await page.locator("main [onerror], main script").count(), 0);
    assert.deepEqual(errors, []);
    const classes = await page.locator("main [class]").evaluateAll(nodes => nodes.flatMap(node => [...node.classList]));
    await page.addStyleTag({ content: utilities.build(classes) });
    assert.equal(await roots.first().evaluate(node => node.getBoundingClientRect().width), 320);
    const moving = page.locator("main [data-name]");
    const animation = await moving.evaluateAll((nodes, name) => {
      const item = nodes.find(node => node.dataset.name === name);
      return getComputedStyle(item).animationName;
    }, motionName);
    assert.notEqual(animation, "none", "compiled Tailwind CSS must activate the emitted animation");
    assert.match(await page.locator("main > style").textContent(), new RegExp(`@keyframes ${animation}\\b`));
    if (visualOut) {
      await page.screenshot({ path: visualOut });
      console.log("PASS captured the rendered Tailwind JSX artifact in headless Chromium");
    }
  } finally {
    await browser.close();
  }
}

export async function verifyJSX(io, { negativeControl, visualOut, covered }) {
  const graph = new SceneGraph();
  const [first] = graph.getPages();
  graph.updateNode(first.id, { name: "Code proof" });
  const second = graph.createNode("CANVAS", graph.rootId, { name: "Other page" });
  const text = '<script> & {value} "quotes" onerror';
  const literalName = 'Literal <script> " onerror="{value}"';
  const card = graph.createNode("FRAME", first.id, {
    name: literalName, width: 320, height: 144, cornerRadius: 12, fills: [paint(1, 1, 1)],
  });
  const makeText = (parent, text, x, y, fontSize) => graph.createNode("TEXT", parent.id, {
    text, x, y, width: 280, height: 26, fontSize, fontFamily: "Inter", fills: [paint(0.1, 0.16, 0.26)],
  });
  makeText(card, "Literal design text", 20, 28, 20);
  makeText(card, text, 20, 69, 14);
  const motion = graph.createNode("FRAME", first.id, {
    name: "Motion card", width: 320, height: 144, cornerRadius: 12, fills: [paint(0.75, 0.89, 0.99)],
    timeline: { duration: 1, autoplay: true, loop: false, muted: false },
  });
  makeText(motion, "Tailwind motion", 20, 24, 20);
  const mover = graph.createNode("RECTANGLE", motion.id, {
    name: "Moving square", x: 20, y: 68, width: 42, height: 42, cornerRadius: 8, fills: [paint(0.12, 0.37, 0.75)],
    keyframeTracks: { "motion/translationX": { operation: "SET", keyframes: [0, 190].map((value, time) =>
      ({ time, value: { type: "FLOAT", value }, easing: easingPreset("LINEAR") })) } },
  });
  const other = graph.createNode("RECTANGLE", second.id, { name: "Second page layer", width: 40, height: 40 });
  const node = { scope: "node", nodeId: motion.id };
  const select = (...nodeIds) => ({ scope: "selection", nodeIds });
  const selection = select(motion.id, card.id);
  const page = { scope: "page", pageId: first.id };
  const document = { scope: "document" };
  const graphState = () => ({
    nodes: [...graph.getAllNodes()], images: [...graph.images], variables: [...graph.variables],
    variableCollections: [...graph.variableCollections],
  });
  const saved = structuredClone(graphState());
  const artifacts = new Map();
  for (const [format, targets] of [
    ["jsx", [[node, "Motion card"], [select(motion.id), "Motion card"], [selection, "Export"]]],
    ["tailwind-jsx", [[node, "Motion card"], [selection, "Export"], [page, "Code proof"], [document, "Export"]]],
  ]) {
    const files = new Map();
    for (const [target, name] of targets) {
      const file = await exportJSX(graph, target, { format });
      assert.deepEqual(graphState(), saved, "JSX export must not change the open document");
      const core = await io.exportContent(format, { graph, target });
      assert.deepEqual(Buffer.from(file.data), Buffer.from(core.data), `${format} bytes for ${target.scope}`);
      assert.deepEqual(
        [file.fileName, file.format, file.extension, file.mimeType, file.encoding, file.warnings, file.warningSummary],
        [`${name}.jsx`, format, "jsx", "text/plain", "utf8", [], []],
      );
      files.set(target, file.data);
    }
    artifacts.set(format, files);
    for (const [target, message] of [
      [select(), /Nothing to export/],
      [select(motion.id, other.id), /single page/],
      [{ scope: "node", nodeId: "missing" }, /Nothing to export/],
      [select("missing"), /Nothing to export/],
    ]) await assert.rejects(exportJSX(graph, target, { format }), message);
    for (const ids of [[], [motion.id], [motion.id, card.id]]) {
      assert(!projectExportSettings(graph, first.id, ids).formats.includes(format));
    }
  }
  for (const target of [page, document]) await assert.rejects(exportJSX(graph, target), /jsx.*does not support/i);
  await assert.rejects(exportJSX(graph, node, { format: "svg" }), /Unknown JSX export format/);
  await assert.rejects(exportJSX(graph, { scope: "page", pageId: "missing" }, { format: "tailwind-jsx" }),
    /Nothing to export/);
  await assert.rejects(exportJSX(new SceneGraph(), document, { format: "tailwind-jsx" }), /Nothing to export/);

  const design = artifacts.get("jsx");
  assert.equal((await exportJSX(graph, node)).data, design.get(node));
  assert.match(design.get(selection), /timeline=\{/);
  assert.match(design.get(selection), /keyframes=\{/);
  for (const [target, code] of design) {
    const roundTrip = new SceneGraph();
    const restored = await renderJSX(roundTrip, code);
    const multi = target === selection;
    assert.deepEqual(restored.map(root => root.name), multi ? [motion.name, card.name] : [motion.name]);
    if (multi) assert.equal(roundTrip.getChildren(restored[1].id)[1].text, text);
    assert.deepEqual(roundTrip.getNode(restored[0].id).timeline, motion.timeline);
    assert.deepEqual(roundTrip.getChildren(restored[0].id)[1].keyframeTracks, mover.keyframeTracks);
    covered("jsx", target);
  }

  const tailwind = artifacts.get("tailwind-jsx");
  assert.equal(tailwind.get(document), tailwind.get(page));
  assert(!tailwind.get(document).includes(other.name));
  assert.match(tailwind.get(selection), /animate-\[/);
  for (const [target, names] of [
    [selection, [motion.name, card.name]],
    [node, [motion.name]],
    [page, [card.name, motion.name]],
    [document, [card.name, motion.name]],
  ]) {
    await renderTailwind(tailwind.get(negativeControl && target === selection ? node : target), {
      names, text, textRoot: card.name, motionName: mover.name, visualOut: target === selection ? visualOut : null,
    });
    covered("tailwind-jsx", target);
  }
  console.log("PASS JSX and Tailwind JSX match Core; ordered roots, inert strings, motion and target refusals");
}
