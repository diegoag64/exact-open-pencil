import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createEditor } from "@open-pencil/core";
import { buildFigmaClipboardHTML, importClipboardNodes } from "@open-pencil/core/clipboard";
import { FigmaAPI } from "@open-pencil/core/figma-api";
import { figFormat } from "@open-pencil/core/io";
import { materializeFigFragment } from "@open-pencil/fig";
import { encodeFigmaClipboard, parseFigmaClipboard } from "@open-pencil/fig/clipboard";
import { forEachImageReference } from "@open-pencil/fig/node-change";
import { SceneGraph } from "@open-pencil/scene-graph";
import { convertColor } from "@open-pencil/scene-graph/color";
import { computeImageHash } from "@open-pencil/scene-graph/images";
import { createInstance, getLayerOverride, instanceLayerSource, recordInstanceOverride } from "@open-pencil/scene-graph/instances";
import { OPEN_PENCIL_PLUGIN_DATA, OPEN_PENCIL_PLUGIN_ID, readPluginData } from "@open-pencil/scene-graph/plugin-data";
import { BLACK } from "@open-pencil/scene-graph/constants";
import { gradientTransformRows } from "@open-pencil/scene-graph/gradient";
import { reconcileVariableBindings } from "@open-pencil/scene-graph/variables";
import { placeIcon } from "../../node_modules/@open-pencil/core/dist/icons/render.js";
import { buildFigKiwi, decompressFigKiwiData, parseFigKiwiChunks } from "@open-pencil/kiwi/fig/container";
import { ByteBuffer, compileSchemaTables, decodeBinarySchema } from "@open-pencil/kiwi/schema-runtime";
import { deflateSync, inflateSync } from "fflate";
import { bindDocument } from "../../engine/session.mjs";
import { openArchive } from "../../engine/archive.mjs";
import { figTransferDocument } from "../../engine/fig-transfer.mjs";
import { decodeFigmaHtmlPayload, wrapFigmaClipboardHtml } from "../../engine/transfer-format.mjs";
import { BrowserTransferProvider, encodeTransferDocument } from "../../engine/transfer-providers.mjs";
import { WorkspaceTransferController } from "../../engine/transfer-workspace.mjs";
import { gradientSampler, layeredGradients, layeredGradientScene } from "./layered-gradient.mjs";

const png = Uint8Array.from(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=", "base64",
));
const sha256 = data => createHash("sha256").update(data).digest("hex");
const imageHash = computeImageHash(png);
const digest = sha256(png);
const fixture = new SceneGraph();
fixture.documentColorSpace = "display-p3";
const color = { r: 0.75, g: 0.5, b: 0.25, a: 1 };
const [page] = fixture.getPages();
const frame = fixture.createNode("FRAME", page.id, {
  name: "Outer", x: 12, y: 30, width: 160, height: 130,
  fills: [{ type: "SOLID", color, visible: true, opacity: 1 }],
});
const nested = fixture.createNode("FRAME", frame.id, {
  name: "Inner", x: 5, y: 8, width: 115, height: 100, cornerRadius: 12,
  topLeftRadius: 12, topRightRadius: 12, bottomLeftRadius: 12, bottomRightRadius: 12,
});
fixture.createNode("RECTANGLE", nested.id, {
  name: "Photo", x: 2, y: 3, width: 100, height: 65, fills: [{
    type: "IMAGE", color: { r: 0, g: 0, b: 0, a: 0 }, opacity: 1, visible: true,
    imageHash, imageScaleMode: "FILL",
  }],
});
fixture.createNode("TEXT", nested.id, { name: "Caption", x: 3, y: 69, width: 100, height: 24, text: "Clipboard proof" });
fixture.images.set(imageHash, png);
const expected = [
  "FRAME", "Outer", 12, 30, "", null, [
    ["FRAME", "Inner", 5, 8, "", null, [
      ["RECTANGLE", "Photo", 2, 3, "", digest, []],
      ["TEXT", "Caption", 3, 69, "Clipboard proof", null, []],
    ]],
  ],
];
function project(graph, id) {
  const node = graph.getNode(id);
  const hash = node.fills.find(fill => fill.type === "IMAGE")?.imageHash;
  return [node.type, node.name, node.x, node.y, node.text,
    hash ? sha256(graph.images.get(hash)) : null, node.childIds.map(id => project(graph, id))];
}
const event = (html, text) => ({ types: text ? ["text/html", "text/plain"] : ["text/html"], files: [],
  getData: type => type === "text/plain" ? text : html });
let written;
const provider = new BrowserTransferProvider();
provider.writeTransfer = async data => { written = data; };
const controller = new WorkspaceTransferController({ provider });
const destination = new SceneGraph();
const [destinationPage] = destination.getPages();
const session = bindDocument("destination", destination);
const view = session.attach("canvas");
const document = (graph, state, owner = controller) => figTransferDocument({
  graph, state, view, handleStore: owner.getHandleStore(state.doc),
});
try {
  await controller.copy({
    doc: document(fixture, { doc: "source", page: page.id }), pageId: page.id, selectionIds: [frame.id],
  });
  assert.equal(written.plainText, "Outer\nInner\nPhoto\nClipboard proof");
  const { binary, meta } = decodeFigmaHtmlPayload(written.figmaHtml);
  assert.equal(new TextDecoder().decode(binary.subarray(0, 8)), "fig-kiwi");
  assert.equal(meta.dataType, "scene");
  assert.ok(meta.fileKey && Number.isSafeInteger(meta.pasteID));
  const parsed = await parseFigmaClipboard(written.figmaHtml);
  assert.ok(parsed, "Pinned OpenPencil reader rejected the port clipboard HTML");
  const images = new Map();
  forEachImageReference(parsed.nodes, ({ hash, dataBlob }) => {
    if (dataBlob === undefined) return;
    const bytes = parsed.blobs[dataBlob];
    assert.equal(Buffer.from(hash).toString("hex"), imageHash);
    assert.equal(sha256(bytes), digest);
    images.set(imageHash, bytes);
  });
  assert.equal(images.size, 1);
  const imported = materializeFigFragment(parsed.nodes, parsed.blobs, { images });
  assert.deepEqual(imported.rootIds.map(id => project(imported.graph, id)), [expected]);
  assert.equal(imported.graph.getChildren(imported.rootIds[0])[0].cornerRadius, 12);
  console.log("PASS port -> pinned OpenPencil reader: nested coordinates, text, image SHA-256", digest);

  const paste = (html, owner = controller) => owner.paste({
    doc: document(destination, view.snapshot(), owner), pageId: destinationPage.id, clipboardData: event(html),
  });
  const foreign = await buildFigmaClipboardHTML([frame], fixture);
  assert.notEqual(foreign, written.figmaHtml);
  const result = await paste(foreign);
  assert.ok(result.undoGroupId);
  assert.deepEqual(destination.getChildren(destinationPage.id).map(node => project(destination, node.id)), [expected]);
  assert.equal(destination.getNode(result.inserted[1].id).cornerRadius, 12);
  assert.equal(imported.graph.documentColorSpace, "display-p3");
  assert.deepEqual(imported.graph.getNode(imported.rootIds[0]).fills[0].color, color);
  const pastedColor = destination.getNode(result.inserted[0].id).fills[0].color;
  assert.notDeepEqual(pastedColor, color);
  assert.deepEqual(pastedColor, convertColor(color, "display-p3", "srgb", "map"));
  assert.equal(view.snapshot().undo, "Paste");
  const undo = view.apply(view.request({ kind: "undo" }));
  assert.equal(undo.reason, undefined);
  assert.deepEqual(destination.getChildren(destinationPage.id), []);
  assert.equal(view.snapshot().undo, null);
  console.log("PASS pinned OpenPencil writer -> port: nested coordinates, image SHA-256 and single-step undo");

  const empty = await buildFigmaClipboardHTML([], new SceneGraph());
  const before = view.snapshot();
  const beforeImages = [...destination.images];
  assert.equal((await paste(empty)).undoGroupId, null);
  assert.deepEqual(view.snapshot(), before);
  const [schema] = parseFigKiwiChunks(binary);
  const extraChunk = new Uint8Array(binary.length + 5);
  extraChunk.set(binary);
  extraChunk[binary.length] = 1;
  const invalids = [
    [new TextEncoder().encode("foreign JSON"), "MALFORMED_PAYLOAD", controller],
    [binary.subarray(0, -1), "MALFORMED_PAYLOAD", controller],
    [extraChunk, "MALFORMED_PAYLOAD", controller],
    [buildFigKiwi(schema, new Uint8Array([1]), undefined, deflateSync), "MALFORMED_PAYLOAD", controller],
  ];
  const bomb = buildFigKiwi(schema, new Uint8Array(1024 * 1024), undefined, deflateSync);
  const bombHtml = wrapFigmaClipboardHtml({ meta, binary: bomb });
  const small = new WorkspaceTransferController({ provider, maxBytes: bombHtml.length });
  try {
    invalids.push([bomb, "PAYLOAD_TOO_LARGE", small], [binary, "PAYLOAD_TOO_LARGE",
      new WorkspaceTransferController({ provider, maxBytes: 64 })]);
    for (const [binary, code, owner] of invalids) {
      try {
        await assert.rejects(paste(wrapFigmaClipboardHtml({ meta, binary }), owner), { code });
        assert.deepEqual(view.snapshot(), before);
        assert.deepEqual([...destination.images], beforeImages);
        assert.equal(owner.getHandleStore("destination").stats().liveCount, 0);
      } finally {
        if (owner !== controller) owner.dispose();
      }
    }
  } finally {
    small.dispose();
  }
  console.log("PASS empty, malformed, truncated, oversized and overexpanded Kiwi: no document mutation");
  for (const textDirection of ["LTR", "RTL"]) {
    const label = destination.createNode("TEXT", destinationPage.id, { text: "Clipboard direction", textDirection });
    await controller.cut({
      doc: document(destination, view.snapshot()), pageId: destinationPage.id, selectionIds: [label.id],
    });
    assert.equal(destination.getNode(label.id), undefined);
    const { inserted: [pasted] } = await paste(written.figmaHtml);
    assert.equal(destination.getNode(pasted.id).textDirection, textDirection);
    assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
    assert.equal(destination.getNode(pasted.id), undefined);
  }
  console.log("PASS cutting and pasting preserves LTR and RTL text direction");

  const cardFill = { type: "SOLID", color: { r: 0.32, g: 0.55, b: 0.68, a: 1 }, visible: true, opacity: 1 };
  const cardPhoto = Uint8Array.from(Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAABQAAAANCAIAAAAmMtkJAAAA4klEQVR4nGM4ev892YjhwJ23xKO/p8OQuQy7b74mEgF1QhBchGHbtZfEILhOCIIIMmy8/JxIBNcJF2FYc+EpGnJrbPJsbfHpbMOUAupE5jIsP/sYjhwq65xrG+Ca/Xs7giZ2IStAQwyLTj2EINvSGqyaQ6f2wNWgIYa5x++b51ZYFVbh0Rwxsy967gSgSjTEYJJZRqTmuIWTEpdOSVk5LX3tjBlH7gIRmZqzNs6afPA2VLOGX6FWYLFOSKleeLlBVKVRbLVJQi1+zblb5zCoeOSqeedj1WyWXG+R1miV2YxLMwCurfyBwf8E+gAAAABJRU5ErkJggg==", "base64",
  ));
  const cardHash = computeImageHash(cardPhoto);
  const cardDigest = sha256(cardPhoto);
  fixture.images.set(cardHash, cardPhoto);
  const component = fixture.createNode("COMPONENT", page.id, {
    name: "Photo card", x: 12, y: 30, width: 112, height: 100, fills: [cardFill],
  });
  fixture.createNode("RECTANGLE", component.id, {
    name: "Card photo", x: 2, y: 3, width: 100, height: 65,
    fills: [{ ...fixture.getChildren(nested.id)[0].fills[0], imageHash: cardHash }],
  });
  fixture.createNode("TEXT", component.id, {
    name: "Clipboard proof", x: 3, y: 69, width: 100, height: 24, text: "Clipboard proof",
  });
  const holder = fixture.createNode("FRAME", page.id, {
    name: "Instance holder", x: 155, y: 30, width: 140, height: 120,
  });
  const instance = createInstance(fixture, component.id, holder.id, { x: 5, y: 8 });
  assert.ok(instance);
  const [, instanceCaption] = fixture.getChildren(instance.id);
  fixture.updateNode(instanceCaption.id, { text: "Instance proof" });
  recordInstanceOverride(fixture, instanceCaption.id, ["text"]);
  const selectionIds = [component.id, holder.id];
  const instanceHtml = await buildFigmaClipboardHTML([component, holder], fixture);
  const sourceOptions = { doc: document(fixture, { doc: "source", page: page.id }), pageId: page.id };
  const cardChildren = [
    ["RECTANGLE", "Card photo", 2, 3, "", cardDigest, []],
    ["TEXT", "Clipboard proof", 3, 69, "Clipboard proof", null, []],
  ];
  const expectedHolder = ["FRAME", "Instance holder", 155, 30, "", null, [
    ["INSTANCE", "Photo card", 5, 8, "", null, [
      cardChildren[0], ["TEXT", "Clipboard proof", 3, 69, "Instance proof", null, []],
    ]],
  ]];
  function checkCard(graph, componentId, holderId) {
    assert.deepEqual(project(graph, componentId), ["COMPONENT", "Photo card", 12, 30, "", null, cardChildren]);
    assert.deepEqual(project(graph, holderId), expectedHolder);
    const [copy] = graph.getChildren(holderId);
    assert.equal(copy.componentId, componentId);
    assert.deepEqual(graph.getChildren(copy.id).map(node => instanceLayerSource(graph, node)?.id),
      graph.getNode(componentId).childIds);
    assert.equal(getLayerOverride(graph, graph.getChildren(copy.id)[1], "text"), "Instance proof");
  }
  async function readFragment(html) {
    const parsed = await parseFigmaClipboard(html);
    assert.ok(parsed);
    const images = new Map();
    forEachImageReference(parsed.nodes, ({ hash, dataBlob }) => {
      if (dataBlob !== undefined) images.set(Buffer.from(hash).toString("hex"), parsed.blobs[dataBlob]);
    });
    return materializeFigFragment(parsed.nodes, parsed.blobs, { images });
  }

  await controller.copy({ ...sourceOptions, selectionIds });
  assert.equal(written.plainText, "Photo card\nCard photo\nClipboard proof\nInstance holder\nPhoto card\nCard photo\nInstance proof");
  const external = await readFragment(written.figmaHtml);
  assert.equal(external.rootIds.length, 2);
  checkCard(external.graph, ...external.rootIds);
  console.log("PASS port -> pinned OpenPencil reader: component, nested instance, source layers, plain text and image SHA-256", cardDigest);

  const previousUndo = view.snapshot().undo;
  const instanceResult = await paste(instanceHtml);
  assert.ok(instanceResult.undoGroupId);
  const pastedRoots = destination.getChildren(destinationPage.id).map(node => node.id);
  assert.equal(pastedRoots.length, 2);
  assert.notEqual(pastedRoots[0], component.id);
  checkCard(destination, ...pastedRoots);
  await controller.copy({
    doc: document(destination, view.snapshot()), pageId: destinationPage.id, selectionIds: pastedRoots,
  });
  const copiedAgain = await readFragment(written.figmaHtml);
  checkCard(copiedAgain.graph, ...copiedAgain.rootIds);
  assert.equal(view.snapshot().undo, "Paste");
  assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
  assert.deepEqual(destination.getChildren(destinationPage.id), []);
  assert.equal(view.snapshot().undo, previousUndo);
  console.log("PASS pinned OpenPencil writer -> port: remapped instance and layer IDs, image SHA-256, re-copy and one-step undo");

  const writtenBeforeCut = written;
  await assert.rejects(controller.cut({ ...sourceOptions, selectionIds: [component.id] }), { code: "UNSUPPORTED_FLAVOR" });
  assert.equal(written, writtenBeforeCut);
  assert.equal(fixture.getNode(instance.id).componentId, component.id);
  await controller.copy({ ...sourceOptions, selectionIds: [holder.id] });
  assert.equal(written.plainText, "Instance holder\nPhoto card\nCard photo\nInstance proof");
  const separate = await readFragment(written.figmaHtml);
  assert.equal(separate.rootIds.length, 1);
  assert.equal(separate.dependencyPageIds.length, 1);
  const [definition] = separate.graph.getChildren(separate.dependencyPageIds[0]);
  checkCard(separate.graph, definition.id, separate.rootIds[0]);

  await paste(await buildFigmaClipboardHTML([holder], fixture));
  assert.equal(destination.getPages().length, 1);
  const [visiblePage, dependencyPage] = destination.getPages(true);
  assert.equal(dependencyPage.internalOnly, true);
  checkCard(destination, destination.getChildren(dependencyPage.id)[0].id, destination.getChildren(visiblePage.id)[0].id);
  assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
  assert.deepEqual(destination.getPages(true).map(node => node.id), [destinationPage.id]);
  assert.deepEqual(destination.getChildren(destinationPage.id), []);
  console.log("PASS instance-only selection carries its definition on a hidden page and undoes both together");

  const parsedInstance = await parseFigmaClipboard(instanceHtml);
  const beforeInvalid = view.snapshot(), imagesBeforeInvalid = [...destination.images];
  for (const [mutate, code] of [
    [change => { delete change.symbolData; }, "MALFORMED_PAYLOAD"],
    [change => { change.symbolData.symbolID = { sessionID: 0, localID: 99999 }; }, "MALFORMED_PAYLOAD"],
    [change => { change.symbolData.uniformScaleFactor = 2; }, "UNSUPPORTED_FLAVOR"],
  ]) {
    const nodes = structuredClone(parsedInstance.nodes);
    mutate(nodes.find(node => node.type === "INSTANCE"));
    await assert.rejects(paste(encodeFigmaClipboard(nodes, parsedInstance.blobs, 1)), { code });
    assert.deepEqual(view.snapshot(), beforeInvalid);
    assert.deepEqual([...destination.images], imagesBeforeInvalid);
    assert.deepEqual(destination.getPages(true).map(node => node.id), [destinationPage.id]);
    assert.equal(controller.getHandleStore("destination").stats().liveCount, 0);
  }
  console.log("PASS missing, dangling and unsupported instance payloads leave graph, assets and undo unchanged");

  const { data } = await figFormat.writeDocument(fixture);
  const { graph: reopened } = await openArchive(data);
  const [reopenedPage] = reopened.getPages();
  const reopenedComponent = reopened.getChildren(reopenedPage.id).find(node => node.type === "COMPONENT");
  const reopenedHolder = reopened.getChildren(reopenedPage.id).find(node => node.name === holder.name);
  assert.ok(reopenedComponent.pluginData.some(entry => entry.pluginId === OPEN_PENCIL_PLUGIN_ID &&
    entry.key === "layoutDirection" && entry.value === "AUTO"));
  const reopenedOptions = {
    doc: document(reopened, { doc: "reopened", page: reopenedPage.id }), pageId: reopenedPage.id,
  };
  for (const selectionIds of [[reopenedComponent.id, reopenedHolder.id], [reopenedHolder.id]]) {
    await controller.copy({ ...reopenedOptions, selectionIds });
    const { graph, rootIds, dependencyPageIds } = await readFragment(written.figmaHtml);
    const [definitionId, holderId] = dependencyPageIds.length
      ? [graph.getChildren(dependencyPageIds[0])[0].id, rootIds[0]] : rootIds;
    checkCard(graph, definitionId, holderId);
  }
  console.log("PASS reopened FIG components and hidden definitions copy with saved default metadata");

  const extraInstances = 128;
  for (let i = 0; i < extraInstances; i++)
    assert.ok(createInstance(fixture, component.id, holder.id, { x: 5, y: 8 }));
  await controller.copy({ ...sourceOptions, selectionIds: [holder.id] });
  const sharedBinary = decodeFigmaHtmlPayload(written.figmaHtml).binary;
  const [sharedSchema, sharedData] = parseFigKiwiChunks(sharedBinary);
  const maxBytes = Math.max(written.figmaHtml.length,
    inflateSync(sharedSchema).length + decompressFigKiwiData(sharedData).length) + 64;
  const shared = new WorkspaceTransferController({ provider, maxBytes });
  const cutSession = bindDocument("shared-photos", fixture);
  const cutView = cutSession.attach("canvas");
  const cutOptions = () => ({
    doc: figTransferDocument({
      graph: fixture, state: cutView.snapshot(), view: cutView,
      handleStore: shared.getHandleStore("shared-photos"),
    }),
    pageId: page.id, selectionIds: [holder.id],
  });
  try {
    const cutNodes = cutOptions().doc.nodes.filter(node => fixture.isWithin(node.id, holder.id));
    assert.throws(() => encodeTransferDocument({ nodes: cutNodes }, { maxBytes }), { code: "PAYLOAD_TOO_LARGE" });
    await shared.copy(cutOptions());
    assert.ok(written.figmaHtml.length <= maxBytes);
    const normalWrite = provider.writeTransfer;
    provider.writeTransfer = async data => {
      await normalWrite(data);
      fixture.updateNode(holder.id, { name: "Changed during write" });
    };
    try {
      await assert.rejects(shared.cut(cutOptions()), { code: "CANCELLED" });
      assert.equal(fixture.getNode(holder.id).name, "Changed during write");
    } finally {
      provider.writeTransfer = normalWrite;
      fixture.updateNode(holder.id, { name: "Instance holder" });
    }
    assert.ok((await shared.cut(cutOptions())).undoGroupId);
    assert.equal(fixture.getNode(holder.id), undefined);
    assert.equal(cutView.apply(cutView.request({ kind: "undo" })).reason, undefined);
    assert.equal(fixture.getChildren(holder.id).length, extraInstances + 1);
    console.log("PASS shared-image Kiwi Cut fits the Copy budget, cancels stale writes and undoes in one step");

    fixture.updateNode(holder.id, { name: "Compressible".repeat(maxBytes) });
    await controller.copy({ ...sourceOptions, selectionIds: [holder.id] });
    const overexpanded = written;
    assert.ok(overexpanded.figmaHtml.length <= maxBytes);
    await assert.rejects(paste(overexpanded.figmaHtml, shared), { code: "PAYLOAD_TOO_LARGE" });
    const beforeOversize = cutView.snapshot();
    for (const action of ["cut", "copy"]) {
      await assert.rejects(shared[action](cutOptions()), { code: "PAYLOAD_TOO_LARGE" });
      assert.equal(written, overexpanded);
      assert.deepEqual(cutView.snapshot(), beforeOversize);
      assert.equal(fixture.getChildren(holder.id).length, extraInstances + 1);
    }
    console.log("PASS overexpanded Kiwi is rejected by Copy, Cut and Paste without changing clipboard or source");
  } finally {
    shared.dispose();
    cutSession.close();
  }
} finally {
  controller.dispose();
  session.close();
}

{
  const graph = new SceneGraph();
  const [page] = graph.getPages();
  const oversized = Uint8Array.from(Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAEAEAAAABCAAAAACUiF+eAAAAGklEQVR4nO3BAQ0AAADCoPdPbQ8HFAAAAPBvEAIAAXV6XuIAAAAASUVORK5CYII=", "base64",
  ));
  const original = { type: "IMAGE", imageHash: computeImageHash(oversized), imageScaleMode: "TILE", scale: 0.5,
    color, opacity: 1, visible: true };
  const solid = { type: "SOLID", color, opacity: 1, visible: true };
  graph.createNode("RECTANGLE", page.id, {
    width: 80, height: 60, fills: [solid, { ...original, visible: false }, original],
  });
  graph.images.set(original.imageHash, oversized);
  const initial = await figFormat.writeDocument(graph);
  const archive = await openArchive(initial.data);
  const node = archive.graph.getChildren(archive.graph.getPages()[0].id)[0];
  const session = bindDocument("media", archive.graph);
  const view = session.attach("canvas");
  const controller = new WorkspaceTransferController({ maxBytes: 256 });
  const store = controller.getHandleStore("media");
  const nodeId = node.id;
  const doc = hooks => figTransferDocument({
    graph: archive.graph, view, state: view.snapshot(), handleStore: store, ...hooks,
  });
  const replacement = Uint8Array.from(Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==", "base64",
  ));
  const mimeType = "image/png", crop = { x: 0.25, y: 0.125, width: 0.75, height: 0.5 };
  const matrix = { m00: 0.75, m01: 0, m02: 0.25, m10: 0, m11: 0.5, m12: 0.125 };
  const readFills = () => archive.graph.getNode(nodeId).fills;
  const originalFills = structuredClone(readFills());
  const fill = () => readFills()[2];
  const edit = (kind, fields) => assert.equal(view.apply(view.request({ kind, ...fields })).reason, undefined);
  const replace = (options = {}, hooks) =>
    controller.replaceImageAsset({ doc: doc(hooks), nodeId, bytes: replacement, mimeType, ...options });
  try {
    edit("select", { ids: [nodeId] });
    const before = view.snapshot();
    const imagesBefore = [...archive.graph.images];
    assert.throws(() => controller.applyImageCrop({ doc: doc(), nodeId, crop: { ...crop, width: 1 } }),
      { code: "MALFORMED_PAYLOAD" });
    for (const [options, code] of [[{ bytes: new Uint8Array() }, "MALFORMED_PAYLOAD"],
      [{ bytes: new Uint8Array(257) }, "PAYLOAD_TOO_LARGE"], [{ bytes: oversized }, "UNSUPPORTED_FLAVOR"],
      [{ mimeType: "image/svg+xml" }, "UNSUPPORTED_FLAVOR"], [{ mimeType: "image/gif" }, "UNSUPPORTED_FLAVOR"],
      [{ signal: AbortSignal.abort() }, "CANCELLED"]]) {
      await assert.rejects(replace(options), { code });
    }
    const refusal = Error("Cannot render media");
    await assert.rejects(replace({}, { validateRaster: async () => { throw refusal; } }), refusal);
    await assert.rejects(replace({}, { validatePage: () => { throw refusal; } }), refusal);
    const abort = new AbortController();
    await assert.rejects(replace({ signal: abort.signal }, {
      decodeImage: async () => abort.abort(),
    }), { code: "CANCELLED" });
    assert.deepEqual(view.snapshot(), before);
    assert.deepEqual(readFills(), originalFills);
    assert.deepEqual([...archive.graph.images], imagesBefore);
    assert.equal(store.stats().totalBytes, 0);

    const cropOptions = { doc: doc(), nodeId, crop };
    const tiled = fill();
    try {
      for (const scale of [0, -1, Infinity, NaN]) {
        tiled.scale = scale;
        await assert.rejects(controller.applyImageCrop(cropOptions), { code: "MALFORMED_PAYLOAD" });
        assert.equal(fill().imageScaleMode, "TILE");
        assert.equal(fill().scale, scale);
        assert.deepEqual(view.snapshot(), before);
        assert.deepEqual([...archive.graph.images], imagesBefore);
      }
    } finally {
      tiled.scale = original.scale;
    }
    assert.ok(await controller.applyImageCrop(cropOptions));
    assert.equal(view.snapshot().undo, "Crop image");
    assert.equal(view.snapshot().revision, before.revision + 1);
    assert.deepEqual(view.snapshot().selection, before.selection);
    assert.deepEqual(readFills(), [
      ...originalFills.slice(0, 2), { ...originalFills[2], imageScaleMode: "CROP", imageTransform: matrix },
    ], "Crop must skip the hidden image fill");
    edit("undo");
    assert.deepEqual(readFills(), originalFills);
    edit("redo");
    assert.deepEqual(fill().imageTransform, matrix);

    const cropped = structuredClone(fill());
    const { handleId, undoGroupId } = await replace();
    const nextHash = computeImageHash(replacement);
    assert.ok(undoGroupId);
    assert.equal(view.snapshot().undo, "Replace image");
    assert.deepEqual(readFills(), [
      ...originalFills.slice(0, 2), { ...cropped, imageHash: nextHash },
    ], "Replacement must skip the hidden image fill");
    assert.throws(() => store.read(handleId), { code: "HANDLE_RELEASED" });
    assert.deepEqual(archive.graph.images.get(nextHash), replacement);
    edit("undo");
    assert.deepEqual(fill(), cropped);
    edit("redo");
    assert.deepEqual(fill(), { ...cropped, imageHash: nextHash });
    const saved = await archive.save();
    const reopened = await openArchive(saved.data);
    const restored = reopened.graph.getChildren(reopened.graph.getPages()[0].id)[0].fills[2];
    assert.equal(restored.imageHash, nextHash);
    assert.equal(restored.imageScaleMode, "CROP");
    assert.equal(restored.scale, original.scale);
    assert.deepEqual(restored.imageTransform, matrix);
    assert.deepEqual(reopened.graph.images.get(nextHash), replacement);
    await replace({ resetCrop: true });
    assert.equal(fill().imageScaleMode, "FILL");
    assert.equal(fill().imageTransform, undefined);
    edit("undo");
    assert.deepEqual(fill(), { ...cropped, imageHash: nextHash });
    console.log("PASS FIG media: crop a 4097px embedded image; reject importing it; one-step undo/redo and FIG reopen");
    console.log("PASS FIG media: crop and replacement skip a hidden first image fill");
    console.log("PASS FIG media: scaled TILE crop keeps its scale through FIG reopen and rejects invalid scales atomically");
  } finally {
    controller.dispose();
    session.close();
  }
}

