// Run in a fresh Bun process per fixture, with the pinned source as cwd.
// Inspect wire records without
// asking the editor to populate pages or normalize unsupported properties.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { getPageColor, setPageBackgrounds } from "@open-pencil/core/figma-api";
import { inflateSync } from "fflate";
import { buildFigKiwi } from "@open-pencil/kiwi/fig/container";
import { figWriteSchema } from "@open-pencil/fig";
import { compileSchema, decodeBinarySchema } from "@open-pencil/kiwi/schema-runtime";
import { readFigArchiveParts } from "./packages/fig/src/archive/index.ts";
import { scanMessage } from "./packages/fig/src/record-patch/scan.ts";
const { openArchive } = await import(process.env.ADAPTER);
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const equal = (a, b) => Buffer.from(a.buffer, a.byteOffset, a.length).equals(b);

function wire(bytes) {
  const parts = readFigArchiveParts(bytes.slice().buffer);
  const schema = decodeBinarySchema(inflateSync(parts.schemaDeflated));
  const codec = compileSchema(schema);
  const message = scanMessage(codec, parts.dataRaw);
  const assets = entries => entries.map(([name, data]) => [name, hash(data)]).sort();
  return {
    schema, codec, message, compressed: parts.schemaDeflated,
    images: assets(parts.images), videos: assets(parts.videos),
    meta: JSON.parse(parts.metaJSON), thumbnail: parts.thumbnailPNG, version: parts.figKiwiVersion, kind: parts.kind,
  };
}

function preserveSchema(before, after) {
  for (const [i, type] of before.definitions.entries()) {
    const next = after.definitions[i];
    assert.equal(next.name, type.name);
    assert.equal(next.kind, type.kind);
    assert.deepEqual(next.fields.slice(0, type.fields.length), type.fields, type.name);
  }
}

function compare(a, b, id, name) {
  preserveSchema(a.schema, b.schema);
  assert(equal(figWriteSchema(a.compressed).deflated, b.compressed), "unexpected schema");
  assert.deepEqual(a.images, b.images);
  assert.deepEqual(a.videos, b.videos);
  // The pinned headless writer emits its transparent 1x1 placeholder on edits.
  assert.equal(hash(b.thumbnail), "cdb30873bdf16770bfea1fe86e44db7476e504c2dca1542b0660b20f47f523a7");
  assert.deepEqual(b.meta.client_meta.thumbnail_size, { width: 1, height: 1 });
  const expected = structuredClone(a.meta);
  expected.exported_at = b.meta.exported_at;
  for (const [key, fields] of Object.entries({
    thumbnail_size: ["width", "height"], render_coordinates: ["x", "y", "width", "height"],
  })) {
    expected.client_meta[key] ??= {};
    for (const field of fields) expected.client_meta[key][field] = b.meta.client_meta[key][field];
  }
  assert.deepEqual(b.meta, expected);
  assert.equal(a.kind, b.kind);
  assert.equal(a.version, b.version);
  assert.deepEqual(a.message.parts, b.message.parts);
  assert.equal(a.message.blobs.length, b.message.blobs.length);
  a.message.blobs.forEach((blob, i) => assert(equal(blob, b.message.blobs[i]), "blob " + i));
  assert.equal(a.message.records.length, b.message.records.length);
  let edited = 0;
  a.message.records.forEach((record, i) => {
    const out = b.message.records[i];
    assert.equal(record.id, out.id);
    if (record.id !== id) {
      assert(equal(record.value, out.value), "retained record " + i);
      return;
    }
    edited++;
    assert.equal(record.type, "CANVAS");
    const original = a.codec.decodeNodeChange(record.value);
    assert.deepEqual(b.codec.decodeNodeChange(out.value), { ...original, name });
  });
  assert.equal(edited, 1);
}

