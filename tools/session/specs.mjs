import { createEditor } from "@open-pencil/core";
import { recordedSpecMarkdown } from "@open-pencil/core/specs";
import { readSpecBundle, specBundle } from "@open-pencil/comark";
import { SceneGraph } from "@open-pencil/scene-graph";
import { isDesignSystemSpec, MAX_SPEC_SOURCE_LENGTH, readSpecBlock } from "@open-pencil/scene-graph/specs";
import { parseMarkdown } from "comark";
import { openArchive } from "../../engine/archive.mjs";
import { exportAssets } from "../../engine/export.mjs";
import { findDocumentReader, readDocument, writeDocument } from "../../engine/formats.mjs";
import { bindDocument, replay, replayAsync } from "../../engine/session.mjs";
import { bundleSpec, readDesignSpec, readSpec, writeDesignSpec } from "../../engine/specs.mjs";

const start = { kind: "specCreate", x: 12.4, y: 21.9 };
const first = "# Release notes\n\nAn early draft.\n\n- One item\n- Another item\n\n---\n";
const next = "# Release notes\n\nThe **final** text.\n\n- First item\n- Second item\n\n```txt\nReady\n```\n";
const placement = { ...start, kind: "specPlaceMarkdown", name: "Release", markdown: first };
const replacement = (id, markdown = next) => ({ kind: "specSetMarkdown", id, markdown });
const undo = { kind: "undo" }, redo = { kind: "redo" };

async function sendSpec(view, intent) {
  const reply = await view.applySpec(view.request(intent));
  if (reply.reason) throw Error(JSON.stringify({ kind: intent.kind, reason: reply.reason }));
  return reply;
}

function state(graph, id) {
  function tree(node) {
    const { id, parentId, childIds, source, pluginData, ...fields } = node;
    return { ...fields, pluginData: [...pluginData].sort((a, b) => a.key.localeCompare(b.key)),
      children: graph.getChildren(id).map(tree) };
  }
  const spec = graph.getNode(id);
  return { markdown: recordedSpecMarkdown(graph, spec), tree: tree(spec) };
}

function mustReject(run, equal, reason) {
  try {
    run();
  } catch (error) {
    if (reason !== undefined) equal(error.message, reason);
    return;
  }
  throw Error("negative control or refusal was accepted");
}

export async function specParityCase(equal, ids, send) {
  const graph = new SceneGraph(ids());
  const source = createEditor({ graph: new SceneGraph(ids()) });
  const session = bindDocument("specs", graph);
  const view = session.attach("writer");
  try {
    const direct = source.createSpec(source.state.currentPageId, start).spec;
    const created = send(view, start);
    equal(created.selection, [created.created]);
    equal(state(graph, created.created), state(source.graph, direct.id));
    const expected = await source.placeSpecMarkdown(source.state.currentPageId, placement, first, placement);
    const placed = await sendSpec(view, placement);
    const id = placed.created;
    const before = state(graph, id);
    equal(before, state(source.graph, expected.id));
    equal([placed.selection, placed.undo], [[id], "Place spec"]);
    const [heading, paragraph, list, divider] = graph.getChildren(id).map(node => node.id);
    await source.setSpecMarkdown(expected.id, next);
    const reply = await sendSpec(view, replacement(id));
    const after = state(graph, id);
    equal(after, state(source.graph, expected.id));
    equal([reply.revision, reply.undo], [placed.revision + 1, "Edit spec"]);
    equal(graph.getChildren(id).slice(0, 3).map(node => node.id), [heading, paragraph, list]);
    equal(graph.getNode(divider), undefined);
    mustReject(() => equal({ ...after, markdown: "" }, state(source.graph, expected.id)), equal);
    send(view, undo);
    equal(state(graph, id), before);
    send(view, redo);
    equal(state(graph, id), after);
    mustReject(() => replay("sync-replay", session.log(), ids(9900)), equal, "Use replayAsync for spec edits");
    const copy = new SceneGraph(ids(9901));
    const replayed = await replayAsync("spec-replay", session.log(), undefined, copy);
    try {
      const [replayedSpec] = copy.getChildren(copy.getPages()[0].id).filter(node => node.name === placement.name);
      const replayedId = replayedSpec.id;
      equal(replayedId === id, false);
      equal(state(copy, replayedId), after);
    } finally {
      replayed.session.close();
    }
  } finally {
    session.close();
    source.dispose();
    source.releaseGraphResources();
  }
}

