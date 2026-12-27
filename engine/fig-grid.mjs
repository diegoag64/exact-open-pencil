import { figWriteSchema, parseFigBuffer, readStreamBytes, readZipDirectory, zipEntryContents, zipStream } from "@open-pencil/fig";
import { patchFigMessage } from "../node_modules/@open-pencil/fig/src/record-patch/index.ts";
import { buildFigKiwi, loadFigDataCompressor, loadFigDataDecompressor } from "@open-pencil/kiwi/fig/container";
import { guidToString } from "@open-pencil/kiwi/fig/guid";
import { parseFigKiwiContainer } from "@open-pencil/kiwi/fig/parse";
import { clampLayoutLength, MAX_GRID_SPAN, MAX_GRID_TRACKS, MAX_LAYOUT_SPACING } from "@open-pencil/scene-graph/layout";
import { compareOrderKeys, fractionalPosition } from "@open-pencil/scene-graph/order-keys";
import { figCompressionLevel } from "../node_modules/@open-pencil/core/dist/io/formats/fig/compression.js";

const axes = [
  { order: "gridColumns", sizes: "gridColumnsSizing", template: "gridTemplateColumns",
    gap: "gridColumnGap", anchor: "gridColumnAnchor", span: "gridColumnSpan", line: "column", extent: "columnSpan" },
  { order: "gridRows", sizes: "gridRowsSizing", template: "gridTemplateRows",
    gap: "gridRowGap", anchor: "gridRowAnchor", span: "gridRowSpan", line: "row", extent: "rowSpan" },
];
const headers = ["guid", "phase", "parentIndex", "stackMode", "stackPrimarySizing", "stackCounterSizing",
  "stackHorizontalPadding", "stackVerticalPadding", "stackPaddingRight", "stackPaddingBottom",
  ...axes.flatMap(({ order, sizes, gap, anchor, span }) => [order, sizes, gap, anchor, span])];
const guidKey = guid => guid ? guidToString(guid) : null;
const trackOrder = (record, axis) => (record?.[axis.order]?.entries ?? []).slice()
  .sort((a, b) => compareOrderKeys(a.position ?? "", b.position ?? ""));

function readTracks(record, axis) {
  const sizes = new Map((record?.[axis.sizes]?.entries ?? []).map(entry => [guidKey(entry.id), entry.trackSize]));
  return trackOrder(record, axis).slice(0, MAX_GRID_TRACKS).map(entry => {
    const size = sizes.get(guidKey(entry.id));
    const track = size?.maxSizing ?? size?.minSizing;
    if (track?.type === "FIXED") return { sizing: "FIXED", value: clampLayoutLength(track.value) };
    if (track?.type === "FLEX") return { sizing: "FR", value: clampLayoutLength(track.value) };
    return { sizing: "AUTO", value: 0 };
  });
}

function gridRecords(bytes) {
  const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer : bytes.slice().buffer;
  const parsed = parseFigBuffer(buffer, undefined, { NodeChange: headers });
  return new Map(parsed.nodeChanges.flatMap(record =>
    record.guid && record.phase !== "REMOVED" ? [[guidToString(record.guid), record]] : []));
}

function readPosition(record, parent) {
  const position = {};
  for (const axis of axes) {
    const anchor = guidKey(record[axis.anchor]);
    const index = anchor === null ? -1 : trackOrder(parent, axis)
      .findIndex(entry => guidKey(entry.id) === anchor);
    if (index < 0 || index >= MAX_GRID_TRACKS) return null;
    position[axis.line] = index + 1;
    position[axis.extent] = Math.min(MAX_GRID_SPAN, Math.max(1, record[axis.span] ?? 1));
  }
  return position;
}

export function restoreFigGrids(graph, bytes) {
  let records;
  function restore(node) {
    const parent = graph.getNode(node.parentId);
    const grid = node.source.fig.layout?.stackMode === "GRID";
    if (!grid && parent?.layoutMode !== "GRID") return;
    records ??= gridRecords(bytes);
    const record = records.get(node.source.id || node.id);
    if (!record) return;
    if (grid) {
      node.layoutMode = "GRID";
      for (const axis of axes) {
        node[axis.template] = readTracks(record, axis);
        node[axis.gap] = clampLayoutLength(record[axis.gap], MAX_LAYOUT_SPACING);
      }
    }
    if (parent?.layoutMode !== "GRID") return;
    const savedParent = records.get(parent.source.id || parent.id);
    if (!savedParent) return;
    node.gridPosition = readPosition(record, savedParent);
  }
  for (const node of graph.nodes.values()) restore(node);
  return graph.observeNodeChanges({
    before() {},
    created(node) {
      if (graph.isApplyingImportedState) restore(node);
    },
  });
}

function sameTracks(a, b) {
  return a.length === b.length && a.every((track, i) =>
    track.sizing === b[i].sizing && (track.sizing === "AUTO" || Math.fround(track.value) === Math.fround(b[i].value)));
}

function writeTracks(tracks, saved, axis, allocate) {
  const order = trackOrder(saved, axis);
  if (saved && sameTracks(tracks, readTracks(saved, axis)))
    return { order, positions: saved[axis.order], sizes: saved[axis.sizes] };
  const positions = tracks.map((_, index) => ({ id: order[index]?.id ?? allocate(), position: fractionalPosition(index) }));
  const sizes = tracks.map(({ sizing, value }, index) => {
    const type = sizing === "FIXED" ? "FIXED" : sizing === "FR" ? "FLEX" : "HUG";
    const size = { type, value: sizing === "AUTO" ? 0 : value };
    return { id: positions[index].id, trackSize: { minSizing: size, maxSizing: size } };
  });
  return { order: positions, positions: { entries: positions }, sizes: { entries: sizes } };
}

