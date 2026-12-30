import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  BinaryHandleStore, DEFAULT_MAX_PAYLOAD_BYTES, TRANSFER_FLAVORS, TransferError, TransferSession,
  decodeFigmaHtmlPayload, encodeFigmaHtmlPayload, negotiateClipboardFlavor, planPastePlacement,
  shouldBypassCanvasTransfer, validateSafeSvg,
} from "../../engine/transfer.mjs";
import {
  BrowserTransferProvider, MacOSTransferProvider, captureWebTransfer, readWebTransfer, restoreWebTransfer,
  decodeTransferDocument, encodeTransferDocument,
} from "../../engine/transfer-providers.mjs";
import { createNamedMacOSPasteboard } from "../../engine/transfer-pasteboard.mjs";
import {
  ICONIFY_ORIGIN, MAX_ICON_BYTES, MAX_STOCK_PHOTO_JSON_BYTES, assertScopedUrl, createPreviewSession,
  fetchIconSet, fetchStockPhotoBytes, iconPreviewUrl, normalizeCropRect, reportStockPhotoUse, searchIcons,
  searchStockPhotos,
} from "../../engine/transfer-media.mjs";
import { WorkspaceTransferController, bindWebWorkspace } from "../../engine/transfer-workspace.mjs";

const tests = [];
const test = (name, run) => tests.push({ name, run });
const error = code => cause => cause instanceof TransferError && cause.code === code;
const bytes = value => new TextEncoder().encode(value);
const base64 = value => Buffer.from(value).toString("base64");
const file = (content, name = "photo.png") => ({ bytes: bytes(content), mimeType: "image/png", name });
const node = (id, x = 12, y = 30, extra = {}) => ({ id, x, y, ...extra });
const rawHtml = (meta, binary) => "<!--(figmeta)" + meta + "(/figmeta)--><!--(figma)" + binary + "(/figma)-->";
const figma = encodeFigmaHtmlPayload({ meta: { name: "試験" }, binary: bytes("abc") });
const destination = "destination";

function document(nodes = [], handleStore) {
  let sequence = 0;
  const batches = [];
  return {
    nodes: [...nodes],
    nextId: () => "inserted:" + ++sequence,
    commitBatch(label, inserted) {
      batches.push({ label, size: inserted.length });
      this.nodes.push(...inserted);
      return "undo:" + batches.length;
    },
    undo() {
      const { size } = batches.pop();
      for (const node of this.nodes.splice(-size)) {
        for (const asset of node.assets ?? []) handleStore?.release(asset.handleId);
      }
    },
    snapshot() { return structuredClone({ nodes: this.nodes, batches }); },
  };
}

function provider(flavor, data, { platform = "macos", allowed = true, decodeFigma } = {}) {
  return {
    platform, decodeFigma,
    async requestPermission(mode) {
      assert.equal(mode, "read");
      return allowed;
    },
    async readFlavors() { return [flavor]; },
    async readFlavor(selected) { return data; },
  };
}

const pasteInto = (session, targetDoc, options) => session.paste({ targetDoc, targetPageId: destination, ...options });
async function refused(session, targetDoc, code, options) {
  const before = targetDoc.snapshot();
  await assert.rejects(pasteInto(session, targetDoc, options), error(code));
  assert.deepEqual(targetDoc.snapshot(), before, "Atomic paste mismatch: target document changed after rejected payload");
}

test("seven clipboard flavors, ordered MIME negotiation and Sketch platform gating", () => {
  const offers = [
    "text/plain", "application/x-openpencil-style", "Files", "image/png", "image/svg+xml",
    "com.bohemiancoding.sketch.v3", { type: "text/html", data: figma },
  ];
  assert.deepEqual(TRANSFER_FLAVORS, ["figma-html", "sketch-macos", "svg", "image", "files", "styles", "text"]);
  for (const [index, flavor] of TRANSFER_FLAVORS.entries()) {
    assert.equal(negotiateClipboardFlavor(offers.slice(0, offers.length - index)), flavor);
    assert.equal(negotiateClipboardFlavor([flavor]), flavor);
  }
  for (const version of ["v2", "v3"]) {
    assert.equal(negotiateClipboardFlavor(["com.bohemiancoding.sketch." + version]), "sketch-macos");
  }
  for (const type of ["png", "jpeg", "webp", "gif", "avif"]) {
    assert.equal(negotiateClipboardFlavor(["image/" + type]), "image");
  }
  assert.equal(negotiateClipboardFlavor(offers.slice(0, -1), { platform: "web" }), "svg");
  assert.equal(negotiateClipboardFlavor([{ type: "text/html", data: "<p>Not Figma</p>" }, "text/plain"]), "text");
  assert.equal(negotiateClipboardFlavor(["text/html", "unknown"]), null);
  assert.equal(negotiateClipboardFlavor([]), null);
});

test("native fields bypass canvas transfer without reading permission or changing the document", async () => {
  const session = new TransferSession({ provider: {
    requestPermission() { assert.fail("Native editing must not ask for clipboard access"); },
  } });
  const doc = document();
  for (const focusTarget of [
    { tagName: "INPUT" }, { tagName: "textarea" }, { tagName: "SELECT" },
    { isContentEditable: true }, { isNativeField: true },
  ]) {
    assert.equal(shouldBypassCanvasTransfer(focusTarget), true);
    assert.deepEqual(await pasteInto(session, doc, { focusTarget }), { bypassed: true, inserted: [] });
  }
  assert.equal(shouldBypassCanvasTransfer({ tagName: "CANVAS" }), false);
  assert.equal(shouldBypassCanvasTransfer(null), false);
  assert.deepEqual(doc.snapshot(), { nodes: [], batches: [] });
});

test("binary ownership, SHA-256 deduplication, bounds and stale handles", async () => {
  assert.equal(DEFAULT_MAX_PAYLOAD_BYTES, 50 * 1024 * 1024);
  const store = new BinaryHandleStore({ maxBytes: 3 });
  const input = Buffer.from("abc");
  const first = await store.acquire(input, { mimeType: "image/png", name: "photo.png" });
  assert.deepEqual(first, {
    handleId: "handle:1", digest: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    byteLength: 3, mimeType: "image/png", deduplicated: false,
  });
  input.fill(0);
  assert.deepEqual(await store.acquire(bytes("abc")), {
    ...first, mimeType: "application/octet-stream", deduplicated: true,
  });
  store.read(first.handleId).fill(0);
  assert.deepEqual(store.read(first.handleId), bytes("abc"));
  assert.deepEqual(store.stats(), { liveCount: 1, releasedCount: 0, totalBytes: 3 });
  await assert.rejects(() => store.acquire(bytes("abcd")), error("PAYLOAD_TOO_LARGE"));
  await assert.rejects(() => store.acquire([1]), error("MALFORMED_PAYLOAD"));
  assert.throws(() => store.read("handle:999"), error("UNKNOWN_HANDLE"));
  store.release(first.handleId);
  assert.deepEqual(store.read(first.handleId), bytes("abc"));
  store.release(first.handleId);
  assert.throws(() => store.read(first.handleId), error("HANDLE_RELEASED"));
  const replacement = await store.acquire(bytes("abc"));
  assert.notEqual(replacement.handleId, first.handleId);
  store.dispose();
  assert.throws(() => store.read(replacement.handleId), error("HANDLE_RELEASED"));
  assert.deepEqual(store.stats(), { liveCount: 0, releasedCount: 2, totalBytes: 0 });
});

test("failed asynchronous acquisition releases only its own reference", async () => {
  const store = new BinaryHandleStore();
  const started = Promise.withResolvers(), finish = Promise.withResolvers();
  const failed = store.acquire(bytes("image"), {}, async ({ handleId }) => {
    assert.deepEqual(store.read(handleId), bytes("image"));
    started.resolve(handleId);
    await finish.promise;
  });
  const handleId = await started.promise;
  const other = await store.acquire(bytes("image"));
  assert.equal(other.handleId, handleId);
  const refusal = Error("Validation failed");
  finish.reject(refusal);
  await assert.rejects(failed, refusal);
  assert.deepEqual(store.read(handleId), bytes("image"));
  store.release(handleId);
  assert.deepEqual(store.stats(), { liveCount: 0, releasedCount: 1, totalBytes: 0 });
});

test("Figma HTML envelopes round-trip and reject malformed or oversized input before decoding nodes", async () => {
  const expected = { meta: { name: "試験" }, binary: bytes("abc") };
  assert.deepEqual(decodeFigmaHtmlPayload(figma), expected);
  const wrapped = "<meta charset='utf-8'><span data-metadata=\"" +
    figma.replace("--><!--", "-->\"></span><span data-buffer=\"<!--") + "\"></span>";
  assert.deepEqual(decodeFigmaHtmlPayload(wrapped), expected);
  const target = document([node("existing")]);
  const inputs = [
    "<span>Missing markers</span>", rawHtml("e30=", ""), rawHtml("e30=", "!!!!"),
    rawHtml("e30=", "A==="), rawHtml("e30=", "YR=="), rawHtml(base64("{"), "YQ=="),
    rawHtml(base64("[]"), "YQ=="), rawHtml(base64("null"), "YQ=="), rawHtml("/w==", "YQ=="),
  ];
  for (const html of inputs) {
    assert.throws(() => decodeFigmaHtmlPayload(html), error("MALFORMED_PAYLOAD"));
    await refused(new TransferSession({ provider: provider("figma-html", html) }), target, "MALFORMED_PAYLOAD");
  }
  assert.throws(() => decodeFigmaHtmlPayload(figma, { maxBytes: 2 }), error("PAYLOAD_TOO_LARGE"));
  const largeMeta = encodeFigmaHtmlPayload({ meta: { name: "x".repeat(64) }, binary: bytes("a") });
  assert.throws(() => decodeFigmaHtmlPayload(largeMeta, { maxBytes: 64 }), error("PAYLOAD_TOO_LARGE"));
  const envelopeSize = Buffer.byteLength(figma);
  assert.deepEqual(decodeFigmaHtmlPayload(figma, { maxBytes: envelopeSize }), expected);
  assert.throws(() => decodeFigmaHtmlPayload(" " + figma, { maxBytes: envelopeSize }), error("PAYLOAD_TOO_LARGE"));
  const session = new TransferSession({
    provider: provider({ type: "text/html", data: wrapped }, wrapped, {
      decodeFigma(envelope) {
        assert.deepEqual(envelope, expected);
        return { nodes: [node("figma")] };
      },
    }),
  });
  assert.equal((await pasteInto(session, target, { pasteInPlace: true })).flavor, "figma-html");
});

