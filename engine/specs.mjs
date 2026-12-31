import { getNodeEditCapability } from "@open-pencil/core";
import { readDesignMarkdown, writeDesignMarkdown } from "@open-pencil/core/io/formats/design-md";
import { isFigPagePending, populateAllFigPages } from "@open-pencil/core/io/formats/fig";
import { assertSpecMarkdownLength, exportSpecBundle, parseSpecBlocks, readSpecMarkdown, specInstanceElements } from "@open-pencil/core/specs";
import { parseFrontmatter } from "comark";
import { renderFrontmatter } from "comark/render";

export const asyncSpecEdits = new Set(["specPlaceMarkdown", "specSetMarkdown"]);

export function specError(graph, page, intent) {
  const { kind, id, x, y, markdown, name, designSystem } = intent;
  if (graph.documentKind !== "design") return "forbidden";
  if (graph.getNode(page)?.type !== "CANVAS") return "unknown-page";
  if (kind === "specSetMarkdown") {
    const target = graph.getNode(id);
    if (!target || target.parentId !== page) return "unknown-layer";
    if (target.type !== "SPEC") return "invalid";
    const { reason } = getNodeEditCapability(graph, id);
    if (reason) return reason;
    if (target.locked || target.internalOnly) return "locked";
  } else if (!Number.isFinite(x) || !Number.isFinite(y)) return "invalid";
  if (kind === "specCreate") return null;
  if (kind === "specPlaceMarkdown" &&
      ((name !== undefined && typeof name !== "string") ||
       (designSystem !== undefined && typeof designSystem !== "boolean"))) return "invalid";
  if (typeof markdown !== "string" || !markdown.trim()) return "invalid";
  try {
    assertSpecMarkdownLength(markdown);
  } catch {
    return "invalid";
  }
  return null;
}

export async function editSpec(editor, page, intent) {
  const { kind, id, x, y, markdown, name, designSystem } = intent;
  const { graph } = editor;
  if (graph.getPages().some(({ id }) => isFigPagePending(graph, id)) &&
      (await specInstanceElements(markdown)).length) {
    populateAllFigPages(graph);
  }
  if (kind === "specPlaceMarkdown") {
    return (await editor.placeSpecMarkdown(page, { x, y }, markdown, { name, designSystem })).id;
  }
  await editor.setSpecMarkdown(id, markdown);
}

export function remapSpec(intent, ids) {
  return intent.kind === "specSetMarkdown" ? { ...intent, id: ids.get(intent.id) ?? intent.id } : intent;
}

function specNode(graph, id) {
  const node = graph.getNode(id);
  if (node?.type !== "SPEC") throw new Error("unknown-spec");
  return node;
}

// Core compares generated runs exactly to decide whether to rewrite a block.
// FIG makes the inherited face explicit on token and link runs. Compare those
// as relative styles again without changing the document or hiding real edits.
function relativeSpecRuns(layer) {
  if (layer.type !== "TEXT" || layer.source?.format !== "fig" || !layer.styleRuns.length) return layer;
  const styleRuns = layer.styleRuns.map(run => {
    const { fontFamily, fontWeight, fontStyle, italic, ...marks } = run.style;
    if (!(marks.hyperlink || marks.boundVariables?.characters) ||
        fontFamily !== layer.fontFamily || fontWeight !== layer.fontWeight ||
        fontStyle !== layer.fontStyle || italic !== layer.italic) return run;
    // FIG also spells out the default blend mode on the token swatch.
    if (marks.boundVariables?.characters && marks.fills?.length === 1 &&
        marks.fills[0].type === "SOLID" && marks.fills[0].blendMode === "NORMAL") {
      const { blendMode, ...swatch } = marks.fills[0];
      marks.fills = [swatch];
    }
    return { ...run, style: marks };
  });
  return { ...layer, styleRuns };
}

// The Markdown and bundle adapters both call Core's reader internally.
export function specReader(graph, id) {
  const reader = Object.create(graph);
  reader.getChildren = parent => {
    const children = graph.getChildren(parent);
    return parent === id ? children.map(relativeSpecRuns) : children;
  };
  return reader;
}

export function readSpec(graph, id) {
  return readSpecMarkdown(specReader(graph, id), specNode(graph, id));
}

export function readDesignSpec(markdown, path) {
  return readDesignMarkdown(markdown, path);
}

// DESIGN.md imports its tokens into a single collection named by the front
// matter (default "Design"). Keep an unnamed export's table bound on reopen.
export async function nameDesignTable(graph, markdown) {
  const collections = graph.getLiveCollections();
  if (collections.length !== 1) return markdown;
  const { name } = collections[0];
  const { data, content } = parseFrontmatter(markdown);
  if (data.name || !name || name === "Design") return markdown;
  const blocks = await parseSpecBlocks(content);
  if (!blocks.some(block => block.kind === "tokens" && block.node?.[1].collection === name)) return markdown;
  // Core also reads names from fenced YAML, even when the writer left
  // a metadata-only block in the body. A new front-matter name would win.
  if (blocks.some(block => block.kind === "code")) {
    const authored = await readDesignSpec(markdown);
    if (authored.name || !authored.tokens) return markdown;
  }
  const { version, ...fields } = data;
  return renderFrontmatter({ version, name, ...fields }, content) + "\n";
}

export async function writeDesignSpec(graph, id) {
  const design = await writeDesignMarkdown(graph, { markdown: await readSpec(graph, id) });
  return { ...design, markdown: await nameDesignTable(graph, design.markdown) };
}

export function bundleSpec(graph, id, image) {
  return exportSpecBundle(specReader(graph, id), specNode(graph, id), image);
}