const fillField = "fills/0/color";
const red = { r: 1, g: 0, b: 0, a: 1 };
const blue = { r: 0, g: 0, b: 1, a: 1 };
function swatch(graph, name, variableId, variableModes = {}) {
  return graph.createNode("RECTANGLE", graph.getPages()[0].id, {
    name, width: 40, height: 30, fills: [{ type: "SOLID", color: red, opacity: 1, visible: true }],
    boundVariables: { [fillField]: variableId }, variableModes,
  });
}

async function withClipboard(source, target, run, validatePage, isWholeLayer) {
  const owner = new WorkspaceTransferController({ provider });
  const sourceSession = bindDocument("source", source);
  const targetSession = source === target ? sourceSession : bindDocument("target", target);
  const sourceView = sourceSession.attach("clipboard");
  const targetView = source === target ? sourceView : targetSession.attach("clipboard");
  const doc = (graph, view, pasteViewport) => figTransferDocument({
    graph, view, state: view.snapshot(), handleStore: owner.getHandleStore(view.snapshot().doc),
    validatePage, isWholeLayer, pasteViewport,
  });
  try {
    await run({
      doc: () => doc(target, targetView),
      view: targetView,
      copy: async nodes => {
        await owner.copy({
          doc: doc(source, sourceView), pageId: sourceView.snapshot().page, selectionIds: nodes.map(node => node.id),
        });
        return written.figmaHtml;
      },
      cut: async nodes => {
        await owner.cut({
          doc: doc(source, sourceView), pageId: sourceView.snapshot().page, selectionIds: nodes.map(node => node.id),
        });
        return written.figmaHtml;
      },
      paste: (html, viewport, pasteInPlace, text) => owner.paste({
        doc: doc(target, targetView, viewport), pageId: targetView.snapshot().page, clipboardData: event(html, text), pasteInPlace,
      }),
    });
  } finally {
    owner.dispose();
    sourceSession.close();
    if (sourceSession !== targetSession) targetSession.close();
  }
}

async function repeatPair() {
  function scene() {
    const graph = new SceneGraph();
    const [page] = graph.getPages();
    const source = graph.createNode("FRAME", page.id, { x: 20, y: 30, width: 400, height: 300 });
    const target = graph.createNode("FRAME", page.id, { x: 480, y: 10, width: 400, height: 300 });
    const pair = [40, 180].map(x => graph.createNode("RECTANGLE", source.id, { x, y: 60 }));
    return { graph, pair, target };
  }
  const reference = scene();
  const editor = createEditor({ graph: reference.graph });
  editor.select(reference.pair.map(node => node.id));
  const { snapshot } = await editor.prepareCopy();
  editor.select([reference.target.id]);
  const { graph, pair, target } = scene();
  function selection(scene, ids) {
    return [...ids].map(id => {
      const { parentId, x, y } = scene.graph.getNode(id);
      const parent = scene.graph.getNode(parentId);
      return [parentId === scene.target.id ? "target" : parent.type, x, y];
    });
  }
  await withClipboard(graph, graph, async ({ copy, paste, view }) => {
    const html = await copy(pair);
    assert.equal(view.apply(view.request({ kind: "select", ids: [target.id] })).reason, undefined);
    for (const expected of [
      [["target", 40, 60], ["target", 180, 60]],
      [["CANVAS", 60, 90], ["CANVAS", 200, 90]],
    ]) {
      await editor.pasteSnapshot(snapshot);
      assert.deepEqual(selection(reference, editor.state.selectedIds), expected);
      await paste(html);
      assert.deepEqual(selection({ graph, target }, view.snapshot().selection), expected);
    }
  });
  editor.dispose();
  console.log("PASS repeated pair Paste targets the page after the first Paste selects two children");
}

async function pasteAfterClearing() {
  function scene(mixed) {
    const graph = new SceneGraph();
    const [page] = graph.getPages();
    const source = graph.createNode("FRAME", page.id, { x: 20, y: 30, width: 400, height: 300 });
    const target = graph.createNode("FRAME", page.id, { x: 480, y: 10, width: 400, height: 300 });
    const pair = [source, mixed ? target : source].map((parent, i) =>
      graph.createNode("RECTANGLE", parent.id, { x: 40 + 140 * i, y: 60, width: 60, height: 30 }));
    return { graph, page, source, target, pair };
  }
  for (const [scenario, parent, x, y] of [
    ["deleted", "page", 60, 90],
    ["live", "source", 40, 60],
    ["moved", "source", 40, -80],
    ["offscreen", "page", 1300, 2285],
    ["selected", "target", 40, 60],
    ["mixed", "page", 60, 90],
  ]) {
    const viewport = scenario === "offscreen"
      ? { x: 1000, y: 2000, width: 800, height: 600 }
      : { x: 0, y: 0, width: 1000, height: 600 };
    const mixed = scenario === "mixed";
    const reference = scene(mixed);
    const local = scene(mixed);
    const { graph, pair } = local;
    const editor = createEditor({ graph: reference.graph, getViewportSize: () => viewport });
    Object.assign(editor.state, { zoom: 1, panX: -viewport.x, panY: -viewport.y });
    editor.select(reference.pair.map(node => node.id));
    const { snapshot } = await editor.prepareCopy();
    assert.ok(snapshot);
    const projectSelection = (scene, ids) => [...ids].map(id => {
      const { parentId, x, y } = scene.graph.getNode(id);
      return [["page", "source", "target"].find(key => scene[key].id === parentId), x, y];
    });
    const expected = [[parent, x, y], [parent, mixed ? 660 : x + 140, mixed ? 70 : y]];
    try {
      await withClipboard(graph, graph, async ({ copy, paste, view }) => {
        const apply = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
        const html = await copy(pair);
        if (scenario === "deleted") {
          reference.graph.deleteNode(reference.source.id);
          apply({ kind: "delete", id: local.source.id });
        }
        if (scenario === "moved") {
          reference.graph.updateNode(reference.source.id, { y: 170 });
          apply({ kind: "move", id: local.source.id, x: 20, y: 170 });
        }
        editor.select(scenario === "selected" ? [reference.target.id] : []);
        const selection = scenario === "selected" ? [local.target.id] : [];
        apply({ kind: "select", ids: selection });
        const original = [...local[parent].childIds];
        await editor.pasteSnapshot(snapshot);
        assert.deepEqual(projectSelection(reference, editor.state.selectedIds), expected, `Core: ${scenario}`);
        await paste(html, viewport);
        const inserted = view.snapshot().selection;
        const actual = projectSelection(local, inserted);
        console.log(`Paste after clearing (${scenario}): ${JSON.stringify(actual)}`);
        assert.deepEqual(actual, expected, `Kiwi: ${scenario}`);
        assert.deepEqual(local[parent].childIds, [...original, ...inserted]);
        apply({ kind: "undo" });
        assert.deepEqual(view.snapshot().selection, selection);
        assert.deepEqual(local[parent].childIds, original);
        assert.ok(inserted.every(id => !graph.getNode(id)));
        apply({ kind: "redo" });
        assert.deepEqual(view.snapshot().selection, inserted);
        assert.deepEqual(local[parent].childIds, [...original, ...inserted]);
      });
    } finally {
      editor.dispose();
    }
  }
  console.log("PASS cleared-selection Paste matches Core for live, deleted, moved, offscreen and mixed sources and selection precedence");
}

async function pastePageContainers() {
  const graph = new SceneGraph();
  const [page] = graph.getPages();
  const frame = graph.createNode("FRAME", page.id, { x: 450, width: 400, height: 300 });
  const section = graph.createNode("SECTION", page.id, { x: 20 });
  const component = graph.createNode("COMPONENT", page.id, { x: 150 });
  const instance = createInstance(graph, component.id, page.id, { x: 280 });
  await withClipboard(graph, graph, async ({ copy, paste, view }) => {
    const apply = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
    for (const source of [section, instance, component]) {
      const html = await copy([source]);
      apply({ kind: "select", ids: [frame.id] });
      const { inserted } = await paste(html);
      const root = inserted.find(node => node.parentId === page.id);
      const check = () => {
        const pasted = graph.getNode(root.id);
        assert.deepEqual([pasted.type, pasted.parentId, view.snapshot().selection],
          [source.type, page.id, [root.id]]);
      };
      check();
      apply({ kind: "undo" });
      assert.deepEqual(view.snapshot().selection, [frame.id]);
      assert.equal(graph.getNode(root.id), undefined);
      apply({ kind: "redo" });
      check();
      apply({ kind: "select", ids: [frame.id] });
      apply({ kind: "select", ids: [root.id] });
    }
  });
  console.log("PASS sections, instances and components remain selectable on Paste and Redo");
}

async function flippedSourceFrame() {
  const graph = new SceneGraph();
  const section = graph.createNode("SECTION", graph.getPages()[0].id, { x: 120, y: 180 });
  const source = graph.createNode("FRAME", section.id, { x: 50, width: 400, height: 300, flipX: true });
  const child = graph.createNode("RECTANGLE", source.id, { x: 40, y: 20, width: 60, height: 30 });
  const page = graph.addPage("Target");
  const target = graph.createNode("FRAME", page.id, { x: 5000, y: 4000, width: 400, height: 300 });
  await withClipboard(graph, graph, async ({ copy, paste, view }) => {
    const html = await copy([child]);
    assert.equal(view.apply(view.request({ kind: "page", id: page.id })).reason, undefined);
    assert.equal(view.apply(view.request({ kind: "select", ids: [target.id] })).reason, undefined);
    await paste(html);
    const [pasted] = graph.getChildren(target.id);
    const placement = () => {
      const { parentId, x, y, flipX } = graph.getNode(pasted.id);
      return [parentId, x, y, flipX];
    };
    assert.deepEqual(placement(), [target.id, 300, 20, true]);
    const move = { kind: "move", id: pasted.id, x: 310, y: 30 };
    assert.equal(view.apply(view.request(move)).reason, undefined);
    assert.deepEqual(placement(), [target.id, 310, 30, true]);
    assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
    assert.deepEqual(placement(), [target.id, 300, 20, true]);
  });
  console.log("PASS cross-page Paste keeps the mirrored offset from a flipped frame in a section");
}

async function existingPageOrder() {
  const scene = names => {
    const graph = new SceneGraph();
    const [page] = graph.getPages();
    for (const name of names) {
      const type = name.replace("EMPTY_", "");
      const node = graph.createNode(type, page.id, { name, width: 40, height: 40 });
      if (name === type && type !== "RECTANGLE") graph.createNode("RECTANGLE", node.id, { width: 10, height: 10 });
    }
    return graph;
  };
  const names = graph => graph.getChildren(graph.getPages()[0].id).map(node => node.name);
  for (const [existing, pasted, expected, cut, refused] of [
    [["RECTANGLE", "FRAME"], "RECTANGLE", ["RECTANGLE", "FRAME", "RECTANGLE"], 2],
    [["RECTANGLE", "FRAME"], "FRAME", ["RECTANGLE", "FRAME", "FRAME"], 2],
    [["RECTANGLE"], "FRAME", ["FRAME", "RECTANGLE"], 0],
    [["RECTANGLE", "FRAME"], "SECTION", ["SECTION", "RECTANGLE", "FRAME"], 0],
    [["RECTANGLE", "FRAME"], "EMPTY_SECTION", ["RECTANGLE", "FRAME", "EMPTY_SECTION"], 2],
    [["RECTANGLE"], "EMPTY_SECTION", ["RECTANGLE", "EMPTY_SECTION"], 1],
    [["COMPONENT_SET", "RECTANGLE", "SECTION"], "RECTANGLE", ["COMPONENT_SET", "RECTANGLE", "SECTION", "RECTANGLE"], 1],
    [["COMPONENT_SET", "RECTANGLE"], "SECTION", ["COMPONENT_SET", "RECTANGLE", "SECTION"], 1],
    [["FRAME", "RECTANGLE"], "SECTION", ["FRAME", "RECTANGLE", "SECTION"], 0, true],
  ]) {
    const source = scene([pasted]), target = scene(existing);
    await withClipboard(source, target, async ({ copy, paste, doc }) => {
      await paste(await copy(source.getChildren(source.getPages()[0].id)));
      assert.deepEqual(names(target), expected, `Paste ${pasted} onto ${existing}`);
      const remove = () => doc().validateRemove([target.getChildren(target.getPages()[0].id)[cut].id]);
      if (refused) assert.throws(remove, { code: "UNSUPPORTED_FLAVOR" });
      else assert.doesNotThrow(remove, `Cut after pasting ${pasted} onto ${existing}`);
    }, undefined, node => node.childIds.length === 0);
  }
  console.log("PASS paste and cut keep the page order the validator requires");
}

async function reopen(archive, verify) {
  const reopened = await openArchive((await archive.save()).data);
  try {
    verify(reopened.graph);
  } finally {
    reopened.close();
  }
}

const archiveOf = async (graph = new SceneGraph()) => openArchive((await figFormat.writeDocument(graph)).data);

async function offscreenPasteModes() {
  const seed = new SceneGraph();
  const [page] = seed.getPages();
  [40, 180].forEach(x => seed.createNode("RECTANGLE", page.id, { x, y: 60, width: 60, height: 30 }));
  const archive = await archiveOf(seed);
  const { graph } = archive;
  const viewport = { x: 1000, y: 2000, width: 800, height: 600 };
  const positions = (scene, ids) => ids.map(id => {
    const { parentId, x, y } = scene.getNode(id);
    return [parentId, x, y];
  });
  const [livePage] = graph.getPages();
  const sourceIds = [...livePage.childIds];
  const original = positions(graph, sourceIds);
  const reference = createEditor({
    graph: seed, getViewportSize: () => ({ width: viewport.width, height: viewport.height }),
  });
  try {
    reference.select(page.childIds);
    const { snapshot } = await reference.prepareCopy();
    reference.select([]);
    Object.assign(reference.state, { zoom: 1, panX: -viewport.x, panY: -viewport.y });
    await reference.pasteSnapshot(snapshot);
    const centered = positions(seed, [...reference.state.selectedIds]).map(([, x, y]) => [livePage.id, x, y]);
    assert.notDeepEqual(centered, original);
    await withClipboard(graph, graph, async ({ copy, paste, view }) => {
      const html = await copy(sourceIds.map(id => graph.getNode(id)));
      const allIds = [...sourceIds], expectedAll = [...original];
      for (const [inPlace, expected] of [[false, centered], [true, original]]) {
        const selected = view.snapshot().selection;
        await paste(html, viewport, inPlace);
        const ids = view.snapshot().selection;
        const mode = inPlace ? "Paste in Place" : "ordinary Paste";
        const check = () => {
          assert.deepEqual(view.snapshot().selection, ids);
          assert.deepEqual(livePage.childIds, [...allIds, ...ids]);
          assert.deepEqual(positions(graph, ids), expected, mode);
        };
        check();
        assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
        assert.deepEqual(view.snapshot().selection, selected);
        assert.deepEqual(livePage.childIds, allIds);
        assert.equal(view.apply(view.request({ kind: "redo" })).reason, undefined);
        check();
        allIds.push(...ids);
        expectedAll.push(...expected);
        console.log("PASS Kiwi offscreen", mode, expected.map(([, x, y]) => [x, y]));
      }
      await reopen(archive, reopened => {
        assert.deepEqual(reopened.getPages()[0].childIds, allIds);
        assert.deepEqual(positions(reopened, allIds), expectedAll);
      });
    });
  } finally {
    reference.dispose();
    archive.close();
  }
}

async function pasteInPlaceOutsideFrame() {
  const graph = new SceneGraph();
  const [page] = graph.getPages();
  const frame = graph.createNode("FRAME", page.id, {
    x: 10000, y: 200, width: 400, height: 300, clipsContent: false,
  });
  const child = graph.createNode("RECTANGLE", frame.id, { x: 40, y: 60, width: 60, height: 30 });
  await withClipboard(graph, graph, async ({ copy, paste, view }) => {
    const apply = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
    const placement = () => view.snapshot().selection.map(id => {
      const { parentId, x, y } = graph.getNode(id);
      return [parentId, x, y];
    });
    const html = await copy([child]);
    const viewport = { x: 0, y: 0, width: 800, height: 600 };
    apply({ kind: "select", ids: [frame.id] });
    await paste(html, undefined, true);
    assert.deepEqual(placement(), [[frame.id, 40, 60]], "copy inside a frame stays in that frame");
    apply({ kind: "undo" });
    graph.updateNode(frame.id, { x: 0 });
    for (const selected of [[frame.id], []]) {
      apply({ kind: "select", ids: selected });
      await paste(html, viewport, true);
      assert.deepEqual(placement(), [[page.id, 10040, 260]], "copy outside a distant frame stays on the page");
      const inserted = view.snapshot().selection;
      apply({ kind: "undo" });
      assert.deepEqual(view.snapshot().selection, selected);
      apply({ kind: "redo" });
      assert.deepEqual(view.snapshot().selection, inserted);
      assert.deepEqual(placement(), [[page.id, 10040, 260]]);
      apply({ kind: "undo" });
    }
    await paste(html, viewport);
    assert.deepEqual(placement(), [[page.id, 370, 285]], "ordinary return still centers on the page");
  });
  console.log("PASS Kiwi Paste in Place keeps contained copies in a frame and distant copies on the page");
}

async function pasteInPlaceAtFrameEdge() {
  const graph = new SceneGraph();
  const [page] = graph.getPages();
  const frame = graph.createNode("FRAME", page.id, { x: 10000.2, y: 200, width: 400, height: 300 });
  const child = graph.createNode("RECTANGLE", frame.id, { x: 340, y: 270, width: 60, height: 30 });
  await withClipboard(graph, graph, async ({ copy, paste, view }) => {
    const html = await copy([child]);
    assert.equal(view.apply(view.request({ kind: "select", ids: [frame.id] })).reason, undefined);
    await paste(html, undefined, true);
    const [id] = view.snapshot().selection;
    const { parentId, x, y } = graph.getNode(id);
    const copiedX = Math.fround(frame.x + child.x);
    assert.ok(copiedX + child.width > frame.x + frame.width);
    assert.equal(parentId, frame.id);
    assert.deepEqual([frame.x + x, frame.y + y], [copiedX, frame.y + child.y]);
  });
  console.log("PASS Kiwi Paste in Place keeps a flush layer inside its frame after rounding");
}

async function sameDocumentVariables() {
  const seed = new SceneGraph();
  const theme = seed.createCollection("Theme");
  const dark = seed.createMode(theme.id, "Dark");
  const token = seed.createVariable("Accent", "COLOR", theme.id, red);
  token.valuesByMode[dark] = blue;
  swatch(seed, "Local accent", token.id, { [theme.id]: dark });
  const archive = await archiveOf(seed);
  try {
    await sameDocumentArchive(archive.graph);
  } finally {
    archive.close();
  }
  console.log("PASS same-document copy preserves binding, explicit mode and original resource IDs");
}

async function sameDocumentArchive(graph) {
  const [theme] = graph.variableCollections.values();
  const [token] = graph.variables.values();
  const [original] = graph.getChildren(graph.getPages()[0].id);
  const reference = new FigmaAPI(graph);
  const modes = (await reference.getNodeByIdAsync(original.id)).explicitVariableModes;
  await withClipboard(graph, graph, async ({ copy, paste, view }) => {
    const { inserted: [copyNode] } = await paste(await copy([original]));
    if (process.argv.includes("--negative-control")) graph.updateNode(copyNode.id, { boundVariables: {} });
    assert.deepEqual(graph.getNode(copyNode.id).boundVariables, original.boundVariables, "same-document binding");
    assert.deepEqual((await reference.getNodeByIdAsync(copyNode.id)).explicitVariableModes, modes, "explicit variable modes");
    assert.equal(Object.keys(modes).length, 1);
    assert.deepEqual([...graph.variables.keys()], [token.id]);
    assert.deepEqual([...graph.variableCollections.keys()], [theme.id]);
    assert.deepEqual(view.resolveVariable(copyNode.id, token.id).value, blue);
  });
}

async function crossDocumentVariables() {
  const source = new SceneGraph();
  const theme = source.createCollection("Library");
  theme.key = "8".repeat(40);
  theme.version = "8:1";
  const token = source.createVariable("Library accent", "COLOR", theme.id, red);
  token.key = "9".repeat(40);
  token.version = "9:1";
  const dark = source.createMode(theme.id, "Dark");
  token.valuesByMode[dark] = blue;
  const original = swatch(source, "Library swatch", token.id, { [theme.id]: dark });
  const verify = (graph, count) => {
    assert.equal(graph.variables.size, 1);
    assert.equal(graph.variableCollections.size, 1);
    const [copy] = graph.variables.values(), [collection] = graph.variableCollections.values();
    assert.deepEqual([copy.key, copy.version, collection.key, collection.version],
      [token.key, token.version, theme.key, theme.version]);
    const { variables } = new FigmaAPI(graph);
    assert.equal(variables.getVariableById(copy.id).remote, true);
    assert.equal(variables.getVariableCollectionById(collection.id).remote, true);
    assert.equal(copy.collectionId, collection.id);
    const layers = graph.getChildren(graph.getPages()[0].id);
    assert.equal(layers.length, count);
    const mode = collection.modes.find(({ name }) => name === "Dark").modeId;
    for (const node of layers) {
      assert.deepEqual(node.boundVariables, { [fillField]: copy.id });
      assert.deepEqual(node.variableModes, { [collection.id]: mode });
    }
    assert.deepEqual(copy.valuesByMode[mode], blue);
  };
  const archive = await archiveOf();
  const target = archive.graph;
  let refuse = true;
  try {
    await withClipboard(source, target, async ({ copy, paste, view }) => {
      const fromPort = await copy([original]);
      const fromCore = await buildFigmaClipboardHTML([original], source);
      assert.notEqual(fromPort, fromCore);
      const reference = new SceneGraph();
      const { nodes, blobs } = await parseFigmaClipboard(fromCore);
      for (let i = 0; i < 2; i++)
        importClipboardNodes(nodes, reference, reference.getPages()[0].id, 0, 0, blobs);
      verify(reference, 2);
      await assert.rejects(paste(fromPort), /Refused page/);
      assert.equal(target.variables.size + target.variableCollections.size, 0);
      assert.equal(target.getChildren(target.getPages()[0].id).length, 0);
      refuse = false;
      await paste(fromPort);
      verify(target, 1);
      await paste(fromCore);
      verify(target, 2);
      assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
      verify(target, 1);
      assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
      assert.equal(target.variables.size + target.variableCollections.size, 0, "undo removes imported resources");
      assert.equal(view.apply(view.request({ kind: "redo" })).reason, undefined);
      assert.equal(view.apply(view.request({ kind: "redo" })).reason, undefined);
      verify(target, 2);
    }, () => {
      if (refuse) throw Error("Refused page");
    });
    await reopen(archive, graph => verify(graph, 2));
  } finally {
    archive.close();
  }
  console.log("PASS port and Core Kiwi paste share one remote variable and collection through rollback, undo, redo and FIG reopen");
}

async function unresolvedClipboardVariables() {
  const source = new SceneGraph();
  const theme = source.createCollection("Diagnostics");
  const create = name => source.createVariable(name, "COLOR", theme.id, blue);
  const cycle = create("Cycle"), leg = create("Cycle leg"), missing = create("Missing"), deleted = create("Deleted alias");
  const removed = source.createCollection("Removed");
  const removedTarget = source.createVariable("Removed target", "COLOR", removed.id, blue);
  const absent = "3000:301";
  for (const [variable, id] of [[cycle, leg.id], [leg, cycle.id], [missing, absent], [deleted, removedTarget.id]])
    variable.valuesByMode[theme.defaultModeId] = { aliasId: id };
  source.deleteCollection(removed.id);
  const layers = [cycle, missing, deleted].map(token => swatch(source, token.name, token.id));
  const archive = await archiveOf();
  const target = archive.graph;
  const verify = (graph, view) => {
    const variables = new Map([...graph.variables.values()].map(variable => [variable.name, variable]));
    for (const [name, alias, diagnostic] of [
      ["Cycle", variables.get("Cycle leg").id, { code: "cycle", variableId: variables.get("Cycle").id }],
      ["Missing", absent, { code: "missing-variable", variableId: absent }],
      ["Deleted alias", variables.get("Removed target").id, undefined],
    ]) {
      const node = graph.getChildren(graph.getPages()[0].id).find(node => node.name === name);
      const token = variables.get(name);
      assert.deepEqual(node.boundVariables, { [fillField]: token.id }, name);
      const collection = graph.variableCollections.get(token.collectionId);
      assert.deepEqual(token.valuesByMode[collection.defaultModeId], { aliasId: alias }, name);
      const resolved = view.resolveVariable(node.id, token.id);
      assert.deepEqual(resolved.unresolved, diagnostic, name);
      if (!diagnostic) assert.deepEqual(resolved.value, blue, name);
    }
    const removedToken = variables.get("Removed target");
    assert.equal(removedToken.deleted, true);
    assert.equal(graph.variableCollections.get(removedToken.collectionId).deleted, true);
  };
  try {
    await withClipboard(source, target, async ({ copy, paste, view }) => {
      await paste(await copy(layers));
      verify(target, view);
    });
    await reopen(archive, graph => {
      const session = bindDocument("reopened", graph);
      try {
        verify(graph, session.attach("clipboard"));
      } finally {
        session.close();
      }
    });
  } finally {
    archive.close();
  }
  console.log("PASS cyclic and missing aliases diagnose, and deleted collection stays linked, through paste and FIG reopen");
}

