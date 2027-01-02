import { populateAllFigPages } from "@open-pencil/core/io/formats/fig";
import {
  createLibraryRevision, ensureLibraryAssetKeys, keepLibraryPublication, publishableLibraryRoots,
  readSourceLibraryPublication, validateLibraryRevision,
} from "@open-pencil/core/library";
import {
  jsonPluginDataField, readPluginData, withPluginData,
} from "@open-pencil/scene-graph/plugin-data";
import * as v from "valibot";
import { cloneSceneGraphForFigExport } from "../node_modules/@open-pencil/core/dist/kiwi/fig/parse/transfer.js";
import { populateReaderExport } from "../node_modules/@open-pencil/core/dist/kiwi/fig/session/document-state.js";
import { openArchive, writeExportSettingsFig } from "./archive.mjs";

const publishedSwaps = jsonPluginDataField("exactPublishedSwaps", "content", v.record(v.string(), v.string()));

export const publishedSwapIds = node => readPluginData(node.pluginData, publishedSwaps);

function authoredSwapIds(node, existing) {
  const properties = node.componentPropertyDefinitions;
  return Object.fromEntries(properties.flatMap(({ id, name, type }) => {
    if (type !== "INSTANCE_SWAP" || properties.filter(other => other.name === name).length !== 1) return [];
    const authored = id.startsWith("prop:") ? id : /^0:\d+$/.test(id) && existing?.[name];
    return authored ? [[name, authored]] : [];
  }));
}

export function applyPublicationKeys(graph, keys, restore) {
  for (const [id, componentKey] of keys) {
    const node = graph.getNode(id);
    if (!node || node.componentKey === componentKey) continue;
    const before = node.componentKey;
    restore.push(() => { node.componentKey = before; });
    node.componentKey = componentKey;
  }
}

export async function publishLocalLibrary(graph, serialize, documentName, lastPublication) {
  const draft = cloneSceneGraphForFigExport(graph);
  populateReaderExport(graph, draft);
  const previous = lastPublication?.manifest ?? readSourceLibraryPublication(draft);
  for (const node of publishableLibraryRoots(draft)) {
    node.source = { ...node.source };
    if (!node.componentKey && lastPublication?.keys.has(node.id))
      node.componentKey = lastPublication.keys.get(node.id);
  }
  const keys = new Map(ensureLibraryAssetKeys(draft).flatMap(({ nodeId, assetKey }) =>
    draft.getNode(nodeId).componentKey === assetKey ? [[nodeId, assetKey]] : []));
  const swapIds = new Map();
  for (const node of draft.getAllNodes()) {
    if (node.librarySource?.readOnly || (node.type !== "COMPONENT" && node.type !== "COMPONENT_SET")) continue;
    const existing = publishedSwapIds(node);
    const authored = authoredSwapIds(node, existing);
    const marker = Object.keys(authored).length ? authored : undefined;
    if (!existing && !marker) continue;
    node.pluginData = withPluginData(node.pluginData, publishedSwaps, marker);
    swapIds.set(node.id, marker);
  }
  const revision = await createLibraryRevision({
    graph: draft,
    libraryId: previous?.libraryId ?? crypto.randomUUID(),
    name: previous?.name ?? (documentName.trim() || "Untitled"),
    previousRevisionId: previous?.revisionId ?? null,
  });
  const { manifest } = revision;
  if (!manifest.assets.length) throw Error("empty-library");
  await validateLibraryRevision(revision);
  const file = await openArchive(await serialize(keys));
  try {
    populateAllFigPages(file.graph);
    const writtenKeys = new Map(publishableLibraryRoots(file.graph)
      .filter(node => node.componentKey).map(node => [node.componentKey, node]));
    for (const [id, componentKey] of keys) {
      if (writtenKeys.has(componentKey)) continue;
      const former = draft.getNode(id);
      const node = file.graph.getNode(former.source.id ?? id);
      if (!node || node.type !== former.type || node.name !== former.name)
        throw Error("Missing published asset in FIG download");
      file.graph.updateNode(node.id, { componentKey });
      writtenKeys.set(componentKey, node);
    }
    for (const [id, marker] of swapIds) {
      const former = draft.getNode(id);
      const node = writtenKeys.get(keys.get(id)) ?? file.graph.getNode(former.source.id ?? id);
      if (!node || node.type !== former.type || node.name !== former.name)
        throw Error("Missing published swap owner in FIG download");
      file.graph.updateNode(node.id, { pluginData: withPluginData(node.pluginData, publishedSwaps, marker) });
    }
    keepLibraryPublication(file.graph, revision);
    const { data } = await writeExportSettingsFig(file.graph, file.save);
    return { data, manifest, keys };
  } finally {
    file.close();
  }
}