export async function saveFigGrids(graph, result, original) {
  const grids = [...graph.nodes.values()].filter(node => node.layoutMode === "GRID" ||
    node.source.fig.layout?.stackMode === "GRID");
  if (!grids.length) return result;
  await loadFigDataDecompressor();
  const { data } = result;
  const records = gridRecords(data);
  const saved = original && gridRecords(original);
  let localID = 0;
  function reserve(guid) {
    if (guid?.sessionID === 0) localID = Math.max(localID, guid.localID);
  }
  for (const index of [records, saved]) {
    for (const record of index?.values() ?? []) {
      reserve(record.guid);
      for (const axis of axes) for (const entry of record[axis.order]?.entries ?? []) reserve(entry.id);
    }
  }
  function allocate() {
    if (localID >= 0x7fffffff) throw Error("No FIG grid track IDs available");
    return { sessionID: 0, localID: ++localID };
  }
  const fields = new Map();
  function update(record, set) {
    const key = guidKey(record.guid);
    const change = fields.get(key) ?? { guid: record.guid, set: {}, unset: [] };
    for (const [field, value] of Object.entries(set)) {
      if (JSON.stringify(record[field]) === JSON.stringify(value)) continue;
      if (value === undefined) change.unset.push(field);
      else change.set[field] = value;
    }
    if (change.unset.length || Object.keys(change.set).length) fields.set(key, change);
  }
  const recordFor = node => records.get(node.source.id || node.id);
  for (const grid of grids) {
    const record = recordFor(grid);
    if (!record) continue;
    const enabled = grid.layoutMode === "GRID";
    const before = saved?.get(guidKey(record.guid));
    const savedGrid = before?.stackMode === "GRID" ? before : undefined;
    const set = { stackMode: enabled ? "GRID" : record.stackMode === "GRID" ? grid.layoutMode : record.stackMode };
    const tracks = [];
    for (const axis of axes) {
      const track = enabled ? writeTracks(grid[axis.template], savedGrid, axis, allocate) : {};
      tracks.push(track.order);
      set[axis.order] = track.positions;
      set[axis.sizes] = track.sizes;
      const gap = Math.fround(grid[axis.gap]);
      set[axis.gap] = enabled
        ? savedGrid && gap === Math.fround(clampLayoutLength(savedGrid[axis.gap], MAX_LAYOUT_SPACING))
          ? savedGrid[axis.gap] : gap
        : undefined;
    }
    if (enabled && before?.stackMode !== "GRID") {
      for (const [field, value] of Object.entries({
        stackHorizontalPadding: grid.paddingLeft, stackVerticalPadding: grid.paddingTop,
        stackPaddingRight: grid.paddingRight, stackPaddingBottom: grid.paddingBottom,
      })) set[field] = Math.fround(value);
      set.stackPrimarySizing = grid.primaryAxisSizing === "HUG" ? "RESIZE_TO_FIT" : "FIXED";
      set.stackCounterSizing = grid.counterAxisSizing === "HUG" ? "RESIZE_TO_FIT" : "FIXED";
    }
    update(record, set);
    for (const child of graph.getChildren(grid.id)) {
      const layer = recordFor(child);
      if (!layer || guidKey(layer.parentIndex?.guid) !== guidKey(record.guid)) continue;
      const oldLayer = saved?.get(guidKey(layer.guid));
      const position = enabled ? child.gridPosition : null;
      const oldPosition = savedGrid && oldLayer && guidKey(oldLayer.parentIndex?.guid) === guidKey(record.guid)
        ? readPosition(oldLayer, savedGrid) : undefined;
      const keepPosition = enabled && oldPosition !== undefined &&
        axes.every(axis => position?.[axis.line] === oldPosition?.[axis.line] &&
          position?.[axis.extent] === oldPosition?.[axis.extent]) &&
        axes.every((axis, index) => !position || guidKey(tracks[index]?.[position[axis.line] - 1]?.id) ===
          guidKey(oldLayer[axis.anchor]));
      update(layer, Object.fromEntries(axes.flatMap((axis, index) => {
        if (keepPosition) return [[axis.anchor, oldLayer[axis.anchor]], [axis.span, oldLayer[axis.span]]];
        const anchor = position && tracks[index]?.[position[axis.line] - 1]?.id;
        const span = anchor ? position[axis.extent] : undefined;
        const keepSpan = oldLayer && anchor && guidKey(anchor) === guidKey(oldLayer[axis.anchor]) &&
          span === (oldLayer[axis.span] ?? 1);
        return [[axis.anchor, anchor || undefined], [axis.span, keepSpan ? oldLayer[axis.span] : span]];
      })));
    }
  }
  if (!fields.size) return result;
  const entries = readZipDirectory(data);
  const canvas = entries?.find(entry => entry.name === "canvas.fig") ?? entries?.find(entry => entry.name === "canvas");
  const payload = parseFigKiwiContainer(canvas ? zipEntryContents(data, canvas) : data);
  if (!payload) throw Error("Missing FIG grid canvas");
  const schema = figWriteSchema(payload.schemaDeflated);
  const message = patchFigMessage(schema.schema, payload.dataRaw,
    { fields: [...fields.values()], records: [], blobs: [], removed: [], replaceVariables: false });
  const compress = await loadFigDataCompressor(figCompressionLevel(graph));
  const canvasData = buildFigKiwi(schema.deflated, message, payload.version, compress, payload.kind);
  if (!canvas) return { ...result, data: canvasData };
  return { ...result, data: await readStreamBytes(zipStream(entries.map(entry => ({
    name: entry.name,
    data: entry === canvas ? canvasData : zipEntryContents(data, entry),
    deflate: entry.method === 8,
  })))) };
}
