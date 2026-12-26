import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import {
  BinaryHandleStore, DEFAULT_MAX_PAYLOAD_BYTES, TRANSFER_FLAVORS, TransferError, TransferSession,
  decodeFigmaHtmlPayload, encodeFigmaHtmlPayload, negotiateClipboardFlavor, planPastePlacement,
  shouldBypassCanvasTransfer, validateSafeSvg,
} from "../../engine/transfer.mjs";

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

test("binary ownership, SHA-256 deduplication, bounds and stale handles", () => {
  assert.equal(DEFAULT_MAX_PAYLOAD_BYTES, 50 * 1024 * 1024);
  const store = new BinaryHandleStore({ maxBytes: 3 });
  const input = Buffer.from("abc");
  const first = store.acquire(input, { mimeType: "image/png", name: "photo.png" });
  assert.deepEqual(first, {
    handleId: "handle:1", digest: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    byteLength: 3, mimeType: "image/png", deduplicated: false,
  });
  input.fill(0);
  assert.deepEqual(store.acquire(bytes("abc")), {
    ...first, mimeType: "application/octet-stream", deduplicated: true,
  });
  store.read(first.handleId).fill(0);
  assert.deepEqual(store.read(first.handleId), bytes("abc"));
  assert.deepEqual(store.stats(), { liveCount: 1, releasedCount: 0, totalBytes: 3 });
  assert.throws(() => store.acquire(bytes("abcd")), error("PAYLOAD_TOO_LARGE"));
  assert.throws(() => store.acquire([1]), error("MALFORMED_PAYLOAD"));
  assert.throws(() => store.read("handle:999"), error("UNKNOWN_HANDLE"));
  store.release(first.handleId);
  assert.deepEqual(store.read(first.handleId), bytes("abc"));
  store.release(first.handleId);
  assert.throws(() => store.read(first.handleId), error("HANDLE_RELEASED"));
  const replacement = store.acquire(bytes("abc"));
  assert.notEqual(replacement.handleId, first.handleId);
  store.dispose();
  assert.throws(() => store.read(replacement.handleId), error("HANDLE_RELEASED"));
  assert.deepEqual(store.stats(), { liveCount: 0, releasedCount: 2, totalBytes: 0 });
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
    assert.deepEqual([parent.x, parent.y, child.x, child.y], [12 + offset, 30 + offset, 5 + offset, 8 + offset]);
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

test("a tab closing during pending clipboard decode does not publish a batch", async () => {
  const target = document();
  const handleStore = new BinaryHandleStore();
  const existing = handleStore.acquire(bytes("abc"));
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
  assert.throws(() => drop([files[0], files[1], file("oversized")]), error("PAYLOAD_TOO_LARGE"));
  assert.deepEqual(targetDoc.snapshot(), before);
  assert.deepEqual(handleStore.stats(), { liveCount: 0, releasedCount: 1, totalBytes: 0 });
  assert.deepEqual(drop([]), { inserted: [], undoGroupId: null, deduplicatedAssets: 0 });
  for (const fromClipboard of [false, true]) {
    const result = fromClipboard ? await pasteInto(session, targetDoc) : drop(files);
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