test("unsafe SVG is refused without inserting content", async () => {
  const target = document([node("existing")]);
  for (const body of [
    "<script />", "<g onload='run()' />", "<a href='javascript:run()' />", "<foreignObject />",
    "<a href='java&#x73;cript:run()' />", "<a href='java&#10;script:run()' />",
  ]) {
    const svg = "<svg>" + body + "</svg>";
    assert.throws(() => validateSafeSvg(svg), error("UNSAFE_MARKUP"));
    await refused(new TransferSession({ provider: provider("image/svg+xml", svg) }), target, "UNSAFE_MARKUP");
  }
  assert.throws(() => validateSafeSvg("<div><svg/></div>"), error("MALFORMED_PAYLOAD"));
  for (const malformed of ["<svg><g></rect></svg>", "<svg><g></svg>", "<svg><g/>", "<svg/><svg/>"]) {
    assert.throws(() => validateSafeSvg(malformed), error("MALFORMED_PAYLOAD"));
    await refused(new TransferSession({ provider: provider("svg", malformed) }), target, "MALFORMED_PAYLOAD");
  }
  const balanced = '<svg><!-- </svg> --><?example test?><g id="a>b"><![CDATA[</g>]]><rect/></g></svg>';
  assert.equal(validateSafeSvg(balanced), balanced);
  assert.throws(() => validateSafeSvg("<svg>é</svg>", { maxBytes: 12 }), error("PAYLOAD_TOO_LARGE"));
  const svg = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>';
  const svgWithText = "<svg><text>JavaScript: guide</text></svg>";
  assert.equal(validateSafeSvg(svgWithText), svgWithText);
  assert.throws(() => validateSafeSvg('<svg><a href="javascript:alert(1)">x</a></svg>'), error("UNSAFE_MARKUP"));
  const pasted = await pasteInto(new TransferSession({ provider: provider("svg", svg) }), target);
  assert.equal(pasted.inserted[0].svg, svg);
});

test("permission denial and unsupported flavor do not change the document", async () => {
  const denied = provider("text", "unused", { allowed: false });
  denied.readFlavors = () => assert.fail("Denied provider must not read clipboard");
  const target = document([node("existing")]);
  await refused(new TransferSession({ provider: denied }), target, "PERMISSION_DENIED");
  await refused(new TransferSession({ provider: provider("unrecognized", null) }), target, "UNSUPPORTED_FLAVOR");
  const empty = new TransferSession({ provider: provider("text", "") });
  const before = target.snapshot();
  assert.deepEqual(await pasteInto(empty, target), {
    bypassed: false, flavor: "text", inserted: [], undoGroupId: null, deduplicatedAssets: 0,
  });
  assert.deepEqual(target.snapshot(), before);
});

test("one-pass ID remap, paste-in-place, same-page collision, cross-page paste and single-step undo", async () => {
  const selection = [
    node("parent", 12, 30, { childIds: ["child"], assets: [file("abc")] }),
    node("child", 5, 8, { parentId: "parent", dependencyIds: ["parent", "external"], assets: [file("abc")] }),
  ];
  for (const [sourcePageId, pasteInPlace, pageOfExisting, offset] of [
    [destination, true, destination, 0], [destination, false, destination, 16],
    [destination, false, "different", 0], ["different", false, destination, 0],
  ]) {
    const handleStore = new BinaryHandleStore();
    const target = document([node("existing", 12, 30, { pageId: pageOfExisting })], handleStore);
    const before = target.snapshot();
    const session = new TransferSession({
      handleStore, provider: provider("com.bohemiancoding.sketch.v3", {
        sourcePageId, nodes: [{ ...selection[0], parentId: sourcePageId }, selection[1]],
      }),
    });
    const pasted = await pasteInto(session, target, { pasteInPlace });
    assert.equal(pasted.bypassed, false);
    assert.equal(pasted.flavor, "sketch-macos");
    assert.equal(pasted.undoGroupId, "undo:1");
    assert.equal(pasted.deduplicatedAssets, 1);
    const [parent, child] = pasted.inserted;
    assert.deepEqual([parent.id, child.id], ["inserted:1", "inserted:2"]);
    assert.deepEqual([parent.childIds, child.parentId, child.dependencyIds], [[child.id], parent.id, [parent.id, "external"]]);
    assert.deepEqual([parent.pageId, child.pageId], [destination, destination]);
    assert.equal(parent.parentId, destination);
    assert.deepEqual([parent.x, parent.y, child.x, child.y], [12 + offset, 30 + offset, 5, 8]);
    assert.equal(parent.assets[0].handleId, child.assets[0].handleId);
    assert.deepEqual(handleStore.read(parent.assets[0].handleId), bytes("abc"));
    target.undo();
    assert.deepEqual(target.snapshot(), before);
    assert.throws(() => handleStore.read(parent.assets[0].handleId), error("HANDLE_RELEASED"));
  }
  const [placed] = planPastePlacement({
    nodes: [node("first")], sourcePageId: destination, targetPageId: destination,
    existingNodes: [node("existing")], offset: { x: -1, y: 2 }, nextId: () => "new",
  });
  assert.deepEqual(placed, { id: "new", x: 11, y: 32, pageId: destination });
  assert.equal(selection[1].parentId, "parent");
});

test("a child-local coordinate match does not offset a same-page paste", () => {
  const nodes = [node("parent"), node("child", 5, 8, { parentId: "parent" })];
  let id = 0;
  const placed = planPastePlacement({ nodes, sourcePageId: destination, targetPageId: destination,
    existingNodes: [node("existing", 5, 8)], nextId: () => "new:" + ++id });
  assert.deepEqual(placed.map(({ x, y }) => [x, y]), [[12, 30], [5, 8]]);
});

test("a tab closing during pending clipboard decode does not publish a batch", async () => {
  const target = document();
  const handleStore = new BinaryHandleStore();
  const existing = await handleStore.acquire(bytes("abc"));
  const { promise: started, resolve: start } = Promise.withResolvers();
  const { promise: decode, resolve: finish } = Promise.withResolvers();
  const session = new TransferSession({
    handleStore, provider: provider("figma-html", figma, { decodeFigma() { start(); return decode; } }),
  });
  const pending = refused(session, target, "HANDLE_RELEASED");
  await started;
  handleStore.dispose();
  finish({ nodes: [node("late")] });
  await pending;
  assert.throws(() => handleStore.read(existing.handleId), error("HANDLE_RELEASED"));
});

test("drop digests deduplicate content and an oversized file rolls back the batch and handle ownership", async () => {
  const handleStore = new BinaryHandleStore();
  const targetDoc = document([node("existing")], handleStore);
  const before = targetDoc.snapshot();
  const files = [file("abc"), file("abc", "renamed.png"), file("xyz")];
  const session = new TransferSession({ handleStore, maxBytes: 3, provider: provider("files", files) });
  const drop = files => session.dropFiles({ targetDoc, targetPageId: destination, files });
  await assert.rejects(() => drop([files[0], files[1], file("oversized")]), error("PAYLOAD_TOO_LARGE"));
  assert.deepEqual(targetDoc.snapshot(), before);
  assert.deepEqual(handleStore.stats(), { liveCount: 0, releasedCount: 1, totalBytes: 0 });
  assert.deepEqual(await drop([]), { inserted: [], undoGroupId: null, deduplicatedAssets: 0 });
  for (const fromClipboard of [false, true]) {
    const result = fromClipboard ? await pasteInto(session, targetDoc) : await drop(files);
    assert.equal(result.undoGroupId, "undo:1");
    assert.equal(result.deduplicatedAssets, 1);
    assert.deepEqual(result.inserted.map(node => node.name), ["photo.png", "photo.png"]);
    assert.notEqual(result.inserted[0].assets[0].digest, result.inserted[1].assets[0].digest);
    assert.equal(handleStore.stats().totalBytes, 6);
    targetDoc.undo();
    assert.deepEqual(targetDoc.snapshot(), before);
  }
});

async function malformedBatch(allowPartialOnError) {
  const target = document([node("existing")]);
  const handleStore = new BinaryHandleStore();
  const session = new TransferSession({
    allowPartialOnError, handleStore, provider: provider("figma-html", figma, {
      decodeFigma: () => ({ nodes: [node("valid", 0, 0, { assets: [file("abc")] }), node("invalid", NaN)] }),
    }),
  });
  await refused(session, target, "MALFORMED_PAYLOAD");
  assert.equal(handleStore.stats().liveCount, 0);
}

test("a malformed node after a valid node and image leaves no partial insertion", () => malformedBatch(false));

const png = new Uint8Array(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=", "base64",
));
const pngType = "image/png";
const textType = "text/plain";
const htmlType = "text/html";
const svgType = "image/svg+xml";
const unsafeSvg = "<svg><script/></svg>";
const clipboardItem = representations => ({
  types: Object.keys(representations),
  getType(type) {
    const value = representations[type];
    return value instanceof Blob ? value : new Blob([value], { type });
  },
});
const eventTransfer = (strings = {}, files = []) => ({
  types: [...Object.keys(strings), ...(files.length ? ["Files"] : [])],
  files, getData: type => strings[type],
});

