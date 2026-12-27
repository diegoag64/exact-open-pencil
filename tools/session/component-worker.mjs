import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";

const [source, assets] = process.argv.slice(2);
const { chromium } = await import(join(source, "node_modules/@playwright/test/index.mjs"));
const types = { ".js": "text/javascript", ".wasm": "application/wasm", ".ttf": "font/ttf",
  ".woff2": "font/woff2", ".fig": "application/octet-stream" };
const server = createServer(async (req, res) => {
  if (req.url === "/") return res.setHeader("content-type", "text/html").end("<!doctype html>");
  try {
    const type = types[extname(req.url)];
    if (!type || !/^\/[-\w.]+$/.test(req.url)) throw Error("Unknown asset");
    const bytes = await readFile(join(assets, req.url));
    res.setHeader("content-type", type).end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
const browser = await chromium.launch();
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const tab = await browser.newPage();
  const external = [];
  await tab.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await tab.goto(origin);
  const trace = await tab.evaluate(async () => {
    let worker;
    let state;
    function start() {
      worker?.terminate();
      worker = new Worker("/worker.js", { type: "module" });
      state = undefined;
    }
    function ask(op, args) {
      const requestId = crypto.randomUUID();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error(op + " timed out")), 15000);
        worker.onerror = ({ message }) => { clearTimeout(timer); reject(Error(message)); };
        worker.onmessage = ({ data }) => {
          if (data.progress) return;
          clearTimeout(timer);
          resolve(data);
        };
        worker.postMessage({ op, requestId, revision: state?.revision, visit: state?.visit, ...args });
      });
    }
    async function send(op, args) {
      const { error, result } = await ask(op, args);
      if (error) throw Error((args?.intent?.kind ?? op) + ": " + error);
      if (result.rows) state = result;
      return result;
    }
    const apply = (kind, fields) => send("apply", { intent: { kind, ...fields } });
    const select = (...ids) => apply("select", { ids });
    const rectangle = (name, x, width) => apply("create", { name, x, y: 20, width, height: 48 });
    const layer = id => state.rows.find(row => row.id === id);
    const image = id => state.images.find(image => image.id === id);
    const painted = async id => {
      const png = image(id);
      if (!png) throw Error("Missing replacement raster for " + id);
      const bitmap = await createImageBitmap(new Blob([png.data], { type: "image/png" }));
      try { return [bitmap.width, bitmap.height]; } finally { bitmap.close(); }
    };
    const instance = async id => [layer(id).componentId, await painted(id)];
    try {
      start();
      const empty = (await send("new")).componentCommands;
      const invalid = (await ask("apply", { intent: { kind: "instanceCreate", componentId: "missing" } })).error;
      await rectangle("Unrelated rectangle", 0, 24);
      const unrelated = state.selection[0];
      await rectangle("Distant rectangle", 9000, 24);
      const far = state.selection[0], beforeWrap = state.revision;
      const tooWide = (await ask("apply", { intent: { kind: "componentCreate", ids: [unrelated, far] } })).error;
      const noWrap = (await send("refreshImages")).revision === beforeWrap;
      await apply("undo");
      await rectangle("Short", 64, 64);
      await apply("componentCreate", { ids: state.selection });
      const short = state.selection[0];
      const source = [layer(short).type, state.componentCommands];
      const noOpRevision = state.revision;
      await apply("componentCreate", { ids: [short] });
      const noOp = [state.revision === noOpRevision, state.images.length];
      await rectangle("Wide", 160, 96);
      await apply("componentCreate", { ids: state.selection });
      const wide = state.selection[0];
      await select(short, wide);
      const eligible = state.componentCommands;
      await apply("instanceCreate", { componentId: short });
      const id = state.selection[0];
      const created = [layer(id).type, layer(id).x - layer(short).x, await instance(id)];
      const options = state.instanceSwapTargets;
      const commands = state.componentCommands;
      await apply("componentSetCreate", { ids: [short, wide] });
      const set = state.selection[0];
      const combined = [layer(set).type, ...[short, wide].map(id => state.clearedImages.includes(id))];
      const savedRevision = state.revision;
      const missing = (await ask("apply", { intent: { kind: "instanceSwap", id, componentId: "missing" } })).error;
      const unchanged = (await send("refreshImages")).revision === savedRevision;
      await select(id);
      await apply("instanceSwap", { id, componentId: wide });
      const swapped = [await instance(id), !image(unrelated)];
      await apply("undo");
      const undone = await instance(id);
      await apply("redo");
      const redone = await instance(id);
      await apply("instanceReset", { id });
      const reset = layer(id).componentId;
      await apply("instanceDetach", { id });
      const detached = [layer(id).componentId ?? null, layer(id).frame, state.componentCommands];
      await apply("undo");
      const restored = await instance(id);
      const saved = await send("save");
      await send("ack", { written: true });
      start();
      await send("open", { name: "Components.fig", data: saved.data });
      const reopened = [await instance(id), layer(set).type, state.dirty];
      await apply("instanceDetach", { id });
      const flattened = await send("snapshot");
      start();
      await send("open", { name: "Detached.fig", data: flattened.data });
      const reopenedDetached = [layer(id).componentId ?? null, layer(id).frame, await painted(id)];
      start();
      const data = await (await fetch("/panes.fig")).arrayBuffer();
      await send("open", { name: "Panes.fig", data });
      const definition = state.rows[0].id;
      const signature = layerId => image(layerId)?.data.join(",");
      const definitionBefore = signature(definition);
      await send("splitRight");
      await send("nextPage");
      const occurrence = state.rows[0].id;
      const occurrenceBefore = signature(occurrence);
      await send("focusPane", { index: 0 });
      const layout = { id: definition, field: "paddingLeft", value: 24 };
      await apply("layout", layout);
      const definitionAfter = signature(definition), occurrenceAfter = signature(occurrence);
      await apply("undo");
      const undoMatches = [signature(definition) === definitionBefore, signature(occurrence) === occurrenceBefore];
      await apply("redo");
      const redoMatches = [signature(definition) === definitionAfter, signature(occurrence) === occurrenceAfter];
      const panes = [
        !!definitionBefore && !!definitionAfter && definitionAfter !== definitionBefore,
        !!occurrenceBefore && !!occurrenceAfter && occurrenceAfter !== occurrenceBefore, ...undoMatches, ...redoMatches,
      ];
      start();
      const consumerData = await (await fetch("/library-consumer.fig")).arrayBuffer();
      const v2Data = await (await fetch("/library-v2.fig")).arrayBuffer();
      const plainData = await (await fetch("/library-plain.fig")).arrayBuffer();
      await send("open", { name: "Consumer.fig", data: consumerData });
      const initialLibraries = state.libraries;
      const buttonRow = state.rows.find(row => row.name === "Primary Button").id;
      const chipRow = state.rows.find(row => row.name === "Status Chip").id;
      const buttonBefore = await painted(buttonRow);
      const chipBefore = await painted(chipRow);
      const notLibrary = (await ask("inspectLibrary", { data: plainData })).error;
      const inspected = (await send("inspectLibrary", { data: v2Data })).library;
      const buttonChange = inspected.changes.find(change => change.key === "button");
      const chipChange = inspected.changes.find(change => change.key === "chip");
      const previewCheck = {
        bound: inspected.bound,
        enabled: inspected.enabled,
        stale: inspected.stale,
        kinds: inspected.changes.map(change => [change.key, change.kind, change.updatable, change.instanceCount]),
        buttonPreview: Boolean(buttonChange?.currentPng?.length && buttonChange?.updatedPng?.length &&
          buttonChange.currentPng.join(",") !== buttonChange.updatedPng.join(",")),
        chipPreview: Boolean(chipChange?.currentPng?.length && chipChange?.updatedPng?.length &&
          chipChange.currentPng.join(",") !== chipChange.updatedPng.join(",")),
        currentPng: buttonChange?.currentPng ? Array.from(buttonChange.currentPng) : null,
        updatedPng: buttonChange?.updatedPng ? Array.from(buttonChange.updatedPng) : null,
      };
      await apply("libraryUpdate", {
        libraryId: inspected.libraryId,
        revisionId: inspected.revisionId,
        assetKeys: ["button"],
        expectedRevisionId: inspected.expectedRevisionId,
      });
      const afterSelective = [await painted(buttonRow), !image(chipRow)];
      const reinspected = (await send("inspectLibrary", { data: v2Data })).library;
      const reinspectedKinds = reinspected.changes.map(change => [change.key, change.kind, change.updatable]);
      await apply("undo");
      const afterUndo = [await painted(buttonRow), !image(chipRow)];
      await apply("redo");
      const afterRedo = [await painted(buttonRow), !image(chipRow)];
      const savedLibrary = await send("save");
      await send("ack", { written: true });
      start();
      await send("open", { name: "Consumer.fig", data: savedLibrary.data });
      const reopenedLibrary = [
        await painted(buttonRow),
        await painted(chipRow),
        state.libraries.map(({ libraryId, enabled, assets }) => [libraryId, enabled, assets.map(a => a.key)]),
      ];
      await apply("libraryDisconnect", { libraryId: inspected.libraryId });
      const disconnectedState = state.libraries[0].enabled;
      const inspectedDisconnected = (await send("inspectLibrary", { data: v2Data })).library;
      const refusedDisconnected = (await ask("apply", {
        intent: {
          kind: "libraryUpdate",
          libraryId: inspected.libraryId,
          revisionId: inspected.revisionId,
          assetKeys: ["chip"],
          expectedRevisionId: state.libraries[0].revisionId,
        },
      })).error;
      await apply("undo");
      const reconnectedOnUndo = state.libraries[0].enabled;
      await apply("redo");
      const savedDisconnected = await send("save");
      start();
      await send("open", { name: "Consumer.fig", data: savedDisconnected.data });
      const reopenedDisconnected = state.libraries[0].enabled;
      const libraryFlow = {
        initialLibraries: initialLibraries.map(({ libraryId, name, enabled, assets }) => ({
          libraryId, name, enabled, assets: assets.map(({ key, instanceCount }) => [key, instanceCount]),
        })),
        buttonBefore, chipBefore, notLibrary, previewCheck, afterSelective, reinspectedKinds,
        afterUndo, afterRedo, reopenedLibrary, disconnectedState,
        inspectedDisconnected: [inspectedDisconnected.enabled, inspectedDisconnected.changes.every(c => !c.updatable)],
        refusedDisconnected, reconnectedOnUndo, reopenedDisconnected,
      };
      start();
      await send("open", { name: "Panes.fig", data });
      const wrongRevision = (await ask("publishLibrary", { revision: state.revision + 1 })).error;
      const wrongVisit = (await ask("publishLibrary", { visit: state.visit + 1 })).error;
      const beforePublishing = state.revision;
      const publication = await send("publishLibrary");
      await send("refreshImages");
      const unchangedPublisher = [state.revision === beforePublishing, state.dirty];
      await rectangle("Uncommitted asset", 250, 64);
      await apply("componentCreate");
      const beforeRepublishing = state.revision;
      const republished = await send("publishLibrary");
      await send("refreshImages");
      const unchangedRepublisher = [state.revision === beforeRepublishing, state.dirty];
      const original = await send("snapshot");
      const originalNotPublished = (await ask("inspectLibrary", { data: original.data })).error;
      start();
      await send("new");
      const emptyLibrary = (await ask("publishLibrary")).error;
      const browse = (await send("inspectLibrary", { data: publication.data })).library;
      const insert = { libraryId: browse.libraryId, revisionId: browse.revisionId, assetKey: "unopened", x: 5, y: 10 };
      const absent = (await ask("apply", { intent: { kind: "libraryInsert", ...insert, assetKey: "absent" } })).error;
      await apply("libraryInsert", insert);
      const insertedId = state.selection[0];
      const definitionId = layer(insertedId).componentId;
      const placed = [layer(insertedId).x, layer(insertedId).y, await painted(insertedId), state.libraries[0].revisionId];
      await apply("undo");
      const undoneInsert = [state.rows.length, state.libraries.length];
      await apply("redo");
      const redoneInsert = [state.selection[0], layer(insertedId).componentId, await painted(insertedId)];
      const next = (await send("inspectLibrary", { data: republished.data })).library;
      const staleInsert = (await ask("apply", { intent: { kind: "libraryInsert", ...insert, revisionId: next.revisionId } })).error;
      const savedInsert = await send("save");
      start();
      await send("open", { name: "Inserted.fig", data: savedInsert.data });
      const reopenedInsert = [layer(insertedId).componentId, state.libraries[0].revisionId, await painted(insertedId)];
      const reopenedPng = Array.from(image(insertedId).data);
      await send("inspectLibrary", { data: publication.data });
      await apply("libraryInsert", insert);
      const deduplicated = layer(state.selection[0]).componentId === definitionId;
      await apply("libraryInsert", { ...insert, assetKey: "unopened-set", x: 80 });
      const insertedSet = await painted(state.selection[0]);
      await apply("libraryDisconnect", { libraryId: browse.libraryId });
      const disabled = (await send("inspectLibrary", { data: publication.data })).library;
      const blockedInsert = (await ask("apply", { intent: { kind: "libraryInsert", ...insert } })).error;
      const publishing = {
        wrongRevision, wrongVisit, unchangedPublisher, unchangedRepublisher, originalNotPublished, emptyLibrary, browse,
        sameLibrary: publication.manifest.libraryId === republished.manifest.libraryId,
        followsPublication: republished.manifest.previousRevisionId === publication.manifest.revisionId,
        newAsset: republished.manifest.assets.some(asset => asset.name === "Uncommitted asset"),
        publicationRevision: publication.manifest.revisionId,
        absent, placed, undoneInsert, insertedId, definitionId, redoneInsert, reopenedInsert,
        staleInsert, staleAsset: next.assets.find(asset => asset.assetKey === "unopened"),
        deduplicated, insertedSet, reopenedPng, blockedInsert,
        disabledAsset: disabled.assets.find(asset => asset.assetKey === "unopened"),
      };
      start();
      await send("new");
      const rasters = new Map();
      const applyVisibility = async (kind, fields) => {
        await apply(kind, fields);
        for (const id of state.clearedImages) rasters.delete(id);
        for (const { id, data } of state.images) rasters.set(id, data);
      };
      await rectangle("Badge", 10, 48);
      const badge = state.selection[0];
      await applyVisibility("componentCreate");
      const badgeComponent = state.selection[0];
      await applyVisibility("instanceCreate", { componentId: badgeComponent, x: 80, y: 20 });
      const inherited = state.selection[0];
      await applyVisibility("instanceCreate", { componentId: badgeComponent, x: 150, y: 20 });
      const overridden = state.selection[0];
      await applyVisibility("select", { ids: [badgeComponent] });
      const sample = () => Promise.all([badgeComponent, inherited, overridden].map(async id => {
        const data = rasters.get(id);
        if (!data) return null;
        const bitmap = await createImageBitmap(new Blob([data], { type: "image/png" }));
        try {
          const canvas = new OffscreenCanvas(1, 1);
          const ctx = canvas.getContext("2d");
          ctx.drawImage(bitmap, bitmap.width >> 1, bitmap.height >> 1, 1, 1, 0, 0, 1, 1);
          return [...ctx.getImageData(0, 0, 1, 1).data];
        } finally { bitmap.close(); }
      }));
      const visible = await sample();
      const expose = { id: badge, name: "Show badge" };
      await applyVisibility("componentPropertyExpose", expose);
      const [definitionProperty] = state.componentPropertyDefinitions;
      const { id: propertyId } = definitionProperty;
      await applyVisibility("undo");
      const undoneExpose = state.componentPropertyDefinitions;
      await applyVisibility("redo");
      const redoneExpose = state.componentPropertyDefinitions;
      const beforeRefusals = state.revision;
      const refusals = [];
      for (const intent of [
        { kind: "componentPropertyExpose", ...expose, name: " " },
        { kind: "componentPropertyExpose", ...expose },
        { kind: "componentPropertyExpose", ...expose, id: badgeComponent },
        { kind: "instancePropertySet", id: overridden, propertyId: "missing", value: "true" },
      ]) refusals.push((await ask("apply", { intent })).error);
      const unchangedRevision = (await send("refreshImages")).revision === beforeRefusals;
      await applyVisibility("componentPropertyDefault", { id: badgeComponent, propertyId, value: "false" });
      const hidden = await sample(), defaultValue = state.componentPropertyDefinitions[0].defaultValue;
      await applyVisibility("select", { ids: [overridden] });
      await applyVisibility("instancePropertySet", { id: overridden, propertyId, value: "true" });
      const assigned = await sample(), assignments = state.componentPropertyAssignments;
      await applyVisibility("undo");
      const unassigned = await sample(), undoAssignments = state.componentPropertyAssignments;
      await applyVisibility("undo");
      const restoredDefault = await sample();
      await applyVisibility("redo");
      const redoneDefault = await sample();
      await applyVisibility("redo");
      const redoneAssignment = await sample();
      const savedVisibility = await send("save");
      start();
      rasters.clear();
      await send("open", { name: "Badge.fig", data: savedVisibility.data });
      for (const { id, data } of state.images) rasters.set(id, data);
      const reopenedVisibility = await sample();
      const visibilityPng = [...rasters.get(overridden)];
      await select(overridden);
      const reopenedDefinition = state.componentPropertyDefinitions[0];
      const reopenedAssignments = state.componentPropertyAssignments;
      const visibility = { definitionProperty, undoneExpose, redoneExpose, refusals, unchangedRevision,
        visible, hidden, defaultValue, assigned, assignments, unassigned, undoAssignments, restoredDefault,
        redoneDefault, redoneAssignment, reopenedVisibility, reopenedDefinition, reopenedAssignments, visibilityPng };
      return { empty, invalid, tooWide, noWrap, source, noOp, eligible, options, commands, created, combined, missing, unchanged,
        swapped, undone, redone, reset, detached, restored, reopened, reopenedDetached, short, wide, panes, libraryFlow, publishing,
        visibility };
    } finally {
      worker?.terminate();
    }
  });
  const { short, wide } = trace;
  assert.deepEqual(external, []);
  assert.deepEqual(trace.empty, []);
  assert.equal(trace.invalid, "unknown-component");
  assert.equal(trace.tooWide, "Unsupported page contents");
  assert.equal(trace.noWrap, true);
  assert.deepEqual(trace.source, ["COMPONENT", ["instanceCreate"]]);
  assert.deepEqual(trace.noOp, [true, 0]);
  assert.deepEqual(trace.eligible, ["componentCreate", "componentSetCreate"]);
  const narrow = [short, [64, 48]], broad = [wide, [96, 48]];
  assert.deepEqual(trace.created, ["INSTANCE", 104, narrow]);
  assert.deepEqual(trace.options, [{ id: wide, name: "Wide" }]);
  assert.deepEqual(trace.commands, ["componentCreate", "instanceReset", "instanceDetach"]);
  assert.deepEqual(trace.combined, ["COMPONENT_SET", true, true]);
  assert.equal(trace.missing, "unknown-component");
  assert.equal(trace.unchanged, true);
  assert.deepEqual(trace.swapped, [broad, true]);
  assert.deepEqual(trace.undone, narrow);
  assert.deepEqual(trace.redone, broad);
  assert.equal(trace.reset, wide);
  assert.deepEqual(trace.detached, [null, true, ["componentCreate"]]);
  assert.deepEqual(trace.restored, broad);
  assert.deepEqual(trace.reopened, [broad, "COMPONENT_SET", false]);
  assert.deepEqual(trace.reopenedDetached, [null, true, [96, 48]]);
  assert.deepEqual(trace.panes, [true, true, true, true, true, true], "Refresh both visible pages on edit, undo and redo");
  const { libraryFlow } = trace;
  assert.deepEqual(libraryFlow.initialLibraries, [{
    libraryId: "design-kit", name: "Design Kit", enabled: true, assets: [["button", 1], ["chip", 1]],
  }]);
  assert.deepEqual(libraryFlow.buttonBefore, [80, 40]);
  assert.deepEqual(libraryFlow.chipBefore, [64, 32]);
  assert.equal(libraryFlow.notLibrary, "not-a-library");
  assert.equal(libraryFlow.previewCheck.bound, true);
  assert.equal(libraryFlow.previewCheck.enabled, true);
  assert.equal(libraryFlow.previewCheck.stale, false);
  assert.deepEqual(libraryFlow.previewCheck.kinds, [["button", "modified", true, 1], ["chip", "modified", true, 1]]);
  assert.equal(libraryFlow.previewCheck.buttonPreview, true);
  assert.equal(libraryFlow.previewCheck.chipPreview, true);
  assert.deepEqual(libraryFlow.afterSelective, [[120, 48], true]);
  assert.deepEqual(libraryFlow.reinspectedKinds, [["button", "unchanged", false], ["chip", "modified", true]]);
  assert.deepEqual(libraryFlow.afterUndo, [[80, 40], true]);
  assert.deepEqual(libraryFlow.afterRedo, [[120, 48], true]);
  assert.deepEqual(libraryFlow.reopenedLibrary, [[120, 48], [64, 32], [["design-kit", true, ["button", "chip"]]]]);
  assert.equal(libraryFlow.disconnectedState, false);
  assert.deepEqual(libraryFlow.inspectedDisconnected, [false, true]);
  assert.equal(libraryFlow.refusedDisconnected, "library-disconnected");
  assert.equal(libraryFlow.reconnectedOnUndo, true);
  assert.equal(libraryFlow.reopenedDisconnected, false);
  const publication = trace.publishing;
  assert.deepEqual([publication.wrongRevision, publication.wrongVisit], ["Revision changed", "Page changed"]);
  assert.deepEqual(publication.unchangedPublisher, [true, false]);
  assert.deepEqual(publication.unchangedRepublisher, [true, true]);
  assert.equal(publication.originalNotPublished, "not-a-library");
  assert.equal(publication.emptyLibrary, "empty-library");
  assert.deepEqual([publication.browse.name, publication.browse.bound], ["Panes", false]);
  assert.equal(publication.browse.assets.length, 3);
  const unopened = { assetKey: "unopened", name: "Unopened asset", kind: "COMPONENT", insertable: true, blocked: null };
  assert.deepEqual(publication.browse.assets.find(asset => asset.assetKey === "unopened"), unopened);
  assert.equal(publication.browse.assets.find(asset => asset.assetKey === "unopened-set").kind, "COMPONENT_SET");
  assert.equal(publication.sameLibrary && publication.followsPublication, true);
  assert.equal(publication.newAsset, true);
  assert.equal(publication.absent, "unknown-library-asset");
  assert.deepEqual(publication.placed, [5, 10, [48, 32], publication.publicationRevision]);
  assert.deepEqual(publication.undoneInsert, [0, 0]);
  assert.deepEqual(publication.redoneInsert, [publication.insertedId, publication.definitionId, [48, 32]]);
  assert.deepEqual(publication.reopenedInsert, [publication.definitionId, publication.publicationRevision, [48, 32]]);
  assert.equal(publication.deduplicated, true);
  assert.deepEqual(publication.insertedSet, [54, 38]);
  assert.equal(publication.staleInsert, "stale-library-update");
  assert.deepEqual(publication.staleAsset, { ...unopened, insertable: false, blocked: "stale-library-update" });
  assert.equal(publication.blockedInsert, "library-disconnected");
  assert.deepEqual(publication.disabledAsset, { ...unopened, insertable: false, blocked: "library-disconnected" });
  const visibility = trace.visibility;
  const { id: propertyId } = visibility.definitionProperty;
  assert.match(propertyId, /^prop:/);
  assert.deepEqual(visibility.definitionProperty, { id: propertyId, name: "Show badge", type: "BOOLEAN", defaultValue: "true" });
  assert.deepEqual(visibility.undoneExpose, []);
  assert.deepEqual(visibility.redoneExpose, [visibility.definitionProperty]);
  assert.deepEqual(visibility.refusals, ["invalid", "invalid", "invalid", "invalid"]);
  assert.equal(visibility.unchangedRevision, true);
  assert.equal(visibility.defaultValue, "false");
  assert.deepEqual(visibility.assignments, { [propertyId]: "true" });
  assert.deepEqual(visibility.undoAssignments, {});
  assert.deepEqual(visibility.visible, Array(3).fill([64, 128, 191, 255]));
  assert.deepEqual(visibility.hidden, Array(3).fill([255, 255, 255, 255]));
  assert.deepEqual(visibility.assigned, [...visibility.hidden.slice(0, 2), visibility.visible[2]]);
  assert.deepEqual(visibility.unassigned, visibility.hidden);
  assert.deepEqual(visibility.restoredDefault, visibility.visible);
  assert.deepEqual(visibility.redoneDefault, visibility.hidden);
  assert.deepEqual(visibility.redoneAssignment, visibility.assigned);
  assert.deepEqual(visibility.reopenedVisibility, visibility.assigned);
  const reopenedPropertyId = visibility.reopenedDefinition.id;
  assert.deepEqual(visibility.reopenedDefinition, { ...visibility.definitionProperty, id: reopenedPropertyId, defaultValue: "false" });
  assert.deepEqual(visibility.reopenedAssignments, { [reopenedPropertyId]: "true" });
  if (process.env.STEP8_CAPTURE_DIR) {
    const file = join(process.env.STEP8_CAPTURE_DIR, "0301-property-visibility.png");
    await writeFile(file, Uint8Array.from(visibility.visibilityPng));
    console.log("Reopened Boolean visibility instance raster:", file);
  }
  if (process.env.STEP5_CAPTURE_DIR && libraryFlow.previewCheck.currentPng && libraryFlow.previewCheck.updatedPng) {
    await mkdir(process.env.STEP5_CAPTURE_DIR, { recursive: true });
    await writeFile(join(process.env.STEP5_CAPTURE_DIR, "library-before.png"), Uint8Array.from(libraryFlow.previewCheck.currentPng));
    await writeFile(join(process.env.STEP5_CAPTURE_DIR, "library-after.png"), Uint8Array.from(libraryFlow.previewCheck.updatedPng));
  }
  if (process.env.STEP7_CAPTURE_DIR) {
    await mkdir(process.env.STEP7_CAPTURE_DIR, { recursive: true });
    const file = join(process.env.STEP7_CAPTURE_DIR, "0301-library-insert.png");
    await writeFile(file, Uint8Array.from(publication.reopenedPng));
    console.log("Reopened library instance raster:", file);
  }
  console.log("Passed FIG component commands, swap raster, undo/redo, refusals and FIG reopen in Chromium", browser.version());
  console.log("Passed component propagation to a second visible page on edit, undo and redo");
  console.log("Passed local FIG library discovery, preview PNGs, selective update, disconnect, undo/redo and reopen");
  console.log("Passed local FIG library publishing, republishing, hidden-page asset discovery, insertion, refusals, undo/redo and reopen");
  console.log("Passed Boolean visibility defaults, instance assignments, raster pixels, refusals, undo/redo and FIG reopen");
} finally {
  await browser.close();
  server.close();
}