async function vectorAndIconClipboard() {
  const source = new SceneGraph();
  const [sourcePage] = source.getPages();
  const icon = placeIcon(source, sourcePage.id, {
    prefix: "lucide", name: "check", width: 24, height: 24,
    paths: [{
      vectorNetwork: {
        vertices: [{ x: 4, y: 12 }, { x: 9, y: 17 }, { x: 20, y: 6 }],
        segments: [
          { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
          { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
        ],
        regions: [],
      },
      fills: [],
      strokes: [{
        type: "SOLID", color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true,
        weight: 2, align: "CENTER", cap: "ROUND", join: "ROUND", dashPattern: [4, 2],
      }],
      tint: ["stroke"],
    }, {
      vectorNetwork: {
        vertices: [{ x: 5, y: 20 }, { x: 19, y: 20 }],
        segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
        regions: [],
      },
      fills: [],
      strokes: [{
        type: "SOLID", color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true,
        weight: 2, align: "CENTER", cap: "ROUND", join: "ROUND",
      }],
      tint: ["stroke"],
    }],
  }, { size: 24, color: BLACK, overrides: { x: 40, y: 60 } });
  const iconChildren = source.getChildren(icon.id);
  assert.equal(iconChildren[1].height, 0, "horizontal icon stroke has zero height");

  const curve = source.createNode("VECTOR", sourcePage.id, {
    name: "Curve", x: 100, y: 60, width: 40, height: 20,
    fills: [{ type: "SOLID", color: { r: 0.2, g: 0.5, b: 0.9, a: 1 }, opacity: 1, visible: true }],
    strokes: [{
      type: "SOLID", color: { r: 0.1, g: 0.1, b: 0.1, a: 1 }, opacity: 1, visible: true,
      weight: 2, align: "CENTER", cap: "SQUARE", join: "BEVEL", dashPattern: [3, 1],
    }],
    strokeMiterLimit: 8,
    vectorNetwork: {
      vertices: [
        { x: 0, y: 20, strokeCap: "ROUND", strokeJoin: "ROUND", cornerRadius: 2, handleMirroring: "ANGLE_AND_LENGTH" },
        { x: 20, y: 0 },
        { x: 40, y: 20 },
      ],
      segments: [
        { start: 0, end: 1, tangentStart: { x: 5, y: -10 }, tangentEnd: { x: -5, y: 0 } },
        { start: 1, end: 2, tangentStart: { x: 5, y: 0 }, tangentEnd: { x: -5, y: -10 } },
        { start: 2, end: 0, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
      ],
      regions: [{ windingRule: "EVENODD", loops: [[0, 1, 2]] }],
    },
  });

  const verifyIcon = (graph, node) => {
    assert.equal(node.type, "FRAME");
    assert.deepEqual(readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.icon),
      readPluginData(icon.pluginData, OPEN_PENCIL_PLUGIN_DATA.icon));
    const [check, bar] = graph.getChildren(node.id);
    assert.equal(check.type, "VECTOR");
    assert.equal(check.horizontalConstraint, "SCALE");
    assert.equal(check.verticalConstraint, "SCALE");
    assert.equal(check.strokeCap, "ROUND");
    assert.equal(check.strokeJoin, "ROUND");
    assert.deepEqual(check.dashPattern, [4, 2]);
    assert.deepEqual(readPluginData(check.pluginData, OPEN_PENCIL_PLUGIN_DATA.iconTint),
      readPluginData(iconChildren[0].pluginData, OPEN_PENCIL_PLUGIN_DATA.iconTint));
    assert.deepEqual(check.vectorNetwork.vertices.map(({ x, y }) => [x, y]), [[0, 6], [5, 11], [16, 0]]);
    assert.equal(bar.type, "VECTOR");
    assert.equal(bar.width, 14);
    assert.equal(bar.height, 0);
  };
  const verifyCurve = node => {
    assert.equal(node.type, "VECTOR");
    assert.equal(node.strokeCap, "SQUARE");
    assert.equal(node.strokeJoin, "BEVEL");
    assert.deepEqual(node.dashPattern, [3, 1]);
    assert.equal(node.strokeMiterLimit, 8);
    assert.equal(node.vectorNetwork.vertices[0].cornerRadius, 2);
    assert.equal(node.vectorNetwork.vertices[0].handleMirroring, "ANGLE_AND_LENGTH");
    assert.deepEqual(node.vectorNetwork.segments[0].tangentStart, { x: 5, y: -10 });
    assert.deepEqual(node.vectorNetwork.regions, [{ windingRule: "EVENODD", loops: [[0, 1, 2]] }]);
  };

  const archive = await archiveOf();
  const target = archive.graph;
  const [targetPage] = target.getPages();
  const container = target.createNode("FRAME", targetPage.id, { name: "Host", x: 10, y: 10, width: 200, height: 120 });
  const tile = target.createNode("RECTANGLE", container.id, { name: "Host tile", width: 20, height: 20 });
  const inset = target.createNode("FRAME", container.id, { name: "Inset", x: 140, y: 70, width: 50, height: 40 });
  target.createNode("RECTANGLE", inset.id, { width: 12, height: 12 });
  try {
    // 1. Port -> pinned OpenPencil reader & pinned OpenPencil writer -> port, plus Undo/Redo & FIG reopen.
    await withClipboard(source, target, async ({ copy, paste, view }) => {
      const fromPort = await copy([icon, curve]);
      const fromCore = await buildFigmaClipboardHTML([icon, curve], source);

      const coreTarget = new SceneGraph();
      const parsed = await parseFigmaClipboard(fromPort);
      assert.ok(parsed);
      importClipboardNodes(parsed.nodes, coreTarget, coreTarget.getPages()[0].id, 0, 0, parsed.blobs);
      const [coreIcon, coreCurve] = coreTarget.getChildren(coreTarget.getPages()[0].id);
      verifyIcon(coreTarget, coreIcon);
      verifyCurve(coreCurve);

      await paste(fromCore);
      const [, pastedIcon, pastedCurve] = target.getChildren(targetPage.id);
      assert.deepEqual(view.snapshot().selection, [pastedIcon.id, pastedCurve.id]);
      verifyIcon(target, pastedIcon);
      verifyCurve(pastedCurve);
      assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
      assert.equal(target.getChildren(targetPage.id).length, 1);
      assert.equal(view.apply(view.request({ kind: "redo" })).reason, undefined);
      verifyIcon(target, target.getNode(pastedIcon.id));
      verifyCurve(target.getNode(pastedCurve.id));
    });

    // 2. Same-document selection precedence: icons and vectors paste into a selected plain frame.
    await withClipboard(target, target, async ({ copy, cut, paste, view }) => {
      const select = (...ids) => assert.equal(view.apply(view.request({ kind: "select", ids })).reason, undefined);
      const [, liveIcon, liveCurve] = target.getChildren(targetPage.id);
      const iconHtml = await copy([liveIcon]);
      const curveHtml = await copy([liveCurve]);
      assert.equal(view.apply(view.request({ kind: "select", ids: [container.id] })).reason, undefined);
      const { inserted: [nestedIcon] } = await paste(iconHtml);
      assert.equal(target.getNode(nestedIcon.id).parentId, container.id, "placed icon pastes into selected frame");
      assert.deepEqual(view.snapshot().selection, [nestedIcon.id]);

      // Copying and pasting while a placed icon is selected must keep the copy on the page as a sibling,
      // never nested inside the original icon frame.
      assert.equal(view.apply(view.request({ kind: "select", ids: [liveIcon.id] })).reason, undefined);
      const { inserted: [siblingIcon] } = await paste(iconHtml);
      assert.equal(target.getNode(siblingIcon.id).parentId, targetPage.id, "pasting while a placed icon is selected stays on page");
      assert.equal(target.getChildren(liveIcon.id).length, 2, "original placed icon keeps only its vector children");
      verifyIcon(target, target.getNode(liveIcon.id));
      verifyIcon(target, target.getNode(siblingIcon.id));

      assert.equal(view.apply(view.request({ kind: "select", ids: [container.id] })).reason, undefined);
      const { inserted: [nestedCurve] } = await paste(curveHtml);
      assert.equal(target.getNode(nestedCurve.id).parentId, container.id, "VECTOR pastes into the selected plain frame");
      assert.deepEqual(view.snapshot().selection, [nestedCurve.id]);
      verifyCurve(target.getNode(nestedCurve.id));
      assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
      assert.equal(target.getNode(nestedCurve.id), undefined);
      assert.equal(view.apply(view.request({ kind: "redo" })).reason, undefined);
      assert.deepEqual(view.snapshot().selection, [nestedCurve.id]);
      select();
      select(nestedCurve.id);
      assert.deepEqual(view.snapshot().selection, [nestedCurve.id]);
      const before = view.snapshot();
      const clipboard = written;
      const ids = () => target.getChildren(container.id).map(node => node.id);
      const order = [tile.id, inset.id, nestedIcon.id, nestedCurve.id];
      assert.deepEqual(ids(), order);
      target.updateNode(container.id, { locked: true });
      await assert.rejects(cut([nestedCurve]), { code: "UNSUPPORTED_FLAVOR" });
      assert.equal(written, clipboard);
      assert.deepEqual(ids(), order);
      assert.equal(view.snapshot().revision, before.revision);
      target.updateNode(container.id, { locked: false });
      const cutHtml = await cut([nestedCurve]);
      assert.deepEqual(ids(), order.slice(0, -1));
      assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
      assert.deepEqual(ids(), order);
      assert.equal(view.apply(view.request({ kind: "redo" })).reason, undefined);
      select(container.id);
      const { inserted: [returnedCurve] } = await paste(cutHtml);
      assert.equal(target.getNode(returnedCurve.id).parentId, container.id);
      verifyCurve(target.getNode(returnedCurve.id));
    });

    // 3. Same-document Cut + Paste + Undo/Redo on placed icon and standalone VECTOR.
    await withClipboard(target, target, async ({ cut, paste, view }) => {
      const [, liveIcon, liveCurve] = target.getChildren(targetPage.id);
      const beforeCount = target.getChildren(targetPage.id).length;
      const cutHtml = await cut([liveIcon, liveCurve]);
      assert.equal(target.getChildren(targetPage.id).length, beforeCount - 2);
      assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
      assert.equal(target.getChildren(targetPage.id).length, beforeCount);
      assert.equal(view.apply(view.request({ kind: "redo" })).reason, undefined);
      assert.equal(target.getChildren(targetPage.id).length, beforeCount - 2);
      await paste(cutHtml);
      assert.equal(target.getChildren(targetPage.id).length, beforeCount);
      const [cutPastedIcon, cutPastedCurve] = view.snapshot().selection.map(id => target.getNode(id));
      verifyIcon(target, cutPastedIcon);
      verifyCurve(cutPastedCurve);
    });

    await reopen(archive, graph => {
      const [page] = graph.getPages();
      const children = graph.getChildren(page.id);
      const reopenedHost = children.find(node => node.name === "Host");
      const hostChildren = graph.getChildren(reopenedHost.id);
      verifyIcon(graph, hostChildren.find(node => node.name === "check"));
      const nestedCurve = hostChildren.find(node => node.name === "Curve");
      verifyCurve(nestedCurve);
      const reopened = bindDocument("reopened-vector-frame", graph);
      try {
        const view = reopened.attach("clipboard");
        assert.equal(view.apply(view.request({ kind: "select", ids: [nestedCurve.id] })).reason, undefined);
        assert.deepEqual(view.snapshot().selection, [nestedCurve.id]);
      } finally {
        reopened.close();
      }
      verifyIcon(graph, children.find(node => node.name === "check"));
      verifyCurve(children.find(node => node.name === "Curve"));
    });

    // 4. Negative controls: unknown pluginData alongside icon, malformed icon JSON, malformed gradient stroke, out-of-range segment index.
    const badScene = new SceneGraph();
    const [badPage] = badScene.getPages();
    const unknownPluginIcon = placeIcon(badScene, badPage.id, {
      prefix: "lucide", name: "dot", width: 24, height: 24,
      paths: [{
        vectorNetwork: { vertices: [{ x: 12, y: 12 }, { x: 12, y: 12 }], segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }], regions: [] },
        fills: [], strokes: [{ type: "SOLID", color: BLACK, opacity: 1, visible: true, weight: 2, align: "CENTER", cap: "ROUND" }], tint: ["stroke"],
      }],
    }, { size: 24, color: BLACK });
    badScene.updateNode(unknownPluginIcon.id, {
      pluginData: [...unknownPluginIcon.pluginData, { pluginId: "other-plugin", key: "extra", value: "1" }],
    });
    const malformedIcon = badScene.createNode("FRAME", badPage.id, {
      width: 24, height: 24,
      pluginData: [{ pluginId: OPEN_PENCIL_PLUGIN_ID, key: OPEN_PENCIL_PLUGIN_DATA.icon.key, value: "{bad" }],
    });
    const gradientStroke = badScene.createNode("VECTOR", badPage.id, {
      width: 20, height: 20,
      strokes: [{ type: "GRADIENT_LINEAR", color: BLACK, opacity: 1, visible: true, weight: 2, align: "CENTER" }],
    });
    const badNetwork = badScene.createNode("VECTOR", badPage.id, {
      width: 20, height: 20,
      vectorNetwork: {
        vertices: [{ x: 0, y: 0 }],
        segments: [{ start: 0, end: 5, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
        regions: [],
      },
    });
    await withClipboard(badScene, badScene, async ({ copy }) => {
      await assert.rejects(copy([unknownPluginIcon]), { code: "UNSUPPORTED_FLAVOR" });
      await assert.rejects(copy([malformedIcon]), { code: "MALFORMED_PAYLOAD" });
      await assert.rejects(copy([gradientStroke]), { code: "MALFORMED_PAYLOAD" });
      await assert.rejects(copy([badNetwork]), { code: "MALFORMED_PAYLOAD" });
    });
  } finally {
    archive.close();
  }
  console.log("PASS placed icons and VECTOR layers round-trip through port/Core Kiwi, mixed frame placement, Cut/Paste, Undo/Redo, locked refusal and FIG reopen");
}

async function paintedStrokeClipboard() {
  const source = new SceneGraph();
  source.documentColorSpace = "display-p3";
  const [sourcePage] = source.getPages();
  const geometry = { weight: 6, align: "INSIDE", cap: "ROUND", join: "BEVEL", dashPattern: [8, 4] };
  const gradientTransform = { m00: 0.75, m01: 0.125, m02: 0.25, m10: -0.25, m11: 1, m12: 0 };
  const gradientStops = [
    { position: 0, color: { r: 1, g: 0.25, b: 0, a: 1 } },
    { position: 0.75, color: { r: 0, g: 0.5, b: 1, a: 0.5 } },
    { position: 1, color: { r: 0.25, g: 0, b: 0.5, a: 1 } },
  ];
  const imageTransform = { m00: 0.5, m01: 0, m02: 0.125, m10: 0, m11: 0.75, m12: 0.25 };
  const image = { type: "IMAGE", color: BLACK, visible: true, opacity: 0.75,
    imageHash, imageScaleMode: "CROP", imageTransform };
  const fitImage = { ...image, imageScaleMode: "FIT", imageTransform: undefined };
  const tileImage = { ...fitImage, imageScaleMode: "TILE", scale: 0.5 };
  const tileFill = { ...tileImage, scale: 1.25 };
  const gradients = ["GRADIENT_LINEAR", "GRADIENT_RADIAL", "GRADIENT_ANGULAR", "GRADIENT_DIAMOND"];
  const roots = gradients.map((type, index) => {
    const paint = { type, color: BLACK, visible: true, opacity: 0.625, gradientStops, gradientTransform };
    return source.createNode("RECTANGLE", sourcePage.id, { name: type, x: index * 100,
      width: 80, height: 70, fills: index ? [] : [paint], strokes: [{ ...paint, ...geometry }] });
  });
  const imageStroke = source.createNode("RECTANGLE", sourcePage.id, { name: "Image stroke", x: 400,
    width: 80, height: 70, fills: [], strokes: [{ ...image, ...geometry }] });
  const sharedImage = source.createNode("RECTANGLE", sourcePage.id, { name: "Shared image", x: 500,
    width: 80, height: 70, fills: [image], strokes: [{ ...fitImage, ...geometry }] });
  const tiledImage = source.createNode("RECTANGLE", sourcePage.id, { name: "Tiled image", x: 600,
    width: 80, height: 70, fills: [tileFill], strokes: [{ ...tileImage, ...geometry }] });
  roots.push(imageStroke, sharedImage, tiledImage);
  source.images.set(imageHash, png);

  function verify(graph, nodes, expectedStops) {
    assert.deepEqual(nodes.map(node => node.name), roots.map(node => node.name));
    nodes.forEach((node, index) => {
      const [stroke] = node.strokes;
      assert.equal(node.strokes.length, 1);
      for (const [key, value] of Object.entries(geometry)) assert.deepEqual(stroke[key], value);
      if (index < gradients.length) {
        for (const paint of [stroke, ...node.fills]) {
          assert.equal(paint.type, gradients[index]);
          assert.equal(paint.opacity, 0.625);
          assert.equal(paint.visible, true);
          assert.deepEqual(paint.gradientTransform, gradientTransform);
          assert.deepEqual(paint.gradientStops.map(stop => stop.position), gradientStops.map(stop => stop.position));
          for (const [i, stop] of paint.gradientStops.entries())
            for (const channel of ["r", "g", "b", "a"])
              assert.ok(Math.abs(stop.color[channel] - expectedStops[i][channel]) < 0.00001,
                `${paint.type} stop ${i} ${channel}: ${stop.color[channel]} != ${expectedStops[i][channel]}`);
        }
        assert.equal(node.fills.length, index ? 0 : 1);
      } else {
        for (const paint of [stroke, ...node.fills]) {
          const expected = node.name === tiledImage.name ? (paint === stroke ? tileImage : tileFill) :
            paint === stroke && node.name === sharedImage.name ? fitImage : image;
          for (const [key, value] of Object.entries(expected)) assert.deepEqual(paint[key], value);
          assert.deepEqual(graph.images.get(paint.imageHash), png);
        }
        assert.equal(node.fills.length, node.name === imageStroke.name ? 0 : 1);
      }
    });
    assert.deepEqual([...graph.images.keys()], [imageHash]);
  }

  const archive = await archiveOf();
  const target = archive.graph;
  const [page] = target.getPages();
  const initialColors = gradientStops.map(stop => stop.color);
  const toSrgb = initialColors.map(color => convertColor(color, "display-p3", "srgb", "map"));
  const layers = () => target.getChildren(page.id);
  try {
    await withClipboard(source, target, async ({ copy, cut, paste, view }) => {
      const parsed = await parseFigmaClipboard(await copy(roots));
      const images = new Map(), indexes = [];
      forEachImageReference(parsed.nodes, ({ hash, dataBlob }) => {
        indexes.push(dataBlob);
        images.set(Buffer.from(hash).toString("hex"), parsed.blobs[dataBlob]);
      });
      assert.equal(indexes.length, 5);
      assert.ok(Number.isInteger(indexes[0]));
      assert.equal(new Set(indexes).size, 1);
      const core = materializeFigFragment(parsed.nodes, parsed.blobs, { images });
      assert.equal(core.graph.documentColorSpace, "display-p3");
      verify(core.graph, core.rootIds.map(id => core.graph.getNode(id)), initialColors);

      const external = await buildFigmaClipboardHTML(roots, source);
      const { meta, binary } = decodeFigmaHtmlPayload(external);
      const [schema, data] = parseFigKiwiChunks(binary);
      const codec = compileSchemaTables(decodeBinarySchema(inflateSync(schema)), undefined, { preserveUnknownEnums: true });
      const definition = codec.definition("Message");
      const message = codec.decode(definition, new ByteBuffer(decompressFigKiwiData(data)));
      const encode = value => {
        const buffer = new ByteBuffer();
        codec.encode(definition, value, buffer);
        return wrapFigmaClipboardHtml({ meta, binary: buildFigKiwi(schema, buffer.toUint8Array()) });
      };
      const retagged = structuredClone(message);
      retagged.nodeChanges.find(node => node.name === imageStroke.name).strokePaints[0].image.hash =
        new Uint8Array(20).fill(17);
      await paste(encode(retagged));
      verify(target, layers(), toSrgb);
      assert.deepEqual(view.snapshot().selection, layers().map(node => node.id));
      assert.equal(view.snapshot().undo, "Paste");

      const before = view.snapshot(), beforeNodes = structuredClone([...target.nodes]);
      const beforeImages = structuredClone([...target.images]);
      for (const field of ["strokePaints", "fillPaints"]) {
        for (const scale of [0, -1, Infinity, NaN]) {
          const invalid = structuredClone(message);
          invalid.nodeChanges.find(node => node.name === tiledImage.name)[field][0].scale = scale;
          await assert.rejects(paste(encode(invalid)), { code: "MALFORMED_PAYLOAD" }, `${field}: ${scale}`);
          assert.deepEqual(view.snapshot(), before);
          assert.deepEqual([...target.nodes], beforeNodes);
          assert.deepEqual([...target.images], beforeImages);
        }
      }
      for (const [name, mutate, code] of [
        [gradients[0], paint => { paint.stops[0].position = Infinity; }, "MALFORMED_PAYLOAD"],
        [gradients[1], paint => { paint.stops[0].color.r = NaN; }, "MALFORMED_PAYLOAD"],
        [gradients[2], paint => { delete paint.transform; }, "MALFORMED_PAYLOAD"],
        [gradients[3], paint => { paint.transform.m12 = Infinity; }, "MALFORMED_PAYLOAD"],
        [gradients[3], paint => { paint.stops = []; }, "MALFORMED_PAYLOAD"],
        [imageStroke.name, paint => { delete paint.image.dataBlob; }, "MALFORMED_PAYLOAD"],
        [imageStroke.name, paint => { paint.image.dataBlob = message.blobs.length; }, "MALFORMED_PAYLOAD"],
        [imageStroke.name, (paint, value) => {
          paint.image.dataBlob = value.blobs.length;
          value.blobs.push({ bytes: new Uint8Array([0, 1, 2]) });
        }, "MALFORMED_PAYLOAD"],
        [imageStroke.name, paint => { paint.imageScaleMode = 127; }, "MALFORMED_PAYLOAD"],
        [imageStroke.name, paint => { paint.transform.m00 = NaN; }, "MALFORMED_PAYLOAD"],
        [imageStroke.name, paint => { paint.rotation = 90; }, "UNSUPPORTED_FLAVOR"],
      ]) {
        const invalid = structuredClone(message);
        mutate(invalid.nodeChanges.find(node => node.name === name).strokePaints[0], invalid);
        const fallback = code === "MALFORMED_PAYLOAD" ? "Must not replace invalid content" : undefined;
        await assert.rejects(paste(encode(invalid), undefined, false, fallback), { code }, `${name}: ${mutate}`);
        assert.deepEqual(view.snapshot(), before);
        assert.deepEqual([...target.nodes], beforeNodes);
        assert.deepEqual([...target.images], beforeImages);
      }

      const clipboard = written;
      tiledImage.strokes[0].scale = Number.MIN_VALUE;
      await assert.rejects(copy(roots), { code: "MALFORMED_PAYLOAD" });
      await assert.rejects(cut(roots), { code: "MALFORMED_PAYLOAD" });
      assert.deepEqual(source.getChildren(sourcePage.id).map(node => node.id), roots.map(node => node.id));
      assert.equal(written, clipboard);
      tiledImage.strokes[0].scale = tileImage.scale;
      source.images.delete(imageHash);
      await assert.rejects(cut(roots), { code: "MALFORMED_PAYLOAD" });
      assert.deepEqual(source.getChildren(sourcePage.id), roots);
      assert.equal(written, clipboard);
      source.images.set(imageHash, png);
      await paste(await cut(roots));
      assert.deepEqual(source.getChildren(sourcePage.id), []);
      verify(target, layers().slice(roots.length), toSrgb);
      for (const kind of ["undo", "redo"]) {
        assert.equal(view.apply(view.request({ kind })).reason, undefined);
        assert.equal(layers().length, roots.length * (kind === "undo" ? 1 : 2));
      }
      verify(target, layers().slice(roots.length), toSrgb);
    });
    await reopen(archive, graph => verify(graph, graph.getChildren(graph.getPages()[0].id).slice(roots.length), toSrgb));

    const p3 = new SceneGraph();
    p3.documentColorSpace = "display-p3";
    await withClipboard(target, p3, async ({ copy, paste }) => {
      await paste(await copy(layers().slice(0, roots.length)));
      verify(p3, p3.getChildren(p3.getPages()[0].id),
        toSrgb.map(color => convertColor(color, "srgb", "display-p3", "map")));
    });
  } finally {
    archive.close();
  }
  console.log("PASS painted strokes: four gradients, scaled TILE fills and strokes, shared assets, two color profiles, Cut/Paste, Undo/Redo, FIG reopen and atomic refusals");
}

async function shadowClipboard(type) {
  const source = new SceneGraph();
  source.documentColorSpace = "display-p3";
  const [sourcePage] = source.getPages();
  const plain = source.createNode("RECTANGLE", sourcePage.id, { name: "Plain", width: 80, height: 70 });
  const shadow = { type, color: { r: 0.75, g: 0.25, b: 0.5, a: 0.625 },
    offset: { x: -4, y: 8 }, radius: 6, spread: -2, visible: true, blendMode: "MULTIPLY",
    showShadowBehindNode: false };
  const effects = type === "INNER_SHADOW"
    ? [{ ...shadow, type: "DROP_SHADOW", visible: false }, shadow]
    : [shadow];
  const shadowed = source.createNode("RECTANGLE", sourcePage.id, {
    name: "Shadowed", x: 100, width: 80, height: 70, effects,
  });
  const roots = [plain, shadowed];
  const archive = await archiveOf();
  const target = archive.graph;
  const layers = graph => graph.getChildren(graph.getPages()[0].id);
  const toSrgb = convertColor(shadow.color, "display-p3", "srgb", "map");
  const verify = (nodes, expectedColor) => {
    assert.deepEqual(nodes.map(node => [node.name, node.type]), [["Plain", "RECTANGLE"], ["Shadowed", "RECTANGLE"]]);
    assert.deepEqual(nodes[0].effects, []);
    assert.equal(nodes[1].effects.length, effects.length, "editable shadows survive transfer");
    for (const [index, { color, ...fields }] of nodes[1].effects.entries()) {
      assert.deepEqual({ ...fields, color: shadow.color }, effects[index], "shadow fields and order survive transfer");
      for (const channel of ["r", "g", "b", "a"]) assert.ok(Math.abs(color[channel] - expectedColor[channel]) < 1e-6);
    }
  };
  try {
    await withClipboard(source, target, async ({ copy, cut, paste, view }) => {
      const copied = await copy(roots);
      const parsed = await parseFigmaClipboard(copied);
      const core = materializeFigFragment(parsed.nodes, parsed.blobs);
      assert.equal(core.graph.documentColorSpace, "display-p3");
      verify(core.rootIds.map(id => core.graph.getNode(id)), shadow.color);

      const external = await buildFigmaClipboardHTML(roots, source);
      await paste(external);
      verify(layers(target), toSrgb);
      assert.equal(view.snapshot().undo, "Paste");
      assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
      assert.deepEqual(layers(target), []);
      assert.equal(view.snapshot().undo, null);

      const { meta, binary } = decodeFigmaHtmlPayload(external);
      const [schema, data] = parseFigKiwiChunks(binary);
      const codec = compileSchemaTables(decodeBinarySchema(inflateSync(schema)), undefined, { preserveUnknownEnums: true });
      const definition = codec.definition("Message");
      const message = codec.decode(definition, new ByteBuffer(decompressFigKiwiData(data)));
      const encode = mutate => {
        const invalid = structuredClone(message);
        const node = invalid.nodeChanges.find(node => node.name === shadowed.name);
        mutate(node.effects.at(-1), node);
        const buffer = new ByteBuffer();
        codec.encode(definition, invalid, buffer);
        return wrapFigmaClipboardHtml({ meta, binary: buildFigKiwi(schema, buffer.toUint8Array()) });
      };
      const before = view.snapshot(), beforeNodes = structuredClone([...target.nodes]);
      for (const [mutate, code] of [
        [effect => { effect.blurOpType = "PROGRESSIVE"; }, "UNSUPPORTED_CONTENT"],
        [effect => { effect.radiusVar = {}; }, "UNSUPPORTED_CONTENT"],
        [(_effect, node) => { node.styleIdForEffect = { guid: { sessionID: 9, localID: 1 } }; }, "UNSUPPORTED_CONTENT"],
        [(_effect, node) => { node.styleIdForEffect = { assetRef: { key: "effect-style" } }; }, "UNSUPPORTED_CONTENT"],
        [effect => { effect.radius = -1; }, "MALFORMED_PAYLOAD"],
        [effect => { effect.offset.y = Infinity; }, "MALFORMED_PAYLOAD"],
        [effect => { effect.color.a = NaN; }, "MALFORMED_PAYLOAD"],
        [effect => { effect.blendMode = 127; }, "MALFORMED_PAYLOAD"],
      ]) {
        await assert.rejects(paste(encode(mutate), undefined, false, "Must not replace refused layers"), { code });
        assert.deepEqual(view.snapshot(), before);
        assert.deepEqual([...target.nodes], beforeNodes);
      }
      await paste(encode((effect, node) => {
        for (const key of Object.keys(effect)) if (key !== "type") delete effect[key];
        node.styleIdForEffect = { guid: { sessionID: 0xffffffff, localID: 0xffffffff } };
      }));
      assert.deepEqual(layers(target)[1].effects.at(-1), {
        type, color: BLACK, offset: { x: 0, y: 0 }, radius: 0, spread: 0,
        visible: true, blendMode: "NORMAL", showShadowBehindNode: true,
      });
      assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);

      const clipboard = written;
      for (const [patch, code] of [
        [{ effects: [{ ...shadow, type: "BACKGROUND_BLUR", blurOpType: "PROGRESSIVE" }] }, "UNSUPPORTED_CONTENT"],
        [{ boundVariables: { [`effects/${effects.length - 1}/radius`]: "variable" } }, "UNSUPPORTED_CONTENT"],
        [{ effectStyleId: "9:1" }, "UNSUPPORTED_CONTENT"],
        [{ effects: [{ ...shadow, radius: -1 }] }, "MALFORMED_PAYLOAD"],
      ]) {
        source.updateNode(shadowed.id, { effects, boundVariables: {}, effectStyleId: null, ...patch });
        const sourceNodes = structuredClone([...source.nodes]);
        await assert.rejects(copy(roots), { code });
        await assert.rejects(cut(roots), { code });
        assert.deepEqual([...source.nodes], sourceNodes);
        assert.equal(written, clipboard);
      }
      source.updateNode(shadowed.id, { effects, boundVariables: {}, effectStyleId: null });
      await paste(await cut(roots));
      assert.deepEqual(layers(source), []);
      assert.equal(view.snapshot().undo, "Paste");
      verify(layers(target), toSrgb);
      assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
      assert.deepEqual(layers(target), []);
      assert.equal(view.apply(view.request({ kind: "redo" })).reason, undefined);
      verify(layers(target), toSrgb);
    });
    await reopen(archive, graph => verify(layers(graph), toSrgb));

    const p3 = new SceneGraph();
    p3.documentColorSpace = "display-p3";
    await withClipboard(target, p3, async ({ copy, paste }) => {
      await paste(await copy(layers(target)));
      verify(layers(p3), convertColor(toSrgb, "srgb", "display-p3", "map"));
    });
  } finally {
    archive.close();
  }
  const label = type === "INNER_SHADOW" ? "inner and drop shadow" : "drop shadow";
  console.log(`PASS ${label} Kiwi exchange, both color profiles, Cut/Paste, Undo/Redo, FIG reopen and atomic refusals`);
}

const defaultRamp = { startRadius: 0, startOffset: { x: 0.5, y: 0 }, endOffset: { x: 0.5, y: 1 } };

async function blurClipboard(type, progressive = false) {
  const source = new SceneGraph();
  const [page] = source.getPages();
  const defaults = { color: BLACK, offset: { x: 0, y: 0 }, radius: 0, spread: 0,
    visible: true, blendMode: "NORMAL", showShadowBehindNode: true };
  const ramp = progressive ? { progressive: defaultRamp } : {};
  const label = progressive ? `progressive ${type}` : type;
  const effects = [
    { ...defaults, type: "DROP_SHADOW", radius: 5, visible: false },
    { ...defaults, type: type === "FOREGROUND_BLUR" ? "LAYER_BLUR" : type, radius: 12,
      ...(progressive ? { progressive: { startRadius: 3, startOffset: { x: 0.25, y: 0.125 },
        endOffset: { x: 0.75, y: 0.875 } } } : {}) },
    { ...defaults, type: "INNER_SHADOW", radius: 4 },
    { ...defaults, type: type === "BACKGROUND_BLUR" ? "FOREGROUND_BLUR" : "BACKGROUND_BLUR", radius: 6 },
    { ...defaults, type, radius: 7, visible: false, ...ramp },
    { ...defaults, type, ...ramp },
  ];
  const plain = source.createNode("RECTANGLE", page.id, { name: "Plain", width: 80, height: 70 });
  const blurred = source.createNode("RECTANGLE", page.id, {
    name: "Blurred", x: 100, width: 80, height: 70, effects,
  });
  const roots = [plain, blurred];
  const expected = effects.map(effect => ({
    ...effect, type: effect.type === "LAYER_BLUR" ? "FOREGROUND_BLUR" : effect.type,
  }));
  const layers = graph => graph.getChildren(graph.getPages()[0].id);
  const verify = nodes => {
    assert.deepEqual(nodes.map(node => node.name), ["Plain", "Blurred"]);
    assert.deepEqual(nodes.map(node => node.effects), [[], expected], `editable ${label} and effect order survive`);
  };
  const archive = await archiveOf();
  const target = archive.graph;
  try {
    await withClipboard(source, target, async ({ copy, cut, paste, view }) => {
      const external = await buildFigmaClipboardHTML(roots, source);
      const copied = progressive ? await copy(roots) : undefined;
      await copy([plain]);
      const clipboard = written;
      for (const extra of [
        { type: "BACKGROUND_BLUR", blurOpType: "PROGRESSIVE" }, { type: "NOISE", count: 1 }, { type: "TEXTURE", count: 1 },
        { type: "GLASS", count: 1 },
        { type: "DROP_SHADOW", progressive: defaultRamp },
        { blurOpType: "PROGRESSIVE" }, { startRadius: 0 },
        { startOffset: { x: 0, y: 0 } }, { endOffset: { x: 0, y: 1 } }, { count: 1 },
      ]) {
        source.updateNode(blurred.id, { effects: [...effects, { ...effects.at(-1), ...extra }] });
        const sourceNodes = structuredClone([...source.nodes]);
        await assert.rejects(copy(roots), { code: "UNSUPPORTED_CONTENT" });
        await assert.rejects(cut(roots), { code: "UNSUPPORTED_CONTENT" });
        assert.deepEqual([...source.nodes], sourceNodes);
        assert.equal(written, clipboard);
      }
      if (progressive) {
        for (const invalid of [{ startRadius: -1 }, { startOffset: { x: NaN, y: 0 } },
          { endOffset: { x: 0 } }]) {
          source.updateNode(blurred.id, { effects: [...effects, { ...effects.at(-1),
            progressive: { ...defaultRamp, ...invalid } }] });
          const sourceNodes = structuredClone([...source.nodes]);
          await assert.rejects(copy(roots), { code: "MALFORMED_PAYLOAD" });
          await assert.rejects(cut(roots), { code: "MALFORMED_PAYLOAD" });
          assert.deepEqual([...source.nodes], sourceNodes);
          assert.equal(written, clipboard);
        }
      }
      source.updateNode(blurred.id, { effects });
      for (const patch of [{ boundVariables: { "effects/1/radius": "variable" } }, { effectStyleId: "9:1" }]) {
        source.updateNode(blurred.id, { boundVariables: {}, effectStyleId: null, ...patch });
        const sourceNodes = structuredClone([...source.nodes]);
        await assert.rejects(copy(roots), { code: "UNSUPPORTED_CONTENT" });
        await assert.rejects(cut(roots), { code: "UNSUPPORTED_CONTENT" });
        assert.deepEqual([...source.nodes], sourceNodes);
        assert.equal(written, clipboard);
      }
      source.updateNode(blurred.id, { boundVariables: {}, effectStyleId: null });
      const trials = [];
      for (const [action, run] of [["Copy", () => copied ?? copy(roots)], ["Cut", () => cut(roots)],
        ["Paste", () => paste(external)]]) {
        try {
          trials.push(await run());
        } catch (error) {
          trials.push(error);
          console.error(`${label} ${action}: ${error.code} ${error.message}`);
        }
      }
      const failure = trials.find(trial => trial instanceof Error);
      if (failure) throw failure;
      for (const html of trials.slice(0, 2)) {
        const { nodes, blobs } = await parseFigmaClipboard(html);
        assert.deepEqual(nodes.find(node => node.name === "Blurred").effects.map(effect => effect.type),
          expected.map(effect => effect.type));
        const { graph, rootIds } = materializeFigFragment(nodes, blobs);
        verify(rootIds.map(id => graph.getNode(id)));
      }
      assert.deepEqual(layers(source), []);
      verify(layers(target));
      assert.equal(view.snapshot().undo, "Paste");
      const pastedIds = layers(target).map(node => node.id);
      assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
      assert.deepEqual(layers(target), []);
      assert.equal(view.apply(view.request({ kind: "redo" })).reason, undefined);
      verify(layers(target));
      assert.deepEqual(layers(target).map(node => node.id), pastedIds);

      const { meta, binary } = decodeFigmaHtmlPayload(external);
      const [schema, data] = parseFigKiwiChunks(binary);
      const codec = compileSchemaTables(decodeBinarySchema(inflateSync(schema)), undefined, { preserveUnknownEnums: true });
      const definition = codec.definition("Message");
      const message = codec.decode(definition, new ByteBuffer(decompressFigKiwiData(data)));
      const encode = mutate => {
        const input = structuredClone(message);
        const node = input.nodeChanges.find(node => node.name === "Blurred");
        mutate(node.effects.at(-1), node);
        const buffer = new ByteBuffer();
        codec.encode(definition, input, buffer);
        return wrapFigmaClipboardHtml({ meta, binary: buildFigKiwi(schema, buffer.toUint8Array()) });
      };
      const before = view.snapshot(), beforeNodes = structuredClone([...target.nodes]);
      for (const [patch, code = "UNSUPPORTED_CONTENT"] of [
        [{ type: "DROP_SHADOW", blurOpType: "PROGRESSIVE" }], [{ type: "NOISE", clipToShape: false }],
        [{ type: "GRAIN", density: 1 }],
        [{ type: "GLASS", bevelSize: 2 }],
        [{ blurOpType: "NORMAL", startRadius: 0 }], [{ blurOpType: "NORMAL", startOffset: { x: 0, y: 0 } }],
        [{ blurOpType: "NORMAL", endOffset: { x: 0, y: 1 } }], [{ radiusVar: {} }], [{ count: 1 }],
        [{ radius: -1 }, "MALFORMED_PAYLOAD"],
        ...(progressive ? [[{ startRadius: -1 }, "MALFORMED_PAYLOAD"],
          [{ startOffset: { x: NaN, y: 0 } }, "MALFORMED_PAYLOAD"],
          [{ endOffset: { x: 0, y: Infinity } }, "MALFORMED_PAYLOAD"]] : []),
      ]) {
        await assert.rejects(paste(encode(effect => Object.assign(effect, patch)),
          undefined, false, "Must not replace refused layers"), { code });
        assert.deepEqual(view.snapshot(), before);
        assert.deepEqual([...target.nodes], beforeNodes);
      }
      await assert.rejects(paste(encode((_effect, node) => {
        node.styleIdForEffect = { assetRef: { key: "effect-style" } };
      })), { code: "UNSUPPORTED_CONTENT" });
      assert.deepEqual(view.snapshot(), before);
      assert.deepEqual([...target.nodes], beforeNodes);
      assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
      if (progressive) {
        await paste(trials[0]);
        verify(layers(target));
        assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
      }
      const blurOps = progressive ? ["PROGRESSIVE"] : [undefined, "NORMAL"];
      for (const blurOp of blurOps) {
        await paste(encode(effect => {
          for (const key of Object.keys(effect)) if (key !== "type") delete effect[key];
          if (blurOp) effect.blurOpType = blurOp;
        }));
        verify(layers(target));
        if (!blurOp) assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
      }
    });
    await reopen(archive, graph => verify(layers(graph)));
  } finally {
    archive.close();
  }
  console.log(`PASS ${label} Kiwi exchange, Cut/Paste, Undo/Redo, FIG reopen and atomic refusals`);
}

async function glassClipboard() {
  const source = new SceneGraph();
  const [page] = source.getPages();
  const defaults = { color: BLACK, offset: { x: 0, y: 0 }, radius: 0, spread: 0,
    visible: true, blendMode: "NORMAL", showShadowBehindNode: true };
  const lens = { refraction: 0.75, depth: 36, lightAngle: -45, lightIntensity: 0.5, dispersion: 0.25 };
  const emptyLens = { refraction: 0, depth: 1, lightAngle: 0, lightIntensity: 0, dispersion: 0 };
  const glass = { ...defaults, type: "GLASS", glass: lens, radius: 5, visible: false };
  const effects = [{ ...defaults, type: "DROP_SHADOW", radius: 4 }, glass,
    { ...defaults, type: "BACKGROUND_BLUR", radius: 8 }, { ...defaults, type: "GLASS" }];
  const createRoots = () => [
    source.createNode("RECTANGLE", page.id, { name: "Plain", width: 80, height: 70 }),
    source.createNode("RECTANGLE", page.id, { name: "Pane", x: 100, width: 80, height: 70, effects }),
  ];
  const roots = createRoots();
  const layers = graph => graph.getChildren(graph.getPages()[0].id);
  const expected = [...effects.slice(0, -1), { ...effects.at(-1), glass: emptyLens }];
  const verify = nodes => {
    assert.deepEqual(nodes.map(node => node.name), ["Plain", "Pane"]);
    assert.deepEqual(nodes.map(node => node.effects), [[], expected], "editable GLASS and effect order survive");
  };
  const external = await buildFigmaClipboardHTML(roots, source);
  const archive = await archiveOf();
  try {
    const target = archive.graph;
    await withClipboard(source, target, async ({ copy, cut, paste, view }) => {
      const trials = [];
      for (const [action, run] of [["Copy", () => copy(roots)], ["Cut", () => cut(roots)],
        ["Paste", () => paste(external)]]) {
        try {
          trials.push(await run());
        } catch (error) {
          trials.push(error);
          console.error(`GLASS ${action}: ${error.code} ${error.message}`);
        }
      }
      const failure = trials.find(trial => trial instanceof Error);
      if (failure) throw failure;
      for (const html of trials.slice(0, 2)) {
        const { nodes, blobs } = await parseFigmaClipboard(html);
        const payload = nodes.find(node => node.name === "Pane");
        assert.deepEqual(payload.effects.map(effect => effect.type), expected.map(effect => effect.type));
        const { refractionIntensity, refractionRadius, specularAngle, specularIntensity,
          chromaticAberration, bevelSize } = payload.effects[1];
        assert.deepEqual([refractionIntensity, refractionRadius, specularAngle, specularIntensity,
          chromaticAberration, bevelSize], [0.75, 36, -45, 0.5, 0.25, 1]);
        const { graph, rootIds } = materializeFigFragment(nodes, blobs);
        verify(rootIds.map(id => graph.getNode(id)));
      }
      assert.deepEqual(layers(source), []);
      const rejectedRoots = createRoots();
      const clipboard = written;
      for (const [patch, code = "UNSUPPORTED_CONTENT"] of [
        [{ boundVariables: { "effects/1/radius": "variable" } }],
        [{ effectStyleId: "9:1" }],
        [{ effects: [{ ...glass, glass: { ...lens, bevelSize: 1 } }] }],
        [{ effects: [{ ...glass, glass: { ...lens, depth: NaN } }] }, "MALFORMED_PAYLOAD"],
        [{ effects: [{ ...glass, glass: null }] }, "MALFORMED_PAYLOAD"],
      ]) {
        source.updateNode(rejectedRoots[1].id, { effects, boundVariables: {}, effectStyleId: null, ...patch });
        const nodes = structuredClone([...source.nodes]);
        await assert.rejects(copy(rejectedRoots), { code });
        await assert.rejects(cut(rejectedRoots), { code });
        assert.deepEqual([...source.nodes], nodes);
        assert.equal(written, clipboard);
      }
      verify(layers(target));
      assert.equal(view.snapshot().undo, "Paste");
      const ids = layers(target).map(node => node.id);
      const history = kind => assert.equal(view.apply(view.request({ kind })).reason, undefined);
      history("undo");
      assert.deepEqual(layers(target), []);
      history("redo");
      verify(layers(target));
      assert.deepEqual(layers(target).map(node => node.id), ids);
      history("undo");
      await paste(trials[1]);
      verify(layers(target));
      history("undo");

      const { meta, binary } = decodeFigmaHtmlPayload(external);
      const [schema, data] = parseFigKiwiChunks(binary);
      const codec = compileSchemaTables(decodeBinarySchema(inflateSync(schema)), undefined, { preserveUnknownEnums: true });
      const definition = codec.definition("Message");
      const message = codec.decode(definition, new ByteBuffer(decompressFigKiwiData(data)));
      const encode = mutate => {
        const input = structuredClone(message);
        const node = input.nodeChanges.find(node => node.name === "Pane");
        mutate(node.effects[1], node);
        const buffer = new ByteBuffer();
        codec.encode(definition, input, buffer);
        return wrapFigmaClipboardHtml({ meta, binary: buildFigKiwi(schema, buffer.toUint8Array()) });
      };
      const before = view.snapshot(), nodes = structuredClone([...target.nodes]);
      for (const [patch, code = "UNSUPPORTED_CONTENT"] of [
        [{ bevelSize: 2 }], [{ refractionRadiusVar: {} }], [{ radiusVar: {} }], [{ count: 1 }],
        [{ specularAngle: Infinity }, "MALFORMED_PAYLOAD"],
      ]) {
        await assert.rejects(paste(encode(effect => Object.assign(effect, patch)), undefined, false, "No fallback"), { code });
        assert.deepEqual(view.snapshot(), before);
        assert.deepEqual([...target.nodes], nodes);
      }
      await assert.rejects(paste(encode((_effect, node) => {
        node.styleIdForEffect = { assetRef: { key: "effect-style" } };
      })), { code: "UNSUPPORTED_CONTENT" });
      assert.deepEqual(view.snapshot(), before);
      assert.deepEqual([...target.nodes], nodes);
      await paste(encode((_effect, node) => { node.effects[3] = { type: "GLASS" }; }));
      verify(layers(target));
    });
    const reopened = await openArchive((await archive.save()).data);
    try {
      const { graph } = reopened;
      verify(layers(graph));
      await withClipboard(graph, new SceneGraph(), async ({ copy }) => {
        const { nodes, blobs } = await parseFigmaClipboard(await copy(layers(graph)));
        const { graph: copied, rootIds } = materializeFigFragment(nodes, blobs);
        verify(rootIds.map(id => copied.getNode(id)));
      });
    } finally {
      reopened.close();
    }
  } finally {
    archive.close();
  }
  console.log("PASS GLASS Kiwi exchange, Cut/Paste, Undo/Redo, FIG reopen and atomic refusals");
}

async function noiseClipboard() {
  const source = new SceneGraph();
  source.documentColorSpace = "display-p3";
  const [page] = source.getPages();
  const defaults = { color: BLACK, offset: { x: 0, y: 0 }, radius: 0, spread: 0,
    visible: true, blendMode: "NORMAL", showShadowBehindNode: true };
  const color = { r: 0.875, g: 0.25, b: 0.125, a: 0.75 };
  const secondaryColor = { r: 0.125, g: 0.625, b: 0.875, a: 0.5 };
  const grain = { noiseSize: { x: 2.5, y: 7 }, density: 0.625, seed: 0xffffffff };
  const dual = { ...defaults, type: "NOISE", color, visible: false, blendMode: "MULTIPLY",
    noise: { ...grain, noiseType: "DUOTONE", secondaryColor } };
  const effects = [
    { ...defaults, type: "DROP_SHADOW", radius: 4 },
    { ...defaults, type: "NOISE", color, noise: { ...grain, noiseType: "MONOTONE", seed: 0 } },
    { ...defaults, type: "FOREGROUND_BLUR", radius: 2 },
    dual,
    { ...defaults, type: "GLASS" },
    { ...defaults, type: "NOISE", noise: { ...grain, noiseType: "MULTITONE", opacity: 0.5 } },
    ...Array.from({ length: 3 }, () => ({ ...defaults, type: "NOISE" })),
  ];
  const createRoots = () => [
    source.createNode("RECTANGLE", page.id, { name: "Plain", width: 80, height: 70 }),
    source.createNode("RECTANGLE", page.id, { name: "Grained", x: 100, width: 80, height: 70, effects }),
  ];
  const roots = createRoots();
  const layers = graph => graph.getChildren(graph.getPages()[0].id);
  const emptyGrain = { noiseType: "MONOTONE", noiseSize: { x: 1, y: 1 }, density: 0 };
  const initialEffects = effects.map(effect => effect.type === "GLASS"
    ? { ...effect, glass: { refraction: 0, depth: 1, lightAngle: 0, lightIntensity: 0, dispersion: 0 } }
    : effect.type === "NOISE" && !effect.noise ? { ...effect, noise: emptyGrain } : effect);
  const omittedEffects = [
    ...initialEffects.slice(0, -2),
    { ...defaults, type: "NOISE", color, noise: { ...emptyGrain, noiseType: "DUOTONE", secondaryColor: color } },
    { ...defaults, type: "NOISE", noise: { ...emptyGrain, noiseType: "MULTITONE", opacity: 1 } },
  ];
  const verify = (nodes, profile, expected = initialEffects) => {
    assert.deepEqual(nodes.map(node => node.name), ["Plain", "Grained"]);
    assert.deepEqual(nodes[0].effects, []);
    assert.deepEqual(nodes[1].effects.map(effect => effect.type), expected.map(effect => effect.type));
    const verifyColor = (actual, original) => {
      const wanted = convertColor(original, "display-p3", profile, "map");
      for (const channel of ["r", "g", "b", "a"])
        assert.ok(Math.abs(actual[channel] - wanted[channel]) < 1e-6, `NOISE ${profile} ${channel}`);
    };
    for (const [index, { color, noise, ...fields }] of nodes[1].effects.entries()) {
      const { color: originalColor, noise: originalNoise, ...originalFields } = expected[index];
      assert.deepEqual(fields, originalFields);
      verifyColor(color, originalColor);
      if (originalNoise?.secondaryColor) {
        const { secondaryColor, ...grain } = noise;
        const { secondaryColor: originalSecondary, ...originalGrain } = originalNoise;
        assert.deepEqual(grain, originalGrain);
        verifyColor(secondaryColor, originalSecondary);
      } else assert.deepEqual(noise, originalNoise);
    }
  };
  const external = await buildFigmaClipboardHTML(roots, source);
  const archive = await archiveOf();
  try {
    const target = archive.graph;
    await withClipboard(source, target, async ({ copy, cut, paste, view }) => {
      const trials = [];
      for (const [action, run] of [["Copy", () => copy(roots)], ["Cut", () => cut(roots)],
        ["Paste", () => paste(external)]]) {
        try {
          trials.push(await run());
        } catch (error) {
          trials.push(error);
          console.error(`NOISE ${action}: ${error.code} ${error.message}`);
        }
      }
      const failure = trials.find(trial => trial instanceof Error);
      if (failure) throw failure;
      for (const html of trials.slice(0, 2)) {
        const { nodes, blobs } = await parseFigmaClipboard(html);
        const wire = nodes.find(node => node.name === "Grained").effects;
        assert.deepEqual(wire.map(effect => effect.type), effects.map(effect => effect.type));
        const { noiseType, noiseSize, density, seed, color, secondaryColor } = wire[3];
        assert.deepEqual({ noiseType, noiseSize, density, seed, color, secondaryColor }, { ...dual.noise, color: dual.color });
        const { graph, rootIds } = materializeFigFragment(nodes, blobs);
        assert.equal(graph.documentColorSpace, "display-p3");
        verify(rootIds.map(id => graph.getNode(id)), "display-p3");
      }
      assert.deepEqual(layers(source), []);
      const rejected = createRoots();
      const clipboard = written;
      for (const [patch, code = "UNSUPPORTED_CONTENT"] of [
        [{ boundVariables: { "effects/3/color": "variable" } }],
        [{ effectStyleId: "9:1" }],
        [{ effects: [{ ...dual, type: "TEXTURE" }] }],
        [{ effects: [{ ...dual, type: "SHADER" }] }],
        [{ effects: [{ ...dual, noise: { ...dual.noise, clipToShape: false } }] }],
        [{ effects: [{ ...dual, noise: { ...dual.noise, noiseType: "UNKNOWN" } }] }],
        [{ effects: [{ ...dual, noise: { ...dual.noise, seed: 0x100000000 } }] }, "MALFORMED_PAYLOAD"],
        [{ effects: [{ ...dual, noise: null }] }, "MALFORMED_PAYLOAD"],
      ]) {
        source.updateNode(rejected[1].id, { effects, boundVariables: {}, effectStyleId: null });
        source.updateNode(rejected[1].id, patch);
        const before = structuredClone([...source.nodes]);
        await assert.rejects(copy(rejected), { code }, `NOISE Copy: ${JSON.stringify(patch)}`);
        await assert.rejects(cut(rejected), { code }, `NOISE Cut: ${JSON.stringify(patch)}`);
        assert.deepEqual([...source.nodes], before);
        assert.equal(written, clipboard);
      }

      assert.equal(target.documentColorSpace, "srgb");
      const history = kind => assert.equal(view.apply(view.request({ kind })).reason, undefined);
      verify(layers(target), "srgb");
      assert.equal(view.snapshot().undo, "Paste");
      history("undo");
      assert.deepEqual(layers(target), []);
      await paste(trials[1]);
      verify(layers(target), "srgb");
      const pastedIds = layers(target).map(node => node.id);
      history("undo");
      assert.deepEqual(layers(target), []);
      history("redo");
      verify(layers(target), "srgb");
      assert.deepEqual(layers(target).map(node => node.id), pastedIds);
      history("undo");

      const { meta, binary } = decodeFigmaHtmlPayload(external);
      const [schema, data] = parseFigKiwiChunks(binary);
      const codec = compileSchemaTables(decodeBinarySchema(inflateSync(schema)), undefined, { preserveUnknownEnums: true });
      const definition = codec.definition("Message");
      const message = codec.decode(definition, new ByteBuffer(decompressFigKiwiData(data)));
      const encode = mutate => {
        const input = structuredClone(message);
        mutate(input.nodeChanges.find(node => node.name === "Grained"));
        const buffer = new ByteBuffer();
        codec.encode(definition, input, buffer);
        return wrapFigmaClipboardHtml({ meta, binary: buildFigKiwi(schema, buffer.toUint8Array()) });
      };
      const before = view.snapshot(), nodes = structuredClone([...target.nodes]);
      const refuse = async (mutate, code = "UNSUPPORTED_CONTENT") => {
        await assert.rejects(paste(encode(mutate), undefined, false, "No fallback"), { code });
        assert.deepEqual(view.snapshot(), before);
        assert.deepEqual([...target.nodes], nodes);
      };
      for (const [patch, code] of [
        [{ noiseType: 99 }], [{ opacity: 0.5 }], [{ clipToShape: false }], [{ colorVar: {} }], [{ densityVar: {} }],
        [{ secondaryAuthoredColor: {} }], [{ type: "GRAIN" }], [{ type: "CUSTOM" }],
        [{ density: 1.25 }, "MALFORMED_PAYLOAD"], [{ noiseSize: { x: 101, y: 1 } }, "MALFORMED_PAYLOAD"],
        [{ secondaryColor: { ...dual.noise.secondaryColor, r: NaN } }, "MALFORMED_PAYLOAD"],
      ]) await refuse(node => Object.assign(node.effects[3], patch), code);
      await refuse(node => { node.effects[5].opacity = Infinity; }, "MALFORMED_PAYLOAD");
      await refuse(node => { node.styleIdForEffect = { assetRef: { key: "noise-style" } }; });
      await paste(encode(node => {
        node.effects[6] = { type: "NOISE" };
        node.effects[7] = { type: "NOISE", noiseType: "DUOTONE", color };
        node.effects[8] = { type: "NOISE", noiseType: "MULTITONE" };
      }));
      verify(layers(target), "srgb", omittedEffects);
    });
    const reopened = await openArchive((await archive.save()).data);
    try {
      const { graph } = reopened;
      verify(layers(graph), "srgb", omittedEffects);
      await withClipboard(graph, new SceneGraph(), async ({ copy }) => {
        const { nodes, blobs } = await parseFigmaClipboard(await copy(layers(graph)));
        const { graph: copied, rootIds } = materializeFigFragment(nodes, blobs);
        verify(rootIds.map(id => copied.getNode(id)), "srgb", omittedEffects);
      });
    } finally {
      reopened.close();
    }
  } finally {
    archive.close();
  }
  console.log("PASS NOISE Kiwi exchange, both colors, Cut/Paste, Undo/Redo, FIG reopen and atomic refusals");
}

async function textureClipboard() {
  const source = new SceneGraph();
  const [page] = source.getPages();
  const defaults = { color: BLACK, offset: { x: 0, y: 0 }, radius: 0, spread: 0,
    visible: true, blendMode: "NORMAL", showShadowBehindNode: true };
  const texture = { ...defaults, type: "TEXTURE", radius: 4.25,
    texture: { noiseSize: { x: 2.5, y: 7 }, clipToShape: false, seed: 0xffffffff } };
  const clipped = { ...texture, visible: false, radius: 2, texture: { noiseSize: { x: 0, y: 100 },
    clipToShape: true, seed: 0 } };
  const empty = { ...defaults, type: "TEXTURE" };
  const effects = [{ ...defaults, type: "DROP_SHADOW", radius: 4 }, texture,
    { ...defaults, type: "FOREGROUND_BLUR", radius: 2 }, clipped, empty];
  const expected = [...effects.slice(0, -1),
    { ...empty, texture: { noiseSize: { x: 1, y: 1 }, clipToShape: true } }];
  const makeRoots = () => [
    source.createNode("RECTANGLE", page.id, { name: "Plain", width: 80, height: 70 }),
    source.createNode("RECTANGLE", page.id, { name: "Textured", x: 100, width: 80, height: 70, effects }),
  ];
  const layers = graph => graph.getChildren(graph.getPages()[0].id);
  const verify = nodes => {
    assert.deepEqual(nodes.map(node => node.name), ["Plain", "Textured"]);
    assert.deepEqual(nodes.map(node => node.effects), [[], expected]);
  };
  const verifyClipboard = async html => {
    const { nodes, blobs } = await parseFigmaClipboard(html);
    const wire = nodes.find(node => node.name === "Textured").effects;
    assert.deepEqual(wire.map(effect => effect.type), ["DROP_SHADOW", "GRAIN", "FOREGROUND_BLUR", "GRAIN", "GRAIN"]);
    for (const index of [1, 3, 4]) {
      const { type, texture, ...common } = expected[index];
      assert.deepEqual(wire[index], { ...common, ...texture, type: "GRAIN" });
    }
    const { graph, rootIds } = materializeFigFragment(nodes, blobs);
    verify(rootIds.map(id => graph.getNode(id)));
  };
  const roots = makeRoots();
  const external = await buildFigmaClipboardHTML(roots, source);
  const archive = await archiveOf();
  try {
    const target = archive.graph;
    await withClipboard(source, target, async ({ copy, cut, paste, view }) => {
      const trials = [];
      for (const [action, run] of [["Copy", () => copy(roots)], ["Cut", () => cut(roots)],
        ["Paste", () => paste(external)]]) {
        try {
          trials.push(await run());
        } catch (error) {
          trials.push(error);
          console.error(`TEXTURE ${action}: ${error.code} ${error.message}`);
        }
      }
      const failure = trials.find(trial => trial instanceof Error);
      if (failure) throw failure;
      await verifyClipboard(trials[0]);
      await verifyClipboard(trials[1]);
      assert.deepEqual(layers(source), []);
      const history = kind => assert.equal(view.apply(view.request({ kind })).reason, undefined);
      verify(layers(target));
      assert.equal(view.snapshot().undo, "Paste");
      history("undo");
      assert.deepEqual(layers(target), []);
      await paste(trials[1]);
      verify(layers(target));
      const pastedIds = layers(target).map(node => node.id);
      history("undo");
      assert.deepEqual(layers(target), []);
      history("redo");
      verify(layers(target));
      assert.deepEqual(layers(target).map(node => node.id), pastedIds);
      history("undo");

      const rejected = makeRoots();
      const clipboard = written;
      for (const [patch, code = "UNSUPPORTED_CONTENT"] of [
        [{ boundVariables: { "effects/1/radius": "variable" } }],
        [{ effectStyleId: "9:1" }],
        [{ effects: [{ ...texture, type: "GRAIN" }] }],
        [{ effects: [{ ...texture, type: "SHADER" }] }],
        [{ effects: [{ ...texture, texture: { ...texture.texture, density: 1 } }] }],
        [{ effects: [{ ...texture, texture: { ...texture.texture, clipToShape: 0 } }] }, "MALFORMED_PAYLOAD"],
        [{ effects: [{ ...texture, texture: { ...texture.texture, seed: 0x100000000 } }] }, "MALFORMED_PAYLOAD"],
        [{ effects: [{ ...texture, texture: { ...texture.texture, seed: 0.5 } }] }, "MALFORMED_PAYLOAD"],
        [{ effects: [{ ...texture, texture: null }] }, "MALFORMED_PAYLOAD"],
        [{ effects: [{ ...texture, radius: 101 }] }, "MALFORMED_PAYLOAD"],
      ]) {
        source.updateNode(rejected[1].id, { effects, boundVariables: {}, effectStyleId: null });
        source.updateNode(rejected[1].id, patch);
        const before = structuredClone([...source.nodes]);
        await assert.rejects(copy(rejected), { code });
        await assert.rejects(cut(rejected), { code });
        assert.deepEqual([...source.nodes], before);
        assert.equal(written, clipboard);
      }

      const { meta, binary } = decodeFigmaHtmlPayload(external);
      const [schema, data] = parseFigKiwiChunks(binary);
      const codec = compileSchemaTables(decodeBinarySchema(inflateSync(schema)), undefined, { preserveUnknownEnums: true });
      const definition = codec.definition("Message");
      const message = codec.decode(definition, new ByteBuffer(decompressFigKiwiData(data)));
      const encode = mutate => {
        const input = structuredClone(message);
        mutate(input.nodeChanges.find(node => node.name === "Textured"));
        const buffer = new ByteBuffer();
        codec.encode(definition, input, buffer);
        return wrapFigmaClipboardHtml({ meta, binary: buildFigKiwi(schema, buffer.toUint8Array()) });
      };
      const before = view.snapshot(), nodes = structuredClone([...target.nodes]);
      const refuse = async (mutate, code = "UNSUPPORTED_CONTENT") => {
        await assert.rejects(paste(encode(mutate), undefined, false, "No fallback"), { code });
        assert.deepEqual(view.snapshot(), before);
        assert.deepEqual([...target.nodes], nodes);
      };
      for (const [patch, code] of [
        [{ type: "CUSTOM" }], [{ radiusVar: {} }], [{ noiseType: "MONOTONE" }], [{ density: 0.5 }],
        [{ noiseSize: { x: 101, y: 1 } }, "MALFORMED_PAYLOAD"],
        [{ noiseSize: { x: 1, y: -1 } }, "MALFORMED_PAYLOAD"],
        [{ noiseSize: { x: NaN, y: 1 } }, "MALFORMED_PAYLOAD"],
        [{ radius: -1 }, "MALFORMED_PAYLOAD"], [{ radius: 101 }, "MALFORMED_PAYLOAD"],
        [{ radius: Infinity }, "MALFORMED_PAYLOAD"],
      ]) await refuse(node => Object.assign(node.effects[1], patch), code);
      await refuse(node => { node.styleIdForEffect = { assetRef: { key: "texture-style" } }; });
      await paste(encode(node => { node.effects[4] = { type: "GRAIN" }; }));
      verify(layers(target));
    });
    const reopened = await openArchive((await archive.save()).data);
    try {
      verify(layers(reopened.graph));
      await withClipboard(reopened.graph, new SceneGraph(), async ({ copy }) =>
        verifyClipboard(await copy(layers(reopened.graph))));
    } finally {
      reopened.close();
    }
  } finally {
    archive.close();
  }
  console.log("PASS TEXTURE / GRAIN Kiwi exchange, Cut/Paste, Undo/Redo, FIG reopen and atomic refusals");
}

async function importedEffectRefusal() {
  const seed = new SceneGraph();
  const [page] = seed.getPages();
  const seedLayer = (name, x, effects = [], fields = {}) => seed.createNode("RECTANGLE", page.id, {
    name, x, width: 80, height: 70, source: { ...seed.getNode(page.id).source,
      id: `1:${x + 1}`, fig: { ...seed.getNode(page.id).source.fig, rawNodeFields: { effects, ...fields } } },
  });
  const repeat = { type: "REPEAT", count: 3, visible: true };
  seedLayer("Plain", 0);
  seedLayer("Repeat and shadow", 100, [repeat, { type: "DROP_SHADOW", radius: 4 }]);
  seedLayer("Repeat only", 200, [repeat]);
  const style = { assetRef: { key: "effect-style" } };
  const radiusVar = { dataType: "ALIAS", resolvedDataType: "FLOAT",
    value: { alias: { assetRef: { key: "effect-radius" } } } };
  seedLayer("Background and progressive foreground blur with unresolved binding", 300,
    [{ type: "BACKGROUND_BLUR", radius: 4 }, { type: "FOREGROUND_BLUR", radius: 5, blurOpType: "PROGRESSIVE", radiusVar }]);
  seedLayer("Inner shadow with unresolved style", 400, [{ type: "INNER_SHADOW", radius: 4 }], {
    styleIdForEffect: style,
  });
  seedLayer("Inner shadow with unresolved binding", 500, [{ type: "INNER_SHADOW", radius: 4, radiusVar }]);
  const progressive = { type: "BACKGROUND_BLUR", radius: 5, blurOpType: "PROGRESSIVE" };
  seedLayer("Progressive background blur with unresolved style", 600, [progressive], { styleIdForEffect: style });
  seedLayer("Progressive background blur with unresolved binding", 700, [{ ...progressive, radiusVar }]);
  const glass = { type: "GLASS", refractionIntensity: 0.5, refractionRadius: 20 };
  seedLayer("Glass with unresolved style", 800, [glass], { styleIdForEffect: style });
  seedLayer("Glass with unresolved binding", 900, [{ ...glass, refractionRadiusVar: radiusVar }]);
  seedLayer("Glass with nonstandard bevel", 1000, [{ ...glass, bevelSize: 2 }]);
  const noise = { type: "NOISE", noiseType: "MONOTONE", density: 0.5 };
  seedLayer("Noise with unresolved style", 1100, [noise], { styleIdForEffect: style });
  seedLayer("Noise with unresolved binding", 1200, [{ ...noise, radiusVar }]);
  seedLayer("Noise with texture clipping field", 1300, [{ ...noise, clipToShape: false }]);
  const texture = { type: "GRAIN", radius: 4, clipToShape: false };
  seedLayer("Texture with unresolved style", 1400, [texture], { styleIdForEffect: style });
  seedLayer("Texture with unresolved binding", 1500, [{ ...texture, radiusVar }]);
  seedLayer("Texture with clamped grain size", 1600, [{ ...texture, noiseSize: { x: 101, y: 1 } }]);
  const archive = await archiveOf(seed);
  try {
    const graph = archive.graph;
    const [plain, ...layers] = graph.getChildren(graph.getPages()[0].id);
    const rawTypes = node => node.source.fig.rawNodeFields.effects.map(effect => effect.type);
    const expectedRawTypes = [["REPEAT", "DROP_SHADOW"], ["REPEAT"], ["BACKGROUND_BLUR", "FOREGROUND_BLUR"],
      ["INNER_SHADOW"], ["INNER_SHADOW"], ["BACKGROUND_BLUR"], ["BACKGROUND_BLUR"], ["GLASS"], ["GLASS"], ["GLASS"],
      ["NOISE"], ["NOISE"], ["NOISE"], ["GRAIN"], ["GRAIN"], ["GRAIN"]];
    assert.deepEqual(layers.map(node => node.effects.map(effect => effect.type)),
      expectedRawTypes.map(types => types.filter(type => type !== "REPEAT").map(type => type === "GRAIN" ? "TEXTURE" : type)));
    const verifyRawEffects = nodes => {
      assert.deepEqual(nodes.map(rawTypes), expectedRawTypes);
      assert.deepEqual(nodes[2].source.fig.rawNodeFields.effects[1].radiusVar, radiusVar);
      for (const index of [3, 5, 7, 10, 13]) assert.deepEqual(nodes[index].source.fig.rawNodeFields.styleIdForEffect, style);
      for (const index of [4, 6, 11, 14]) assert.deepEqual(nodes[index].source.fig.rawNodeFields.effects[0].radiusVar, radiusVar);
      assert.deepEqual(nodes[8].source.fig.rawNodeFields.effects[0].refractionRadiusVar, radiusVar);
      assert.equal(nodes[9].source.fig.rawNodeFields.effects[0].bevelSize, 2);
      assert.equal(nodes[12].source.fig.rawNodeFields.effects[0].clipToShape, false);
      assert.deepEqual(nodes[15].source.fig.rawNodeFields.effects[0].noiseSize, { x: 101, y: 1 });
    };
    assert.equal(layers[5].effectStyleId, null);
    assert.deepEqual(layers[6].boundVariables, {});
    assert.equal(layers[13].effectStyleId, null);
    assert.deepEqual(layers[14].boundVariables, {});
    assert.deepEqual(layers[15].effects[0].texture.noiseSize, { x: 100, y: 1 });
    verifyRawEffects(layers);
    await withClipboard(graph, graph, async ({ copy, cut, view }) => {
      await copy([plain]);
      const clipboard = written;
      const before = view.snapshot(), nodes = structuredClone([...graph.nodes]);
      for (const layer of layers) {
        for (const action of [copy, cut]) {
          await assert.rejects(action([plain, layer]), {
            code: layer === layers[15] ? "MALFORMED_PAYLOAD" : "UNSUPPORTED_CONTENT",
          },
            `${action.name} refuses imported ${layer.name}`);
          assert.equal(written, clipboard);
          assert.deepEqual(view.snapshot(), before);
          assert.deepEqual([...graph.nodes], nodes);
        }
      }
    });
    await reopen(archive, graph => {
      const [, ...layers] = graph.getChildren(graph.getPages()[0].id);
      verifyRawEffects(layers);
    });
  } finally {
    archive.close();
  }
  console.log("PASS imported FIG repeats, blur, texture, effect style and binding refuse Copy/Cut atomically and survive FIG reopen");
}

async function localFillStyle({ line, gradient, layeredGradient, layered = Boolean(layeredGradient) } = {}) {
  const graph = new SceneGraph();
  const [page] = graph.getPages();
  const red = { type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 };
  const blue = { ...red, color: { r: 0, g: 0, b: 1, a: 1 } };
  const firstSolid = layered ? { ...red, color: { r: 0, g: 1, b: 0, a: 1 }, opacity: 0.5 } : red;
  const editedSolid = layered ? { ...blue, opacity: 0.25 } : blue;
  const stack = layeredGradients[layeredGradient];
  const initial = stack ? stack.initial : gradient ? {
    type: gradient.type, color: BLACK, visible: true, opacity: 0.75,
    gradientStops: [
      { position: 0, color: red.color },
      { position: 0.375, color: { r: 0, g: 1, b: 0, a: 0.5 } },
      { position: 1, color: blue.color },
    ],
    gradientTransform: gradient.initial,
  } : firstSolid;
  const edited = stack ? stack.edited : gradient ? {
    ...initial, gradientStops: [initial.gradientStops[0], { position: 0.625, color: BLACK }, initial.gradientStops[2]],
    gradientTransform: gradient.edited,
  } : editedSolid;
  const hasGradient = Boolean(stack || gradient);
  const paints = fill => layered ? [red, fill] : [fill];
  const fills = paints(initial);
  const style = graph.createNode("RECTANGLE", page.id, {
    name: "Brand", symbolDescription: "Card color", sharedStyleType: "FILL", internalOnly: true, fills,
  });
  style.source.id = "1:520";
  const sharedFill = { fills, fillStyleId: style.source.id };
  const peer = line ? {
    fills: [], strokes: fills.map(fill => ({ ...fill, ...line })), strokeStyleId: style.source.id,
  } : sharedFill;
  const cards = [
    graph.createNode("RECTANGLE", page.id, { name: "Card", ...sharedFill }),
    graph.createNode("RECTANGLE", page.id, { name: "Peer", x: 140, ...peer }),
  ];
  const editor = createEditor({ graph });
  editor.select(cards.map(node => node.id));
  const { html } = await editor.prepareCopy();
  const reference = await parseFigmaClipboard(html);
  const definition = reference.nodes.find(node => node.styleType === "FILL");
  assert.equal(reference.nodes.filter(node => node.styleType === "FILL").length, 1);
  if (layered) {
    const paintValues = ({ color, opacity }) => ({ color, opacity });
    assert.deepEqual(definition.fillPaints.map(paintValues), fills.map(paintValues));
  }
  if (hasGradient) {
    const wire = definition.fillPaints.at(-1);
    assert.equal(wire.type, initial.type);
    assert.equal(wire.opacity, initial.opacity);
    assert.equal(wire.visible, initial.visible);
    assert.equal(wire.blendMode, "NORMAL");
    assert.deepEqual(wire.stops, initial.gradientStops);
    assert.deepEqual(wire.transform, initial.gradientTransform);
  }
  const wireKey = line ? "styleIdForStrokeFill" : "styleIdForFill";
  const linked = reference.nodes.find(node => node.name === "Peer");
  assert.deepEqual(reference.nodes.find(node => node.name === "Card").styleIdForFill, { guid: definition.guid });
  assert.deepEqual(linked[wireKey], { guid: definition.guid });
  const definitions = scene => [...scene.getAllNodes()].filter(node => node.sharedStyleType === "FILL");
  const paintUsers = scene => [...scene.getAllNodes()].filter(node => node.name === "Card" || node.name === "Peer");
  const sample = stack ? await gradientSampler(stack.points) : null;
  const pixels = scene => paintUsers(scene).map(node => sample(scene, node));
  const corePixels = new Map();
  if (sample) {
    corePixels.set(initial, pixels(graph));
    const top = fills[1];
    for (const [fault, damaged] of [
      ["reversed stack", fills.toReversed()],
      ["lost paint opacity", paints({ ...top, opacity: 1 })],
      ["lost stop alpha", paints({ ...top, gradientStops: top.gradientStops.map(stop => ({
        ...stop, color: { ...stop.color, a: 1 },
      })) })],
      ["lost stop position", paints({ ...top, gradientStops: top.gradientStops.map((stop, i) =>
        i === 2 ? { ...stop, position: 0.625 } : stop) })],
      ["lost transform", paints({ ...top, gradientTransform: {
        m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0,
      } })],
    ]) {
      for (const [index, card] of cards.entries()) {
        assert.notDeepEqual(sample(graph, { ...card, fills: damaged }), corePixels.get(initial)[index], fault);
      }
      console.log(`PASS shared ${layeredGradient} composite detects`, fault);
    }
  }
  function check(scene, fill) {
    const styles = definitions(scene);
    assert.equal(styles.length, 1);
    const [owner] = styles;
    assert.equal(owner.name, "Brand");
    assert.equal(owner.symbolDescription, "Card color");
    assert.deepEqual(owner.fills.map(item => ({ blendMode: "NORMAL", ...item })),
      paints(fill).map(item => ({ ...item, blendMode: "NORMAL" })));
    const users = paintUsers(scene);
    assert.equal(users.length, 2);
    for (const user of users) {
      if (line && user.name === "Peer") {
        assert.equal(user.strokeStyleId, owner.source.id);
        assert.equal(user.fillStyleId, null);
        assert.deepEqual(user.fills, []);
        assert.deepEqual(user.strokes, owner.fills.map(item => ({ ...item, ...line })));
        assert.equal(user.strokeWeight, line.weight);
        assert.equal(user.strokeAlign, line.align);
      } else {
        assert.equal(user.fillStyleId, owner.source.id);
        assert.deepEqual(user.fills, owner.fills);
      }
    }
    if (corePixels.has(fill)) assert.deepEqual(pixels(scene), corePixels.get(fill), `shared ${layeredGradient} composite`);
    return owner.source.id;
  }
  const target = await archiveOf();
  try {
    const doc = target.graph;
    const alternate = doc.createNode("RECTANGLE", doc.getPages()[0].id, { name: "Alternate", fills: paints(edited) });
    await withClipboard(graph, doc, async ({ copy, paste, view }) => {
      const send = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
      const payload = await copy(cards);
      const copied = await parseFigmaClipboard(payload);
      const core = new SceneGraph();
      importClipboardNodes(copied.nodes, core, core.getPages()[0].id, 0, 0, copied.blobs);
      const coreStyle = await new FigmaAPI(core).getStyleByIdAsync(check(core, initial));
      coreStyle.paints = hasGradient ? paints({
        type: edited.type, opacity: edited.opacity, visible: edited.visible,
        gradientStops: edited.gradientStops, gradientTransform: gradientTransformRows(edited.gradientTransform),
      }) : paints(edited);
      check(core, edited);
      if (sample) {
        corePixels.set(edited, pixels(core));
        assert.notDeepEqual(corePixels.get(edited), corePixels.get(initial));
      }
      send({ kind: "select", ids: [alternate.id] });
      const before = view.snapshot(), clipboard = written;
      async function refuse(changes, code = "UNSUPPORTED_CONTENT") {
        await assert.rejects(paste(encodeFigmaClipboard(changes, reference.blobs, 41), undefined, false, "No fallback"),
          { code });
        assert.deepEqual(view.snapshot(), before);
        assert.equal(written, clipboard);
        assert.deepEqual(definitions(doc), []);
        assert.deepEqual(doc.getChildren(alternate.parentId).map(node => node.id), [alternate.id]);
      }
      await refuse([...reference.nodes, definition], "MALFORMED_PAYLOAD");
      if (layered) {
        const invalid = structuredClone(definition);
        invalid.fillPaints[1].opacity = NaN;
        await refuse(reference.nodes.map(node => node === definition ? invalid : node), "MALFORMED_PAYLOAD");
      }
      if (hasGradient) {
        const mixed = { ...definition, fillPaints: [definition.fillPaints.at(-1), red] };
        await refuse(reference.nodes.map(node => node === definition ? mixed : node));
        for (const mutate of [
          paint => { paint.color.r = NaN; },
          paint => { paint.stops = []; },
          paint => { paint.stops[1].position = Infinity; },
          paint => { paint.stops[1].position = -0.125; },
          paint => { paint.stops[1].color.g = 1.5; },
          paint => { paint.stops[1].color.a = NaN; },
          paint => { delete paint.transform; },
          paint => { paint.transform.m02 = Infinity; },
        ]) {
          const invalid = structuredClone(definition);
          mutate(invalid.fillPaints.at(-1));
          await refuse(reference.nodes.map(node => node === definition ? invalid : node), "MALFORMED_PAYLOAD");
        }
      }
      if (stack) {
        const invalidUser = structuredClone(linked);
        invalidUser.fillPaints[1].stops = [];
        await refuse(reference.nodes.map(node => node === linked ? invalidUser : node), "MALFORMED_PAYLOAD");
        const angular = structuredClone(definition);
        angular.fillPaints[1].type = "GRADIENT_ANGULAR";
        await refuse(reference.nodes.map(node => node === definition ? angular : node));
        const longer = { ...definition, fillPaints: [definition.fillPaints[0], ...definition.fillPaints] };
        await refuse(reference.nodes.map(node => node === definition ? longer : node));
        const multiply = structuredClone(definition);
        multiply.fillPaints[1].blendMode = "MULTIPLY";
        await refuse(reference.nodes.map(node => node === definition ? multiply : node));
        await refuse(reference.nodes.filter(node => node !== definition));
      }
      for (const [record, patch] of [
        [linked, { [wireKey]: { guid: { sessionID: 9, localID: 22 } } }],
        [linked, { [wireKey]: { assetRef: { key: "unavailable" } } }],
        [definition, { styleType: "EFFECT" }],
        [definition, { key: "library-fill" }],
        [definition, { fillPaints: [] }],
        [definition, { fillPaints: [red, { ...blue, blendMode: "MULTIPLY" }] }],
      ]) {
        await refuse(reference.nodes.map(node => node === record ? { ...node, ...patch } : node));
      }
      if (gradient && line) {
        // Kiwi gradients can omit the base color on both the definition and its users.
        const nodes = structuredClone(reference.nodes);
        for (const node of nodes) {
          for (const paint of [...(node.fillPaints ?? []), ...(node.strokePaints ?? [])]) {
            if (paint.type === gradient.type) delete paint.color;
          }
        }
        const payload = encodeFigmaClipboard(nodes, reference.blobs, 41);
        const imported = new SceneGraph();
        importClipboardNodes(nodes, imported, imported.getPages()[0].id, 0, 0, reference.blobs);
        check(imported, initial);
        await paste(payload);
      } else {
        await paste(html);
      }
      const styleId = check(doc, initial);
      assert.notEqual(styleId, style.source.id);
      send({ kind: "undo" });
      assert.deepEqual(definitions(doc), []);
      send({ kind: "redo" });
      assert.equal(check(doc, initial), styleId);
      send({ kind: "styleUpdate", styleId, id: alternate.id });
      check(doc, edited);
      send({ kind: "undo" });
      check(doc, initial);
      send({ kind: "redo" });
      check(doc, edited);
      assert.deepEqual(style.fills, paints(initial));
    });
    await withClipboard(doc, doc, async ({ cut, paste }) => {
      const styleId = check(doc, edited);
      const card = doc.getAllNodes().find(node => node.name === "Peer");
      await paste(await cut([card]));
      assert.equal(check(doc, edited), styleId);
    });
    await reopen(target, scene => check(scene, edited));
    await withClipboard(graph, graph, async ({ copy, cut, view }) => {
      assert.equal(view.apply(view.request({ kind: "select", ids: cards.map(node => node.id) })).reason, undefined);
      const clipboard = written, before = view.snapshot();
      async function refuseSelection(code) {
        for (const operation of [copy, cut]) {
          await assert.rejects(operation(cards), { code });
          assert.deepEqual(view.snapshot(), before);
          assert.equal(written, clipboard);
          for (const card of cards) assert.equal(graph.getNode(card.id), card);
        }
      }
      if (hasGradient) {
        graph.updateNode(cards[0].id, { fills: paints({ ...initial, gradientStops: [] }) });
        await refuseSelection("MALFORMED_PAYLOAD");
        const gradientTransform = { ...initial.gradientTransform };
        delete gradientTransform.m12;
        graph.updateNode(cards[0].id, { fills: paints({ ...initial, gradientTransform }) });
        await refuseSelection("MALFORMED_PAYLOAD");
        graph.updateNode(cards[0].id, { fills });
      }
      if (layered) {
        graph.updateNode(cards[0].id, { fills: fills.toReversed() });
        await refuseSelection("UNSUPPORTED_CONTENT");
        graph.updateNode(cards[0].id, { fills });
      }
      graph.updateNode(cards[1].id, { [line ? "strokeStyleId" : "fillStyleId"]: "1:999" });
      await refuseSelection("UNSUPPORTED_CONTENT");
    });
  } finally {
    target.close();
  }
  if (sample) console.log(`Core shared ${layeredGradient} composites (initial, edited):`, JSON.stringify([...corePixels.values()]));
  console.log("PASS shared paint: pinned Kiwi, edit, history, Cut/Paste and FIG reopen",
    stack ? `layered ${layeredGradient}` : layered ? "layered solids" : initial.type, line ?? "two fills");
}

async function localEffectStyle(graph, plain, styled) {
  const definition = graph.getSharedStyleNode(styled.effectStyleId, "EFFECT");
  const editor = createEditor({ graph });
  editor.select([plain.id, styled.id]);
  const { html } = await editor.prepareCopy();
  const reference = await parseFigmaClipboard(html);
  const wireStyle = reference.nodes.find(node => node.styleType === "EFFECT");
  assert.equal(wireStyle.symbolDescription, "Card elevation");
  const linked = reference.nodes.find(node => node.name === styled.name);
  assert.deepEqual(linked.styleIdForEffect, { guid: wireStyle.guid });
  const target = await archiveOf();
  try {
    const doc = target.graph;
    const [page] = doc.getPages();
    const alternate = doc.createNode("RECTANGLE", page.id, {
      name: "Alternate", effects: [{ ...plain.effects[0], radius: 18 }],
    });
    const definitions = scene => [...scene.nodes.values()].filter(node => node.sharedStyleType === "EFFECT");
    let refuse = true;
    const check = (scene, name, radius) => {
      const styles = definitions(scene);
      assert.equal(styles.length, 1);
      const [style] = styles;
      assert.equal(style.name, name);
      assert.equal(style.symbolDescription, wireStyle.symbolDescription);
      assert.equal(style.internalOnly, true);
      assert.equal(style.effects[0].radius, radius);
      const layers = scene.getChildren(scene.getPages()[0].id);
      const users = layers.filter(node => node.name === styled.name);
      assert.equal(users.length, 2);
      for (const node of users) {
        assert.equal(node.effectStyleId, style.source.id);
        assert.deepEqual(node.effects, style.effects);
      }
      assert.equal(layers.find(node => node.name === plain.name).effectStyleId, null);
      return users;
    };
    await withClipboard(graph, doc, async ({ copy, paste, view }) => {
      const send = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
      const payload = await copy([plain, styled]);
      const copied = await parseFigmaClipboard(payload);
      assert.equal(copied.nodes.find(node => node.styleType === "EFFECT").symbolDescription, wireStyle.symbolDescription);
      const imported = materializeFigFragment(copied.nodes, copied.blobs);
      const user = imported.graph.getNode(imported.rootIds[1]);
      assert.equal(imported.graph.getSharedStyleNode(user.effectStyleId, "EFFECT").name, definition.name);
      assert.deepEqual(user.effects, styled.effects);
      const before = view.snapshot();
      const pages = doc.getPages(true).map(node => node.id);
      await assert.rejects(paste(payload), /Refused page/);
      assert.deepEqual(view.snapshot(), before);
      assert.deepEqual(doc.getPages(true).map(node => node.id), pages);
      assert.deepEqual(definitions(doc), []);
      refuse = false;
      for (const patch of [
        { key: "library-shadow" }, { styleType: "FILL" },
        { effects: [{ ...wireStyle.effects[0], radiusVar: { dataType: "ALIAS",
          value: { alias: { assetRef: { key: "missing" } } } } }] },
      ]) {
        const changes = reference.nodes.map(node => node === wireStyle ? { ...node, ...patch } : node);
        await assert.rejects(paste(encodeFigmaClipboard(changes, reference.blobs, 41), undefined, false, "No fallback"),
          { code: "UNSUPPORTED_CONTENT" });
        assert.deepEqual(view.snapshot(), before);
        assert.deepEqual(definitions(doc), []);
      }
      const duplicate = { ...linked, guid: { sessionID: 9, localID: 111 } };
      await paste(encodeFigmaClipboard([...reference.nodes, duplicate], reference.blobs, 41));
      assert.equal(view.snapshot().selection.length, 3);
      const [first] = check(doc, definition.name, 6);
      const styleId = first.effectStyleId;
      assert.notEqual(styleId, styled.effectStyleId);
      send({ kind: "undo" });
      assert.deepEqual(definitions(doc), []);
      assert.deepEqual(doc.getChildren(page.id).map(node => node.id), [alternate.id]);
      send({ kind: "redo" });
      assert.equal(check(doc, definition.name, 6)[0].effectStyleId, styleId);
      send({ kind: "styleUpdate", styleId, name: "Raised", id: alternate.id });
      check(doc, "Raised", 18);
      assert.equal(definition.effects[0].radius, 6);
    }, () => {
      if (refuse) throw Error("Refused page");
    });
    await withClipboard(doc, doc, async ({ cut, paste }) => {
      const [first] = check(doc, "Raised", 18);
      const saved = first.effectStyleId;
      const payload = await cut([first]);
      assert.equal(doc.getNode(first.id), undefined);
      await paste(payload);
      assert.equal(check(doc, "Raised", 18)[0].effectStyleId, saved);
    });
    await reopen(target, scene => check(scene, "Raised", 18));
  } finally {
    target.close();
  }
  console.log("PASS editable local effect style: pinned Kiwi, shared update, Undo/Redo, same-document Cut/Paste and FIG reopen");
}

async function cutBeforeStyleRebind(type, { progressive = false, removeCollection = false } = {}) {
  const graph = new SceneGraph();
  const [page] = graph.getPages();
  const effects = [{ type: "FOREGROUND_BLUR", color: BLACK, offset: { x: 0, y: 0 }, radius: 6,
    spread: 0, visible: true, blendMode: "NORMAL", showShadowBehindNode: true }];
  const style = graph.createNode("RECTANGLE", page.id, {
    name: "Soft", sharedStyleType: "EFFECT", internalOnly: true, effects,
  });
  style.source.id = "1:500";
  const card = graph.createNode("RECTANGLE", page.id, { name: "Card", effects, effectStyleId: style.source.id });
  const driver = graph.createVariable("Radius", "FLOAT", graph.createCollection("Blur").id, 12);
  const alternate = graph.createNode("RECTANGLE", page.id, {
    name: "Alternate", effects: [{ ...effects[0], type, ...(progressive ? { progressive: defaultRamp } : {}) }],
  });
  graph.bindVariable(alternate.id, "effects/0/radius", driver.id);
  await withClipboard(graph, graph, async ({ copy, cut, paste, view }) => {
    const send = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
    const payload = await cut([card]);
    send({ kind: "styleUpdate", styleId: style.source.id, name: "Bound", id: alternate.id });
    assert.equal(style.boundVariables["effects/0/radius"], driver.id);
    if (removeCollection) send({ kind: "variableCollectionRemove", collectionId: driver.collectionId });
    await paste(payload);
    const pasted = graph.getNode(view.snapshot().selection[0]);
    if (!removeCollection) {
      assert.equal(pasted.effectStyleId, style.source.id);
      assert.equal(pasted.effects[0].type, type === "LAYER_BLUR" ? "FOREGROUND_BLUR" : type);
      assert.deepEqual(pasted.effects[0].progressive, progressive ? defaultRamp : undefined);
      assert.equal(pasted.boundVariables["effects/0/radius"], driver.id);
      assert.equal(pasted.effects[0].radius, 12);
      send({ kind: "variableValue", id: driver.id, modeId: graph.variableCollections.get(driver.collectionId).defaultModeId,
        value: -8 });
      await paste(await cut([pasted]));
      const restored = graph.getNode(view.snapshot().selection[0]);
      assert.equal(restored.effectStyleId, style.source.id);
      assert.equal(restored.effects[0].radius, -8);
      assert.deepEqual(restored.effects[0].progressive, progressive ? defaultRamp : undefined);
      return;
    }
    assert.notEqual(pasted.effectStyleId, style.source.id);
    const before = view.snapshot(), clipboard = written;
    for (const action of [copy, cut]) {
      await assert.rejects(action([pasted, alternate]), { code: "UNSUPPORTED_CONTENT" });
      assert.deepEqual(view.snapshot(), before);
      assert.equal(written, clipboard);
    }
    const saved = graph.getSharedStyleNode(pasted.effectStyleId, "EFFECT");
    assert.equal(saved.name, "Soft");
    assert.equal(pasted.effects[0].radius, 6);
    assert.deepEqual(pasted.boundVariables, {});
    assert.equal(style.boundVariables["effects/0/radius"], driver.id);
    send({ kind: "undo" });
    assert.equal(graph.getNode(pasted.id), undefined);
    assert.ok(!graph.getSharedStyleNode(pasted.effectStyleId, "EFFECT"));
    send({ kind: "redo" });
    assert.equal(graph.getNode(pasted.id).effectStyleId, saved.source.id);
  });
}

async function effectRadiusBindings(type, secondType, ramp) {
  const seed = new SceneGraph();
  const collection = seed.createCollection("Elevation");
  const high = seed.createMode(collection.id, "High");
  const radius = seed.createVariable("Radius", "FLOAT", collection.id, 6);
  radius.valuesByMode[high] = 12;
  const effect = { type, color: BLACK, offset: { x: 3, y: 4 }, radius: 6,
    ...(ramp ? { progressive: ramp } : {}),
    spread: 0, visible: true, blendMode: "NORMAL", showShadowBehindNode: true };
  const card = (name, x, props) => seed.createNode("RECTANGLE", seed.getPages()[0].id, {
    name, x, width: 80, height: 70, effects: [effect], ...props,
  });
  card("Plain", 0);
  seed.bindVariable(card("Direct", 120).id, "effects/0/radius", radius.id);
  seed.bindVariable(card("High", 240, {
    effects: [effect, { ...effect, type: secondType }], variableModes: { [collection.id]: high },
  }).id, "effects/1/radius", radius.id);
  const scales = { "effects/0/radius": 2, "effects/1/radius": 0.5 };
  card("Scaled", 360, {
    effects: [{ ...effect, radius: 12 }, { ...effect, type: secondType, radius: 3 }],
    boundVariables: { "effects/0/radius": radius.id, "effects/1/radius": radius.id },
    variableBindingScales: scales,
  });
  const source = await archiveOf(seed);
  const target = await archiveOf();
  const layers = graph => graph.getChildren(graph.getPages()[0].id);
  const checkRamp = node => {
    for (const item of node.effects) assert.deepEqual(item.progressive, ramp);
  };
  const check = (graph, value) => {
    assert.equal(graph.variables.size, 1);
    assert.equal(graph.variableCollections.size, 1);
    const [variable] = graph.variables.values();
    const modes = graph.variableCollections.get(variable.collectionId);
    const [plain, direct, alternate] = ["Plain", "Direct", "High"].map(name =>
      layers(graph).find(node => node.name === name));
    assert.equal(direct.effects[0].type, type);
    assert.equal(alternate.effects[1].type, secondType);
    assert.deepEqual(plain.boundVariables, {});
    assert.deepEqual(direct.boundVariables, { "effects/0/radius": variable.id });
    assert.deepEqual(alternate.boundVariables, { "effects/1/radius": variable.id });
    assert.equal(alternate.variableModes[modes.id], modes.modes.find(mode => mode.name === "High").modeId);
    assert.deepEqual([plain, direct, alternate].map(node => node.effects.map(effect => effect.radius)),
      [[6], [value], [6, 12]]);
    const scaled = layers(graph).find(node => node.name === "Scaled");
    for (const node of [plain, direct, alternate, scaled]) checkRamp(node);
    assert.deepEqual(scaled.effects.map(effect => effect.type), [type, secondType]);
    assert.deepEqual(scaled.boundVariables, { "effects/0/radius": variable.id, "effects/1/radius": variable.id });
    assert.deepEqual(scaled.variableBindingScales, scales);
    assert.deepEqual(scaled.effects.map(effect => effect.radius), [2 * value, value / 2]);
    return { id: variable.id, modeId: modes.defaultModeId };
  };
  try {
    const original = layers(source.graph);
    const editor = createEditor({ graph: source.graph });
    editor.select(original.map(node => node.id));
    const { html } = await editor.prepareCopy();
    const { nodes, blobs } = await parseFigmaClipboard(html);
    const wire = nodes.find(node => node.name === "Direct");
    const alias = wire.effects[0].radiusVar;
    if (ramp) {
      const { blurOpType, startRadius, startOffset, endOffset } = wire.effects[0];
      assert.equal(blurOpType, "PROGRESSIVE");
      assert.deepEqual({ startRadius, startOffset, endOffset }, ramp);
    }
    assert.equal(alias.dataType, "ALIAS");
    assert.equal(alias.resolvedDataType, "FLOAT");
    const scaled = nodes.find(node => node.name === "Scaled");
    const expression = scaled.effects[0].radiusVar;
    const [factor, reference] = expression.value.expressionValue.expressionArguments;
    assert.equal(expression.value.expressionValue.expressionFunction, "MULTIPLY");
    assert.equal(factor.value.floatValue, 2);
    assert.deepEqual(reference, alias);
    const product = (...expressionArguments) => ({ ...expression,
      value: { expressionValue: { expressionFunction: "MULTIPLY", expressionArguments } } });
    const sum = { ...expression, value: {
      expressionValue: { expressionFunction: "ADDITION", expressionArguments: [alias, factor] },
    } };
    const referenceGraph = materializeFigFragment(nodes, blobs).graph;
    check(referenceGraph, 6);
    const [referenceModes] = referenceGraph.variableCollections.values();
    const referenceLayer = layers(referenceGraph).find(node => node.name === "Scaled");
    referenceGraph.updateNode(referenceLayer.id, {
      variableModes: { [referenceModes.id]: referenceModes.modes.find(mode => mode.name === "High").modeId },
    });
    reconcileVariableBindings(referenceGraph);
    const highRadii = referenceLayer.effects.map(effect => effect.radius);
    assert.deepEqual(highRadii, [24, 6]);
    checkRamp(referenceLayer);
    const invalid = new SceneGraph();
    const plain = invalid.createNode("RECTANGLE", invalid.getPages()[0].id, { width: 70, height: 80 });
    const unsupported = invalid.createNode("RECTANGLE", plain.parentId, { width: 70, height: 80, effects: [effect] });
    unsupported.source.fig.rawNodeFields = { effects: [{ ...effect, radiusVar: sum }] };
    await withClipboard(invalid, invalid, async ({ copy, cut, view }) => {
      await copy([plain]);
      const before = view.snapshot(), clipboard = written;
      for (const action of [copy, cut]) {
        await assert.rejects(action([plain, unsupported]), { code: "UNSUPPORTED_CONTENT" });
        assert.equal(written, clipboard);
        assert.deepEqual(view.snapshot(), before);
        assert.deepEqual(layers(invalid), [plain, unsupported]);
      }
    });
    const doc = target.graph;
    let refuse = true;
    await withClipboard(source.graph, doc, async ({ copy, paste, view }) => {
      const payload = await copy(original);
      const copied = await parseFigmaClipboard(payload);
      check(materializeFigFragment(copied.nodes, copied.blobs).graph, 6);
      const clipboard = written;
      const before = view.snapshot();
      await assert.rejects(paste(payload), /Refused page/);
      refuse = false;
      const unchanged = () => {
        assert.equal(written, clipboard);
        assert.deepEqual(view.snapshot(), before);
        assert.equal(layers(doc).length + doc.variables.size + doc.variableCollections.size, 0);
      };
      unchanged();
      if (type === "FOREGROUND_BLUR" || type === "BACKGROUND_BLUR") {
        const invalidRamp = ramp ? { blurOpType: "NORMAL" } : { startRadius: 2 };
        for (const [extra, code = "UNSUPPORTED_CONTENT"] of [
          [invalidRamp], [{ xVar: alias }], [{ spreadVar: alias }], [{ startRadiusVar: alias }],
          [{ type: "DROP_SHADOW", blurOpType: "PROGRESSIVE" }],
          ...(ramp ? [[{ startRadius: -1 }, "MALFORMED_PAYLOAD"]] : []),
        ]) {
          const changes = nodes.map(node => node === wire
            ? { ...wire, effects: [{ ...wire.effects[0], ...extra }] } : node);
          await assert.rejects(paste(encodeFigmaClipboard(changes, blobs, 48), undefined, false, "No fallback"), { code });
          unchanged();
        }
      }
      for (const radiusVar of [
        { ...alias, resolvedDataType: "COLOR" },
        { ...alias, value: { alias: { guid: { sessionID: 9, localID: 77 } } } },
        { ...alias, value: { alias: { assetRef: { key: "missing" } } } },
        { ...alias, value: { alias: { assetRef: { ...alias.value.alias.assetRef, version: "9:77" } } } },
        sum, product(alias, alias), product(factor, factor), product(alias, sum),
        { ...expression, value: { expressionValue: { expressionFunction: "KEYFRAME", expressionArguments: [alias, factor] } } },
        product({ ...alias, resolvedDataType: "COLOR" }, factor),
        product(alias, { ...factor, value: { floatValue: -1 } }),
        product(alias, { ...factor, value: { floatValue: 1e38 } }),
        product(factor, { ...alias, value: { alias: { guid: { sessionID: 9, localID: 77 } } } }),
        { ...expression, value: { ...expression.value, alias: alias.value.alias } },
      ]) {
        const changes = nodes.map(node => node === wire
          ? { ...wire, effects: [{ ...wire.effects[0], radiusVar }] } : node);
        await assert.rejects(paste(encodeFigmaClipboard(changes, blobs, 42), undefined, false, "No fallback"),
          { code: "UNSUPPORTED_CONTENT" });
        unchanged();
      }
      const send = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
      const reversed = structuredClone(nodes);
      if (type === "BACKGROUND_BLUR" && !ramp)
        reversed.find(node => node.name === "Direct").effects[0].blurOpType = "NORMAL";
      const [outer, inner] = reversed.find(node => node.name === "Scaled").effects;
      outer.radiusVar = product(alias, factor);
      const half = inner.radiusVar.value.expressionValue.expressionArguments[0];
      inner.radiusVar = product(product(alias, half), factor, half);
      for (const incoming of [html, encodeFigmaClipboard(reversed, blobs, 43)]) {
        await paste(incoming);
        check(doc, 6);
        send({ kind: "undo" });
        assert.equal(layers(doc).length + doc.variables.size + doc.variableCollections.size, 0);
      }
      // A previous non-effect Paste can already own a read-only copy of the temporary asset key.
      const corner = source.graph.createNode("RECTANGLE", source.graph.getPages()[0].id, {
        name: "Corner", width: 20, height: 20, cornerRadius: 6,
      });
      const [token] = source.graph.variables.values();
      source.graph.bindVariable(corner.id, "cornerRadius", token.id);
      await paste(await copy([corner]));
      await paste(payload);
      const direct = layers(doc).find(node => node.name === "Direct");
      const id = direct.boundVariables["effects/0/radius"];
      const modes = doc.variableCollections.get(doc.variables.get(id).collectionId);
      send({ kind: "variableValue", id, modeId: modes.defaultModeId, value: 21 });
      assert.equal(direct.effects[0].radius, 21);
      assert.equal(layers(doc).find(node => node.name === "Corner").cornerRadius, 6);
      for (let i = 0; i < 3; i++) send({ kind: "undo" });
      await paste(payload);
      const binding = check(doc, 6);
      assert.equal(doc.variables.get(binding.id).key, undefined);
      assert.equal([...doc.variableCollections.values()][0].key, undefined);
      send({ kind: "undo" });
      assert.equal(layers(doc).length + doc.variables.size + doc.variableCollections.size, 0);
      send({ kind: "redo" });
      assert.deepEqual(check(doc, 6), binding);
      const scaledLayer = layers(doc).find(node => node.name === "Scaled");
      const elevation = doc.variableCollections.get(doc.variables.get(binding.id).collectionId);
      send({ kind: "variableMode", id: scaledLayer.id, collectionId: elevation.id,
        modeId: elevation.modes.find(mode => mode.name === "High").modeId });
      assert.deepEqual(scaledLayer.effects.map(effect => effect.radius), highRadii);
      checkRamp(scaledLayer);
      await reopen(target, graph => {
        const reopened = layers(graph).find(node => node.name === "Scaled");
        const [collection] = graph.variableCollections.values();
        assert.equal(reopened.variableModes[collection.id], collection.modes.find(mode => mode.name === "High").modeId);
        assert.deepEqual(reopened.effects.map(effect => effect.radius), highRadii);
        checkRamp(reopened);
      });
      send({ kind: "undo" });
      check(doc, 6);
      send({ kind: "variableValue", ...binding, value: 18 });
      check(doc, 18);
      send({ kind: "undo" });
      check(doc, 6);
      send({ kind: "redo" });
      check(doc, 18);
      check(source.graph, 6);
    }, () => {
      if (refuse) throw Error("Refused page");
    });
    await withClipboard(doc, doc, async ({ cut, paste, view }) => {
      const binding = check(doc, 18);
      const direct = layers(doc).find(node => node.name === "Direct");
      const payload = await cut([direct, layers(doc).find(node => node.name === "Scaled")]);
      assert.equal(doc.getNode(direct.id), undefined);
      assert.equal(view.apply(view.request({ kind: "variableValue", ...binding, value: -8 })).reason, undefined);
      await paste(payload);
      assert.deepEqual(check(doc, -8), binding);
      assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
      assert.equal(view.apply(view.request({ kind: "variableValue", ...binding, value: 2e38 })).reason, undefined);
      const before = view.snapshot();
      await assert.rejects(paste(payload), { code: "UNSUPPORTED_CONTENT" });
      assert.deepEqual(view.snapshot(), before);
      assert.deepEqual(layers(doc).map(node => node.name), ["Plain", "High"]);
      assert.equal(view.apply(view.request({ kind: "variableValue", ...binding, value: 24 })).reason, undefined);
      await paste(payload);
      assert.deepEqual(check(doc, 24), binding);
    });
    await reopen(target, graph => check(graph, 24));
    await withClipboard(doc, doc, async ({ cut, paste, view }) => {
      const binding = check(doc, 24);
      const payload = await cut([layers(doc).find(node => node.name === "Direct")]);
      const send = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
      send({ kind: "variableRemove", variableId: binding.id });
      await paste(payload);
      const direct = layers(doc).find(node => node.name === "Direct");
      const id = direct.boundVariables["effects/0/radius"];
      assert.equal(doc.variables.get(binding.id).deleted, true);
      send({ kind: "variableValue", id, modeId: binding.modeId, value: 30 });
      assert.equal(direct.effects[0].radius, 30);
      send({ kind: "undo" });
      send({ kind: "undo" });
      assert.equal(doc.variables.has(id), false);
      send({ kind: "redo" });
      assert.equal(doc.getNode(direct.id).effects[0].radius, 24);
    });
    const primitives = source.graph.createCollection("Primitives");
    const base = source.graph.createVariable("Base radius", "FLOAT", primitives.id, 6);
    const [token] = source.graph.variables.values();
    token.valuesByMode[source.graph.variableCollections.get(token.collectionId).defaultModeId] = { aliasId: base.id };
    const aliased = new SceneGraph();
    await withClipboard(source.graph, aliased, async ({ copy, paste, view }) => {
      await paste(await copy([original.find(node => node.name === "Direct")]));
      const driver = [...aliased.variables.values()].find(variable => variable.name === base.name);
      const modeId = aliased.variableCollections.get(driver.collectionId).defaultModeId;
      assert.equal(view.apply(view.request({ kind: "variableValue", id: driver.id, modeId, value: 15 })).reason, undefined);
      assert.equal(layers(aliased)[0].effects[0].radius, 15);
    });
    await withClipboard(aliased, aliased, async ({ cut, paste, view }) => {
      const driver = [...aliased.variables.values()].find(variable => variable.name === base.name);
      const payload = await cut(layers(aliased));
      assert.equal(view.apply(view.request({ kind: "variableRemove", variableId: driver.id })).reason, undefined);
      await paste(payload);
      const [direct] = layers(aliased);
      const variable = aliased.variables.get(direct.boundVariables["effects/0/radius"]);
      const mode = aliased.variableCollections.get(variable.collectionId).defaultModeId;
      const { aliasId } = variable.valuesByMode[mode];
      const modeId = aliased.variableCollections.get(driver.collectionId).defaultModeId;
      assert.equal(view.apply(view.request({ kind: "variableValue", id: aliasId, modeId, value: 16 })).reason, undefined);
      assert.equal(direct.effects[0].radius, 16);
    });
    await withClipboard(source.graph, source.graph, async ({ copy, paste, view }) => {
      const send = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
      send({ kind: "variableRemove", variableId: base.id });
      await paste(await copy([original.find(node => node.name === "Direct")]));
      const modeId = source.graph.variableCollections.get(token.collectionId).defaultModeId;
      send({ kind: "variableValue", id: token.id, modeId, value: 19 });
      const directs = layers(source.graph).filter(node => node.name === "Direct");
      assert.deepEqual(directs.map(node => node.effects[0].radius), [19, 19]);
    });
  } finally {
    source.close();
    target.close();
  }
  const label = ramp ? `progressive ${type}` : type;
  console.log(`PASS direct and scaled ${label} radii: pinned Kiwi, modes, rollback, Undo/Redo, edits, Cut/Paste and FIG reopen`);
}

async function shadowLengthBindings() {
  const seed = new SceneGraph();
  const [page] = seed.getPages();
  const collection = seed.createCollection("Shadow lengths");
  const reverse = seed.createMode(collection.id, "Reverse");
  const horizontal = seed.createVariable("Horizontal", "FLOAT", collection.id, -8);
  const vertical = seed.createVariable("Vertical", "FLOAT", collection.id, 12);
  const spread = seed.createVariable("Spread", "FLOAT", collection.id, -4);
  const radius = seed.createVariable("Radius", "FLOAT", collection.id, 6);
  horizontal.valuesByMode[reverse] = 7;
  vertical.valuesByMode[reverse] = -3;
  spread.valuesByMode[reverse] = 5;
  radius.valuesByMode[reverse] = 9;
  const shadow = { type: "DROP_SHADOW", color: BLACK, offset: { x: -8, y: 12 }, radius: 6,
    spread: -4, visible: true, blendMode: "NORMAL", showShadowBehindNode: true };
  const scales = { "effects/1/offsetX": -2, "effects/1/offsetY": 0.5, "effects/1/spread": -2 };
  seed.createNode("RECTANGLE", page.id, { name: "Plain", width: 80, height: 70, effects: [shadow] });
  seed.createNode("RECTANGLE", page.id, {
    name: "Card", x: 120, width: 80, height: 70,
    effects: [shadow, { ...shadow, type: "INNER_SHADOW", offset: { x: 16, y: 6 }, spread: 8 }],
    boundVariables: {
      "effects/0/offsetX": horizontal.id, "effects/0/offsetY": vertical.id,
      "effects/1/offsetX": horizontal.id, "effects/1/offsetY": vertical.id,
      "effects/0/spread": spread.id, "effects/1/spread": spread.id,
      "effects/0/radius": radius.id, "effects/1/radius": radius.id,
    },
    variableBindingScales: scales,
  });
  const source = await archiveOf(seed);
  const target = await archiveOf();
  const layers = graph => graph.getChildren(graph.getPages()[0].id);
  const check = (graph, x, y, extent = -4, blur = 6) => {
    const [plain, card] = layers(graph);
    assert.deepEqual(plain.boundVariables, {});
    assert.deepEqual(plain.effects[0].offset, shadow.offset);
    assert.equal(plain.effects[0].spread, -4);
    assert.equal(graph.variables.size, 4);
    assert.equal(graph.variableCollections.size, 1);
    const ids = Object.fromEntries([...graph.variables.values()].map(variable => [variable.name, variable.id]));
    assert.deepEqual(card.boundVariables, {
      "effects/0/offsetX": ids.Horizontal, "effects/0/offsetY": ids.Vertical,
      "effects/1/offsetX": ids.Horizontal, "effects/1/offsetY": ids.Vertical,
      "effects/0/spread": ids.Spread, "effects/1/spread": ids.Spread,
      "effects/0/radius": ids.Radius, "effects/1/radius": ids.Radius,
    });
    assert.deepEqual(card.variableBindingScales, scales);
    assert.deepEqual(card.effects.map(effect => effect.offset), [{ x, y }, { x: -2 * x, y: y / 2 }]);
    assert.deepEqual(card.effects.map(effect => effect.spread), [extent, -2 * extent]);
    assert.deepEqual(card.effects.map(effect => effect.radius), [blur, blur]);
    return ids;
  };
  try {
    const original = layers(source.graph);
    const editor = createEditor({ graph: source.graph });
    editor.select(original.map(node => node.id));
    const { html } = await editor.prepareCopy();
    const { nodes, blobs } = await parseFigmaClipboard(html);
    const wire = nodes.find(node => node.name === "Card");
    const [drop, inset] = wire.effects;
    assert.equal(drop.xVar.dataType, "ALIAS");
    assert.equal(drop.yVar.dataType, "ALIAS");
    assert.equal(drop.spreadVar.dataType, "ALIAS");
    assert.deepEqual(inset.spreadVar.value.expressionValue.expressionArguments[1], drop.spreadVar);
    assert.deepEqual(inset.xVar.value.expressionValue.expressionArguments[1], drop.xVar);
    assert.deepEqual(inset.yVar.value.expressionValue.expressionArguments[1], drop.yVar);
    check(materializeFigFragment(nodes, blobs).graph, -8, 12);
    const doc = target.graph;
    await withClipboard(source.graph, doc, async ({ copy, paste, view }) => {
      const payload = await copy(original);
      const copied = await parseFigmaClipboard(payload);
      check(materializeFigFragment(copied.nodes, copied.blobs).graph, -8, 12);
      const before = view.snapshot(), clipboard = written;
      for (const fields of [
        { xVar: { ...drop.xVar, resolvedDataType: "COLOR" } },
        { yVar: { ...drop.yVar, value: { alias: { assetRef: { key: "missing" } } } } },
        { spreadVar: { ...drop.spreadVar, resolvedDataType: "COLOR" } },
        { spreadVar: { ...drop.spreadVar, value: { alias: { assetRef: { key: "missing" } } } } },
        { spreadVar: { ...inset.spreadVar, value: { expressionValue: {
          ...inset.spreadVar.value.expressionValue, expressionFunction: "ADDITION",
        } } } },
        { type: "FOREGROUND_BLUR" },
      ]) {
        const mixed = nodes.map(node => node === wire ? { ...wire, effects: [{ ...drop, ...fields }, inset] } : node);
        await assert.rejects(paste(encodeFigmaClipboard(mixed, blobs, 44), undefined, false, "No fallback"),
          { code: "UNSUPPORTED_CONTENT" });
        assert.equal(written, clipboard);
        assert.deepEqual(view.snapshot(), before);
        assert.equal(layers(doc).length + doc.variables.size + doc.variableCollections.size, 0);
      }
      const send = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
      await paste(html);
      check(doc, -8, 12);
      send({ kind: "undo" });
      assert.equal(layers(doc).length + doc.variables.size + doc.variableCollections.size, 0);
      await paste(payload);
      const ids = check(doc, -8, 12);
      const [modes] = doc.variableCollections.values();
      send({ kind: "variableMode", id: layers(doc)[1].id, collectionId: modes.id,
        modeId: modes.modes.find(mode => mode.name === "Reverse").modeId });
      check(doc, 7, -3, 5, 9);
      send({ kind: "undo" });
      check(doc, -8, 12);
      send({ kind: "variableValue", id: ids.Horizontal, modeId: modes.defaultModeId, value: 15 });
      check(doc, 15, 12);
      send({ kind: "variableValue", id: ids.Vertical, modeId: modes.defaultModeId, value: -10 });
      check(doc, 15, -10);
      send({ kind: "undo" });
      check(doc, 15, 12);
      send({ kind: "redo" });
      check(doc, 15, -10);
      send({ kind: "variableValue", id: ids.Radius, modeId: modes.defaultModeId, value: 11 });
      check(doc, 15, -10, -4, 11);
      send({ kind: "variableValue", id: ids.Spread, modeId: modes.defaultModeId, value: 3 });
      check(doc, 15, -10, 3, 11);
      send({ kind: "undo" });
      check(doc, 15, -10, -4, 11);
      send({ kind: "redo" });
      check(doc, 15, -10, 3, 11);
      check(source.graph, -8, 12);
    });
    await withClipboard(doc, doc, async ({ cut, paste, view }) => {
      const ids = check(doc, 15, -10, 3, 11);
      const payload = await cut([layers(doc)[1]]);
      const [modes] = doc.variableCollections.values();
      for (const [id, overflow, next] of [[ids.Horizontal, -2e38, -5], [ids.Spread, 2e38, -7]]) {
        const edit = { kind: "variableValue", id, modeId: modes.defaultModeId };
        assert.equal(view.apply(view.request({ ...edit, value: overflow })).reason, undefined);
        const before = view.snapshot();
        await assert.rejects(paste(payload), { code: "UNSUPPORTED_CONTENT" });
        assert.deepEqual(view.snapshot(), before);
        assert.equal(layers(doc).length, 1);
        assert.equal(view.apply(view.request({ ...edit, value: next })).reason, undefined);
      }
      await paste(payload);
      assert.deepEqual(check(doc, -5, -10, -7, 11), ids);
    });
    await reopen(target, graph => check(graph, -5, -10, -7, 11));
  } finally {
    target.close();
    source.close();
  }
  console.log("PASS signed shadow offsets and spread with radius: scales, modes, rollback, edits, history, Cut/Paste and FIG reopen");
}

async function shadowColorBindings(from, to) {
  const seed = new SceneGraph();
  seed.documentColorSpace = from;
  const [page] = seed.getPages();
  const theme = seed.createCollection("Theme");
  const dark = seed.createMode(theme.id, "Dark");
  const lightInk = { r: 0.75, g: 0.25, b: 0.5, a: 0.625 };
  const darkInk = { r: 0.25, g: 0.5, b: 0.75, a: 0.25 };
  const ink = seed.createVariable("Ink", "COLOR", theme.id, lightInk);
  const night = seed.createVariable("Night", "COLOR", theme.id, darkInk);
  ink.valuesByMode[dark] = { aliasId: night.id };
  const inset = seed.createVariable("Inset", "COLOR", theme.id, { aliasId: ink.id });
  inset.valuesByMode[dark] = { aliasId: ink.id };
  const length = seed.createVariable("Length", "FLOAT", theme.id, 6);
  length.valuesByMode[dark] = 9;
  const shadow = { type: "DROP_SHADOW", color: lightInk, offset: { x: 3, y: 4 }, radius: 6,
    spread: 0, visible: true, blendMode: "NORMAL", showShadowBehindNode: true };
  seed.createNode("RECTANGLE", page.id, { name: "Plain", width: 80, height: 70, effects: [shadow] });
  seed.createNode("RECTANGLE", page.id, {
    name: "Card", x: 120, width: 80, height: 70,
    effects: [shadow, { ...shadow, type: "INNER_SHADOW", spread: -12 }],
    boundVariables: { "effects/0/color": ink.id, "effects/1/color": inset.id,
      "effects/0/radius": length.id, "effects/1/spread": length.id },
    variableBindingScales: { "effects/1/spread": -2 },
  });
  const source = await archiveOf(seed);
  const destination = new SceneGraph();
  destination.documentColorSpace = to;
  const target = await archiveOf(destination);
  const layers = graph => graph.getChildren(graph.getPages()[0].id);
  const mapped = value => convertColor(value, from, to, "map");
  const sameColor = (actual, expected) => {
    for (const key of ["r", "g", "b", "a"])
      assert.ok(Math.abs(actual[key] - expected[key]) < 1e-6, `${key}: ${actual[key]} vs ${expected[key]}`);
  };
  const check = (graph, expected, size, profile = to) => {
    assert.equal(graph.documentColorSpace, profile);
    const [plain, card] = layers(graph);
    assert.deepEqual(plain.boundVariables, {});
    sameColor(plain.effects[0].color, convertColor(lightInk, from, profile, "map"));
    assert.equal(graph.variables.size, 4);
    assert.equal(graph.variableCollections.size, 1);
    const ids = Object.fromEntries([...graph.variables.values()].map(item => [item.name, item.id]));
    const [collection] = graph.variableCollections.values();
    const darkMode = collection.modes.find(mode => mode.name === "Dark").modeId;
    assert.equal(graph.variables.get(ids.Ink).valuesByMode[darkMode].aliasId, ids.Night);
    assert.deepEqual(card.boundVariables, { "effects/0/color": ids.Ink, "effects/1/color": ids.Inset,
      "effects/0/radius": ids.Length, "effects/1/spread": ids.Length });
    assert.deepEqual(card.variableBindingScales, { "effects/1/spread": -2 });
    assert.deepEqual(card.effects.map(item => item.type), ["DROP_SHADOW", "INNER_SHADOW"]);
    assert.deepEqual([card.effects[0].radius, card.effects[1].spread], [size, -2 * size]);
    for (const effect of card.effects) sameColor(effect.color, expected);
    sameColor(graph.resolveColorVariableForNode(card.id, ids.Inset), expected);
    sameColor(graph.variables.get(ids.Night).valuesByMode[darkMode], convertColor(darkInk, from, profile, "map"));
    return ids;
  };
  try {
    const original = layers(source.graph);
    const editor = createEditor({ graph: source.graph });
    editor.select(original.map(node => node.id));
    const { html } = await editor.prepareCopy();
    const { nodes, blobs } = await parseFigmaClipboard(html);
    const wire = nodes.find(node => node.name === "Card");
    const [drop, inner] = wire.effects;
    assert.equal(drop.colorVar.dataType, "ALIAS");
    assert.equal(drop.colorVar.resolvedDataType, "COLOR");
    check(materializeFigFragment(nodes, blobs).graph, lightInk, 6, from);
    const doc = target.graph;
    const edited = { r: 0.5, g: 0.75, b: 0.25, a: 0.375 };
    await withClipboard(source.graph, doc, async ({ copy, paste, view }) => {
      const payload = await copy(original);
      const copied = await parseFigmaClipboard(payload);
      check(materializeFigFragment(copied.nodes, copied.blobs).graph, lightInk, 6, from);
      const before = view.snapshot(), clipboard = written;
      for (const colorVar of [
        { ...drop.colorVar, resolvedDataType: "FLOAT" },
        { ...drop.colorVar, value: drop.radiusVar.value },
        { ...drop.colorVar, value: { alias: { assetRef: { key: "missing" } } } },
        { ...inner.spreadVar, resolvedDataType: "COLOR" },
      ]) {
        const mixed = nodes.map(node => node === wire ? { ...wire, effects: [{ ...drop, colorVar }, inner] } : node);
        await assert.rejects(paste(encodeFigmaClipboard(mixed, blobs, 46), undefined, false, "No fallback"),
          { code: "UNSUPPORTED_CONTENT" });
        assert.equal(written, clipboard);
        assert.deepEqual(view.snapshot(), before);
        assert.equal(layers(doc).length + doc.variables.size + doc.variableCollections.size, 0);
      }
      const send = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
      await paste(html);
      check(doc, mapped(lightInk), 6);
      send({ kind: "undo" });
      assert.equal(layers(doc).length + doc.variables.size + doc.variableCollections.size, 0);
      await paste(payload);
      const ids = check(doc, mapped(lightInk), 6);
      const [collection] = doc.variableCollections.values();
      send({ kind: "variableMode", id: layers(doc)[1].id, collectionId: collection.id,
        modeId: collection.modes.find(mode => mode.name === "Dark").modeId });
      check(doc, mapped(darkInk), 9);
      send({ kind: "undo" });
      send({ kind: "variableValue", id: ids.Length, modeId: collection.defaultModeId, value: 11 });
      check(doc, mapped(lightInk), 11);
      send({ kind: "variableValue", id: ids.Ink, modeId: collection.defaultModeId, value: edited });
      check(doc, edited, 11);
      send({ kind: "undo" });
      check(doc, mapped(lightInk), 11);
      send({ kind: "redo" });
      check(doc, edited, 11);
      check(source.graph, lightInk, 6, from);
    });
    await withClipboard(doc, doc, async ({ cut, paste, view }) => {
      const ids = check(doc, edited, 11);
      const payload = await cut([layers(doc)[1]]);
      const [collection] = doc.variableCollections.values();
      assert.equal(view.apply(view.request({ kind: "variableValue", id: ids.Ink,
        modeId: collection.defaultModeId, value: blue })).reason, undefined);
      await paste(payload);
      assert.deepEqual(check(doc, blue, 11), ids);
    });
    await reopen(target, graph => check(graph, blue, 11));
  } finally {
    target.close();
    source.close();
  }
  // A strict Kiwi reader would reject this FIG after Cut, even while the light color resolves.
  ink.valuesByMode[dark] = {
    expression: "UNSUPPORTED", function: "KEYFRAME", references: [], modes: [],
    value: { dataType: "EXPRESSION", resolvedDataType: "COLOR",
      value: { expressionValue: { expressionFunction: "KEYFRAME", expressionArguments: [] } } },
  };
  const imported = await archiveOf(seed);
  try {
    const { graph } = imported;
    const [plain, card] = layers(graph);
    const driver = graph.variables.get(card.boundVariables["effects/0/color"]);
    sameColor(graph.resolveColorVariableForNode(card.id, driver.id), lightInk);
    assert.ok(Object.values(driver.valuesByMode).some(value => value.expression === "UNSUPPORTED"));
    await withClipboard(graph, graph, async ({ copy, cut, view }) => {
      await copy([plain]);
      const before = view.snapshot(), clipboard = written;
      for (const action of [copy, cut]) {
        await assert.rejects(action([plain, card]), { code: "UNSUPPORTED_CONTENT" }, action.name);
        assert.equal(written, clipboard);
        assert.deepEqual(view.snapshot(), before);
        assert.deepEqual(layers(graph), [plain, card]);
      }
    });
  } finally {
    imported.close();
  }
  console.log(`PASS shadow colors ${from} to ${to}: aliases, alpha, modes, lengths, edits, Cut/Paste, FIG reopen and inactive expression refusal`);
}

async function boundEffectStyle() {
  const seed = new SceneGraph();
  seed.documentColorSpace = "display-p3";
  const [page] = seed.getPages();
  const theme = seed.createCollection("Elevation");
  const dark = seed.createMode(theme.id, "Dark");
  const length = seed.createVariable("Length", "FLOAT", theme.id, 6);
  length.valuesByMode[dark] = 10;
  const size = seed.createVariable("Size", "FLOAT", theme.id, { aliasId: length.id });
  const ink = seed.createVariable("Ink", "COLOR", theme.id, color);
  const shadow = { type: "DROP_SHADOW", color, offset: { x: 3, y: 4 }, radius: 6,
    spread: 0, visible: true, blendMode: "NORMAL", showShadowBehindNode: true };
  const style = seed.createNode("RECTANGLE", page.id, {
    name: "Elevation", sharedStyleType: "EFFECT", internalOnly: true,
    effects: [shadow, { ...shadow, type: "INNER_SHADOW", spread: -12 }],
    boundVariables: { "effects/0/color": ink.id, "effects/0/radius": size.id, "effects/1/spread": size.id },
    variableBindingScales: { "effects/1/spread": -2 },
  });
  style.source.id = "1:500";
  seed.createNode("RECTANGLE", page.id, { name: "Plain" });
  for (const x of [120, 240]) seed.createNode("RECTANGLE", page.id, {
    name: "Card", x, effects: style.effects, effectStyleId: style.source.id,
  });
  const layers = graph => graph.getChildren(graph.getPages()[0].id);
  const definitions = graph => [...graph.getAllNodes()].filter(node => node.sharedStyleType === "EFFECT");
  const check = (graph, radius, expected, second = radius) => {
    assert.equal(definitions(graph).length, 1);
    const [definition] = definitions(graph);
    const users = layers(graph).filter(node => node.name === "Card");
    assert.equal(users.length, 2);
    assert.equal(graph.variables.size, 3);
    assert.equal(graph.variableCollections.size, 1);
    const ids = Object.fromEntries([...graph.variables.values()].map(item => [item.name, item.id]));
    assert.deepEqual(definition.boundVariables, {
      "effects/0/color": ids.Ink, "effects/0/radius": ids.Size, "effects/1/spread": ids.Size,
    });
    assert.deepEqual(definition.variableBindingScales, { "effects/1/spread": -2 });
    for (const [index, user] of users.entries()) {
      assert.equal(user.effectStyleId, definition.source.id);
      assert.deepEqual(user.boundVariables, definition.boundVariables);
      assert.deepEqual(user.variableBindingScales, definition.variableBindingScales);
      const value = index ? second : radius;
      assert.deepEqual([user.effects[0].radius, user.effects[1].spread], [value, -2 * value]);
      for (const key of ["r", "g", "b", "a"])
        assert.ok(Math.abs(user.effects[0].color[key] - expected[key]) < 1e-6);
    }
    return { ...ids, styleId: definition.source.id };
  };
  const source = await archiveOf(seed);
  const target = await archiveOf();
  try {
    const original = layers(source.graph);
    const editor = createEditor({ graph: source.graph });
    editor.select(original.map(node => node.id));
    const { html } = await editor.prepareCopy();
    const { nodes, blobs } = await parseFigmaClipboard(html);
    const wire = nodes.find(node => node.styleType === "EFFECT");
    assert.equal(wire.effects[0].colorVar.resolvedDataType, "COLOR");
    assert.equal(wire.effects[1].spreadVar.dataType, "EXPRESSION");
    check(materializeFigFragment(nodes, blobs).graph, 6, color);
    const doc = target.graph;
    const mapped = convertColor(color, "display-p3", "srgb", "map");
    await withClipboard(source.graph, doc, async ({ copy, paste, view }) => {
      const payload = await copy(original);
      const copied = await parseFigmaClipboard(payload);
      check(materializeFigFragment(copied.nodes, copied.blobs).graph, 6, color);
      const send = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
      const before = view.snapshot();
      const invalid = nodes.map(node => node !== wire ? node : { ...wire,
        effects: [{ ...wire.effects[0], radiusVar: wire.effects[0].colorVar }, wire.effects[1]] });
      await assert.rejects(paste(encodeFigmaClipboard(invalid, blobs, 47), undefined, false, "No fallback"),
        { code: "UNSUPPORTED_CONTENT" });
      // The same FLOAT alias without the style's multiplier would be silently replaced by Core.
      const conflict = nodes.map(node => !node.styleIdForEffect ? node : { ...node,
        effects: [wire.effects[0], { ...wire.effects[1], spreadVar: wire.effects[0].radiusVar }] });
      await assert.rejects(paste(encodeFigmaClipboard(conflict, blobs, 47), undefined, false, "No fallback"),
        { code: "UNSUPPORTED_CONTENT" });
      assert.deepEqual(view.snapshot(), before);
      await paste(html);
      check(doc, 6, mapped);
      send({ kind: "undo" });
      assert.equal(layers(doc).length + definitions(doc).length + doc.variables.size + doc.variableCollections.size, 0);
      await paste(payload);
      const ids = check(doc, 6, mapped);
      const [collection] = doc.variableCollections.values();
      send({ kind: "variableMode", id: layers(doc)[2].id, collectionId: collection.id,
        modeId: collection.modes.find(mode => mode.name === "Dark").modeId });
      check(doc, 6, mapped, 10);
      send({ kind: "undo" });
      send({ kind: "variableValue", id: ids.Length, modeId: collection.defaultModeId, value: 9 });
      check(doc, 9, mapped);
      send({ kind: "variableValue", id: ids.Ink, modeId: collection.defaultModeId, value: blue });
      check(doc, 9, blue);
      send({ kind: "undo" });
      check(doc, 9, mapped);
      send({ kind: "redo" });
      check(doc, 9, blue);
      check(source.graph, 6, color);
    });
    await withClipboard(doc, doc, async ({ cut, paste, view }) => {
      const ids = check(doc, 9, blue);
      const payload = await cut([layers(doc)[2]]);
      const [collection] = doc.variableCollections.values();
      assert.equal(view.apply(view.request({ kind: "variableValue", id: ids.Length,
        modeId: collection.defaultModeId, value: -8 })).reason, undefined);
      await paste(payload);
      assert.deepEqual(check(doc, -8, blue), ids);
      const signed = await cut([layers(doc)[2]]);
      await paste(signed);
      assert.deepEqual(check(doc, -8, blue), ids);
      assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
      assert.equal(view.apply(view.request({ kind: "variableValue", id: ids.Length,
        modeId: collection.defaultModeId, value: 12 })).reason, undefined);
      await paste(payload);
      assert.deepEqual(check(doc, 12, blue), ids);
    });
    await reopen(target, graph => check(graph, 12, blue));
    await withClipboard(doc, doc, async ({ copy, paste, view }) => {
      const { styleId } = check(doc, 12, blue);
      const [plain, user] = layers(doc);
      const alternate = doc.createNode("RECTANGLE", plain.parentId, { name: "Alternate", effects: [shadow] });
      const payload = await copy([user]);
      const send = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
      send({ kind: "styleUpdate", styleId, id: plain.id, name: "Flat" });
      assert.deepEqual(doc.getSharedStyleNode(styleId, "EFFECT").boundVariables, {});
      await paste(payload);
      assert.equal(definitions(doc).length, 1);
      const pasted = layers(doc).at(-1);
      assert.equal(pasted.effectStyleId, styleId);
      assert.deepEqual(pasted.effects, []);
      assert.deepEqual(pasted.boundVariables, {});
      assert.deepEqual(pasted.variableBindingScales, {});
      send({ kind: "styleUpdate", styleId, id: alternate.id, name: "Raised" });
      assert.equal(doc.getNode(pasted.id).effects[0].radius, 6);
      send({ kind: "undo" });
      send({ kind: "undo" });
      send({ kind: "undo" });
      doc.deleteNode(alternate.id);
      check(doc, 12, blue);
    });
    await withClipboard(doc, doc, async ({ cut, paste, view }) => {
      const ids = check(doc, 12, blue);
      const payload = await cut([layers(doc)[2]]);
      const send = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
      send({ kind: "variableRemove", variableId: ids.Length });
      await paste(payload);
      const [, retained, restored] = layers(doc);
      assert.equal(retained.effectStyleId, ids.styleId);
      assert.notEqual(restored.effectStyleId, ids.styleId);
      const style = doc.getSharedStyleNode(restored.effectStyleId, "EFFECT");
      assert.deepEqual(style.boundVariables, restored.boundVariables);
      const size = doc.variables.get(style.boundVariables["effects/0/radius"]);
      const [collection] = doc.variableCollections.values();
      const driver = size.valuesByMode[collection.defaultModeId].aliasId;
      assert.notEqual(driver, ids.Length);
      send({ kind: "variableValue", id: driver, modeId: collection.defaultModeId, value: 15 });
      assert.equal(doc.getNode(restored.id).effects[1].spread, -30);
      send({ kind: "undo" });
      send({ kind: "undo" });
      assert.equal(definitions(doc).length, 1);
      assert.equal(doc.variables.has(driver), false);
    });
  } finally {
    target.close();
    source.close();
  }
  // Strict Kiwi also reads inactive modes, including a sibling's unrelated binding.
  const unsupported = {
    expression: "UNSUPPORTED", function: "KEYFRAME", references: [], modes: [],
    value: { dataType: "EXPRESSION", resolvedDataType: "FLOAT",
      value: { expressionValue: { expressionFunction: "KEYFRAME", expressionArguments: [] } } },
  };
  async function refuseInactive(driver) {
    driver.valuesByMode[dark] = unsupported;
    const imported = await archiveOf(seed);
    try {
      const graph = imported.graph;
      const [plain, user, , sibling] = layers(graph);
      const sizeId = user.boundVariables["effects/0/radius"];
      assert.equal(graph.resolveNumberVariableForNode(user.id, sizeId), 6);
      const variable = [...graph.variables.values()].find(item => item.name === driver.name);
      assert.ok(Object.values(variable.valuesByMode).some(value => value.expression === "UNSUPPORTED"));
      await withClipboard(graph, graph, async ({ copy, cut, view }) => {
        await copy([plain]);
        const before = view.snapshot(), clipboard = written, saved = structuredClone([...graph.nodes]);
        for (const action of [copy, cut]) {
          await assert.rejects(action([sibling ?? plain, user]), { code: "UNSUPPORTED_CONTENT" }, action.name);
          assert.equal(written, clipboard);
          assert.deepEqual(view.snapshot(), before);
          assert.deepEqual([...graph.nodes], saved);
        }
      });
    } finally {
      imported.close();
    }
  }
  await refuseInactive(length);
  length.valuesByMode[dark] = 10;
  const corner = seed.createVariable("Corner", "FLOAT", theme.id, 4);
  seed.createNode("RECTANGLE", page.id, { name: "Sibling", cornerRadius: 4, boundVariables: { cornerRadius: corner.id } });
  await refuseInactive(corner);
  console.log("PASS bound local effect style: two users, modes, variable edits, Cut/Paste, FIG reopen and inactive driver refusal");
}

async function deletedShadowCollection() {
  const graph = new SceneGraph();
  const [page] = graph.getPages();
  const collection = graph.createCollection("Radii");
  const high = graph.createMode(collection.id, "High");
  const shadow = graph.createVariable("Shadow", "FLOAT", collection.id, 6);
  shadow.valuesByMode[high] = 12;
  const corner = graph.createVariable("Corner", "FLOAT", collection.id, 4);
  const layer = graph.createNode("RECTANGLE", page.id, {
    width: 80, height: 70, cornerRadius: 4,
    effects: [{ type: "DROP_SHADOW", color: BLACK, offset: { x: 3, y: 4 }, radius: 6,
      spread: 0, visible: true, blendMode: "NORMAL", showShadowBehindNode: true }],
  });
  graph.bindVariable(layer.id, "effects/0/radius", shadow.id);
  graph.bindVariable(layer.id, "cornerRadius", corner.id);
  await withClipboard(graph, graph, async ({ cut, paste, view }) => {
    const send = intent => assert.equal(view.apply(view.request(intent)).reason, undefined);
    send({ kind: "variableMode", id: page.id, collectionId: collection.id, modeId: high });
    assert.equal(layer.effects[0].radius, 12);
    const payload = await cut([layer]);
    send({ kind: "variableCollectionRemove", collectionId: collection.id });
    await paste(payload);
    const [copy] = graph.getChildren(page.id);
    const radius = graph.variables.get(copy.boundVariables["effects/0/radius"]);
    const restored = graph.variableCollections.get(radius.collectionId);
    const other = graph.variables.get(copy.boundVariables.cornerRadius);
    assert.equal(other.collectionId, restored.id);
    assert.equal(copy.effects[0].radius, 12);
    assert.deepEqual(new Set(restored.variableIds), new Set([radius.id, other.id]));
    send({ kind: "variableValue", id: other.id, modeId: graph.getNodeVariableModeId(copy.id, restored.id), value: 8 });
    assert.equal(copy.cornerRadius, 8);
    send({ kind: "undo" });
    send({ kind: "undo" });
    assert.equal(graph.variableCollections.has(restored.id), false);
    send({ kind: "redo" });
    assert.equal(graph.getNode(copy.id).effects[0].radius, 12);
  });
  console.log("PASS restored shadow collection retains shared membership, inherited mode and history");
}

async function effectDependencyIsolation() {
  const seed = new SceneGraph();
  const [page] = seed.getPages();
  const effect = {
    type: "DROP_SHADOW", color: BLACK, offset: { x: 3, y: 4 }, radius: 6,
    spread: 0, visible: true, blendMode: "NORMAL", showShadowBehindNode: true,
  };
  const style = seed.createNode("RECTANGLE", page.id, {
    name: "Shared shadow", symbolDescription: "Card elevation",
    sharedStyleType: "EFFECT", internalOnly: true, effects: [effect],
  });
  style.source.id = "1:500";
  const token = seed.createVariable("Shadow color", "COLOR", seed.createCollection("Effects").id, BLACK);
  token.key = "9".repeat(40);
  token.version = "9:1";
  const indirect = seed.createVariable("Local alias", "COLOR", seed.createCollection("Local").id, { aliasId: token.id });
  const field = "effects/0/color";
  const libraryStyle = { assetRef: { key: "missing-effect-style" } };
  const libraryAlias = {
    dataType: "ALIAS", resolvedDataType: "FLOAT", value: { alias: { assetRef: { key: "missing-shadow-radius" } } },
  };
  const rawEffect = { ...effect, radiusVar: libraryAlias };
  const cases = [
    ["Unbound", {}],
    ["Local style", { effectStyleId: style.source.id }],
    ["Missing style", {}, { styleIdForEffect: libraryStyle }],
    ["Library color binding", { boundVariables: { [field]: token.id } }],
    ["Missing binding", {}, { effects: [rawEffect] }],
    ["Alias to library color", { boundVariables: { [field]: indirect.id } }],
  ];
  for (const [i, [name, props, raw]] of cases.entries()) {
    const layer = seed.createNode("RECTANGLE", page.id, { name, x: i * 120, width: 80, height: 70, effects: [effect], ...props });
    if (raw) {
      layer.source.id = `1:${i + 1}`;
      layer.source.fig.rawNodeFields = raw;
    }
  }
  const archive = await archiveOf(seed);
  try {
    const { graph } = archive;
    const layers = doc => cases.map(([name]) => [...doc.nodes.values()].find(node => node.name === name));
    const verifyLinks = doc => {
      const [, styled, missingStyle, bound, missingBinding] = layers(doc);
      const definition = [...doc.nodes.values()].find(node => node.sharedStyleType === "EFFECT");
      const variable = [...doc.variables.values()].find(item => item.name === token.name);
      assert.equal(styled.effectStyleId, definition.source.id);
      assert.equal(styled.effects[0].radius, effect.radius);
      assert.equal(missingStyle.effectStyleId, null);
      assert.deepEqual(missingStyle.source.fig.rawNodeFields.styleIdForEffect, libraryStyle);
      assert.deepEqual(bound.boundVariables, { [field]: variable.id });
      assert.deepEqual(bound.variableBindingScales, {});
      assert.deepEqual(missingBinding.boundVariables, {});
      assert.deepEqual(missingBinding.source.fig.rawNodeFields.effects[0].radiusVar, libraryAlias);
    };
    verifyLinks(graph);
    const [plain, styled, missingStyle, bound, missingBinding, alias] = layers(graph);
    await localEffectStyle(graph, plain, styled);
    const editor = createEditor({ graph });
    editor.select([plain.id, alias.id]);
    const indirectCopy = await editor.prepareCopy();
    editor.select([plain.id, styled.id, bound.id]);
    const { html, snapshot } = await editor.prepareCopy();
    assert.deepEqual(snapshot.styleDefinitions.map(node => node.name), [style.name]);
    const reference = await parseFigmaClipboard(html);
    const wireStyle = reference.nodes.find(node => node.name === styled.name).styleIdForEffect;
    const wireBinding = reference.nodes.find(node => node.name === bound.name).effects[0].colorVar;
    assert.ok(wireStyle?.guid);
    assert.deepEqual(reference.nodes.find(node => node.styleType === "EFFECT").guid, wireStyle.guid);
    assert.equal(wireBinding?.dataType, "ALIAS");
    assert.equal(wireBinding.resolvedDataType, "COLOR");
    assert.ok(reference.nodes.some(node => node.type === "VARIABLE" && node.name === token.name));
    const external = await parseFigmaClipboard(await buildFigmaClipboardHTML([plain], graph));
    // The low-level writer exports even unreferenced styles in its graph.
    const withoutStyle = external.nodes.filter(node => node.styleType !== "EFFECT");
    const ordinary = external.nodes.find(node => node.name === plain.name);
    const wireCases = [
      [styled.name, { styleIdForEffect: wireStyle }],
      [missingStyle.name, { styleIdForEffect: libraryStyle }],
      [bound.name, { effects: [{ ...ordinary.effects[0], colorVar: wireBinding }] }],
      [missingBinding.name, { effects: [{ ...ordinary.effects[0], radiusVar: libraryAlias }] }],
    ];
    await withClipboard(graph, graph, async ({ copy, cut, paste, view }) => {
      assert.equal(view.apply(view.request({ kind: "select", ids: [plain.id] })).reason, undefined);
      const control = await copy([plain]);
      const clipboard = written;
      const before = view.snapshot();
      const nodes = structuredClone([...graph.nodes]);
      const resources = structuredClone([graph.variables, graph.variableCollections, graph.images]);
      const unchanged = () => {
        assert.equal(written, clipboard);
        assert.deepEqual(view.snapshot(), before);
        assert.deepEqual([...graph.nodes], nodes);
        assert.deepEqual([graph.variables, graph.variableCollections, graph.images], resources);
      };
      for (const node of [missingStyle, bound, missingBinding, alias]) {
        for (const action of [copy, cut]) {
          await assert.rejects(action([plain, node]), { code: "UNSUPPORTED_CONTENT" }, `${action.name}: ${node.name}`);
          unchanged();
        }
      }
      for (const action of [copy, cut]) {
        await assert.rejects(action([plain, styled, bound]), { code: "UNSUPPORTED_CONTENT" });
        unchanged();
      }
      await assert.rejects(paste(html), { code: "UNSUPPORTED_CONTENT" }, "Paste pinned copy with dependencies");
      unchanged();
      await assert.rejects(paste(indirectCopy.html), { code: "UNSUPPORTED_CONTENT" }, "Paste local alias to library");
      unchanged();
      for (const [name, fields] of wireCases) {
        const dependent = { ...ordinary, guid: { sessionID: 7, localID: 77 }, name, ...fields };
        const mixed = encodeFigmaClipboard([...withoutStyle, dependent], external.blobs, 40);
        await assert.rejects(paste(mixed, undefined, false, "Do not paste this fallback"),
          { code: "UNSUPPORTED_CONTENT" }, `Paste: ${name}`);
        unchanged();
      }
      const { inserted: [node] } = await paste(control, undefined, true);
      assert.deepEqual(graph.getNode(node.id).effects, plain.effects);
      assert.equal(view.apply(view.request({ kind: "undo" })).reason, undefined);
      assert.equal(graph.getNode(node.id), undefined);
    });
    await reopen(archive, verifyLinks);
    const definition = graph.getSharedStyleNode(styled.effectStyleId, "EFFECT");
    graph.updateNode(definition.id, { boundVariables: bound.boundVariables });
    await withClipboard(graph, graph, async ({ copy, cut, view }) => {
      const before = view.snapshot(), clipboard = written, nodes = structuredClone([...graph.nodes]);
      for (const action of [copy, cut]) {
        await assert.rejects(action([plain, styled]), { code: "UNSUPPORTED_CONTENT" });
        assert.equal(written, clipboard);
        assert.deepEqual(view.snapshot(), before);
        assert.deepEqual([...graph.nodes], nodes);
      }
    });
  } finally {
    archive.close();
  }
  console.log("PASS imported effect dependency isolation: pinned clipboard, atomic Copy/Cut/Paste refusals, unbound Paste and FIG reopen");
}

async function booleanClipboard() {
  const source = new SceneGraph();
  source.documentColorSpace = "display-p3";
  const [sourcePage] = source.getPages();
  const fill = { type: "SOLID", color, opacity: 1, visible: true };
  const outline = new DataView(new ArrayBuffer(28));
  for (const [offset, command, x, y] of [[0, 1, 0, 0], [9, 2, 90, 0], [18, 2, 0, 80]]) {
    outline.setUint8(offset, command);
    outline.setFloat32(offset + 1, x, true);
    outline.setFloat32(offset + 5, y, true);
  }
  const commandsBlob = new Uint8Array(outline.buffer);
  const root = source.createNode("BOOLEAN_OPERATION", sourcePage.id, {
    name: "Subtract", booleanOperation: "SUBTRACT", x: 30, y: 40, width: 90, height: 80,
    fills: [fill], strokes: [{ ...fill, weight: 2, align: "CENTER", cap: "ROUND", join: "BEVEL" }],
    fillGeometry: [{ windingRule: "EVENODD", commandsBlob }],
    strokeGeometry: [{ windingRule: "NONZERO", commandsBlob }],
    horizontalConstraint: "SCALE", verticalConstraint: "MAX",
  });
  source.createNode("RECTANGLE", root.id, { name: "Base", width: 90, height: 80, fills: [fill] });
  const nested = source.createNode("BOOLEAN_OPERATION", root.id, {
    name: "Union cutter", booleanOperation: "UNION", x: 18, y: 12, width: 60, height: 40,
  });
  source.createNode("VECTOR", nested.id, {
    name: "Vector", width: 24, height: 20,
    vectorNetwork: {
      vertices: [{ x: 0, y: 0 }, { x: 24, y: 0 }, { x: 0, y: 20 }],
      segments: [[0, 1], [1, 2], [2, 0]].map(([start, end]) =>
        ({ start, end, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } })),
      regions: [{ windingRule: "NONZERO", loops: [[0, 1, 2]], fills: [fill] }],
    },
  });
  source.createNode("TEXT", nested.id, { name: "Text", text: "Cut", x: 27, y: 6, width: 33, height: 24 });
  const fallback = source.createNode("BOOLEAN_OPERATION", sourcePage.id, {
    name: "Saved outline", booleanOperation: "EXCLUDE", x: 150, y: 40, width: 90, height: 80,
    fills: [fill], fillGeometry: root.fillGeometry,
  });
  const empty = source.createNode("BOOLEAN_OPERATION", sourcePage.id, {
    name: "Empty intersection", booleanOperation: "INTERSECT", x: 250, y: 40, width: 0, height: 0,
  });
  const expectedColor = convertColor(color, "display-p3", "srgb", "map");
  const originalTree = project(source, root.id).slice(4);
  function verify(graph, node, paintColor) {
    assert.equal(node.type, root.type);
    assert.equal(node.booleanOperation, "SUBTRACT");
    assert.deepEqual(project(graph, node.id).slice(4), originalTree);
    const [base, cutter] = graph.getChildren(node.id);
    const [vector] = graph.getChildren(cutter.id);
    assert.equal(cutter.booleanOperation, "UNION");
    assert.deepEqual(vector.vectorNetwork.regions[0].loops, [[0, 1, 2]]);
    for (const paint of [node.fills[0], node.strokes[0], base.fills[0], vector.vectorNetwork.regions[0].fills[0]]) {
      for (const key of ["r", "g", "b", "a"]) assert.ok(Math.abs(paint.color[key] - paintColor[key]) < 0.00001);
    }
    assert.deepEqual([node.strokes[0].weight, node.strokes[0].align, node.strokes[0].cap, node.strokes[0].join],
      [2, "CENTER", "ROUND", "BEVEL"]);
    assert.deepEqual([node.horizontalConstraint, node.verticalConstraint], ["SCALE", "MAX"]);
    assert.deepEqual(node.fillGeometry, root.fillGeometry);
    assert.deepEqual(node.strokeGeometry, root.strokeGeometry);
  }

  const seed = new SceneGraph();
  const [seedPage] = seed.getPages();
  seed.createNode("FRAME", seedPage.id, { name: "Host", x: 500, y: 10, width: 260, height: 200 });
  const archive = await archiveOf(seed);
  const target = archive.graph;
  const [page] = target.getPages();
  const [frame] = target.getChildren(page.id);
  try {
    await withClipboard(source, target, async ({ copy, paste, view }) => {
      const roots = [root, fallback, empty];
      const fromPort = await parseFigmaClipboard(await copy(roots));
      assert.equal(fromPort.nodes.find(node => node.name === fallback.name).booleanOperation, "XOR");
      const core = materializeFigFragment(fromPort.nodes, fromPort.blobs);
      const [copyRoot, copyFallback, copyEmpty] = core.rootIds.map(id => core.graph.getNode(id));
      verify(core.graph, copyRoot, color);
      assert.equal(copyFallback.booleanOperation, "EXCLUDE");
      assert.deepEqual(copyFallback.fillGeometry, fallback.fillGeometry);
      assert.deepEqual([copyEmpty.booleanOperation, copyEmpty.width, copyEmpty.height, copyEmpty.childIds.length],
        ["INTERSECT", 0, 0, 0]);

      const fromCore = await buildFigmaClipboardHTML(roots, source);
      await paste(fromCore);
      const [, added, savedOutline, emptyIntersection] = target.getChildren(page.id);
      assert.deepEqual(view.snapshot().selection, [added.id, savedOutline.id, emptyIntersection.id]);
      verify(target, added, expectedColor);
      assert.equal(savedOutline.booleanOperation, "EXCLUDE");
      assert.deepEqual(savedOutline.fillGeometry, fallback.fillGeometry);
      assert.deepEqual([emptyIntersection.booleanOperation, emptyIntersection.width, emptyIntersection.height],
        ["INTERSECT", 0, 0]);

      const { meta, binary } = decodeFigmaHtmlPayload(fromCore);
      const [schema, data] = parseFigKiwiChunks(binary);
      const codec = compileSchemaTables(decodeBinarySchema(inflateSync(schema)), undefined, { preserveUnknownEnums: true });
      const definition = codec.definition("Message");
      const message = codec.decode(definition, new ByteBuffer(decompressFigKiwiData(data)));
      const before = view.snapshot(), nodes = structuredClone([...target.nodes]);
      for (const [name, props, code] of [
        ["Union cutter", { booleanOperation: 127 }, "MALFORMED_PAYLOAD"],
        ["Union cutter", { type: "GROUP", frameMaskDisabled: false }, "UNSUPPORTED_FLAVOR"],
        ["Base", { size: { x: -90, y: 80 } }, "MALFORMED_PAYLOAD"],
        ["Vector", { vectorData: { vectorNetworkBlob: message.blobs.length } }, "MALFORMED_PAYLOAD"],
        ["Subtract", { fillGeometry: [{ windingRule: "ODD", commandsBlob: message.blobs.length }] }, "MALFORMED_PAYLOAD"],
      ]) {
        const invalid = structuredClone(message);
        Object.assign(invalid.nodeChanges.find(node => node.name === name), props);
        const buffer = new ByteBuffer();
        codec.encode(definition, invalid, buffer);
        await assert.rejects(paste(wrapFigmaClipboardHtml({ meta, binary: buildFigKiwi(schema, buffer.toUint8Array()) })), { code });
        assert.deepEqual(view.snapshot(), before);
        assert.deepEqual([...target.nodes], nodes);
      }
    });
    await withClipboard(target, target, async ({ copy, cut, paste, view }) => {
      const [, original] = target.getChildren(page.id);
      const select = id => {
        assert.equal(view.apply(view.request({ kind: "select", ids: [id] })).reason, undefined);
        assert.deepEqual(view.snapshot().selection, [id]);
      };
      const history = kind => assert.equal(view.apply(view.request({ kind })).reason, undefined);
      const html = await copy([original]);
      select(frame.id);
      const { inserted: [{ id }] } = await paste(html);
      assert.equal(target.getNode(id).parentId, frame.id);
      assert.deepEqual(view.snapshot().selection, [id]);
      verify(target, target.getNode(id), expectedColor);
      history("undo");
      assert.deepEqual(view.snapshot().selection, [frame.id]);
      assert.deepEqual(target.getChildren(frame.id), []);
      history("redo");
      assert.deepEqual(view.snapshot().selection, [id]);
      assert.equal(target.getNode(id).parentId, frame.id);

      const cutHtml = await cut([target.getNode(id)]);
      assert.equal(view.snapshot().undo, "Cut");
      assert.deepEqual(target.getChildren(frame.id), []);
      history("undo");
      assert.deepEqual(view.snapshot().selection, [id]);
      verify(target, target.getNode(id), expectedColor);
      history("redo");
      assert.deepEqual(target.getChildren(frame.id), []);
      select(original.id);
      const { inserted: [{ id: sibling }] } = await paste(cutHtml);
      assert.equal(target.getNode(sibling).parentId, page.id);
      assert.deepEqual(view.snapshot().selection, [sibling]);
      verify(target, target.getNode(sibling), expectedColor);
      assert.equal(target.getChildren(original.id).length, 2);
      select(frame.id);
      await paste(html);
    });
    await reopen(archive, graph => {
      const [page] = graph.getPages();
      const [frame] = graph.getChildren(page.id);
      const [child] = graph.getChildren(frame.id);
      verify(graph, child, expectedColor);
      const session = bindDocument("reopened", graph);
      try {
        const view = session.attach("clipboard");
        assert.equal(view.apply(view.request({ kind: "select", ids: [child.id] })).reason, undefined);
        assert.deepEqual(view.snapshot().selection, [child.id]);
      } finally {
        session.close();
      }
    });
    source.updateNode(nested.id, { booleanOperation: "BOGUS" });
    await withClipboard(source, source, async ({ cut, view }) => {
      const before = view.snapshot(), clipboard = written;
      await assert.rejects(cut([root]), { code: "MALFORMED_PAYLOAD" });
      assert.equal(written, clipboard);
      assert.deepEqual(view.snapshot(), before);
      assert.equal(source.getNode(root.id), root);
    });
  } finally {
    archive.close();
  }
  console.log("PASS Boolean Kiwi exchange, nested operands, paints and geometry, frame/page placement, Cut/Paste history, FIG reopen and atomic refusals");
}