test("the web worker receives a synchronous snapshot of paste and dropped files", async () => {
  const files = [new File([png], "pixel.png", { type: pngType }), new File([], "dropped.fig")];
  const strings = { [textType]: "before", "text/uri-list": "ignored" };
  const input = captureWebTransfer(eventTransfer(strings, files));
  strings[textType] = "after";
  const restored = restoreWebTransfer(input);
  assert.deepEqual(restored.types, [textType]);
  assert.equal(restored.getData(textType), "before");
  assert.deepEqual(restored.files, files);
  assert.equal(captureWebTransfer(undefined), undefined);
  const empty = new BrowserTransferProvider({ clipboardData: restoreWebTransfer(captureWebTransfer(eventTransfer())) });
  assert.deepEqual(await empty.readFlavors(), []);
});

async function sourceSelection() {
  const sourcePageId = "source-page";
  const handleStore = new BinaryHandleStore();
  const image = await handleStore.acquire(png, { mimeType: pngType, name: "one.png" });
  const source = document([
    node("instance", 12, 30, { parentId: sourcePageId, childIds: ["nested"], kind: "instance" }),
    node("nested", 5, 8, { parentId: "instance", childIds: ["photo"], dependencyIds: ["instance"], kind: "instance" }),
    node("photo", 2, 3, { parentId: "nested", kind: "image", assets: [image] }),
  ]);
  const figmaHtml = encodeTransferDocument({ sourcePageId, nodes: source.nodes }, { handleStore });
  handleStore.dispose();
  return { source, figmaHtml };
}

async function verifyDocumentPaste(provider) {
  const handleStore = new BinaryHandleStore();
  const target = document([node("existing")], handleStore);
  const before = target.snapshot();
  const { flavor, inserted, undoGroupId } = await pasteInto(new TransferSession({ provider, handleStore }), target);
  assert.equal(flavor, "figma-html");
  assert.equal(undoGroupId, "undo:1");
  assert.equal(target.snapshot().batches.length, 1);
  const [instance, nested, photo] = inserted;
  assert.deepEqual(inserted.map(({ x, y, kind }) => [x, y, kind]), [
    [12, 30, "instance"], [5, 8, "instance"], [2, 3, "image"],
  ]);
  assert.deepEqual(inserted.map(node => node.parentId), [destination, instance.id, nested.id]);
  assert.deepEqual([instance.childIds, nested.childIds, nested.dependencyIds], [[nested.id], [photo.id], [instance.id]]);
  const [asset] = photo.assets;
  assert.equal(asset.digest, createHash("sha256").update(png).digest("hex"));
  assert.deepEqual(handleStore.read(asset.handleId), png);
  target.undo();
  assert.deepEqual(target.snapshot(), before);
  assert.throws(() => handleStore.read(asset.handleId), error("HANDLE_RELEASED"));
  return asset.digest;
}

test("browser ClipboardItem negotiation, owned document copy and plain text fallback", async () => {
  const { source, figmaHtml } = await sourceSelection();
  const before = source.snapshot();
  let items;
  const originalClipboardItem = globalThis.ClipboardItem;
  globalThis.ClipboardItem = function(representations) { return clipboardItem(representations); };
  try {
    const provider = new BrowserTransferProvider({ clipboard: {
      read: async options => {
        assert.deepEqual(options, { unsanitized: [htmlType] });
        return items;
      },
      write: async value => { items = value; },
    } });
    await provider.writeTransfer({ figmaHtml, plainText: "Copy label 日本語" });
    const [item] = items;
    assert.deepEqual(item.types, [htmlType, textType]);
    const serialized = figmaHtml.replaceAll("<!--", "&lt;!--").replaceAll("-->", "--&gt;");
    items[0] = clipboardItem({ [htmlType]: serialized, [textType]: await item.getType(textType).text() });
    items.push(clipboardItem({ [pngType]: png }));
    await verifyDocumentPaste(provider);
    assert.deepEqual(source.snapshot(), before);
    assert.equal(await provider.readFlavor("text"), "Copy label 日本語");
    const clipboard = { readText: async () => "Copy label 日本語" };
    const session = new TransferSession({ provider: new BrowserTransferProvider({ clipboard }) });
    assert.equal((await pasteInto(session, document())).inserted[0].text, "Copy label 日本語");
    for (const mimeType of ["png", "jpeg", "webp", "gif", "avif"].map(type => "image/" + type)) {
      items = [clipboardItem({ [textType]: "label", [mimeType]: png })];
      const inserted = (await pasteInto(new TransferSession({ provider }), document())).inserted;
      assert.equal(inserted[0].assets[0].mimeType, mimeType);
    }
    items = [clipboardItem({ "web application/x-openpencil-style": '{"nodes":[{"id":"style","x":0,"y":0,"kind":"style"}]}' })];
    assert.equal((await pasteInto(new TransferSession({ provider }), document())).inserted[0].kind, "style");
    items = [clipboardItem({ [htmlType]: "<p>Ordinary HTML</p>", [textType]: "text" })];
    assert.equal((await pasteInto(new TransferSession({ provider }), document())).flavor, "text");
    items = [clipboardItem({ [htmlType]: figma, [textType]: "Unsupported foreign document" })];
    assert.equal((await pasteInto(new TransferSession({ provider }), document())).inserted[0].text, "Unsupported foreign document");
    items = [];
    await refused(new TransferSession({ provider }), document(), "UNSUPPORTED_FLAVOR");
  } finally {
    if (originalClipboardItem === undefined) delete globalThis.ClipboardItem;
    else globalThis.ClipboardItem = originalClipboardItem;
  }
});

test("browser event clipboard image paste and drag-file extraction preserve bytes and deduplicate content", async () => {
  const image = name => new File([png], name, { type: pngType });
  const dropped = eventTransfer({}, [image("one.png"), image("different.png"), new File(["doc"], "notes.txt")]);
  const clipboardData = eventTransfer({ [textType]: "fallback" }, [image("one.png")]);
  const provider = new BrowserTransferProvider({ clipboardData, clipboard: { read: () => assert.fail("Event needs no clipboard permission") } });
  const handleStore = new BinaryHandleStore();
  const target = document([], handleStore);
  const session = new TransferSession({ provider, handleStore });
  clipboardData.files.length = 0;
  const pasted = await pasteInto(session, target);
  assert.equal(pasted.flavor, "image");
  assert.equal(pasted.inserted[0].kind, "image");
  assert.deepEqual(handleStore.read(pasted.inserted[0].assets[0].handleId), png);
  target.undo();
  const files = await provider.extractDropFiles(dropped);
  const result = await session.dropFiles({ targetDoc: target, targetPageId: destination, files });
  assert.equal(result.deduplicatedAssets, 1);
  assert.deepEqual(result.inserted.map(node => node.name), ["one.png", "notes.txt"]);
  const batchProvider = new BrowserTransferProvider({ clipboardData: dropped });
  const batch = await pasteInto(new TransferSession({ provider: batchProvider }), document());
  assert.equal(batch.flavor, "files");
  assert.deepEqual(batch.inserted.map(node => node.name), ["one.png", "notes.txt"]);
  assert.deepEqual(await provider.extractDropFiles(eventTransfer()), []);
  await assert.rejects(new BrowserTransferProvider({ maxBytes: png.byteLength }).extractDropFiles(dropped), error("PAYLOAD_TOO_LARGE"));
  await assert.rejects(provider.extractDropFiles(eventTransfer({}, [new File([unsafeSvg], "bad.svg")])), error("UNSAFE_MARKUP"));
});

test("browser permission denial, malformed Figma HTML, oversized image and unsafe SVG never insert", async () => {
  const target = document([node("existing")]);
  for (const name of ["NotAllowedError", "SecurityError"]) {
    const deny = () => { throw new DOMException("Blocked", name); };
    for (const clipboard of [{ read: deny }, { readText: deny }, { read: async () => [{ types: [pngType], getType: deny }] }]) {
      await refused(new TransferSession({ provider: new BrowserTransferProvider({ clipboard }) }), target, "PERMISSION_DENIED");
    }
  }
  const unsafe = new BrowserTransferProvider({ clipboardData: eventTransfer({ [svgType]: unsafeSvg }) });
  await refused(new TransferSession({ provider: unsafe }), target, "UNSAFE_MARKUP");
  for (const html of [rawHtml(base64("{}"), "!!!!"), "<!--(figma)incomplete"]) {
    const clipboardData = eventTransfer({ [htmlType]: html, [textType]: "fallback" });
    await refused(new TransferSession({ provider: new BrowserTransferProvider({ clipboardData }) }), target, "MALFORMED_PAYLOAD");
  }
  const large = new BrowserTransferProvider({ maxBytes: 1, clipboard: {
    read: async () => [clipboardItem({ [pngType]: png })],
  } });
  await refused(new TransferSession({ provider: large }), target, "PAYLOAD_TOO_LARGE");
});

test("AbortSignal cancels in-flight browser image and drag-file reads without a late batch", async () => {
  const target = document([node("existing")]);
  for (const drag of [false, true]) {
    const { promise: started, resolve: start } = Promise.withResolvers();
    const { promise: buffer, resolve: finish } = Promise.withResolvers();
    const blob = { size: png.byteLength, type: pngType, arrayBuffer() { start(); return buffer; } };
    const provider = new BrowserTransferProvider({ clipboardData: eventTransfer({}, [blob]) });
    const abort = new AbortController();
    const pending = drag ? assert.rejects(provider.extractDropFiles(eventTransfer({}, [blob]), { signal: abort.signal }), error("CANCELLED")) :
      refused(new TransferSession({ provider }), target, "CANCELLED", { signal: abort.signal });
    await started;
    abort.abort();
    await pending;
    finish(png.buffer);
  }
});

