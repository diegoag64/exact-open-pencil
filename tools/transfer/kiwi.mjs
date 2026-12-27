import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { buildFigmaClipboardHTML } from "@open-pencil/core/clipboard";
import { materializeFigFragment } from "@open-pencil/fig";
import { parseFigmaClipboard } from "@open-pencil/fig/clipboard";
import { forEachImageReference } from "@open-pencil/fig/node-change";
import { SceneGraph } from "@open-pencil/scene-graph";
import { convertColor } from "@open-pencil/scene-graph/color";
import { computeImageHash } from "@open-pencil/scene-graph/images";
import { buildFigKiwi, parseFigKiwiChunks } from "@open-pencil/kiwi/fig/container";
import { deflateSync } from "fflate";
import { bindDocument } from "../../engine/session.mjs";
import { figTransferDocument } from "../../engine/fig-transfer.mjs";
import { decodeFigmaHtmlPayload, wrapFigmaClipboardHtml } from "../../engine/transfer-format.mjs";
import { BrowserTransferProvider } from "../../engine/transfer-providers.mjs";
import { WorkspaceTransferController } from "../../engine/transfer-workspace.mjs";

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
const event = html => ({ types: ["text/html"], files: [], getData: () => html });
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
} finally {
  controller.dispose();
  session.close();
}