async function shapeClipboard() {
  const source = new SceneGraph();
  const [sourcePage] = source.getPages();
  const fill = { type: "SOLID", color: red, opacity: 1, visible: true };
  const dash = [12, 5];
  const line = source.createNode("LINE", sourcePage.id, { name: "Dash", x: 20, y: 28, width: 128, height: 0,
    strokes: [{ ...fill, weight: 6, align: "CENTER", cap: "ROUND", join: "BEVEL", dashPattern: dash }],
  });
  const ellipse = source.createNode("ELLIPSE", sourcePage.id, { name: "Arc", x: 30, y: 50, width: 96, height: 80,
    fills: [fill], arcData: { startingAngle: -0.5, endingAngle: 3.25, innerRadius: 0.5 },
  });
  const plain = source.createNode("ELLIPSE", sourcePage.id, { name: "Oval", x: 160, y: 50, width: 72, height: 40 });
  const polygon = source.createNode("POLYGON", sourcePage.id, { name: "Heptagon", x: 150, y: 135,
    width: 80, height: 72, pointCount: 7, fills: [fill],
  });
  const root = source.createNode("BOOLEAN_OPERATION", sourcePage.id, { name: "Shape Union", x: 270, y: 45,
    width: 76, height: 70, fills: [fill],
  });
  source.createNode("STAR", root.id, { name: "Star operand", width: 76, height: 70,
    pointCount: 8, starInnerRadius: 0.625, fills: [fill],
  });
  const star = source.createNode("STAR", sourcePage.id, { name: "Star", x: 270, y: 140, width: 76, height: 70,
    pointCount: 6, starInnerRadius: 0.25, fills: [fill],
  });
  const roots = [line, ellipse, plain, polygon, root, star];
  const projectShape = (graph, node) => [
    node.name, node.type, node.width, node.height, node.arcData, node.pointCount,
    node.type === "STAR" ? node.starInnerRadius : null,
    node.type === "LINE" ? [node.strokeWeight, node.strokeCap, node.strokeJoin, node.dashPattern,
      ...node.strokes.map(({ weight, align, cap, join, dashPattern }) => [weight, align, cap, join, dashPattern])] : null,
    graph.getChildren(node.id).map(child => projectShape(graph, child)),
  ];
  const expected = roots.map(node => projectShape(source, node));
  const verify = (graph, nodes) => {
    assert.deepEqual(nodes.map(node => projectShape(graph, node)), expected);
    assert.deepEqual(nodes.map(node => [node.x - nodes[0].x, node.y - nodes[0].y]),
      roots.map(node => [node.x - line.x, node.y - line.y]));
  };
  const archive = await archiveOf();
  const target = archive.graph;
  const [page] = target.getPages();
  const history = (view, kind) => assert.equal(view.apply(view.request({ kind })).reason, undefined);
  try {
    await withClipboard(source, target, async ({ copy, cut, paste, view }) => {
      const html = await copy(roots);
      const fromPort = await parseFigmaClipboard(html);
      assert.equal(fromPort.nodes.find(node => node.name === polygon.name).type, "REGULAR_POLYGON");
      const core = materializeFigFragment(fromPort.nodes, fromPort.blobs);
      verify(core.graph, core.rootIds.map(id => core.graph.getNode(id)));

      const fromCore = await buildFigmaClipboardHTML(roots, source);
      await paste(fromCore);
      const added = target.getChildren(page.id);
      verify(target, added);
      assert.deepEqual(view.snapshot().selection, added.map(node => node.id));
      assert.equal(view.snapshot().undo, "Paste");
      history(view, "undo");
      assert.deepEqual(target.getChildren(page.id), []);
      history(view, "redo");
      verify(target, target.getChildren(page.id));

      const { meta, binary } = decodeFigmaHtmlPayload(fromCore);
      const [schema, data] = parseFigKiwiChunks(binary);
      const codec = compileSchemaTables(decodeBinarySchema(inflateSync(schema)), undefined, { preserveUnknownEnums: true });
      const definition = codec.definition("Message");
      const message = codec.decode(definition, new ByteBuffer(decompressFigKiwiData(data)));
      const withChanges = (name, props) => {
        const changes = structuredClone(message);
        Object.assign(changes.nodeChanges.find(node => node.name === name), props);
        const buffer = new ByteBuffer();
        codec.encode(definition, changes, buffer);
        return wrapFigmaClipboardHtml({ meta, binary: buildFigKiwi(schema, buffer.toUint8Array()) });
      };
      const before = view.snapshot(), nodes = structuredClone([...target.nodes]);
      for (const [name, props] of [
        ["Arc", { arcData: { startingAngle: NaN, endingAngle: 3.25, innerRadius: 0.5 } }],
        ["Arc", { arcData: { innerRadius: 1.25 } }],
        ["Dash", { size: { x: 128, y: 1 } }],
        ["Dash", { size: { x: 0, y: 0 } }],
        ["Dash", { size: { x: Infinity, y: 0 } }],
        ["Dash", { size: { x: 4097, y: 0 } }],
        ["Dash", { strokeCap: 127 }],
        ["Dash", { strokeWeight: -1 }],
        ["Dash", { dashPattern: [12, -5] }],
        ["Heptagon", { count: 61 }],
        ["Star operand", { count: 2 }],
        ["Star", { starInnerScale: 1.25 }],
      ]) {
        await assert.rejects(paste(withChanges(name, props)), { code: "MALFORMED_PAYLOAD" });
        assert.deepEqual(view.snapshot(), before);
        assert.deepEqual([...target.nodes], nodes);
      }
      for (const [node, change, field] of [
        [ellipse, { arcData: { startingAngle: Infinity, endingAngle: 1, innerRadius: 0.5 } }, "arcData"],
        [ellipse, { arcData: { innerRadius: 0.5 } }, "arcData"],
        [line, { height: 1 }, "height"],
        [polygon, { pointCount: 3.5 }, "pointCount"],
        [star, { starInnerRadius: -0.25 }, "starInnerRadius"],
      ]) {
        const original = node[field];
        source.updateNode(node.id, change);
        const clipboard = written, start = structuredClone([...source.nodes]);
        await assert.rejects(copy(roots), { code: "MALFORMED_PAYLOAD" });
        await assert.rejects(cut(roots), { code: "MALFORMED_PAYLOAD" });
        assert.equal(written, clipboard);
        assert.deepEqual([...source.nodes], start);
        source.updateNode(node.id, { [field]: original });
      }
    });
    await withClipboard(target, target, async ({ cut, paste, view }) => {
      const oldNodes = target.getChildren(page.id);
      const html = await cut(oldNodes);
      assert.deepEqual(target.getChildren(page.id), []);
      assert.equal(view.snapshot().undo, "Cut");
      await paste(html);
      verify(target, target.getChildren(page.id));
      history(view, "undo");
      assert.deepEqual(target.getChildren(page.id), []);
      history(view, "undo");
      assert.deepEqual(target.getChildren(page.id).map(node => node.id), oldNodes.map(node => node.id));
      history(view, "redo");
      assert.deepEqual(target.getChildren(page.id), []);
      history(view, "redo");
      verify(target, target.getChildren(page.id));
    });
    await reopen(archive, graph => verify(graph, graph.getChildren(graph.getPages()[0].id)));
    const frame = target.createNode("FRAME", page.id, { x: 0, y: 0, width: 600, height: 400 });
    await withClipboard(target, target, async ({ copy, cut, paste, view }) => {
      const members = target.getChildren(page.id).filter(node => node.id !== frame.id);
      const html = await copy(members);
      const select = ids => {
        assert.equal(view.apply(view.request({ kind: "select", ids })).reason, undefined);
        assert.deepEqual(view.snapshot().selection, ids);
      };
      select([frame.id]);
      await paste(html);
      const nested = target.getChildren(frame.id);
      verify(target, nested);
      select(nested.map(node => node.id));
      const nestedHtml = await cut(nested);
      assert.deepEqual(target.getChildren(frame.id), []);
      select([frame.id]);
      await paste(nestedHtml);
      verify(target, target.getChildren(frame.id));
    });
  } finally {
    archive.close();
  }
  console.log("PASS geometric Kiwi exchange, Boolean operand, atomic refusal, Cut/Paste history and FIG reopen");
}