const file = process.env.FIXTURE;
const bytes = await Bun.file(file).bytes();
const original = hash(bytes);
const archive = await openArchive(bytes);
const graph = archive.graph;
const pages = graph.getPages();
const order = pages.map(p => p.id);
assert.deepEqual(archive.manifest.filter(p => !p.internalOnly).map(p => p.sourceId), order);
const pending = () => order.filter(archive.pending);
const unloaded = pending();
assert.equal(unloaded.length, order.length - 1);
assert.equal(archive.repaired, false);
const [page, second] = pages;
const firstNodes = graph.nodes.size;
const pristine = await archive.save();
assert(equal(bytes, pristine.data), "first no-op");
let again = await openArchive(pristine.data);
assert(equal(bytes, (await again.save()).data), "second no-op");
again.close();
again = null;
Bun.gc(true);
const name = page.name + " (edited)";
graph.updateNode(page.id, { name });
const edited = (await archive.save()).data;
assert.deepEqual(pending(), unloaded);
const before = wire(bytes);
const after = wire(edited);
compare(before, after, page.id, name);
const reopened = await openArchive(edited);
assert.deepEqual(reopened.graph.getPages().map(p => p.id), order);
assert.equal(reopened.graph.getPages()[0].name, name);
assert.deepEqual(order.filter(reopened.pending), unloaded);
assert(equal(edited, (await reopened.save()).data), "edited reopen/save");
const nextName = name + " again";
reopened.graph.updateNode(page.id, { name: nextName });
const twice = wire((await reopened.save()).data);
compare(after, twice, page.id, nextName);
assert(equal(after.compressed, twice.compressed), "schema drift");
assert.deepEqual(order.filter(reopened.pending), unloaded);

