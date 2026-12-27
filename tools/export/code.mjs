import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { figFormat, layerCode } from "@open-pencil/core/io";
import { importLottie } from "@open-pencil/core/io/formats/lottie";
import { SceneGraph } from "@open-pencil/scene-graph";
import { emptyBehaviour, withBehaviour } from "@open-pencil/scene-graph/behaviours";
import { computeImageHash } from "@open-pencil/scene-graph/images";
import { easingPreset } from "@open-pencil/scene-graph/variables";
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import { unzipSync } from "fflate";
import { compileScript, compileStyle, compileTemplate, parse, rewriteDefault } from "vue/compiler-sfc";
import { exportCode, exportHTML, projectExportSettings } from "../../engine/export.mjs";

const paint = (r, g, b) => ({ type: "SOLID", color: { r, g, b, a: 1 }, opacity: 1, visible: true });
const literal = '<script>alert(1)</script> {{ 7 * 6 }} {value} "quotes" & onerror';
const decode = data => typeof data === "string" ? data : new TextDecoder().decode(data);

function fixture(picture, { motion = true } = {}) {
  const graph = new SceneGraph();
  const [first] = graph.getPages();
  graph.updateNode(first.id, { name: "Code proof" });
  const second = graph.createNode("CANVAS", graph.rootId, { name: "Other page" });
  const library = graph.createNode("CANVAS", graph.rootId, { name: "Library" });
  const makeText = (parent, text, y, fontSize = 14) => graph.createNode("TEXT", parent.id, {
    name: "Label " + y, text, x: 20, y, width: 280, height: 26, fontSize, fontFamily: "Inter",
    fills: [paint(0.1, 0.16, 0.26)],
  });
  const badge = graph.createNode("COMPONENT", library.id, {
    name: "Badge", width: 120, height: 32, cornerRadius: 16, fills: [paint(0.12, 0.37, 0.75)],
  });
  const card = graph.createNode("FRAME", first.id, {
    name: 'Literal <script> " card', width: 320, height: 144, cornerRadius: 12, fills: [paint(1, 1, 1)],
  });
  makeText(card, literal, 20);
  graph.createInstance(badge.id, card.id, { x: 20, y: 64 });
  const imageHash = computeImageHash(picture);
  graph.images.set(imageHash, picture);
  graph.createNode("RECTANGLE", card.id, { name: "Picture", x: 200, y: 64, width: 32, height: 32,
    fills: [{ ...paint(1, 1, 1), type: "IMAGE", imageHash, imageScaleMode: "FILL" }] });
  const moving = graph.createNode("FRAME", first.id, {
    name: "Motion card", x: 340, width: 320, height: 144, cornerRadius: 12, fills: [paint(0.75, 0.89, 0.99)],
    timeline: { duration: 1, autoplay: true, loop: true, muted: false },
  });
  makeText(moving, "Layer motion", 20, 20);
  graph.createNode("RECTANGLE", moving.id, {
    name: "Moving square", x: 20, y: 68, width: 42, height: 42, cornerRadius: 8, fills: [paint(0.12, 0.37, 0.75)],
    keyframeTracks: motion ? { "motion/translationX": { operation: "SET", keyframes: [0, 190].map((value, time) =>
      ({ time, value: { type: "FLOAT", value }, easing: easingPreset("LINEAR") })) } } : {},
  });
  const other = graph.createNode("RECTANGLE", second.id, { name: "Second page layer", width: 40, height: 40 });
  return { graph, first, card, moving, other };
}

async function walk(directory, root = directory) {
  const files = {};
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) Object.assign(files, await walk(path, root));
    else files[relative(root, path)] = await readFile(path);
  }
  return files;
}

async function writeFiles(directory, files) {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(directory, path)), { recursive: true });
    await writeFile(join(directory, path), content);
  }
}

function artifactFiles(artifact) {
  if (artifact.mimeType === "application/zip") return unzipSync(artifact.data);
  return { [artifact.fileName]: Buffer.from(artifact.data) };
}

const buffers = files => Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b))
  .map(([path, content]) => [path, Buffer.from(content)]));