async function groupTransfer() {
  const source = new SceneGraph();
  const [page] = source.getPages();
  const host = source.createNode("FRAME", page.id, { name: "Host", x: 300, width: 320, height: 250 });
  source.createNode("TEXT", host.id, { name: "Host label", width: 80, height: 20, text: "Host label" });
  const group = source.createNode("GROUP", page.id, { name: "Artwork", x: 24, y: 32, width: 140, height: 90,
    opacity: 0.75, rotation: 90, blendMode: "MULTIPLY", horizontalConstraint: "CENTER", verticalConstraint: "MAX" });
  source.createNode("RECTANGLE", group.id, { name: "Tile", width: 70, height: 90 });
  const nested = source.createNode("GROUP", group.id, { name: "Nested", x: 80, y: 8, width: 60, height: 82 });
  source.createNode("ELLIPSE", nested.id, { name: "Oval", width: 60, height: 60 });
  source.createNode("TEXT", nested.id, { name: "Label", y: 62, width: 60, height: 20, text: "Label", visible: false });
  source.createNode("FRAME", group.id, { name: "Inset frame", x: 20, y: 12, width: 25, height: 24 });
  const empty = source.createNode("GROUP", page.id, { name: "Empty", x: 200, width: 0, height: 0 });
  const boolean = source.createNode("BOOLEAN_OPERATION", page.id, { name: "Union", x: 150, y: 150, width: 20, height: 20 });
  const operand = source.createNode("GROUP", boolean.id, { name: "Operand", width: 20, height: 20 });
  source.createNode("RECTANGLE", operand.id, { name: "Operand tile", width: 20, height: 20 });
  const component = source.createNode("COMPONENT", page.id, { name: "Main", width: 30, height: 30 });
  const componentGroup = source.createNode("GROUP", component.id, { name: "Component group", width: 30, height: 30 });
  source.createNode("RECTANGLE", componentGroup.id, { name: "Component tile", width: 30, height: 30 });
  const instance = createInstance(source, component.id, page.id);
  assert.ok(instance);
  const projectGroup = (graph, node, root = true) => [
    node.type, node.name, node.width, node.height, node.rotation, node.opacity, node.blendMode,
    node.horizontalConstraint, node.verticalConstraint, node.visible, node.text,
    ...(root ? [] : [node.x, node.y]),
    graph.getChildren(node.id).map(child => projectGroup(graph, child, false)),
  ];
  const roots = [group, empty, boolean, instance];
  const expected = roots.map(node => projectGroup(source, node));
  const verify = (graph, nodes) => {
    assert.equal(nodes.length, roots.length);
    const byTypeAndName = new Map(nodes.map(node => [`${node.type}:${node.name}`, node]));
    assert.deepEqual(roots.map(node => projectGroup(graph, byTypeAndName.get(`${node.type}:${node.name}`))), expected);
  };
  const archive = await archiveOf();
  const target = archive.graph;
  const [targetPage] = target.getPages();
  const select = (view, ids) => {
    assert.equal(view.apply(view.request({ kind: "select", ids })).reason, undefined);
    assert.deepEqual(view.snapshot().selection, ids);
  };
  const history = (view, kind) => assert.equal(view.apply(view.request({ kind })).reason, undefined);
  try {
    await withClipboard(source, target, async ({ copy, cut, paste, view }) => {
      const html = await copy(roots);
      const fromPort = await parseFigmaClipboard(html);
      assert.deepEqual(fromPort.nodes.filter(node => node.resizeToFit).map(node => node.type),
        Array(5).fill("FRAME"));
      const reference = materializeFigFragment(fromPort.nodes, fromPort.blobs);
      verify(reference.graph, reference.rootIds.map(id => reference.graph.getNode(id)));

      const fromCore = await buildFigmaClipboardHTML(roots, source);
      await paste(fromCore);
      verify(target, target.getChildren(targetPage.id));
      assert.deepEqual(new Set(view.snapshot().selection), new Set(target.getChildren(targetPage.id).map(node => node.id)));
      const { meta, binary } = decodeFigmaHtmlPayload(fromCore);
      const [schema, data] = parseFigKiwiChunks(binary);
      const codec = compileSchemaTables(decodeBinarySchema(inflateSync(schema)), undefined, { preserveUnknownEnums: true });
      const definition = codec.definition("Message");
      const message = codec.decode(definition, new ByteBuffer(decompressFigKiwiData(data)));
      const withChanges = (name, props) => {
        const changes = structuredClone(message);
        Object.assign(changes.nodeChanges.find(node => node.name === name), props);
        const buffer = new ByteBuffer();
        codec.encode(definition, changes, buffer);
        return wrapFigmaClipboardHtml({ meta, binary: buildFigKiwi(schema, buffer.toUint8Array()) });
      };
      const before = view.snapshot(), nodes = structuredClone([...target.nodes]);
      const transform = message.nodeChanges.find(node => node.name === group.name).transform;
      for (const [name, props, code] of [
        ["Artwork", { size: { x: -1, y: 90 } }, "MALFORMED_PAYLOAD"],
        ["Artwork", { opacity: NaN }, "MALFORMED_PAYLOAD"],
        ["Artwork", { blendMode: 127 }, "MALFORMED_PAYLOAD"],
        ["Artwork", { transform: { ...transform, m02: Infinity } }, "MALFORMED_PAYLOAD"],
        ["Artwork", { transform: { ...transform, m10: 2 } }, "UNSUPPORTED_FLAVOR"],
        ["Nested", { frameMaskDisabled: false }, "UNSUPPORTED_FLAVOR"],
        ["Oval", { type: "CONNECTOR" }, "UNSUPPORTED_FLAVOR"],
      ]) {
        await assert.rejects(paste(withChanges(name, props)), { code });
        assert.deepEqual(view.snapshot(), before);
        assert.deepEqual([...target.nodes], nodes);
      }
      history(view, "undo");
      assert.deepEqual(target.getChildren(targetPage.id), []);
      await paste(withChanges("Artwork", { type: "GROUP", resizeToFit: undefined }));
      verify(target, target.getChildren(targetPage.id));

      const unsupportedChild = source.createNode("CONNECTOR", nested.id, { name: "Unsupported" });
      const clipboard = written, unchanged = structuredClone([...source.nodes]);
      await assert.rejects(copy(roots), { code: "UNSUPPORTED_FLAVOR" });
      await assert.rejects(cut(roots), { code: "UNSUPPORTED_FLAVOR" });
      assert.equal(written, clipboard);
      assert.deepEqual([...source.nodes], unchanged);
      source.deleteNode(unsupportedChild.id);
      source.updateNode(group.id, { width: 4097 });
      const invalid = structuredClone([...source.nodes]);
      await assert.rejects(cut(roots), { code: "MALFORMED_PAYLOAD" });
      assert.equal(written, clipboard);
      assert.deepEqual([...source.nodes], invalid);
      source.updateNode(group.id, { width: 140 });
    });
    await reopen(archive, graph => verify(graph, graph.getChildren(graph.getPages()[0].id)));
    await withClipboard(source, source, async ({ copy, cut, paste, view }) => {
      const html = await copy([group]);
      select(view, [host.id]);
      await paste(html);
      const pasted = source.getChildren(host.id).at(-1);
      assert.deepEqual(projectGroup(source, pasted), expected[0]);
      assert.deepEqual(view.snapshot().selection, [pasted.id]);
      const cutHtml = await cut([pasted]);
      assert.deepEqual(source.getChildren(host.id).map(node => node.name), ["Host label"]);
      assert.equal(view.snapshot().undo, "Cut");
      select(view, [host.id]);
      await paste(cutHtml);
      const replacement = source.getChildren(host.id).at(-1);
      assert.notEqual(replacement.id, pasted.id);
      assert.deepEqual(projectGroup(source, replacement), expected[0]);
      history(view, "undo");
      assert.deepEqual(source.getChildren(host.id).map(node => node.name), ["Host label"]);
      history(view, "undo");
      assert.equal(source.getChildren(host.id).at(-1).id, pasted.id);
      history(view, "redo");
      assert.deepEqual(source.getChildren(host.id).map(node => node.name), ["Host label"]);
      history(view, "redo");
      assert.equal(source.getChildren(host.id).at(-1).id, replacement.id);
    });
  } finally {
    archive.close();
  }
  const artwork = new SceneGraph();
  const [artworkPage] = artwork.getPages();
  const outer = artwork.createNode("GROUP", artworkPage.id, { name: "Outer", width: 40, height: 40 });
  const inner = artwork.createNode("GROUP", outer.id, { name: "Inner", width: 20, height: 20 });
  const label = artwork.createNode("TEXT", inner.id, { name: "Inner label", text: "Label", width: 20, height: 20 });
  await withClipboard(artwork, artwork, async ({ copy, cut, view }) => {
    select(view, [inner.id]);
    const html = await copy([inner]);
    assert.deepEqual(view.snapshot().selection, [inner.id]);
    artwork.updateNode(outer.id, { locked: true });
    await assert.rejects(cut([inner]), { code: "UNSUPPORTED_FLAVOR" });
    assert.equal(written.figmaHtml, html);
    assert.deepEqual(artwork.getChildren(outer.id).map(node => node.id), [inner.id]);
    artwork.updateNode(outer.id, { locked: false });
    const cutHtml = await cut([inner]);
    assert.deepEqual((await parseFigmaClipboard(cutHtml)).nodes, (await parseFigmaClipboard(html)).nodes);
    assert.equal(artwork.getNode(inner.id), undefined);
    assert.deepEqual(artwork.getChildren(outer.id), []);
    assert.equal(view.snapshot().undo, "Cut");
    history(view, "undo");
    assert.deepEqual(artwork.getChildren(outer.id).map(node => node.id), [inner.id]);
    assert.deepEqual(artwork.getChildren(inner.id).map(node => node.id), [label.id]);
    history(view, "redo");
    assert.deepEqual(artwork.getChildren(outer.id), []);
  });
  console.log("PASS group Kiwi exchange, nested groups and empty group, Boolean and instance trees, frame placement, Cut/Paste history, FIG reopen and atomic refusals");
}