test("versioned transfer document codec bounds and validates decoded assets", () => {
  const empty = encodeTransferDocument({ nodes: [] });
  const { meta } = decodeFigmaHtmlPayload(empty);
  assert.deepEqual(decodeTransferDocument(decodeFigmaHtmlPayload(empty)), { sourcePageId: undefined, nodes: [] });
  assert.throws(() => decodeTransferDocument({ meta: { ...meta, version: 2 }, binary: bytes("{}") }), error("UNSUPPORTED_FLAVOR"));
  for (const invalid of ["[", '{"nodes":[{"assets":[{"data":"!"}]}]}']) {
    assert.throws(() => decodeTransferDocument({ meta, binary: bytes(invalid) }), error("MALFORMED_PAYLOAD"));
  }
  assert.throws(() => encodeTransferDocument({ nodes: [node("big", 0, 0, { assets: [file("abc")] })] }, { maxBytes: 2 }),
    error("PAYLOAD_TOO_LARGE"));
  const unsafe = encodeTransferDocument({ nodes: [node("svg", 0, 0, { svg: unsafeSvg })] });
  assert.throws(() => decodeTransferDocument(decodeFigmaHtmlPayload(unsafe)), error("UNSAFE_MARKUP"));
});

test("macOS UTI mapping, Sketch decode and permission use the injected pasteboard", async () => {
  const { figmaHtml } = await sourceSelection();
  const representations = {
    "public.html": figmaHtml,
    "public.svg-image": "<svg/>",
    "public.png": png, "public.jpeg": png, "public.webp": png, "public.gif": png,
    "com.compuserve.gif": png, "org.webmproject.webp": png,
    "public.file-url": [file("file")],
    "public.utf8-plain-text": "fallback",
    "com.bohemiancoding.sketch.v3": bytes("Sketch"),
    "com.bohemiancoding.sketch.v2": bytes("Sketch"),
  };
  let types = Object.keys(representations);
  const pasteboard = {
    readTypes: () => ({ types, changeCount: 9 }),
    read(uti, { changeCount }) { assert.equal(changeCount, 9); return representations[uti]; },
    readFiles: () => representations["public.file-url"],
  };
  const provider = new MacOSTransferProvider({ pasteboard, decodeSketch: data => {
    assert.deepEqual(data, bytes("Sketch"));
    return { nodes: [node("sketch")] };
  } });
  assert.equal(negotiateClipboardFlavor(await provider.readFlavors(), provider), "figma-html");
  types = types.filter(type => type !== "public.html");
  const session = new TransferSession({ provider });
  assert.equal((await pasteInto(session, document())).flavor, "sketch-macos");
  for (const [type, flavor] of Object.entries({
    "public.svg-image": "svg", "public.png": "image", "public.jpeg": "image", "public.webp": "image", "public.gif": "image",
    "public.file-url": "files", "public.utf8-plain-text": "text", "com.bohemiancoding.sketch.v2": "sketch-macos",
  })) {
    types = [type];
    assert.equal((await pasteInto(session, document())).flavor, flavor);
  }
  for (const [type, mimeType] of [["com.compuserve.gif", "image/gif"], ["org.webmproject.webp", "image/webp"]]) {
    types = [type, "public.utf8-plain-text"];
    const pasted = await pasteInto(session, document());
    assert.equal(pasted.flavor, "image");
    assert.equal(pasted.inserted[0].assets[0].mimeType, mimeType);
  }
  types = [];
  await refused(session, document(), "UNSUPPORTED_FLAVOR");
  pasteboard.requestPermission = () => false;
  await refused(session, document(), "PERMISSION_DENIED");
});

test("macOS paste skips Sketch when no decoder is available", async () => {
  for (const uti of ["com.bohemiancoding.sketch.v3", "com.bohemiancoding.sketch.v2"]) {
    const pasteboard = {
      readTypes: () => ({ types: [uti, "public.utf8-plain-text"] }),
      read(type) {
        assert.equal(type, "public.utf8-plain-text");
        return "fallback";
      },
    };
    const session = new TransferSession({ provider: new MacOSTransferProvider({ pasteboard }) });
    const pasted = await pasteInto(session, document());
    assert.equal(pasted.flavor, "text");
    assert.equal(pasted.inserted[0].text, "fallback");
  }
});

function workspaceDocument(id, nodes, controller) {
  const doc = document(nodes, controller.getHandleStore(id));
  const undo = doc.undo;
  let restore;
  return Object.assign(doc, {
    id,
    removeBatch(label, ids) {
      assert.equal(label, "Cut");
      restore = this.nodes;
      this.nodes = this.nodes.filter(node => !ids.includes(node.id));
      return "undo:cut";
    },
    undo() {
      if (!restore) return undo.call(this);
      this.nodes = restore;
      restore = undefined;
    },
  });
}

test("workspace copy/paste preserves nested instance order, local coordinates, dependencies and image ownership", async () => {
  let written;
  class Clipboard extends BrowserTransferProvider {
    async writeTransfer(payload) {
      written = payload;
      this.eventEntries = this.withClipboardData(eventTransfer({
        [htmlType]: payload.figmaHtml, [textType]: payload.plainText,
      })).eventEntries;
    }
  }
  const controller = new WorkspaceTransferController({ provider: new Clipboard() });
  const pageId = "source-page";
  const sourceStore = controller.getHandleStore("source");
  const image = await sourceStore.acquire(png, { mimeType: pngType });
  const src = workspaceDocument("source", [
    node("photo", 2, 3, { parentId: "nested", kind: "image", assets: [image] }),
    node("outer", 12, 30, { parentId: pageId, childIds: ["nested"], kind: "instance", name: "Card" }),
    node("nested", 5, 8, { parentId: "outer", dependencyIds: ["outer"], kind: "instance", text: "日本語" }),
    node("other-page", 0, 0, { pageId: "other" }),
  ], controller);
  const target = workspaceDocument("target", [node("existing")], controller);
  const sourceBefore = src.snapshot(), targetBefore = target.snapshot();
  assert.deepEqual((await controller.copy({ doc: src, pageId, selectionIds: ["photo", "outer", "other-page"] })).copied,
    ["outer", "nested", "photo"]);
  assert.equal(written.plainText, "Card\n日本語");
  const { flavor, inserted: [outer, nested, photo], undoGroupId } =
    await controller.paste({ doc: target, pageId: destination, pasteInPlace: true });
  assert.equal(flavor, "figma-html");
  assert.equal(undoGroupId, "undo:1");
  assert.deepEqual([outer, nested, photo].map(({ x, y }) => [x, y]), [[12, 30], [5, 8], [2, 3]]);
  assert.deepEqual([outer.parentId, nested.parentId, photo.parentId], [destination, outer.id, nested.id]);
  assert.deepEqual(outer.childIds, [nested.id]);
  assert.deepEqual(nested.dependencyIds, [outer.id]);
  const targetStore = controller.getHandleStore(target.id);
  const [asset] = photo.assets;
  assert.equal(asset.digest, createHash("sha256").update(png).digest("hex"));
  assert.deepEqual(targetStore.read(asset.handleId), png);
  target.undo();
  assert.deepEqual(target.snapshot(), targetBefore);
  assert.throws(() => targetStore.read(asset.handleId), error("HANDLE_RELEASED"));
  assert.deepEqual(src.snapshot(), sourceBefore);
  const fallback = await controller.paste({ doc: target, pageId: destination,
    clipboardData: eventTransfer({ [textType]: written.plainText }) });
  assert.equal(fallback.inserted[0].text, written.plainText);
  controller.dispose();
  assert.equal(sourceStore.disposed, true);
  assert.equal(targetStore.disposed, true);
});

test("workspace paste in place preserves page coordinates of a detached nested selection", async () => {
  let clipboard;
  class Clipboard extends BrowserTransferProvider {
    async writeTransfer({ figmaHtml }) { clipboard = eventTransfer({ [htmlType]: figmaHtml }); }
  }
  const controller = new WorkspaceTransferController({ provider: new Clipboard() });
  const pageId = "source-page";
  const source = workspaceDocument("source", [
    node(pageId, 100, 200),
    node("outer", 12, 30, { parentId: pageId }),
    node("middle", 5, -8, { parentId: "outer" }),
    node("selected", 2, 3, { parentId: "middle" }),
    node("child", 4, 6, { parentId: "selected" }),
  ], controller);
  const target = workspaceDocument("target", [], controller);
  await controller.copy({ doc: source, pageId, selectionIds: ["selected"] });
  const { inserted: [root, child] } = await controller.paste({
    doc: target, pageId: destination, pasteInPlace: true, clipboardData: clipboard,
  });
  assert.deepEqual([root.parentId, root.x, root.y], [destination, 19, 25]);
  assert.deepEqual([child.parentId, child.x, child.y], [root.id, 4, 6]);
  controller.dispose();
});

test("regular same-page paste offsets a detached child from its original page coordinates", async () => {
  let clipboard;
  class Clipboard extends BrowserTransferProvider {
    async writeTransfer({ figmaHtml }) { clipboard = eventTransfer({ [htmlType]: figmaHtml }); }
  }
  const controller = new WorkspaceTransferController({ provider: new Clipboard() });
  const pageId = "page-1";
  const doc = workspaceDocument("source", [
    node(pageId, 100, 200),
    node("frame", 40, 60, { parentId: pageId }),
    node("nested-frame", 10, -6, { parentId: "frame" }),
    node("original", 3, 5, { parentId: "nested-frame" }),
    node("cycle", 0, 0, { parentId: "cycle" }),
  ], controller);
  await controller.copy({ doc, pageId, selectionIds: ["original"] });
  const { inserted: [pasted] } = await controller.paste({ doc, pageId, clipboardData: clipboard });
  assert.deepEqual([pasted.parentId, pasted.x, pasted.y], [pageId, 69, 75]);
  doc.undo();
  [doc.nodes[1].x, doc.nodes[2].x, doc.nodes[3].x] = [0.1, 0.2, 0.3];
  await controller.copy({ doc, pageId, selectionIds: ["original"] });
  const fractional = await controller.paste({ doc, pageId, clipboardData: clipboard });
  assert.deepEqual([fractional.inserted[0].x, fractional.inserted[0].y], [16.6, 75]);
  controller.dispose();
});