function vuePlugin(styles) {
  let components = 0;
  return { name: "vue", setup(bundler) {
    bundler.onLoad({ filter: /\.vue$/ }, async ({ path }) => {
      const id = `data-v-${++components}`;
      const { descriptor, errors } = parse(await readFile(path, "utf8"), { filename: path });
      assert.deepEqual(errors, []);
      const scoped = descriptor.styles.some(style => style.scoped);
      let script = "const __component = {};";
      let bindings;
      if (descriptor.script || descriptor.scriptSetup) {
        const compiled = compileScript(descriptor, { id });
        bindings = compiled.bindings;
        script = rewriteDefault(compiled.content, "__component", ["typescript"]);
      }
      const template = compileTemplate({ source: descriptor.template.content, filename: path, id, scoped,
        compilerOptions: { bindingMetadata: bindings, expressionPlugins: ["typescript"] } });
      assert.deepEqual(template.errors, []);
      for (const style of descriptor.styles) {
        const sheet = compileStyle({ source: style.content, filename: path, id, scoped: style.scoped });
        assert.deepEqual(sheet.errors, []);
        styles.push(sheet.code);
      }
      return { loader: "ts", resolveDir: dirname(path), contents: `${script}\n${template.code}
        __component.render = render;
        ${scoped ? `__component.__scopeId = ${JSON.stringify(id)};` : ""}
        export default __component;` };
    });
  } };
}

// Bundles the generated files as a project would, with the named components as its roots.
async function compileProject(framework, directory, roots) {
  const styles = [];
  const imports = roots.map((name, i) => framework === "vue"
    ? `import C${i} from "./${name}.vue";` : `import { ${name} as C${i} } from "./${name}";`).join("\n");
  const mount = framework === "vue"
    ? `import { createApp, h } from "vue";
       createApp({ render: () => [${roots.map((_, i) => `h(C${i})`)}] }).mount("main");`
    : `import { createRoot } from "react-dom/client";
       createRoot(document.querySelector("main")).render(<>${roots.map((_, i) => `<C${i} />`).join("")}</>);`;
  const { outputFiles } = await build({
    bundle: true, write: false, outdir: join(directory, "out"), jsx: "automatic", logLevel: "silent",
    plugins: [vuePlugin(styles)], nodePaths: [resolve("node_modules")],
    define: { "process.env.NODE_ENV": '"production"', __VUE_OPTIONS_API__: "true",
      __VUE_PROD_DEVTOOLS__: "false", __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false" },
    stdin: { loader: "tsx", resolveDir: directory, contents: `${imports}\n${mount}` },
  });
  for (const file of outputFiles) if (file.path.endsWith(".css")) styles.push(file.text);
  return { script: outputFiles.find(file => file.path.endsWith(".js")).text, css: styles.join("\n") };
}

async function withPage(run) {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 692, height: 176 }, deviceScaleFactor: 2 });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("dialog", dialog => { errors.push("dialog: " + dialog.message()); dialog.dismiss(); });
    await page.context().route(url => url.protocol !== "file:", route => route.abort());
    await run(page);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

async function assertRendered(page, label, { moves = true } = {}) {
  await page.getByText("Layer motion").waitFor();
  const body = await page.locator("body").innerText();
  assert(body.includes(literal), `${label}: design text stays literal`);
  assert(body.indexOf("Layer motion") < body.indexOf(literal), `${label}: selection order`);
  assert.equal(await page.locator("body [onerror], body p script").count(), 0);
  // The moving square is the only 42 px box.
  const square = () => page.evaluate(() => [...document.querySelectorAll("body *")]
    .find(node => node.offsetWidth === 42 && node.offsetHeight === 42)?.getBoundingClientRect().x);
  const start = await square();
  assert(start !== undefined, `${label}: the moving square is drawn`);
  if (!moves) {
    await page.waitForTimeout(400);
    assert.equal(await square(), start, `${label}: the source draws these layers without motion`);
    return;
  }
  await assert.doesNotReject(page.waitForFunction(start => [...document.querySelectorAll("body *")]
    .some(node => node.offsetWidth === 42 && Math.abs(node.getBoundingClientRect().x - start) > 30),
  start, { timeout: 3000 }), `${label}: the exported motion must move the square`);
}