export async function specRefusalCase(equal, ids, send) {
  const generateId = ids();
  let allocationsBeforeFailure = Infinity;
  const graph = new SceneGraph(() => {
    if (allocationsBeforeFailure-- === 0) throw Error("fixture allocation failed");
    return generateId();
  });
  const otherPage = graph.addPage("Other").id;
  const session = bindDocument("spec-refusals", graph);
  const view = session.attach("writer"), peer = session.attach("peer"), reader = session.attach("reader", "read");
  const reject = async (intent, reason, actor = view) => equal((await actor.applySpec(actor.request(intent))).reason, reason);
  try {
    const baseline = view.snapshot();
    await reject({ ...placement, markdown: " \n" }, "invalid");
    await reject({ ...placement, markdown: "x".repeat(MAX_SPEC_SOURCE_LENGTH + 1) }, "invalid");
    await reject({ ...placement, x: Infinity }, "invalid");
    await reject(placement, "forbidden", reader);
    equal(view.apply(view.request({ ...start, y: NaN })).reason, "invalid");
    equal(view.apply(view.request(placement)).reason, "invalid");
    equal(view.snapshot(), baseline);
    const beforeFailure = session.log();
    let partial;
    const stop = graph.emitter.on("node:created", node => {
      if (node.type === "SPEC") partial = [peer.sync(baseline.revision).reason, graph.getChildren(node.id).length];
    });
    allocationsBeforeFailure = 1;
    try {
      await reject(placement, "spec-edit-failed");
    } finally {
      stop();
      allocationsBeforeFailure = Infinity;
    }
    equal(partial, ["spec-busy", 0]);
    equal(peer.snapshot().rows, baseline.rows);
    equal(view.snapshot(), baseline);
    equal(session.log(), beforeFailure);

    const initialRequest = view.request(placement, "place-once");
    const pending = view.applySpec(initialRequest);
    const retry = view.applySpec(initialRequest);
    equal((await view.applySpec({ ...initialRequest, intent: { ...placement, name: "Other" } })).reason, "request-conflict");
    equal(peer.apply(peer.request(undo)).reason, "spec-busy");
    equal(peer.apply(peer.request(start)).reason, "spec-busy");
    equal([peer.snapshot().reason, peer.sync(baseline.revision).reason], ["spec-busy", "spec-busy"]);
    mustReject(() => session.beginSave(), equal, "spec-busy");
    const placed = await pending;
    equal(await retry, placed);
    equal(await view.applySpec(initialRequest), placed);
    equal([placed.revision, peer.snapshot().rows.length], [baseline.revision + 1, baseline.rows.length + 1]);
    const id = placed.created;
    const edit = replacement(id);
    const log = session.log().length;
    const no = (message, reason) => view.applySpec(message).then(reply => equal(reply.reason, reason));
    await no({ ...view.request(edit), attachment: reader.snapshot().attachment }, "wrong-session");
    await no(view.request(edit, "old-revision", baseline.revision), "stale");
    const staleVisit = view.request(edit);
    send(view, { kind: "page", id: otherPage });
    await reject(edit, "unknown-layer");
    send(view, { kind: "page", id: baseline.page });
    await no(staleVisit, "stale");
    await reject(replacement(id, ""), "invalid");
    await reject(edit, "forbidden", reader);
    const ticket = session.beginSave();
    await reject(edit, "spec-busy");
    ticket.complete(false);
    graph.updateNode(id, { locked: true });
    await reject(edit, "locked");
    equal(session.log().length, log + 4);
    const detached = reader.request(edit);
    reader.detach();
    equal((await reader.applySpec(detached)).reason, "detached");
  } finally {
    session.close();
  }
  const board = new SceneGraph(ids());
  board.documentKind = "board";
  const room = bindDocument("board-spec-refusal", board);
  const boardView = room.attach("writer");
  try {
    equal(boardView.apply(boardView.request(start)).reason, "forbidden");
    await reject(placement, "forbidden", boardView);
  } finally {
    room.close();
  }
}