test("cut and paste back ignores coincident nested layers on other pages", async () => {
  let clipboard;
  class Clipboard extends BrowserTransferProvider {
    async writeTransfer({ figmaHtml }) { clipboard = eventTransfer({ [htmlType]: figmaHtml }); }
  }
  const controller = new WorkspaceTransferController({ provider: new Clipboard() });
  const pageId = "page-1";
  const cases = [
    [node("other-frame", 0, 0, { pageId: "page-2", parentId: "page-2" }), 3, 5],
    [node("other-frame", 40, 60, { parentId: "page-2" }), -37, -55],
  ];
  for (const [frame, x, y] of cases) {
    const doc = workspaceDocument("source", [
      node("original", x, y, { pageId, parentId: pageId }),
      frame,
      node("other-child", x, y, { parentId: frame.id }),
    ], controller);
    await controller.cut({ doc, pageId, selectionIds: ["original"] });
    const { inserted: [pasted] } = await controller.paste({ doc, pageId, clipboardData: clipboard });
    assert.deepEqual([pasted.parentId, pasted.x, pasted.y], [pageId, x, y]);
  }
  controller.dispose();
});

test("workspace paste distinguishes two documents with the same page ID", async () => {
  let clipboard;
  class Clipboard extends BrowserTransferProvider {
    async writeTransfer({ figmaHtml }) { clipboard = eventTransfer({ [htmlType]: figmaHtml }); }
  }
  const controller = new WorkspaceTransferController({ provider: new Clipboard() });
  const pageId = "page-1";
  const source = workspaceDocument("source", [node("original", 12, 30, { parentId: pageId })], controller);
  const target = workspaceDocument("target", [node("existing", 12, 30, { parentId: pageId })], controller);
  await controller.copy({ doc: source, pageId, selectionIds: ["original"] });
  for (const [doc, coordinates] of [[target, [12, 30]], [source, [28, 46]]]) {
    const { inserted: [pasted] } = await controller.paste({ doc, pageId, clipboardData: clipboard });
    assert.deepEqual([pasted.x, pasted.y], coordinates);
    assert.equal(pasted.parentId, pageId);
  }
  controller.dispose();
});

test("workspace cut publishes one undoable batch only after a successful, current clipboard write", async () => {
  let writes = 0, write = () => { throw new TransferError("PERMISSION_DENIED"); };
  const controller = new WorkspaceTransferController({ provider: { writeTransfer: async () => { writes++; return write(); } } });
  const doc = workspaceDocument("cut", [node("parent"), node("child", 0, 0, { parentId: "parent" }), node("keep")], controller);
  const options = { doc, pageId: destination, selectionIds: ["parent"] };
  const before = doc.snapshot();
  await assert.rejects(controller.cut(options), error("PERMISSION_DENIED"));
  assert.deepEqual(doc.snapshot(), before);
  assert.deepEqual(await controller.cut({ ...options, selectionIds: [] }), { bypassed: false, copied: [], undoGroupId: null });
  assert.equal(writes, 1);
  write = () => { doc.nodes[0].name = "Changed while writing"; };
  await assert.rejects(controller.cut(options), error("CANCELLED"));
  assert.equal(doc.nodes[0].name, "Changed while writing");
  assert.equal(doc.nodes.length, 3);
  delete doc.nodes[0].name;
  write = () => {};
  assert.equal((await controller.cut(options)).undoGroupId, "undo:cut");
  assert.deepEqual(doc.nodes.map(node => node.id), ["keep"]);
  doc.undo();
  assert.deepEqual(doc.snapshot(), before);
  controller.dispose();
});

test("workspace drop defers .fig/.pen, deduplicates media and refuses unsafe batches atomically", async () => {
  const controller = new WorkspaceTransferController({ provider: new BrowserTransferProvider() });
  const doc = workspaceDocument("drop", [], controller);
  const options = { doc, pageId: destination };
  const dt = eventTransfer({}, [
    new File([png], "one.png", { type: pngType }), new File([png], "two.png", { type: pngType }),
    new File(["one"], "board.FIG"), new File(["two"], "board.pen"),
  ]);
  const point = { x: -35, y: 125 };
  const dropped = await controller.drop({ ...options, dataTransfer: dt, point });
  assert.deepEqual(dropped.deferredDocuments.map(file => file.name), ["board.FIG", "board.pen"]);
  assert.deepEqual(dropped.inserted.map(node => node.name), ["one.png"]);
  assert.deepEqual(dropped.inserted.map(({ x, y }) => ({ x, y })), [point]);
  assert.equal(dropped.deduplicatedAssets, 1);
  assert.equal(dropped.undoGroupId, "undo:1");
  doc.undo();
  const before = doc.snapshot();
  await assert.rejects(controller.drop({ ...options, files: [file("valid")], point: { x: NaN, y: 0 } }),
    error("MALFORMED_PAYLOAD"));
  const onlyDocs = await controller.drop({ ...options, files: dropped.deferredDocuments });
  assert.equal(onlyDocs.undoGroupId, null);
  assert.deepEqual(onlyDocs.inserted, []);
  await assert.rejects(controller.drop({ ...options, files: [file("valid"), file(unsafeSvg, "bad.svg")] }), error("UNSAFE_MARKUP"));
  assert.deepEqual(doc.snapshot(), before);
  assert.equal(controller.getHandleStore(doc.id).stats().liveCount, 0);
  controller.dispose();
});

test("workspace drop defers an oversized design file without spending the media byte budget", async () => {
  const controller = new WorkspaceTransferController({
    provider: new BrowserTransferProvider({ maxBytes: png.byteLength }), maxBytes: png.byteLength,
  });
  const doc = workspaceDocument("drop", [], controller);
  const design = new File([new Uint8Array(png.byteLength + 1)], "design.fig");
  design.arrayBuffer = () => assert.fail("Deferred design bytes must not be read");
  const media = new File([png], "photo.png", { type: pngType });
  for (const dataTransfer of [eventTransfer({}, [design, media]), {
    files: [], items: [design, media].map(file => ({ kind: "file", getAsFile: () => file })),
  }]) {
    const dropped = await controller.drop({ doc, pageId: destination, dataTransfer });
    assert.equal(dropped.deferredDocuments[0], design);
    assert.deepEqual(dropped.inserted.map(node => node.name), ["photo.png"]);
    doc.undo();
  }
  controller.dispose();
});

test("workspace close and caller abort cancel pending decode without a late batch", async () => {
  for (const close of [true, false]) {
    const caller = new AbortController();
    const { promise: started, resolve: start } = Promise.withResolvers();
    const { promise: decoded, resolve: finish } = Promise.withResolvers();
    const controller = new WorkspaceTransferController({ provider: provider("figma-html", figma, {
      decodeFigma(_, { signal }) { start(signal); return decoded; },
    }) });
    const doc = workspaceDocument("closing", [], controller);
    const store = controller.getHandleStore(doc.id);
    const pending = controller.paste({ doc, pageId: destination, signal: caller.signal });
    const signal = await started;
    if (close) controller.closeTab(doc.id);
    else caller.abort();
    assert.equal(signal.aborted, true);
    assert.equal(store.disposed, close);
    finish({ nodes: [node("late")] });
    await assert.rejects(pending, error("CANCELLED"));
    assert.deepEqual(doc.snapshot(), { nodes: [], batches: [] });
    controller.dispose();
  }
});

const photoUrl = "https://photos.example/photo.png";
const previewUrl = "https://photos.example/preview.png";
const photoLink = { url: "https://photos.example/credit", provider: "Stock", author: "Test photographer", license: "CC0" };
const photo = { assetUrl: photoUrl, previewUrl, linkUrl: photoLink.url, ...photoLink };
const origins = ["https://photos.example"];
const mediaResponse = (data, type = "image/png", headers = {}) =>
  new Response(data, { headers: { "content-type": type, ...headers } });

function mediaDocument(fills = []) {
  const doc = { id: "media", nodes: [node("target", 12, 30, { fills })] };
  const undo = [];
  doc.updateNode = (id, patch, label) => {
    const index = doc.nodes.findIndex(node => node.id === id);
    undo.push({ nodes: doc.nodes, label });
    doc.nodes = doc.nodes.map((node, i) => i === index ? { ...node, ...patch } : node);
    return label;
  };
  doc.undo = () => { doc.nodes = undo.pop().nodes; };
  doc.snapshot = () => structuredClone({ nodes: doc.nodes, undo: undo.map(entry => entry.label) });
  return doc;
}

test("media URL scope allows listed HTTPS and explicit loopback only, including redirects", async () => {
  assert.equal(assertScopedUrl(photoUrl, origins), photoUrl);
  assert.equal(assertScopedUrl("http://127.0.0.1:8080/asset", ["http://127.0.0.1:8080"]),
    "http://127.0.0.1:8080/asset");
  assert.equal(assertScopedUrl("http://localhost:8080/asset", ["http://localhost:8080"]),
    "http://localhost:8080/asset");
  for (const url of ["https://other.example/a", "file:///local", "data:image/png;base64,AAAA",
    "javascript:alert(1)", "https://user:secret@photos.example/a", "http://photos.example/a", "http://localhost/a"]) {
    assert.throws(() => assertScopedUrl(url, [...origins, "http://photos.example", "file://"]), error("PERMISSION_DENIED"));
  }
  const controller = new WorkspaceTransferController({});
  const doc = mediaDocument();
  const options = { doc, item: photo, allowedOrigins: origins };
  const requests = [];
  const redirect = (url, location) => {
    requests.push(url);
    return Response.redirect(location);
  };
  await assert.rejects(controller.acquireStockPhoto({ ...options, fetchImpl: url =>
    redirect(url, "https://other.example/asset") }), error("PERMISSION_DENIED"));
  assert.deepEqual(requests, [photoUrl]);
  const wrongOrigin = mediaResponse(bytes("photo"));
  Object.defineProperty(wrongOrigin, "url", { value: "https://other.example/asset" });
  await assert.rejects(controller.acquireStockPhoto({ ...options, fetchImpl: () => wrongOrigin }), error("PERMISSION_DENIED"));
  assert.equal(controller.getHandleStore(doc.id).stats().liveCount, 0);
  for (const key of ["assetUrl", "previewUrl", "linkUrl"]) {
    await assert.rejects(controller.acquireStockPhoto({ ...options, item: { ...photo, [key]: "file:///local" },
      fetchImpl: () => assert.fail("Denied media must not be requested") }), error("PERMISSION_DENIED"));
  }
  const result = await controller.acquireStockPhoto({ ...options, fetchImpl: (url, init) => {
    assert.equal(init.redirect, "manual");
    assert.equal(init.credentials, "omit");
    return url === photoUrl ? new Response(null, { status: 302, headers: { location: "/preview.png" } })
      : (assert.equal(url, previewUrl), mediaResponse(bytes("photo")));
  } });
  assert.equal(result.byteLength, 5);
  controller.dispose();
});