// A marked animation plays its Lottie file in place of its layers.
async function assertAnimation() {
  const fixed = k => ({ a: 0, k });
  const transform = { a: fixed([0, 0]), p: fixed([0, 0]), s: fixed([100, 100]), r: fixed(0), o: fixed(100) };
  const animation = { v: "5.7.0", fr: 60, ip: 0, op: 60, w: 160, h: 120, assets: [], layers: [{
    ty: 4, ind: 1, ip: 0, op: 60, st: 0, nm: "Box", ks: { ...transform, p: fixed([80, 60]) },
    shapes: [{ ty: "gr", it: [{ ty: "rc", p: fixed([0, 0]), s: fixed([20, 14]), r: fixed(0) },
      { ty: "fl", c: fixed([0.2, 0.4, 0.9]), o: fixed(100), r: 1 }, { ty: "tr", ...transform }] }],
  }] };
  const graph = new SceneGraph();
  const { nodeId } = importLottie(graph, graph.getPages()[0].id, animation, { name: "Spinner", x: 0, y: 0 });
  const frame = graph.getNode(nodeId);
  const target = { scope: "node", nodeId: frame.id };
  // A child that laying its page out would move.
  const stack = graph.createNode("FRAME", graph.getPages()[0].id,
    { name: "Stack", x: 200, width: 100, height: 100, layoutMode: "VERTICAL", paddingTop: 10, paddingLeft: 10 });
  const child = graph.createNode("RECTANGLE", stack.id, { width: 20, height: 20 });
  for (const extension of ["json", "lottie"]) {
    if (extension === "lottie") graph.updateNode(graph.getChildren(frame.id)[0].id, { opacity: 0.5 });
    for (const framework of ["html", "vue", "react"]) {
      const files = artifactFiles(await exportCode(graph, target, { framework }));
      const { x, y } = graph.getNode(child.id);
      assert.deepEqual([x, y], [0, 0], `${framework} ${extension}: export must not lay out the open page`);
      const core = await layerCode(graph, [frame.id], { framework, styling: "css" });
      graph.updateNode(child.id, { x: 0, y: 0 });
      assert.deepEqual(Object.keys(files).sort(), core.map(file => file.path).sort());
      const text = Object.values(files).map(content => decode(content)).join("\n");
      assert.match(text, /dotlottie/i, `${framework}: the animation plays through a dotLottie player`);
      if (framework !== "html") continue;
      const asset = `assets/animations/animation-1.${extension}`;
      assert(files[asset]?.length, `${asset} ships beside the page`);
      if (extension === "json") assert.deepEqual(JSON.parse(decode(files[asset])), animation);
      else assert(unzipSync(files[asset])["manifest.json"]);
    }
  }
}

// A group's item component is named after the group, which a layer can be named after too.
async function assertFileCollision() {
  const graph = new SceneGraph();
  const [page] = graph.getPages();
  const radio = graph.createNode("COMPONENT_SET", page.id, { name: "Radio", componentPropertyDefinitions:
    [{ id: "checked", name: "Checked", type: "VARIANT", defaultValue: "Off", variantOptions: ["Off", "On"] }] });
  const [off] = ["Off", "On"].map(value => graph.createNode("COMPONENT", radio.id,
    { name: `Checked=${value}`, componentPropertyValues: { Checked: value }, width: 20, height: 20 }));
  graph.updateNode(radio.id, { pluginData: withBehaviour(radio,
    { ...emptyBehaviour("radio"), booleans: { value: { propertyId: "checked", on: "On", off: "Off" } } }) });
  const set = graph.createNode("COMPONENT", page.id, { name: "Plan", width: 100, height: 60 });
  const items = graph.createNode("FRAME", set.id, { name: "Items", width: 100, height: 60,
    componentPropertyReferences: [{ propertyId: "items-slot", field: "SLOT_CONTENT" }] });
  for (const y of [0, 30]) graph.createInstance(off.id, items.id, { name: "Item", y });
  graph.updateNode(set.id, { pluginData: withBehaviour(set,
    { ...emptyBehaviour("radioGroup"), parts: { items: "items-slot" } }) });
  const group = { scope: "node", nodeId: set.id };
  const layer = graph.createNode("RECTANGLE", page.id, { name: "Plan item", width: 40, height: 40 });
  for (const framework of ["vue", "react"]) {
    assert(artifactFiles(await exportCode(graph, group, { framework }))[`PlanItem.${framework === "vue" ? "vue" : "tsx"}`]);
    for (const nodeIds of [[set.id, layer.id], [layer.id, set.id]])
      await assert.rejects(exportCode(graph, { scope: "selection", nodeIds }, { framework }),
        /same file: PlanItem/, `${framework}: a generated file must not replace another`);
  }
}