const baseline = Object.keys(layeredGradients).find(kind => process.argv.includes(`--layered-${kind}-baseline`));
if (baseline) {
  const { initial } = layeredGradients[baseline];
  const { graph, cards } = layeredGradientScene(initial);
  const editor = createEditor({ graph });
  editor.select(cards.map(node => node.id));
  const { html } = await editor.prepareCopy();
  const { nodes } = await parseFigmaClipboard(html);
  const [definition] = nodes.filter(node => node.styleType === "FILL");
  const types = definition.fillPaints.map(paint => paint.type);
  const links = nodes.filter(node =>
    node.styleIdForFill?.guid?.sessionID === definition.guid.sessionID &&
    node.styleIdForFill?.guid?.localID === definition.guid.localID).length;
  assert.deepEqual(types, ["SOLID", initial.type]);
  assert.equal(links, 2);
  console.log(`Core Copy: one FILL definition [${types.join(", ")}], ${links} links, top opacity ${definition.fillPaints[1].opacity}`);
  await withClipboard(graph, new SceneGraph(), async ({ copy, paste }) => {
    for (const [name, action] of [["Copy", () => copy(cards)], ["Paste", () => paste(html)]]) {
      await assert.rejects(action(), error => {
        console.log(`Port ${name}: ${error.code}: ${error.message}`);
        return error.code === "UNSUPPORTED_CONTENT";
      });
    }
  });
  process.exit(0);
}