test("stock photo selection bounds downloads, preserves credit and deduplicates bytes", async () => {
  const controller = new WorkspaceTransferController({ maxBytes: 5 });
  const doc = mediaDocument();
  const store = controller.getHandleStore(doc.id);
  const options = { doc, item: photo, allowedOrigins: origins };
  const content = bytes("photo");
  const select = create => controller.acquireStockPhoto({ ...options, fetchImpl: () => create() });
  const first = await select(() => mediaResponse(content, "image/png", { "content-length": "5" }));
  assert.deepEqual(first, { handleId: "handle:1", digest: createHash("sha256").update(content).digest("hex"),
    mimeType: "image/png", byteLength: 5, editableLink: photoLink });
  assert.deepEqual(await select(() => mediaResponse(content)), first);
  const before = store.stats();
  let cancelled = false;
  await assert.rejects(select(() => mediaResponse(new ReadableStream({
    pull(stream) { stream.enqueue(bytes("too big")); },
    cancel() { cancelled = true; },
  }))), error("PAYLOAD_TOO_LARGE"));
  assert.equal(cancelled, true);
  await assert.rejects(select(() => mediaResponse(content, "image/png", { "content-length": "1000" })),
    error("PAYLOAD_TOO_LARGE"));
  await assert.rejects(select(() => mediaResponse(content, "text/html")), error("UNSUPPORTED_FLAVOR"));
  await assert.rejects(select(() => mediaResponse(null)), error("MALFORMED_PAYLOAD"));
  await assert.rejects(select(() => new Response(null, { status: 404 })), error("FETCH_FAILED"));
  assert.deepEqual(store.stats(), before);
  controller.dispose();
});

test("closing a tab cancels a stock download after it starts reading the body", async () => {
  const controller = new WorkspaceTransferController({});
  const doc = mediaDocument();
  const store = controller.getHandleStore(doc.id);
  let started, observed, cancelled = false;
  const reading = new Promise(resolve => { started = resolve; });
  const pending = controller.acquireStockPhoto({ doc, item: photo, allowedOrigins: origins,
    fetchImpl: (_, { signal }) => {
      observed = signal;
      return mediaResponse(new ReadableStream({ pull() { started(); return new Promise(() => {}); },
        cancel() { cancelled = true; } }, { highWaterMark: 0 }));
    },
  });
  await reading;
  controller.closeTab(doc.id);
  await assert.rejects(pending, error("CANCELLED"));
  assert.equal(observed.aborted, true);
  assert.equal(cancelled, true);
  assert.equal(store.disposed, true);
  assert.deepEqual(store.stats(), { liveCount: 0, releasedCount: 0, totalBytes: 0 });
});

test("icon acquisition accepts bounded inline and fetched SVG and refuses unsafe markup", async () => {
  const controller = new WorkspaceTransferController({ maxBytes: 96 });
  const doc = mediaDocument();
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M1 2h3v4z"/></svg>';
  const options = { doc, allowedOrigins: origins };
  const expected = { kind: "svg", markup: svg, editableLink: photoLink };
  assert.deepEqual(await controller.acquireIcon({ ...options, item: { ...photo, svg } }), expected);
  assert.deepEqual(await controller.acquireIcon({ ...options, item: photo,
    fetchImpl: () => mediaResponse(svg, "image/svg+xml; charset=utf-8") }), expected);
  const before = doc.snapshot();
  for (const svg of ["<svg><script/></svg>", '<svg onload="run()"/>',
    '<svg><a href="javascript:run()"/></svg>', "<svg><foreignObject/></svg>"]) {
    await assert.rejects(controller.acquireIcon({ ...options, item: { svg } }), error("UNSAFE_MARKUP"));
  }
  await assert.rejects(controller.acquireIcon({ ...options, item: { svg: "" } }), error("MALFORMED_PAYLOAD"));
  await assert.rejects(controller.acquireIcon({ ...options, item: { svg: svg.repeat(5) } }), error("PAYLOAD_TOO_LARGE"));
  assert.deepEqual(doc.snapshot(), before);
  assert.equal(controller.getHandleStore(doc.id).stats().liveCount, 0);
  controller.dispose();
});

test("preview supersession and disposal abort old requests even if the provider ignores the signal", async () => {
  const starts = [];
  const pendingSignals = [];
  const session = createPreviewSession({ allowedOrigins: origins, maxBytes: 5, fetchImpl: (url, { signal }) => {
    if (url === previewUrl) return mediaResponse(bytes("new"));
    if (url.endsWith("large")) return mediaResponse(bytes("oversized"));
    pendingSignals.push(signal);
    starts.shift()();
    return new Promise(() => {});
  } });
  let started = new Promise(resolve => starts.push(resolve));
  const old = session.request(photoUrl);
  await started;
  assert.deepEqual(await session.request(previewUrl), { bytes: bytes("new"), mimeType: "image/png", url: previewUrl });
  assert.equal(await old, null);
  assert.equal(pendingSignals[0].aborted, true);
  await assert.rejects(session.request("https://other.example/a"), error("PERMISSION_DENIED"));
  await assert.rejects(session.request("https://photos.example/large"), error("PAYLOAD_TOO_LARGE"));
  started = new Promise(resolve => starts.push(resolve));
  const last = session.request(photoUrl);
  await started;
  session.dispose();
  assert.equal(await last, null);
  assert.equal(pendingSignals[1].aborted, true);
  assert.equal(await session.request(previewUrl), null);
});

test("icon search and collection requests stay on Iconify with bounded JSON answers", async () => {
  const urls = [];
  const answer = (body, type = "application/json") => (url, init) => {
    urls.push(url);
    assert.ok(init.signal);
    return Promise.resolve(new Response(body, { headers: { "Content-Type": type } }));
  };
  assert.deepEqual(await searchIcons({ query: "a&b=c d", limit: 2, fetchImpl: answer(JSON.stringify({
    icons: ["lucide:heart", "../x:y", "LUCIDE:heart", 7, "mdi:home-outline", "mdi:star"],
  })) }), ["lucide:heart", "mdi:home-outline"]);
  assert.deepEqual(await fetchIconSet({ name: "lucide:heart", fetchImpl: answer('{"prefix":"lucide"}') }),
    { prefix: "lucide" });
  assert.deepEqual(urls, [ICONIFY_ORIGIN + "/search?query=a%26b%3Dc+d&limit=2",
    ICONIFY_ORIGIN + "/lucide.json?icons=heart"]);
  assert.equal(iconPreviewUrl("lucide:heart"), ICONIFY_ORIGIN + "/lucide/heart.svg");
  for (const name of ["heart", "lucide:", "lucide:a/b", "../lucide:heart", "lucide:heart?x", null]) {
    assert.throws(() => iconPreviewUrl(name), error("MALFORMED_PAYLOAD"));
    assert.throws(() => fetchIconSet({ name, fetchImpl: answer("{}") }), error("MALFORMED_PAYLOAD"));
  }
  assert.equal(urls.length, 2, "Invalid names must not reach the network");
  for (const [body, type, code] of [["{}", "application/json", "MALFORMED_PAYLOAD"],
    ["[]", "application/json", "MALFORMED_PAYLOAD"], ["not json", "application/json", "MALFORMED_PAYLOAD"],
    ['{"icons":[]}', "text/html", "UNSUPPORTED_FLAVOR"],
    [" ".repeat(MAX_ICON_BYTES + 1), "application/json", "PAYLOAD_TOO_LARGE"]])
    await assert.rejects(searchIcons({ query: "a", fetchImpl: answer(body, type) }), error(code));
  const aborted = AbortSignal.abort();
  await assert.rejects(searchIcons({ query: "a", signal: aborted,
    fetchImpl: (url, { signal }) => Promise.reject(signal.reason) }));
});

const unsplashPhoto = {
  id: "waves", width: 2400, height: 1600, alt_description: "Waves",
  urls: { small: "https://images.unsplash.com/waves?w=400", regular: "https://images.unsplash.com/waves?w=1080" },
  user: { name: "Ada", links: { html: "https://unsplash.com/@ada?existing=1#bio" } },
  links: { html: "https://unsplash.com/photos/waves",
    download_location: "https://api.unsplash.com/photos/waves/download?ixid=fixture" },
};
const pexelsPhoto = {
  id: 123, width: 900, height: 1200, alt: "Trees", photographer: "Lin",
  src: { medium: "https://images.pexels.com/trees?w=350", large: "https://images.pexels.com/trees?w=940" },
  url: "https://www.pexels.com/photo/123/", photographer_url: "https://www.pexels.com/@lin/",
};