export async function verifyCode(io, { picture, negativeControl, visualOut }) {
  const { graph, first, card, moving, other } = fixture(picture);
  const select = (...nodeIds) => ({ scope: "selection", nodeIds });
  const selection = select(moving.id, card.id);
  const page = { scope: "page", pageId: first.id };
  const documentTarget = { scope: "document" };
  const graphState = () => ({
    nodes: [...graph.getAllNodes()], images: [...graph.images], variables: [...graph.variables],
  });
  const saved = structuredClone(graphState());

  for (const framework of ["html", "vue", "react"]) {
    for (const styling of ["css", "tailwind", "tailwind-variants"]) {
      for (const [target, ids] of [
        [{ scope: "node", nodeId: moving.id }, [moving.id]],
        [selection, [moving.id, card.id]],
        [page, [card.id, moving.id]],
        [documentTarget, [card.id, moving.id]],
      ]) {
        const artifact = await exportCode(graph, target, { framework, styling });
        const core = await layerCode(graph, ids, { framework, styling });
        assert.deepEqual(buffers(artifactFiles(artifact)),
          buffers(Object.fromEntries(core.map(file => [file.path, file.content]))),
          `${framework} ${styling} ${target.scope} files match Core`);
        assert.deepEqual([artifact.warnings, artifact.warningSummary], [[], []]);
        if (core.length > 1) assert.equal(artifact.mimeType, "application/zip");
      }
    }
    for (const [target, message] of [
      [select(), /Nothing to export/],
      [select(moving.id, other.id), /single page/],
      [{ scope: "node", nodeId: "missing" }, /Nothing to export/],
      [{ scope: "page", pageId: "missing" }, /Nothing to export/],
    ]) await assert.rejects(exportCode(graph, target, { framework }), message);
    const empty = new SceneGraph();
    await assert.rejects(exportCode(empty, documentTarget, { framework }), /Nothing to export/);
    assert(!projectExportSettings(graph, first.id, [moving.id]).formats.includes(framework));
  }
  await assert.rejects(exportCode(graph, page, { framework: "svelte" }), /Unknown code framework/);
  await assert.rejects(exportCode(graph, page, { styling: "sass" }), /Unknown code styling/);
  const single = await exportCode(graph, { scope: "node", nodeId: moving.id }, { framework: "vue" });
  assert.deepEqual([single.fileName, single.mimeType], ["MotionCard.vue", "text/plain"]);

  const standalone = await exportHTML(graph, selection, { html: "standalone" });
  const external = await exportHTML(graph, selection, { html: "standalone", assets: "external" });
  assert.equal(external.mimeType, "application/zip");
  for (const [artifact, options] of [[standalone, { html: "standalone" }],
    [await exportHTML(graph, selection), {}]]) {
    const core = await io.exportContent("html", { graph, target: selection, fileName: artifact.fileName }, options);
    assert.equal(artifact.data, core.data);
    assert.match(artifact.data, /@keyframes/);
  }
  assert.deepEqual(graphState(), saved, "code export must not change the open document");
  await assertAnimation();
  await assertFileCollision();
  console.log("PASS refuses layer code whose generated files would replace one another");
  console.log("PASS marked Lottie layers export their player and animation file, original and rebuilt");
  console.log("PASS HTML, Vue and React layer code match Core in every styling and scope; HTML layers, refusals");

  // The pinned export command, on the same FIG, is the source's own output.
  const figPath = resolve("code.fig");
  await writeFile(figPath, (await figFormat.writeDocument(graph)).data);
  const opened = await figFormat.readDocument({ data: new Uint8Array(await readFile(figPath)), name: "code.fig" });
  const openedGraph = opened.graph ?? opened;
  const openedPage = openedGraph.getPages()[0];
  const cli = resolve("node_modules/@open-pencil/cli/src/index.ts");
  for (const framework of ["vue", "react"]) {
    for (const styling of ["css", "tailwind", "tailwind-variants"]) {
      const out = resolve(`cli-${framework}-${styling}`);
      execFileSync(process.execPath, [cli, "export", figPath, "-f", framework,
        "--css", styling === "css" ? "inline" : styling, "-o", out], { stdio: "pipe" });
      const artifact = await exportCode(openedGraph, { scope: "page", pageId: openedPage.id },
        { framework, styling });
      assert.deepEqual(buffers(artifactFiles(artifact)), buffers(await walk(out)),
        `${framework} ${styling} matches the pinned export command`);
    }
  }
  console.log("PASS Vue and React files match the pinned OpenPencil export command after FIG reopen");

  const rendered = negativeControl ? fixture(picture, { motion: false }) : { graph, card, moving };
  const renderedSelection = select(rendered.moving.id, rendered.card.id);
  const shots = [];
  for (const framework of ["html", "vue", "react"]) {
    for (const styling of ["css", "tailwind", "tailwind-variants"]) {
      const directory = resolve(`code-${framework}-${styling}`);
      const files = artifactFiles(await exportCode(rendered.graph, renderedSelection, { framework, styling }));
      await writeFiles(directory, files);
      if (framework === "html") {
        // Utility classes need the host's Tailwind build; the stylesheet page runs by itself.
        if (styling !== "css") continue;
        assert(Object.keys(files).some(path => path.startsWith("assets/images/")));
        await withPage(async browserPage => {
          await browserPage.goto(pathToFileURL(join(directory, "index.html")).href);
          await assertRendered(browserPage, "html", { moves: false });
          assert(await browserPage.evaluate(() => [...document.querySelectorAll("img")]
            .every(image => image.complete && image.naturalWidth > 0)), "html: asset pictures load");
          if (!visualOut) return;
          await browserPage.addStyleTag({ content: "body { display: flex; gap: 16px; align-items: flex-start; }" });
          shots.push(["HTML layer code (static, as the source)", await browserPage.screenshot()]);
        });
        continue;
      }
      const project = await compileProject(framework, directory,
        ["MotionCard", Object.keys(files).map(path => path.split(".")[0])
          .find(name => name.startsWith("Literal"))]);
      if (styling !== "css") continue;
      await withPage(async browserPage => {
        await browserPage.setContent(`<!doctype html><style>body { margin: 16px; }
          main { display: flex; gap: 16px; align-items: flex-start; }</style><main></main>`);
        await browserPage.addStyleTag({ content: project.css });
        await browserPage.addScriptTag({ content: project.script });
        await assertRendered(browserPage, framework);
        if (visualOut) shots.push([`${framework === "vue" ? "Vue" : "React"} components`, await browserPage.screenshot()]);
      });
    }
  }
  await withPage(async browserPage => {
    const file = resolve("layers.html");
    const artifact = negativeControl
      ? await exportHTML(rendered.graph, renderedSelection, { html: "standalone" }) : standalone;
    await writeFile(file, artifact.data);
    await browserPage.goto(pathToFileURL(file).href);
    await assertRendered(browserPage, "standalone HTML");
    if (visualOut) shots.push(["Standalone HTML layers", await browserPage.screenshot()]);
  });
  if (visualOut) await withPage(async browserPage => {
    await browserPage.setViewportSize({ width: 692, height: 4 * 200 });
    await browserPage.setContent(`<body style="margin:0;background:#cbd5e1;font:14px sans-serif">${shots.map(
      ([title, png]) => `<div style="height:200px"><div style="padding:4px 16px">${title}</div>
        <img width="692" height="176" src="data:image/png;base64,${png.toString("base64")}"></div>`).join("")}</body>`);
    await browserPage.screenshot({ path: visualOut });
    console.log("PASS captured HTML, Vue and React renders in headless Chromium");
  });
  console.log("PASS generated Vue and React projects compile and, with HTML, keep text inert; Vue, React and standalone HTML move, HTML layer code is static");
}