const layeredOnly = Object.keys(layeredGradients).find(kind => process.argv.includes(`--layered-${kind}-only`));
if (layeredOnly) {
  await localFillStyle({ layeredGradient: layeredOnly });
  process.exit(0);
}

await existingPageOrder();
await flippedSourceFrame();
await repeatPair();
await pasteAfterClearing();
await offscreenPasteModes();
await pasteInPlaceOutsideFrame();
await pasteInPlaceAtFrameEdge();
await pastePageContainers();
await localFillStyle();
const insideLine = { weight: 12, align: "INSIDE", cap: "ROUND", join: "BEVEL", dashPattern: [24, 8] };
await localFillStyle({ layered: true });
await localFillStyle({ layered: true, line: insideLine });
for (const layeredGradient of Object.keys(layeredGradients)) await localFillStyle({ layeredGradient });
for (const gradient of [
  {
    type: "GRADIENT_LINEAR",
    initial: { m00: 0.75, m01: 0.125, m02: 0.25, m10: -0.25, m11: 1, m12: 0 },
    edited: { m00: 0.75, m01: 0.125, m02: 0.125, m10: -0.25, m11: 1, m12: 0 },
  },
  {
    type: "GRADIENT_RADIAL",
    initial: { m00: 1, m01: 0, m02: 0.125, m10: 0, m11: 2, m12: -0.25 },
    edited: { m00: 2, m01: 0, m02: -0.5, m10: 0, m11: 1, m12: -0.125 },
  },
  {
    type: "GRADIENT_ANGULAR",
    initial: { m00: 0, m01: 1, m02: 0, m10: -1, m11: 0, m12: 1 },
    edited: { m00: 0, m01: -1, m02: 1, m10: 1, m11: 0, m12: 0 },
  },
  {
    type: "GRADIENT_DIAMOND",
    initial: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
    edited: { m00: 1, m01: 1, m02: -0.5, m10: 0, m11: 1, m12: 0 },
  },
]) {
  await localFillStyle({ gradient });
  await localFillStyle({ gradient, line: insideLine });
}
for (const align of ["INSIDE", "CENTER", "OUTSIDE"])
  await localFillStyle({ line: { ...insideLine, align } });