export async function specExchangeCase(equal, ids, send) {
  const graph = new SceneGraph(ids());
  const collection = graph.createCollection("Colors");
  graph.createVariable("colors/primary", "COLOR", collection.id, { r: 0, g: 0.5, b: 1, a: 1 });
  const session = bindDocument("spec-exchange", graph);
  const view = session.attach("writer");
  const markdown = '# Colors\n\nInk {colors.primary}, missing {colors.none}.\n\n'
    + '[Safe](https://example.test) [Unsafe](javascript:alert%281%29) [Missing][lost]\n\n'
    + '::tokens{collection="Colors"}\n::\n';
  try {
    const { created: id } = await sendSpec(view, { ...placement, markdown });
    equal(await readSpec(graph, id), markdown);
    const [, refs, links, table] = graph.getChildren(id);
    equal(refs.text, "Ink ●\u2009#0080FF, missing {colors.none}.");
    equal(links.styleRuns.flatMap(run => run.style.hyperlink?.value ?? []), ["https://example.test"]);
    equal(links.text.includes("[Unsafe](javascript:"), true);
    equal(links.text.includes("[Missing]"), true);
    equal([readSpecBlock(table).kind, table.childIds.length], ["tokens", 2]);

    const bundle = await bundleSpec(graph, id, () => { throw Error("No instances in the fixture"); });
    const read = readSpecBundle(JSON.stringify(bundle));
    equal(read.ok, true);
    equal(readSpecBundle(JSON.stringify({ ...bundle, format: "unknown" })).ok, false);
    equal(read.bundle.tokens["colors/primary"].text, "#0080FF");
    equal(read.bundle.tables.Colors.rows[0].name, "colors/primary");
    const tree = JSON.stringify((await parseMarkdown(read.bundle.markdown, { plugins: specBundle(read.bundle) })).nodes);
    for (const value of ['"data-token":"colors/primary"', '"th"', '{colors.none}', 'https://example.test'])
      equal(tree.includes(value), true);
    equal(tree.includes('"href":"javascript:'), false);

    const design = await writeDesignSpec(graph, id);
    const parsed = await readDesignSpec(design.markdown, "DESIGN.md");
    equal(parsed.issues, []);
    equal(design.markdown.includes("# Colors"), true);
    equal(design.markdown.includes("#0080FF"), true);
    const placed = await sendSpec(view, { ...placement, name: "DESIGN", designSystem: true, markdown: design.markdown });
    equal(isDesignSystemSpec(graph.getNode(placed.created)), true);
    equal(!!readSpecBlock(graph.getChildren(placed.created)[0]), true);
    send(view, undo);
    equal(graph.getNode(placed.created), undefined);
    send(view, redo);
    equal(isDesignSystemSpec(graph.getNode(placed.created)), true);
  } finally {
    session.close();
  }
}

async function lazySpecReferences(equal, ids) {
  const graph = new SceneGraph(ids());
  const later = graph.addPage("Unopened components");
  graph.createNode("COMPONENT", later.id, { name: "Badge", width: 40, height: 20 });
  const { data } = await writeDocument("fig", graph);
  const markdown = '::instance{component="Badge"}\n::\n';
  for (const kind of ["specPlaceMarkdown", "specSetMarkdown"]) {
    const archive = await openArchive(data);
    const session = bindDocument("lazy-spec", archive.graph);
    try {
      const view = session.attach("writer");
      const page = archive.graph.getPages().find(node => node.name === later.name);
      const initial = await sendSpec(view, placement);
      equal(archive.pending(page.id), true);
      const result = await sendSpec(view, kind === "specPlaceMarkdown"
        ? { ...placement, markdown } : replacement(initial.created, markdown));
      equal(archive.graph.getChildren(result.created ?? initial.created).map(node => node.type), ["INSTANCE"]);
      equal(archive.pending(page.id), false);
      const [component] = archive.graph.getChildren(page.id);
      equal(archive.graph.getChildren(result.created ?? initial.created)[0].componentId, component.id);
    } finally {
      session.close();
      archive.close();
    }
  }
}