const cancelled = AbortSignal.abort();
assert.throws(() => archive.load("absent"), /Unknown FIG page/);
if (second) {
  assert.throws(() => archive.load(second.id, cancelled), { name: "AbortError" });
  assert(archive.pending(second.id));
  assert(archive.load(second.id));
  assert(!archive.load(second.id));
  assert(!archive.pending(second.id));
  assert.equal(graph.getNode(page.id).name, name);
  assert(reopened.load(second.id));
  assert.deepEqual(graph.getNode(second.id).childIds, reopened.graph.getNode(second.id).childIds);
  assert.equal(graph.nodes.size, reopened.graph.nodes.size);
  for (const [id, node] of graph.nodes) {
    const copy = reopened.graph.getNode(id);
    assert(copy && copy.parentId === node.parentId && copy.type === node.type, id);
  }
}
if (file.endsWith("material3.fig")) {
  // Exercise the first save after lazy loads, without a checkpoint between edit and load.
  const lazy = await openArchive(bytes);
  lazy.graph.updateNode(page.id, { name });
  for (const [index, id] of order.entries()) {
    if (index) assert(lazy.load(id));
    if (index === 2 || index === order.length - 1)
      compare(before, wire((await lazy.save()).data), page.id, name);
  }
  lazy.close();

  // Core loads additional pages itself while exporting a component edit.
  const component = await openArchive(bytes);
  for (const id of order.slice(1, 6)) assert(component.load(id));
  const child = "54616:25482";
  const renamed = "Edited folder child";
  component.graph.updateNode(child, { name: renamed });
  const pendingBefore = order.filter(component.pending).length;
  const firstWrite = (await component.save()).data;
  const saved = wire(firstWrite);
  assert(order.filter(component.pending).length < pendingBefore);
  const originals = new Map(before.message.records.map(r => [r.id, r.value]));
  // Core prunes unused internal components. Every surviving record except
  // the rename must be unchanged, including the six live Navigation users.
  const retained = new Map(saved.message.records.map(r => [r.id, r.value]));
  const required = ["50771:11372", "51525:5141", "51593:5744", "51593:5745",
    "51593:5746", "51593:5750", "51593:5751", "51593:5752"];
  for (const id of required) assert(retained.has(id), id);
  for (const record of saved.message.records) {
    if (record.id !== child)
      assert(equal(originals.get(record.id), record.value), "changed record " + record.id);
  }
  assert.deepEqual(saved.codec.decodeNodeChange(retained.get(child)), {
    ...before.codec.decodeNodeChange(originals.get(child)), name: renamed,
  });
  assert(equal(firstWrite, (await component.save()).data), "component save drift");
  component.close();
}
if (file.endsWith("slots.fig")) {
  // Loading page two before or after the first edit must save the same records.
  const session = await import(new URL("./session.mjs", import.meta.resolve(process.env.ADAPTER)).href);
  const records = async (late, edits) => {
    const opened = await openArchive(bytes);
    if (!late) opened.load(second.id);
    const doc = session.bindDocument("slots", opened.graph);
    const view = doc.attach("writer");
    const apply = intent => {
      const reply = view.apply(view.request(intent));
      assert(!reply.reason, JSON.stringify([intent, reply.reason]));
    };
    apply({ kind: "move", id: opened.graph.getChildren(page.id)[0].id, x: 5, y: 5 });
    apply({ kind: "page", id: second.id });
    let data;
    for (const edit of edits) {
      if (edit === "save") data = (await opened.save()).data;
      else apply(edit);
    }
    doc.close();
    opened.close();
    const { codec, message } = wire(data);
    return new Map(message.records.map(r => [r.id, codec.decodeNodeChange(r.value)]));
  };
  const move = id => ({ kind: "move", id, x: 7, y: 9 });
  for (const edits of [
    // An instance with slot content, which Figma stores on the internal canvas.
    [move("14:82"), "save", { kind: "delete", id: "14:82" }, { kind: "undo" }, "save"],
    // An edited set also writes its variants.
    [move("14:34"), "save"],
    [move("14:23"), "save", { kind: "delete", id: "14:23" }, { kind: "undo" }, "save"],
    [{ kind: "delete", id: "14:23" }, "save"],
  ]) {
    const [early, late] = [await records(false, edits), await records(true, edits)];
    assert.deepEqual([...late.keys()], [...early.keys()]);
    for (const [id, record] of early) assert.deepEqual(late.get(id), record, id + JSON.stringify(edits));
  }
}
if (file.endsWith("circle-text.fig")) {
  const red = { r: 1, g: 0, b: 0, a: 1 };
  setPageBackgrounds(graph, page, [
    { type: "SOLID", color: red, opacity: 1, visible: true, blendMode: "NORMAL" },
  ]);
  const colored = (await archive.save()).data;
  const preview = wire(colored).meta;
  assert.deepEqual(preview.client_meta.background_color, red);
  assert.equal(preview.file_name, before.meta.file_name);
  const copy = await openArchive(colored);
  assert.deepEqual(getPageColor(copy.graph.getPages()[0]), red);
  copy.close();
}
if (file.endsWith("gold-preview.fig")) {
  const damaged = bytes.slice();
  damaged[damaged.length - 9] ^= 1;
  await assert.rejects(openArchive(damaged), /Inconsistent FIG directory/);
  const parts = readFigArchiveParts(bytes.slice().buffer);
  const frames = Buffer.concat([Bun.zstdCompressSync(parts.dataRaw), Bun.zstdCompressSync(new Uint8Array(32))]);
  const joined = buildFigKiwi(parts.schemaDeflated, frames, parts.figKiwiVersion, data => data);
  await assert.rejects(openArchive(joined), /Invalid FIG frame boundary/);
  await assert.rejects(openArchive(bytes.slice(0, -10)), /Incomplete FIG/);
  await assert.rejects(openArchive(bytes, { budget: 1024 * 1024 }), /budget exceeded/);
  await assert.rejects(openArchive(bytes, { signal: cancelled }), { name: "AbortError" });
  assert(equal(edited, (await archive.save()).data), "prior session lost");
  const untouched = after.message.records.find(r => r.id !== page.id);
  untouched.value[0] ^= 1;
  assert.throws(() => compare(before, after, page.id, name), /retained record/);
  untouched.value[0] ^= 1;
  const field = after.schema.definitions.find(d => d.fields.length).fields[0];
  field.value++;
  assert.throws(() => preserveSchema(before.schema, after.schema), assert.AssertionError);
}
assert.equal(hash(bytes), original);
archive.close();
reopened.close();
console.log(JSON.stringify({ file, original, pages: order.length, firstNodes, pending: unloaded.length,
  records: before.message.records.length, blobs: before.message.blobs.length,
  images: before.images.length, videos: before.videos.length,
  schemaBytes: [before, after, twice].map(s => s.compressed.length),
  thumbnailBytes: [before, after].map(s => s.thumbnail?.length ?? 0) }));
