import { getNodeEditCapability } from "@open-pencil/core";
import { readDesignMarkdown, writeDesignMarkdown } from "@open-pencil/core/io/formats/design-md";
import { isFigPagePending, populateAllFigPages } from "@open-pencil/core/io/formats/fig";
import { assertSpecMarkdownLength, exportSpecBundle, readSpecMarkdown, specInstanceElements } from "@open-pencil/core/specs";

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

export function readSpec(graph, id) {
  return readSpecMarkdown(graph, specNode(graph, id));
}

export function readDesignSpec(markdown, path) {
  return readDesignMarkdown(markdown, path);
}

export async function writeDesignSpec(graph, id) {
  return writeDesignMarkdown(graph, { markdown: await readSpec(graph, id) });
}

export function bundleSpec(graph, id, image) {
  return exportSpecBundle(graph, specNode(graph, id), image);
}