export async function specArchiveCase(equal, ids, send) {
  await lazySpecReferences(equal, ids);
  const graph = new SceneGraph(ids());
  const original = bindDocument("spec-pre-archive", graph);
  let input;
  try {
    await sendSpec(original.attach("writer"), placement);
    input = await writeDocument("fig", graph);
  } finally {
    original.close();
  }
  const { graph: imported } = await readDocument({ name: "source.fig", data: input.data });
  const spec = imported.getChildren(imported.getPages()[0].id)[0];
  const [heading, paragraph, list, divider] = imported.getChildren(spec.id);
  const prior = structuredClone([spec, heading, paragraph, list, divider].map(node => node.source));
  equal(prior.every(source => source.format === "fig" && !!source.id), true);
  const session = bindDocument("imported-spec", imported);
  const view = session.attach("writer");
  try {
    const before = state(imported, spec.id);
    await sendSpec(view, replacement(spec.id));
    const after = state(imported, spec.id);
    const current = () => imported.getChildren(spec.id);
    equal(current().slice(0, 3).map(node => node.id), [heading.id, paragraph.id, list.id]);
    const provenance = ({ format, id, orderKey, fig }) => ({ format, id, orderKey, fig });
    equal([spec, ...current().slice(0, 3)].map(node => provenance(node.source)), prior.slice(0, 4).map(provenance));
    equal(current()[0].source, prior[1]);
    equal(current()[1].source.editedFields.includes("text"), true);
    equal(current()[3].source.id, null);
    equal(imported.getNode(divider.id), undefined);
    send(view, undo);
    equal(state(imported, spec.id), before);
    equal([imported.getNode(spec.id), ...current()].map(node => node.source), prior);
    send(view, redo);
    equal(state(imported, spec.id), after);
    const output = await writeDocument("fig", imported);
    const { graph: reopened } = await readDocument({ name: "rebuilt.fig", data: output.data });
    const saved = reopened.getChildren(reopened.getPages()[0].id)[0];
    equal(await readSpec(reopened, saved.id), next);
    equal(saved.source.id, prior[0].id);
    const savedChildren = reopened.getChildren(saved.id);
    equal(savedChildren.slice(0, 3).map(node => node.source.id), prior.slice(1, 4).map(source => source.id));
    equal(savedChildren[3].source.id === prior[4].id, false);
    equal(savedChildren.map(node => [node.type, readSpecBlock(node)]),
      current().map(node => [node.type, readSpecBlock(node)]));

    const target = { scope: "node", nodeId: spec.id };
    const collection = imported.createCollection("Colors");
    imported.createVariable("colors/unused", "COLOR", collection.id, { r: 0, g: 0.5, b: 1, a: 1 });
    send(view, { kind: "select", ids: [spec.id] });
    for (const format of ["md", "design-md", "spec"]) {
      const settingsTarget = view.snapshot().exportSettings.target;
      equal(settingsTarget.nodeIds, [target.nodeId]);
      send(view, { kind: "exportSetting", target: settingsTarget, op: "add" });
      send(view, { kind: "exportSetting", target: settingsTarget, op: "format", index: 0, format });
      const file = await view.exportCurrent(settingsTarget);
      if (format === "md") equal(file.data, next);
      else if (format === "design-md") {
        equal((await readDesignSpec(file.data, "DESIGN.md")).issues, []);
        equal(file.data.includes("#0080FF"), true);
        equal(findDocumentReader(file.fileName, file.mimeType), "design-md");
        equal(file.fileName, "DESIGN.md");
        const { graph: design } = await readDocument({
          name: file.fileName, mimeType: file.mimeType, data: new TextEncoder().encode(file.data),
        });
        equal([...design.variables.values()].map(variable => variable.name), ["colors/unused"]);
      }
      else equal(readSpecBundle(file.data).ok, true);
      send(view, { kind: "exportSetting", target: settingsTarget, op: "remove", index: 0 });
    }

    const source = "See [Guide][docs] and [Missing][lost].\n\n[docs]: https://example.test/guide\n";
    await sendSpec(view, replacement(spec.id, source));
    const { data } = await writeDocument("fig", imported);
    const { graph: links } = await readDocument({ name: "links.fig", data });
    const [block] = links.getChildren(spec.id);
    const runs = structuredClone(block.styleRuns);
    equal(await readSpec(links, spec.id), source);
    const linkFile = await exportAssets(links, target, [{ format: "spec" }]);
    equal(readSpecBundle(linkFile.data).bundle.markdown, source);
    equal((await bundleSpec(links, spec.id)).markdown, source);
    equal(block.styleRuns, runs);
    runs[0].style.hyperlink.value = "https://example.test/new";
    links.updateNode(block.id, { styleRuns: runs });
    equal((await readSpec(links, spec.id)).startsWith("See [Guide](https://example.test/new)"), true);
    links.updateNode(block.id, { text: block.text.replace("See", "Use") });
    equal((await readSpec(links, spec.id)).startsWith("Use [Guide](https://example.test/new)"), true);

    const token = 'Ink {colors.unused}.\n\n::tokens{collection="Colors"}\n::\n';
    await sendSpec(view, replacement(spec.id, token));
    const copy = await writeDocument("fig", imported);
    const { graph: colors } = await readDocument({ name: "colors.fig", data: copy.data });
    const [ink] = colors.getChildren(spec.id);
    const styles = structuredClone(ink.styleRuns);
    equal(styles[0].style.fills[0].blendMode, "NORMAL");
    equal(await readSpec(colors, spec.id), token);
    const markdown = await exportAssets(colors, target, [{ format: "md" }]);
    equal(markdown.data, token);
    const design = await exportAssets(colors, target, [{ format: "design-md" }]);
    equal(design.data, (await writeDesignSpec(colors, spec.id)).markdown);
    const { graph: fresh, sourceFormat } = await readDocument({
      name: design.fileName, mimeType: design.mimeType, data: new TextEncoder().encode(design.data),
    });
    equal(sourceFormat, "design-md");
    equal(fresh.getLiveCollections().map(item => item.name), ["Colors"]);
    const [placed] = fresh.getChildren(fresh.getPages()[0].id);
    equal(isDesignSystemSpec(placed), true);
    equal(await readSpec(fresh, placed.id), design.data);
    const [, label, table] = fresh.getChildren(placed.id);
    equal([label.text, table.type, table.childIds.length], ["Ink ●\u2009#0080FF.", "FRAME", 2]);
    equal((await writeDesignSpec(fresh, placed.id)).markdown, design.data);
    const file = await exportAssets(colors, target, [{ format: "spec" }]);
    const read = readSpecBundle(file.data);
    equal(read.ok, true);
    const named = token.replace("{colors.unused}", ':token{name="colors/unused"}');
    equal(read.bundle.markdown, named);
    const swatch = { text: "#0080FF", color: "#0080FF" };
    equal(read.bundle.tokens, { "colors/unused": swatch });
    equal(read.bundle.tables, {
      Colors: { name: "Colors", modes: ["Mode 1"], rows: [{ name: "colors/unused", values: [swatch] }] },
    });
    const { nodes } = await parseMarkdown(read.bundle.markdown, { plugins: specBundle(read.bundle) });
    equal(nodes.map(node => node[0]), ["p", "table"]);
    for (const node of nodes) {
      const rendered = JSON.stringify(node);
      equal(rendered.includes("background:#0080FF"), true);
      equal(rendered.includes('["span",{},"#0080FF"]'), true);
    }
    equal(ink.styleRuns, styles);
    styles[0].style.fills[0].blendMode = "MULTIPLY";
    colors.updateNode(ink.id, { styleRuns: styles });
    equal(await readSpec(colors, spec.id), named);
    equal((await exportAssets(colors, target, [{ format: "md" }])).data, named);

    const authored = "---\nname: Brand\ndescription: Palette\n---\n\n" + token;
    await sendSpec(view, replacement(spec.id, authored));
    const custom = await writeDesignSpec(imported, spec.id);
    equal((await readDesignSpec(custom.markdown)).name, "Brand");
    equal(custom.markdown.includes("description: Palette"), true);
    const fenced = "```yaml\nname: Brand\n```\n\n" + token;
    await sendSpec(view, replacement(spec.id, fenced));
    const exported = await exportAssets(imported, target, [{ format: "design-md" }]);
    const parsed = await readDesignSpec(exported.data);
    equal(parsed.name, "Brand");
    equal(parsed.issues, []);
    equal(exported.data.endsWith(fenced), true);
    colors.createCollection("Other");
    equal((await readDesignSpec((await writeDesignSpec(colors, spec.id)).markdown)).name, undefined);
  } finally {
    session.close();
  }
}
