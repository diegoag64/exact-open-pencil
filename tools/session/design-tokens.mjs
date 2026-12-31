import { deepStrictEqual as equal, match } from "node:assert/strict";
import { createEditor } from "@open-pencil/core";
import { figFormat } from "@open-pencil/core/io";
import { parseFigFile } from "@open-pencil/core/io/formats/fig";
import {
  defaultTokenImportOptions, exportDesignTokens, planTokenImport, readDesignTokens,
} from "@open-pencil/core/io/formats/design-tokens";
import { readHTMLDocument } from "@open-pencil/core/io/formats/html/import";
import { tokenStylesheet } from "@open-pencil/dom-css/export";
import { SceneGraph } from "@open-pencil/scene-graph";
import { colorToFill } from "@open-pencil/scene-graph/color";
import { openArchive } from "../../engine/archive.mjs";
import { bindDocument } from "../../engine/session.mjs";

const red = { r: 1, g: 0, b: 0, a: 1 };
const blue = { r: 0, g: 0, b: 1, a: 1 };
const green = { r: 0, g: 1, b: 0, a: 1 };
const name = "Token swatch";
const sourceFiles = ({ files }) => files.map(({ path, content }) => ({ path, text: JSON.stringify(content) }));
function newGraph() {
  let id = 0;
  return new SceneGraph(() => "9300:" + ++id);
}
function seed(dark = blue) {
  const graph = newGraph();
  const theme = graph.createCollection("Theme");
  const light = theme.defaultModeId;
  graph.renameMode(theme.id, light, "Light");
  const next = graph.createMode(theme.id, "Dark");
  const primary = graph.createVariable("brand/primary", "COLOR", theme.id, red);
  const accent = graph.createVariable("semantic/accent", "COLOR", theme.id, { aliasId: primary.id });
  primary.valuesByMode[next] = dark;
  accent.valuesByMode[next] = { aliasId: primary.id };
  const [page] = graph.getPages();
  graph.createNode("RECTANGLE", page.id, {
    name, width: 48, height: 48, fills: [colorToFill(dark)],
    boundVariables: { "fills/0/color": accent.id }, variableModes: { [theme.id]: next },
  });
  return graph;
}
const resolve = (view, layer, variable) => view.resolveVariable(layer, variable).value;
function tokens(graph) {
  const theme = graph.getLiveCollections()[0];
  if (!theme) return null;
  const [primary, accent] = ["brand/primary", "semantic/accent"].map(name =>
    graph.getLiveVariables().find(variable => variable.name === name));
  const [layer] = [...graph.getAllNodes()].filter(node => node.name === name);
  return {
    theme: theme.name, modes: theme.modes.map(mode => mode.name),
    default: theme.modes.find(mode => mode.modeId === theme.defaultModeId)?.name,
    primary: theme.modes.map(mode => primary?.valuesByMode[mode.modeId]),
    aliases: theme.modes.map(mode => accent?.valuesByMode[mode.modeId]?.aliasId === primary?.id),
    bound: layer && layer.boundVariables["fills/0/color"] === accent?.id,
    shown: layer && graph.resolveVariableForNode(layer.id, accent?.id),
  };
}
const send = (view, intent) => {
  const result = view.apply(view.request(intent));
  equal(result.reason, undefined, intent.kind);
  return result;
};
const imported = ({ collectionIds, variableIds, styleNodeIds, counts, skipped, issues }) =>
  ({ collectionIds, variableIds, styleNodeIds, counts, skipped, issues });

const graph = seed(), reference = seed();
const source = bindDocument("source", graph);
const reader = source.attach("reader", "read");
const expected = exportDesignTokens(reference);
const actual = reader.exportDesignTokens();
if (process.argv.includes("--negative-control")) {
  actual.files[0].content.brand.primary.$value.components[0] = 0;
}
equal(actual, expected, "DTCG export (files, JSON, issues and variable map)");
equal(actual.files.length, 3);
equal(actual.variables.size, 4);
equal(actual.issues, []);
console.log("DTCG export matched: 3 files, 4 variable mappings, no issues");