test("stock photo search scopes provider credentials and normalizes both response types", async () => {
  const apiKey = "fixture-only";
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push(url);
    assert.equal(options.redirect, "manual");
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
    assert.ok(options.signal);
    if (url.startsWith("https://api.unsplash.com/")) {
      assert.deepEqual(options.headers, { Authorization: "Client-ID " + apiKey, "Accept-Version": "v1" });
      return Response.json(url.includes("/search/") ? { results: [unsplashPhoto, unsplashPhoto,
        { ...unsplashPhoto, id: "forbidden", urls: { ...unsplashPhoto.urls, small: "https://images.pexels.com/no" } },
        { ...unsplashPhoto, id: "wrong-profile", user: { name: "Ada", links: { html: "https://example.org/ada" } } },
        { ...unsplashPhoto, id: "missing-profile", user: { name: "Ada" } },
        { ...unsplashPhoto, id: "missing-report", links: { html: unsplashPhoto.links.html } },
        { ...unsplashPhoto, id: "foreign-report",
          links: { ...unsplashPhoto.links, download_location: "https://example.org/download" } }] }
        : []);
    }
    assert.deepEqual(options.headers, { Authorization: apiKey });
    return Response.json({ photos: url.includes("/search") ? [pexelsPhoto] : [] });
  };
  assert.deepEqual(await searchStockPhotos({ provider: "unsplash", apiKey, query: "sea & sky", fetchImpl }), [{
    id: "waves", provider: "unsplash", width: 2400, height: 1600, previewUrl: unsplashPhoto.urls.small,
    assetUrl: unsplashPhoto.urls.regular, linkUrl: unsplashPhoto.links.html, author: "Ada",
    authorUrl: "https://unsplash.com/@ada?existing=1&utm_source=openpencil&utm_medium=referral#bio", alt: "Waves",
    reportUrl: unsplashPhoto.links.download_location,
  }]);
  assert.deepEqual(await searchStockPhotos({ provider: "pexels", apiKey, query: "tree", page: 2, perPage: 3, fetchImpl }), [{
    id: "123", provider: "pexels", width: 900, height: 1200, previewUrl: pexelsPhoto.src.medium,
    assetUrl: pexelsPhoto.src.large, linkUrl: pexelsPhoto.url, author: "Lin",
    authorUrl: pexelsPhoto.photographer_url, alt: "Trees",
  }]);
  for (const provider of ["unsplash", "pexels"])
    assert.deepEqual(await searchStockPhotos({ provider, apiKey, query: " ", fetchImpl }), []);
  for (const options of [{ apiKey: "" }, { apiKey: "key\nother" }, { provider: "constructor" }])
    await assert.rejects(searchStockPhotos({ provider: "unsplash", apiKey, fetchImpl, ...options }), error("MALFORMED_PAYLOAD"));
  assert.deepEqual(requests, [
    "https://api.unsplash.com/search/photos?page=1&per_page=24&query=sea+%26+sky",
    "https://api.pexels.com/v1/search?page=2&per_page=3&query=tree",
    "https://api.unsplash.com/photos?page=1&per_page=24",
    "https://api.pexels.com/v1/curated?page=1&per_page=24",
  ]);
});

test("stock photo search rejects redirects, oversized or malformed replies, and cancels pending work", async () => {
  const search = options => searchStockPhotos({ provider: "unsplash", apiKey: "fixture-only", query: "sea", ...options });
  let calls = 0;
  await assert.rejects(search({ fetchImpl: () => {
    calls++;
    return Response.redirect("https://api.unsplash.com/photos");
  } }), error("PERMISSION_DENIED"));
  assert.equal(calls, 1, "Never forward an authorization header on redirects");
  for (const [body, code] of [
    ["broken", "MALFORMED_PAYLOAD"], ["{}", "MALFORMED_PAYLOAD"],
    [" ".repeat(MAX_STOCK_PHOTO_JSON_BYTES + 1), "PAYLOAD_TOO_LARGE"],
  ]) await assert.rejects(search({ fetchImpl: () => new Response(body, {
    headers: { "Content-Type": "application/json" },
  }) }), error(code));
  const controller = new AbortController(), started = Promise.withResolvers();
  const pending = search({ signal: controller.signal, fetchImpl: () => {
    started.resolve();
    return new Promise(() => {});
  } });
  await started.promise;
  controller.abort();
  await assert.rejects(pending, error("CANCELLED"));
});

test("stock photo downloads are scoped, bounded, cancellable, and never send credentials", async () => {
  for (const [provider, assetUrl] of [["unsplash", unsplashPhoto.urls.regular], ["pexels", pexelsPhoto.src.large]]) {
    const item = { provider, assetUrl };
    const download = options => fetchStockPhotoBytes({ item, ...options });
    const data = bytes("photo");
    const fetchImpl = (url, options) => {
      assert.equal(url, assetUrl);
      assert.equal(options.headers, undefined);
      assert.equal(options.redirect, "manual");
      assert.equal(options.credentials, "omit");
      assert.equal(options.referrerPolicy, "no-referrer");
      return new Response(data, { headers: { "Content-Type": "image/png" } });
    };
    assert.deepEqual(await download({ fetchImpl }), { url: assetUrl, bytes: data, mimeType: "image/png" });
    await assert.rejects(download({ fetchImpl, maxBytes: 4 }), error("PAYLOAD_TOO_LARGE"));
    await assert.rejects(download({ fetchImpl: () => Response.redirect("https://example.org/image") }),
      error("PERMISSION_DENIED"));
    await assert.rejects(download({ fetchImpl, item: { provider, assetUrl: "https://example.org/image" } }),
      error("PERMISSION_DENIED"));
    await assert.rejects(download({ fetchImpl, signal: AbortSignal.abort() }), error("CANCELLED"));
  }
});

test("Unsplash placement reports stay on the API with the key and nothing else reports", async () => {
  const apiKey = "fixture-only";
  const item = { provider: "unsplash", reportUrl: unsplashPhoto.links.download_location };
  const requests = [];
  const fetchImpl = (url, options) => {
    requests.push(url);
    assert.deepEqual(options.headers, { Authorization: "Client-ID " + apiKey, "Accept-Version": "v1" });
    assert.equal(options.redirect, "manual");
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
    assert.ok(options.signal);
    return Response.json({ url: unsplashPhoto.urls.regular });
  };
  await reportStockPhotoUse({ item, apiKey, fetchImpl });
  await reportStockPhotoUse({ item: { provider: "pexels" }, apiKey, fetchImpl });
  assert.deepEqual(requests, [item.reportUrl]);
  for (const reportUrl of ["https://example.org/download", "https://images.unsplash.com/waves", undefined])
    await assert.rejects(reportStockPhotoUse({ item: { ...item, reportUrl }, apiKey, fetchImpl }));
  for (const key of ["", "key\nother", undefined])
    await assert.rejects(reportStockPhotoUse({ item, apiKey: key, fetchImpl }), error("MALFORMED_PAYLOAD"));
  assert.equal(requests.length, 1, "A rejected report must not send the key");
  await assert.rejects(reportStockPhotoUse({ item, apiKey,
    fetchImpl: () => Response.redirect("https://example.org/download") }), error("PERMISSION_DENIED"));
  await assert.rejects(reportStockPhotoUse({ item, apiKey,
    fetchImpl: () => new Response(null, { status: 401 }) }), error("FETCH_FAILED"));
});

test("crop affects only the first image fill and undoes as one edit", () => {
  const crop = { x: 0.25, y: 0.125, width: 0.75, height: 0.5 };
  const imageTransform = { m00: 0.75, m01: 0, m02: 0.25, m10: 0, m11: 0.5, m12: 0.125 };
  const original = { type: "IMAGE", imageScaleMode: "FILL" };
  const fills = [{ type: "SOLID" }, original, { type: "IMAGE", imageScaleMode: "TILE" }];
  const doc = mediaDocument(fills);
  const controller = new WorkspaceTransferController({});
  const before = doc.snapshot();
  assert.deepEqual(normalizeCropRect(crop), crop);
  assert.equal(controller.applyImageCrop({ doc, nodeId: "target", crop }), "Crop image");
  assert.deepEqual(doc.nodes[0].fills, [fills[0], { ...original, imageScaleMode: "CROP", imageTransform, cropRect: crop }, fills[2]]);
  doc.undo();
  assert.deepEqual(doc.snapshot(), before);
  for (const invalid of [null, {}, { ...crop, width: 0 }, { ...crop, x: 0.5 }, { ...crop, y: -0.1 },
    { ...crop, height: NaN }]) {
    assert.throws(() => controller.applyImageCrop({ doc, nodeId: "target", crop: invalid }), error("MALFORMED_PAYLOAD"));
  }
  assert.throws(() => controller.applyImageCrop({ doc, nodeId: "missing", crop }), error("MALFORMED_PAYLOAD"));
  assert.throws(() => controller.applyImageCrop({ doc: mediaDocument(), nodeId: "target", crop }),
    error("MALFORMED_PAYLOAD"));
  assert.throws(() => controller.applyImageCrop({
    doc: mediaDocument([{ ...original, visible: false }]), nodeId: "target", crop,
  }), error("MALFORMED_PAYLOAD"));
  assert.throws(() => controller.applyImageCrop({ doc, nodeId: "target", crop, signal: AbortSignal.abort() }),
    error("CANCELLED"));
  assert.deepEqual(doc.snapshot(), before);
  controller.dispose();
});