await effectDependencyIsolation();
await effectRadiusBindings("DROP_SHADOW", "INNER_SHADOW");
await effectRadiusBindings("FOREGROUND_BLUR", "FOREGROUND_BLUR");
await effectRadiusBindings("BACKGROUND_BLUR", "BACKGROUND_BLUR");
for (const type of ["BACKGROUND_BLUR", "FOREGROUND_BLUR"]) {
  await effectRadiusBindings(type, type, {
    startRadius: 2, startOffset: { x: 0.25, y: 0.125 }, endOffset: { x: 0.75, y: 0.875 },
  });
}
await shadowLengthBindings();
await shadowColorBindings("display-p3", "srgb");
await shadowColorBindings("srgb", "display-p3");
await boundEffectStyle();
await cutBeforeStyleRebind("LAYER_BLUR");
await cutBeforeStyleRebind("BACKGROUND_BLUR");
await cutBeforeStyleRebind("BACKGROUND_BLUR", { progressive: true });
await cutBeforeStyleRebind("FOREGROUND_BLUR", { progressive: true });
await cutBeforeStyleRebind("FOREGROUND_BLUR", { progressive: true, removeCollection: true });
await deletedShadowCollection();
await paintedStrokeClipboard();
await shadowClipboard("INNER_SHADOW");
await shadowClipboard("DROP_SHADOW");
await blurClipboard("FOREGROUND_BLUR");
await blurClipboard("FOREGROUND_BLUR", true);
await blurClipboard("BACKGROUND_BLUR");
await blurClipboard("BACKGROUND_BLUR", true);
await glassClipboard();
await noiseClipboard();
await textureClipboard();
await importedEffectRefusal();
await vectorAndIconClipboard();
await booleanClipboard();
await shapeClipboard();
await groupTransfer();

const errors = [];
for (const test of [sameDocumentVariables, crossDocumentVariables, unresolvedClipboardVariables]) {
  try {
    await test();
  } catch (error) {
    console.error(test.name, error);
    errors.push(test.name);
  }
}
assert.deepEqual(errors, [], "variable clipboard cases");