for (const existing of [false, true]) {
  const files = sourceFiles(exportDesignTokens(seed(green)));
  const initial = existing && (await figFormat.writeDocument(seed())).data;
  const archive = existing ? await openArchive(initial) : null;
  const target = archive?.graph ?? newGraph();
  const other = existing ? await parseFigFile(initial) : newGraph();
  const doc = bindDocument("import", target), view = doc.attach("writer");
  const editor = createEditor({ graph: other });
  const before = tokens(target);
  const originals = target.getLiveVariables().map(variable => variable.id);
  try {
    const bundle = readDesignTokens(files);
    const plan = planTokenImport(other, bundle, defaultTokenImportOptions(other, bundle));
    const result = send(view, { kind: "designTokensImport", files });
    const direct = editor.importDesignTokens(plan);
    equal(imported(result), { ...direct, counts: plan.counts, skipped: plan.skipped, issues: bundle.issues });
    equal(tokens(target), tokens(other), "imported tokens");
    equal(tokens(target).primary, [red, green]);
    equal(tokens(target).aliases, [true, true]);
    if (existing) {
      equal(result.variableIds, originals, "updated in place");
      equal(tokens(target).shown, green, "bound layer follows the updated dark alias");
    }
    equal(view.snapshot().undo, editor.undo.undoLabel);
    equal(view.snapshot().undo, "Import design tokens");
    send(view, { kind: "undo" });
    editor.undo.undo();
    equal(tokens(target), tokens(other), "undo parity");
    equal(tokens(target), before);
    equal(view.snapshot().undo, null);
    equal(view.snapshot().redo, editor.undo.redoLabel);
    send(view, { kind: "redo" });
    editor.undo.redo();
    equal(tokens(target), tokens(other), "redo parity");
    const reopened = await openArchive((await (archive?.save() ?? figFormat.writeDocument(target))).data);
    try {
      const reopenedCore = await parseFigFile((await figFormat.writeDocument(other)).data);
      equal(tokens(reopened.graph), tokens(reopenedCore), "FIG save and reopen parity");
      equal(tokens(reopened.graph), tokens(target), "FIG preserves the imported modes, alias and binding");
    } finally {
      reopened.close();
    }
    const broken = files.map(file => {
      if (!file.path.endsWith("Dark.tokens.json")) return file;
      const data = JSON.parse(file.text);
      data.semantic.accent.$value = "{missing.target}";
      delete data.semantic.accent.$extensions?.["com.figma.aliasData"];
      return { ...file, text: JSON.stringify(data) };
    });
    const bad = readDesignTokens(broken);
    const badPlan = planTokenImport(other, bad, defaultTokenImportOptions(other, bad));
    const skipped = send(view, { kind: "designTokensImport", files: broken });
    editor.importDesignTokens(badPlan);
    equal(skipped.skipped, badPlan.skipped, "missing alias diagnostic parity");
    equal(skipped.skipped, [{ name: "semantic/accent", collection: "Theme", reason: "missing-alias" }]);
    equal(tokens(target), tokens(other), "skipped mode does not change the existing alias");
    console.log(`DTCG import into ${existing ? "existing" : "fresh"} document matched: aliases, undo/redo, missing-target skip, FIG round trip`);
  } finally {
    editor.dispose();
    doc.close();
    archive?.close();
  }
}

for (const format of ["css", "tailwind"]) {
  const stylesheet = await reader.exportTokenStylesheet({ format });
  equal(stylesheet, await tokenStylesheet(reference, { format }), format + " export");
  equal(stylesheet.issues, []);
  match(stylesheet.css, /\[data-theme="dark"\]\s*\{[^}]*--color-brand-primary:[^}]*--color-semantic-accent:\s*var\(--color-brand-primary\)/);
  match(stylesheet.css, format === "css" ? /^:root \{/ : /^@theme \{/);
  console.log(format + " export matched: base declarations, dark scope, alias redeclared");
}

const writer = source.attach("writer");
const primaryId = graph.getLiveVariables().find(variable => variable.name === "brand/primary").id;
const cssEdit = { kind: "variableCssName", variableId: primaryId, cssName: "color-custom" };
send(writer, cssEdit);
const core = createEditor({ graph: reference });
core.updateVariableToken(primaryId, { codeSyntax: { WEB: "var(--color-custom)" } });
for (const format of ["css", "tailwind"]) {
  const stylesheet = await reader.exportTokenStylesheet({ format });
  equal(stylesheet, await tokenStylesheet(reference, { format }), format + " explicit CSS name");
  match(stylesheet.css, /--color-custom:[^}]*--color-semantic-accent:\s*var\(--color-custom\)/);
}
send(writer, { ...cssEdit, cssName: "" });
core.undo.undo();
core.dispose();
equal(await reader.exportTokenStylesheet(), await tokenStylesheet(reference, { format: "css" }));
console.log("Explicit and derived CSS declarations and alias references matched Core");