test("replacement deduplicates, preserves crop by default and retains the original handle for undo", async () => {
  const controller = new WorkspaceTransferController({ maxBytes: 5 });
  const store = controller.getHandleStore("media");
  const original = await store.acquire(bytes("old"));
  const existing = await store.acquire(bytes("new"));
  const doc = mediaDocument([{ type: "IMAGE", imageHandleId: original.handleId, imageDigest: original.digest }]);
  const options = { doc, nodeId: "target", bytes: bytes("new"), mimeType: "image/jpeg", editableLink: photoLink };
  controller.applyImageCrop({ doc, nodeId: "target", crop: { x: 0.25, y: 0, width: 0.75, height: 1 } });
  const before = doc.snapshot();
  const assets = store.stats();
  const result = await controller.replaceImageAsset(options);
  assert.equal(result.undoGroupId, "Replace image");
  assert.deepEqual(doc.nodes[0].fills[0], { ...before.nodes[0].fills[0], imageHandleId: existing.handleId,
    imageDigest: existing.digest, editableLink: photoLink });
  assert.deepEqual(store.stats(), assets);
  doc.undo();
  assert.deepEqual(doc.snapshot(), before);
  assert.deepEqual(store.read(original.handleId), bytes("old"));
  await controller.replaceImageAsset({ ...options, resetCrop: true });
  const { imageScaleMode, imageTransform, cropRect } = doc.nodes[0].fills[0];
  assert.deepEqual([imageScaleMode, imageTransform, cropRect], ["FILL", undefined, undefined]);
  doc.undo();
  for (const [patch, code] of [[{ bytes: bytes("") }, "MALFORMED_PAYLOAD"],
    [{ doc: mediaDocument([{ type: "IMAGE", visible: false }]) }, "MALFORMED_PAYLOAD"],
    [{ bytes: bytes("oversized") }, "PAYLOAD_TOO_LARGE"], [{ mimeType: "text/html" }, "UNSUPPORTED_FLAVOR"],
    [{ nodeId: "missing" }, "MALFORMED_PAYLOAD"], [{ signal: AbortSignal.abort() }, "CANCELLED"],
    [{ editableLink: { url: "javascript:run()" } }, "PERMISSION_DENIED"]]) {
    await assert.rejects(controller.replaceImageAsset({ ...options, ...patch }), error(code));
  }
  const refusal = Error("Document revision changed");
  const invalidDoc = { ...doc, updateNode() { throw refusal; } };
  await assert.rejects(controller.replaceImageAsset({ ...options, doc: invalidDoc, bytes: bytes("never") }), refusal);
  assert.deepEqual(doc.snapshot(), before);
  assert.deepEqual(store.stats(), assets);
  const pending = controller.replaceImageAsset({ ...options, bytes: bytes("later") });
  controller.closeTab(doc.id);
  await assert.rejects(pending, error("CANCELLED"));
  assert.deepEqual(doc.snapshot(), before);
  assert.equal(store.stats().liveCount, 0);
});

test("web workspace routes canvas transfers, bypasses native fields and removes listeners", async () => {
  const target = new EventTarget();
  const state = { doc: {}, pageId: destination, selectionIds: ["one"] };
  const routed = [], results = [], errors = [];
  const controller = {
    copy: options => routed.push(["copy", options]),
    cut: options => routed.push(["cut", options]),
    paste: options => routed.push(["paste", options]),
    drop: options => { routed.push(["drop", options]); throw new TransferError("UNSAFE_MARKUP"); },
  };
  const binding = bindWebWorkspace({ target, getActiveState: () => state, controller,
    onResult: (_, action) => results.push(action), onError: (cause, action) => errors.push([cause.code, action]) });
  const dispatch = (type, tagName, { dataTransfer = { types: ["Files"] }, clipboardData, shadow, ...keys } = {}) => {
    const event = new Event(type, { cancelable: true });
    Object.defineProperty(event, "target", { value: { tagName } });
    Object.assign(event, { dataTransfer, clipboardData, ...keys });
    if (shadow) event.composedPath = () => [{ tagName: shadow }, event.target];
    target.dispatchEvent(event);
    return event;
  };
  for (const action of ["copy", "cut", "paste", "dragover", "drop"]) {
    for (const tagName of ["INPUT", "TEXTAREA"]) assert.equal(dispatch(action, tagName).defaultPrevented, false);
    assert.equal(dispatch(action, "WORKSPACE", { shadow: "INPUT" }).defaultPrevented, false);
  }
  const clipboardData = eventTransfer({ [textType]: "clipboard text" });
  for (const action of ["copy", "cut", "paste"]) assert.equal(dispatch(action, "CANVAS", { clipboardData }).defaultPrevented, true);
  assert.equal(dispatch("dragover", "CANVAS").dataTransfer.dropEffect, "copy");
  assert.equal(dispatch("drop", "CANVAS").defaultPrevented, true);
  assert.equal(dispatch("drop", "CANVAS", { dataTransfer: { types: ["text/plain"] } }).defaultPrevented, false);
  const inPlace = { key: "V", shiftKey: true, metaKey: true };
  assert.equal(dispatch("keydown", "CANVAS", inPlace).defaultPrevented, true);
  assert.equal(dispatch("keydown", "CANVAS", { ...inPlace, metaKey: false, ctrlKey: true }).defaultPrevented, true);
  assert.equal(dispatch("keydown", "CANVAS", { ...inPlace, repeat: true }).defaultPrevented, true);
  assert.equal(dispatch("keydown", "CANVAS", { ...inPlace, shiftKey: false }).defaultPrevented, false);
  assert.equal(dispatch("keydown", "WORKSPACE", { ...inPlace, shadow: "INPUT" }).defaultPrevented, false);
  await Promise.resolve();
  assert.deepEqual(results, ["copy", "cut", "paste", "paste", "paste"]);
  assert.deepEqual(errors, [["UNSAFE_MARKUP", "drop"]]);
  assert.equal(routed[2][1].clipboardData, clipboardData);
  assert.equal(routed[2][1].pasteInPlace, false);
  assert.equal(routed[3][1].doc, state.doc);
  assert.deepEqual(routed.slice(4).map(([action, { pasteInPlace }]) => [action, pasteInPlace]),
    [["paste", true], ["paste", true]]);
  binding.dispose();
  assert.equal(dispatch("paste", "CANVAS").defaultPrevented, false);
  assert.equal(dispatch("keydown", "CANVAS", inPlace).defaultPrevented, false);
});

test("offscreen paste mode reaches the Figma decoder and suppresses the collision offset", async () => {
  const pageId = destination;
  const nodes = [node("blue", 6000, 4000, { parentId: pageId }), node("orange", 6140, 4020, { parentId: pageId })];
  const viewport = { width: 800, height: 600 };
  const clipboard = { read: async () => [{
    types: [htmlType], getType: async () => new Blob([figma], { type: htmlType }),
  }] };
  const data = restoreWebTransfer(await readWebTransfer(clipboard));
  const host = new BrowserTransferProvider({ clipboardData: data });
  const controller = new WorkspaceTransferController({ provider: host });
  const doc = workspaceDocument("same-document", nodes, controller);
  doc.decodeClipboard = (_, { pasteInPlace }) => ({
    sourceDocId: doc.id, sourcePageId: pageId,
    nodes: pasteInPlace ? nodes : nodes.map(({ x, y, ...rest }) => ({
      ...rest, x: x - 6000 + viewport.width / 2 - 70, y: y - 4000 + viewport.height / 2 - 10,
    })),
  });
  const original = doc.snapshot();
  for (const [pasteInPlace, expected] of [[false, [[330, 290], [470, 310]]], [true, [[6000, 4000], [6140, 4020]]]]) {
    const { inserted } = await controller.paste({ doc, pageId, pasteInPlace });
    assert.deepEqual(inserted.map(({ x, y }) => [x, y]), expected);
    assert.ok(inserted.every((layer, i) => layer.id !== nodes[i].id && layer.parentId === pageId));
    doc.undo();
    assert.deepEqual(doc.snapshot(), original);
  }
  assert.deepEqual(await readWebTransfer({ read: async () => [] }), { text: {}, files: [] });
  await assert.rejects(readWebTransfer({ read: async () => { throw new DOMException("Denied", "NotAllowedError"); } }),
    error("PERMISSION_DENIED"));
  controller.dispose();
});

if (process.platform === "darwin") {
  test("background named NSPasteboard round-trip, fallback, size bound and cleanup", async () => {
    const pasteboard = createNamedMacOSPasteboard();
    const provider = new MacOSTransferProvider({ pasteboard });
    const { figmaHtml } = await sourceSelection();
    const plainText = "Instance with photo 日本語";
    const types = ["public.html", "public.png", "public.utf8-plain-text", "public.svg-image"];
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="20" height="10"/></svg>';
    const folder = await mkdtemp(".transfer-files-");
    try {
      await pasteboard.write({
        [types[0]]: bytes(figmaHtml), [types[1]]: png, [types[2]]: bytes(plainText), [types[3]]: bytes(svg),
      });
      const stored = await pasteboard.readTypes();
      assert.ok(types.every(type => stored.types.includes(type)));
      const offers = await provider.readFlavors();
      assert.deepEqual((await provider.readFlavor("image", { offers })).bytes, png);
      assert.equal(await provider.readFlavor("text", { offers }), plainText);
      assert.equal(await provider.readFlavor("svg", { offers }), svg);
      const digest = await verifyDocumentPaste(provider);
      await provider.writeTransfer({ plainText });
      await assert.rejects(provider.readFlavor("image", { offers }), error("PASTEBOARD_CHANGED"));
      const pasted = await pasteInto(new TransferSession({ provider }), document());
      assert.deepEqual([pasted.flavor, pasted.inserted[0].text], ["text", plainText]);
      const filePath = join(folder, "copied.png");
      await writeFile(filePath, png);
      await pasteboard.write({ "public.file-url": bytes(pathToFileURL(filePath).href) });
      const result = await pasteInto(new TransferSession({ provider }), document());
      assert.deepEqual([result.flavor, result.inserted[0].assets[0].digest], ["files", digest]);
      await pasteboard.write({ "public.png": png });
      const bounded = new MacOSTransferProvider({ pasteboard, maxBytes: 1 });
      await refused(new TransferSession({ provider: bounded }), document(), "PAYLOAD_TOO_LARGE");
      console.log("NSPasteboard proof: HTML + PNG + text + SVG; nested coordinates 12,30 / 5,8 / 2,3; SHA-256 " +
        digest + "; one-step undo; text fallback; file URL");
    } finally {
      await rm(folder, { recursive: true });
      await pasteboard.clear();
    }
    assert.deepEqual((await pasteboard.readTypes()).types, []);
    await pasteboard.clear();
  });
} else if (!process.argv.includes("--negative-control")) {
  console.log("SKIP background named NSPasteboard round-trip (not macOS)");
}

if (process.argv.includes("--negative-control")) {
  try {
    await malformedBatch(true);
    console.log("Negative control missed the partial insertion");
  } catch (cause) {
    if (!cause.message.startsWith("Atomic paste mismatch:")) throw cause;
    console.error(cause.message);
    console.error("Expected:", JSON.stringify(cause.expected));
    console.error("Actual:  ", JSON.stringify(cause.actual));
    process.exitCode = 1;
  }
} else {
  for (const { name, run } of tests) {
    await run();
    console.log("PASS", name);
  }
  console.log(tests.length + " transfer checks passed");
}