const options = {
  cssText: (await reader.exportTokenStylesheet()).css,
  variables: { collection: "Theme", modes: [
    { name: "Light" }, { name: "Dark", rootAttributes: { "data-theme": "dark" } },
  ] },
};
const html = '<div id="swatch" style="width:48px;height:48px;background:var(--color-semantic-accent)"></div>';
const { graph: htmlGraph } = await readHTMLDocument(html, options);
const { graph: htmlReference } = await readHTMLDocument(html, {
  ...options, cssText: (await tokenStylesheet(reference, { format: "css" })).css,
});
const htmlSession = bindDocument("CSS import", htmlGraph), htmlView = htmlSession.attach("writer");
try {
  const [theme] = htmlGraph.getLiveCollections();
  const [sourceTheme] = htmlReference.getLiveCollections();
  const [light, dark] = theme.modes;
  const modeNames = collection => collection.modes.map(mode => mode.name);
  equal([theme.name, modeNames(theme)], [sourceTheme.name, modeNames(sourceTheme)]);
  equal([theme.name, modeNames(theme)], ["Theme", ["Light", "Dark"]]);
  const variable = (graph, name) => graph.getLiveVariables().find(token => token.name === name);
  const primary = variable(htmlGraph, "color-brand-primary");
  const accent = variable(htmlGraph, "color-semantic-accent");
  const layer = [...htmlGraph.getAllNodes()].find(node => node.name === "swatch");
  const sourceLayer = [...htmlReference.getAllNodes()].find(node => node.name === "swatch");
  const sourcePrimary = variable(htmlReference, primary.name);
  const sourceAccent = variable(htmlReference, accent.name);
  equal(layer.boundVariables["fills/0/color"], accent.id);
  equal(sourceLayer.boundVariables["fills/0/color"], sourceAccent.id);
  equal([light, dark].map(mode => accent.valuesByMode[mode.modeId]), [{ aliasId: primary.id }, { aliasId: primary.id }]);
  equal(sourceTheme.modes.map(mode => sourceAccent.valuesByMode[mode.modeId]),
    [{ aliasId: sourcePrimary.id }, { aliasId: sourcePrimary.id }]);
  equal(resolve(htmlView, layer.id, accent.id), red);
  equal(resolve(htmlView, layer.id, accent.id), htmlReference.resolveVariableForNode(sourceLayer.id, sourceAccent.id));
  send(htmlView, { kind: "variableMode", id: layer.id, collectionId: theme.id, modeId: dark.modeId });
  htmlReference.updateNode(sourceLayer.id, { variableModes: { [sourceTheme.id]: sourceTheme.modes[1].modeId } });
  equal(resolve(htmlView, layer.id, accent.id), blue);
  equal(resolve(htmlView, layer.id, accent.id), htmlReference.resolveVariableForNode(sourceLayer.id, sourceAccent.id));
  console.log("CSS via HTML import matched: Theme/Light/Dark, alias retained, bound fill red → blue");
} finally {
  htmlSession.close();
  source.close();
}

function numberTokens() {
  const graph = newGraph();
  const collection = graph.createCollection("Layout");
  const width = graph.createVariable("width", "FLOAT", collection.id, 24);
  return { graph, variableId: width.id, modeId: collection.defaultModeId };
}
const numbers = numberTokens(), pinned = numberTokens();
const numberSession = bindDocument("units", numbers.graph);
const numberView = numberSession.attach("writer");
const numberEditor = createEditor({ graph: pinned.graph });
try {
  for (const unit of ["rem", null]) {
    send(numberView, { kind: "variableUnit", variableId: numbers.variableId, unit });
    numberEditor.updateVariableToken(pinned.variableId, { unit: unit ?? undefined });
    equal(numberView.exportDesignTokens(), exportDesignTokens(pinned.graph), "number dimensions");
    for (const format of ["css", "tailwind"]) {
      const stylesheet = await numberView.exportTokenStylesheet({ format });
      equal(stylesheet, await tokenStylesheet(pinned.graph, { format }), format + " number units");
      match(stylesheet.css, unit ? /: 1\.5rem;/ : /: 24px;/);
    }
  }
  console.log("FLOAT rem and Auto exports matched pinned DTCG, CSS and Tailwind");
  for (const [cssSource, expected] of [
    ["clamp(1rem, 4vw, 3rem)", /: clamp\(1rem, 4vw, 3rem\);/],
    ["", /: 24px;/],
    ["50vw", /: 50vw;/],
    ["calc(2rem + 8px)", /: 40px;/],
  ]) {
    send(numberView, { kind: "variableValue", id: numbers.variableId, modeId: numbers.modeId, value: { cssSource } });
    numberEditor.setVariableCSS(pinned.variableId, pinned.modeId, cssSource);
    equal(numberView.exportDesignTokens(), exportDesignTokens(pinned.graph), "mode CSS dimensions");
    for (const format of ["css", "tailwind"]) {
      const stylesheet = await numberView.exportTokenStylesheet({ format });
      equal(stylesheet, await tokenStylesheet(pinned.graph, { format }), format + " mode expression");
      match(stylesheet.css, expected);
    }
  }
  console.log("FLOAT CSS overrides, clearing and arithmetic matched pinned DTCG, CSS and Tailwind");
} finally {
  numberEditor.dispose();
  numberSession.close();
}
