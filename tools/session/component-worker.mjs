import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";

const [source, assets] = process.argv.slice(2);
const { chromium } = await import(join(source, "node_modules/@playwright/test/index.mjs"));
const types = { ".js": "text/javascript", ".wasm": "application/wasm", ".ttf": "font/ttf",
  ".woff2": "font/woff2", ".fig": "application/octet-stream", ".json": "application/json" };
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
      for (const visited of [false, true]) {
        start();
        await send("open", { name: "wide.fig", data: await (await fetch("/wide-consumer.fig")).arrayBuffer() });
        if (visited) {
          await send("nextPage");
          await send("previousPage");
        }
        const { library } = await send("inspectLibrary", { data: await (await fetch("/wide-v2.fig")).arrayBuffer() });
        const update = await ask("apply", { intent: {
          kind: "libraryUpdate", libraryId: library.libraryId, revisionId: library.revisionId,
          assetKeys: ["card"], expectedRevisionId: library.expectedRevisionId,
        } });
        if (update.result) state = update.result;
        await send("nextPage");
        if (update.error !== "Unsupported page contents" || state.revision !== 0 || state.rows[1].width !== 8180)
          throw Error("Oversized library update changed Later");
      }
      const bindingBounds = [];
      const fixtures = {
        link: "visibility-bind", detach: "visibility-unbind", move: "visibility-move",
        text: "text-bind", detachText: "text-unbind", moveText: "text-move",
      };
      for (const [action, file] of Object.entries(fixtures)) for (const visited of [true, false]) {
        start();
        await send("open", { name: file + ".fig", data: await (await fetch("/" + file + ".fig")).arrayBuffer() });
        if (visited) {
          await send("nextPage");
          await send("previousPage");
        }
        const id = state.rows[0].id;
        await select(id);
        const edit = (name, operation = action) => {
          const [property, target] = state.componentPropertyControls.properties;
          const layers = operation === "link" || operation === "text" ? property.linkable : property.detachable;
          const layerId = layers.find(layer => layer.name === name).id;
          if (operation === "text") return { kind: "componentTextBind", id, propertyId: property.id, layerId };
          if (operation === "detachText") return { kind: "componentTextUnbind", id, propertyId: property.id, layerId };
          if (operation === "move" || operation === "moveText") {
            const kind = operation === "moveText" ? "componentTextBind" : "componentVisibilityBind";
            return { kind, id, propertyId: target.id, fromPropertyId: property.id, layerId };
          }
          const kind = operation === "detach" ? "componentVisibilityUnbind" : "componentVisibilityBind";
          return { kind, id, propertyId: property.id, layerId };
        };
        if (action === "detach") {
          await send("apply", { intent: edit("Far", "link") });
          await send("apply", { intent: edit("Near", "link") });
          const [property] = state.componentPropertyControls.properties;
          await apply("componentPropertyDefault", { id, propertyId: property.id, value: "true" });
        }
        const overflow = await ask("apply", { intent: edit("Far") });
        if (overflow.result) throw Error(action + " accepted an oversized binding change");
        await send("refreshImages");
        edit("Far"); // The refused layer must still be in its original picker.
        const near = edit("Near");
        await send("nextPage");
        const refused = [overflow.error, state.revision, await painted(state.rows[0].id)];
        await send("previousPage");
        await send("apply", { intent: near });
        await send("nextPage");
        bindingBounds.push({ action, refused, revision: state.revision, size: await painted(state.rows[0].id) });
      }
      const swapBounds = [];
      for (const file of ["swap-bounds", "swap-width", "swap-bind"]) for (const visited of [true, false]) {
        start();
        await send("open", { name: "Bounds.fig", data: await (await fetch("/" + file + ".fig")).arrayBuffer() });
        if (visited) {
          await send("nextPage");
          await send("previousPage");
        }
        const [small, large, medium, card, cards] = state.rows;
        const linking = file === "swap-bind";
        const id = linking ? cards.id : card.id;
        await select(id);
        const swap = () => state.componentPropertyControls.properties.find(property => property.type === "INSTANCE_SWAP");
        const propertyId = swap().id;
        const bind = linking && { kind: "componentSwapBind", id, propertyId, layerId: swap().linkable[0].id };
        const overflow = await ask("apply", { intent: bind || {
          kind: "componentPropertyDefault", id, propertyId, value: large.id,
        } });
        if (overflow.result) throw Error(file + " accepted an oversized swap");
        await send("refreshImages");
        const unchanged = linking ? swap().linkable[0].id === bind.layerId : swap().value === small.id;
        await send("nextPage");
        const refused = [overflow.error, state.revision, unchanged, await painted(state.rows[0].id)];
        await send("previousPage");
        await apply("componentPropertyDefault", { id, propertyId, value: medium.id });
        if (linking) await send("apply", { intent: bind });
        await send("nextPage");
        swapBounds.push({ file, refused, revision: state.revision, size: await painted(state.rows[0].id) });
        if (linking) {
          await send("previousPage");
          const oversized = await ask("apply", { intent: { kind: "componentPropertyDefault", id, propertyId, value: large.id } });
          if (oversized.error !== "Unsupported page contents") throw Error("Linked swap exceeded raster limit");
          const linked = await send("save");
          const reopenLinked = async () => {
            start();
            await send("open", { name: "Linked.fig", data: linked.data });
            if (visited) {
              await send("nextPage");
              await send("previousPage");
            }
            await select(id);
            return swap().id;
          };
          const badge = await reopenLinked();
          const other = state.componentPropertyControls.properties.find(property => property.name === "Other");
          const move = { kind: "componentSwapBind", id, propertyId: other.id, fromPropertyId: badge, layerId: bind.layerId };
          const rejected = await ask("apply", { intent: move });
          if (rejected.error !== "Unsupported page contents") throw Error("Expected oversized swap move refusal");
          await send("refreshImages");
          const linkedToBadge = () => swap().detachable.some(layer => layer.id === move.layerId);
          if (state.revision !== 0 || !linkedToBadge()) throw Error("Refused move changed the binding");
          await apply("componentPropertyDefault", { id, propertyId: other.id, value: small.id });
          await send("apply", { intent: move });
          if (linkedToBadge()) throw Error("Swap move left the old binding");
          await send("nextPage");
          swapBounds.push({ file: "moved", revision: state.revision, size: await painted(state.rows[0].id) });
          await apply("componentSwapUnbind", { id, propertyId: await reopenLinked(), layerId: bind.layerId });
          await apply("componentPropertyDefault", { id, propertyId: badge, value: large.id });
          await send("nextPage");
          swapBounds.push({ file: "detached", revision: state.revision, size: await painted(state.rows[0].id) });
        }
      }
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
      await send("open", { name: "Swap.fig", data: await (await fetch("/swap-bind.fig")).arrayBuffer() });
      const publisher = state.rows.find(row => row.name === "Card");
      await select(publisher.id);
      const [importedSwap] = state.componentPropertyControls.properties;
      await apply("componentPropertyDelete", { id: publisher.id, propertyId: importedSwap.id });
      const iconLayer = state.componentPropertyControls.sources.find(source => source.fields.includes("INSTANCE_SWAP"));
      await apply("componentPropertyExpose", { id: iconLayer.id, field: "INSTANCE_SWAP", name: "Icon" });
      await select(publisher.id);
      const workId = state.componentPropertyDefinitions[0].id;
      const firstSwapFile = await send("publishLibrary");
      await apply("variableCollectionAdd", { name: "Theme" });
      const fresh = state.rows.find(row => row.name === "Medium");
      await apply("componentPropertyDefault", { id: publisher.id, propertyId: workId, value: fresh.id });
      const beforeSwapPublication = state.revision;
      const secondSwapFile = await send("publishLibrary");
      await send("refreshImages");
      if (state.revision !== beforeSwapPublication || !state.dirty) throw Error("Publishing changed the open editor");
      publishing.swapId = workId;
      publishing.swapFiles = [firstSwapFile, secondSwapFile].map(({ data }) => Array.from(data));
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
      start();
      rasters.clear();
      const textBytes = new Uint8Array(await (await fetch("/text-property.fig")).arrayBuffer());
      await send("open", { name: "Button.fig", data: textBytes });
      for (const { id, data } of state.images) rasters.set(id, data);
      const applyText = async (kind, fields) => {
        await apply(kind, fields);
        for (const id of state.clearedImages) rasters.delete(id);
        for (const { id, data } of state.images) rasters.set(id, data);
      };
      const textBg = state.rows.find(row => row.name === "Button bg").id;
      const textLabel = state.rows.find(row => row.name === "Label").id;
      const textIcon = state.rows.find(row => row.name === "Icon").id;
      await applyText("select", { ids: [textBg, textLabel, textIcon] });
      await applyText("componentCreate");
      const textComponent = state.selection[0];
      await applyText("instanceCreate", { componentId: textComponent, x: 160, y: 20 });
      const textInherited = state.selection[0];
      await applyText("instanceCreate", { componentId: textComponent, x: 300, y: 20 });
      const textOverridden = state.selection[0];
      const hashRaster = async id => {
        const data = rasters.get(id);
        if (!data) return null;
        const digest = await crypto.subtle.digest("SHA-256", data);
        return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
      };
      const hashes = () => Promise.all([textComponent, textInherited, textOverridden].map(hashRaster));
      const initialText = await hashes();
      await applyText("select", { ids: [textComponent] });
      const exposeText = { id: textLabel, field: "TEXT", name: "Label" };
      await applyText("componentPropertyExpose", exposeText);
      const [textDefinition] = state.componentPropertyDefinitions;
      const { id: textPropertyId } = textDefinition;
      await applyText("undo");
      const undoneTextExpose = state.componentPropertyDefinitions;
      await applyText("redo");
      const redoneTextExpose = state.componentPropertyDefinitions;
      const beforeTextRefusals = state.revision;
      const textRefusals = [];
      for (const intent of [
        { kind: "componentPropertyExpose", ...exposeText, name: " " },
        { kind: "componentPropertyExpose", ...exposeText },
        { kind: "componentPropertyExpose", ...exposeText, id: textIcon, name: "Icon text" },
        { kind: "componentPropertyExpose", ...exposeText, field: "INSTANCE_SWAP", name: "Swap" },
        { kind: "componentPropertyDefault", id: textComponent, propertyId: textPropertyId, value: 42 },
        { kind: "instancePropertySet", id: textOverridden, propertyId: "missing", value: "Upgrade" },
      ]) textRefusals.push((await ask("apply", { intent })).error);
      const unchangedTextRevision = (await send("refreshImages")).revision === beforeTextRefusals;
      await applyText("componentPropertyDefault", { id: textComponent, propertyId: textPropertyId, value: "Continue" });
      const changedText = await hashes(), textDefaultValue = state.componentPropertyDefinitions[0].defaultValue;
      await applyText("select", { ids: [textOverridden] });
      await applyText("instancePropertySet", { id: textOverridden, propertyId: textPropertyId, value: "Upgrade" });
      const assignedText = await hashes(), textAssignments = state.componentPropertyAssignments;
      await applyText("undo");
      const unassignedText = await hashes(), undoTextAssignments = state.componentPropertyAssignments;
      await applyText("undo");
      const restoredTextDefault = await hashes();
      await applyText("redo");
      const redoneTextDefault = await hashes();
      await applyText("redo");
      const redoneTextAssignment = await hashes();
      const savedText = await send("save");
      start();
      rasters.clear();
      await send("open", { name: "Button.fig", data: savedText.data });
      for (const { id, data } of state.images) rasters.set(id, data);
      const reopenedText = await hashes();
      const textPropertyPng = [...rasters.get(textOverridden)];
      await select(textOverridden);
      const reopenedTextDefinition = state.componentPropertyDefinitions[0];
      const reopenedTextAssignments = state.componentPropertyAssignments;
      const textProperty = {
        textDefinition, undoneTextExpose, redoneTextExpose, textRefusals, unchangedTextRevision,
        initialText, changedText, textDefaultValue, assignedText, textAssignments, unassignedText,
        undoTextAssignments, restoredTextDefault, redoneTextDefault, redoneTextAssignment, reopenedText,
        reopenedTextDefinition, reopenedTextAssignments, textPropertyPng,
      };
      const propertyTarget = { id: textComponent, propertyId: reopenedTextDefinition.id };
      const rename = { kind: "componentPropertyRename", ...propertyTarget, name: " Caption " };
      const remove = { kind: "componentPropertyDelete", ...propertyTarget };
      await applyText("select", { ids: [textComponent] });
      const propertyState = async () => {
        const definition = state.componentPropertyDefinitions;
        await applyText("select", { ids: [textOverridden] });
        const assignments = state.componentPropertyAssignments;
        await applyText("select", { ids: [textComponent] });
        return { definition, assignments, raster: await hashes() };
      };
      const beforeMutation = await propertyState();
      const mutationRevision = state.revision;
      const mutationRefusals = [];
      for (const intent of [
        { ...rename, name: " " },
        { ...rename, propertyId: "missing" },
        { ...remove, propertyId: "missing" },
        { ...remove, id: textOverridden },
        { ...remove, id: "missing" },
      ]) mutationRefusals.push((await ask("apply", { intent })).error);
      const revisionAfterRefusals = (await send("refreshImages")).revision;
      await applyText(rename.kind, rename);
      const renamedRevision = state.revision, renamed = await propertyState();
      await applyText(rename.kind, rename);
      const renameNoOpRevision = state.revision;
      await applyText("undo");
      const undoneRename = await propertyState();
      await applyText("redo");
      const redoneRename = await propertyState();
      await applyText(remove.kind, remove);
      const deleted = await propertyState();
      await applyText("undo");
      const undoneDelete = await propertyState();
      await applyText("redo");
      const redoneDelete = await propertyState();
      const savedDelete = await send("save");
      start();
      rasters.clear();
      await send("open", { name: "Button.fig", data: savedDelete.data });
      for (const { id, data } of state.images) rasters.set(id, data);
      await applyText("select", { ids: [textComponent] });
      const reopenedDelete = await propertyState();
      const mutation = { beforeMutation, mutationRevision, mutationRefusals, revisionAfterRefusals,
        renamed, renamedRevision, renameNoOpRevision, undoneRename, redoneRename, deleted, undoneDelete,
        redoneDelete, reopenedDelete, png: [...rasters.get(textOverridden)] };
      const nestedExposure = await probeNestedExposure();
      const boundText = await probeBoundText();
      const variants = await probeVariants();
      const slots = await probeSlots();
      return { bindingBounds, swapBounds, empty, invalid, tooWide, noWrap, source, noOp, eligible, options, commands, created, combined, missing, unchanged,
        swapped, undone, redone, reset, detached, restored, reopened, reopenedDetached, short, wide, panes, libraryFlow, publishing,
        visibility, textProperty, mutation, nestedExposure, boundText, variants, slots };
    } finally {
      worker?.terminate();
    }

    async function probeBoundText() {
      const rasters = new Map();
      const names = ["Bound component", "Inheriting instance", "Overridden instance"];
      const updateRasters = () => {
        for (const id of state.clearedImages) rasters.delete(id);
        for (const { id, data } of state.images) rasters.set(id, data);
      };
      const open = async data => {
        start();
        rasters.clear();
        await send("open", { name: "Bound text.fig", data });
        updateRasters();
      };
      const root = i => state.rows.find(row => row.name === names[i]);
      const label = (i, name = "Title") => {
        const found = root(i).contents?.find(row => row.name === name && row.editableText);
        if (!found) throw Error("Missing editable bound " + name + " in " + names[i]);
        return found;
      };
      const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        byte => byte.toString(16).padStart(2, "0")).join("");
      const applyBound = async (kind, fields) => {
        await apply(kind, fields);
        updateRasters();
      };
      const read = async () => {
        const result = { defaultValue: null, assignments: [], texts: [], raster: [] };
        for (let i = 0; i < names.length; i++) {
          await applyBound("select", { ids: [root(i).id] });
          const [definition] = state.componentPropertyDefinitions;
          if (i === 0) result.defaultValue = definition.defaultValue;
          else result.assignments.push(state.componentPropertyAssignments[definition.id] ?? null);
          const texts = [];
          for (const name of ["Title", "Caption"]) {
            const { id, x, y } = label(i, name);
            await applyBound("select", { ids: [id] });
            if (state.textTarget !== id) throw Error("Missing text target for " + name);
            const selection = await send("selectText", { id, point: { x: x + 2, y: y + 4, word: false } });
            texts.push(selection.text);
          }
          result.texts.push(texts);
          result.raster.push(await digest(rasters.get(root(i).id)));
        }
        return result;
      };
      await open(new Uint8Array(await (await fetch("/bound-text.fig")).arrayBuffer()));
      const initial = await read();
      const beforeRevision = state.revision;
      const id = label(0).id;
      await applyBound("select", { ids: [id] });
      const change = { start: 0, end: 3, text: "Buy now" };
      const draft = await send("draftText", { id, text: change.text, changes: [change] });
      const draftImage = draft.images.find(image => image.id === root(0).id);
      const draftPoint = await send("draftPoint", { id, x: label(0).x + 2, y: label(0).y + 4,
        text: change.text, changes: [change], word: false });
      const draftIsIsolated = (await read()).raster.every((hash, i) => hash === initial.raster[i]);
      const draftRevision = state.revision;
      await applyBound("editText", { id, text: change.text, changes: [change] });
      const main = await read();
      await applyBound("replaceText", { id: label(1).id, start: 0, end: 7, text: "Later" });
      const occurrence = await read();
      await applyBound("undo");
      const undoOccurrence = await read();
      await applyBound("undo");
      const undoMain = await read();
      await applyBound("redo");
      const redoMain = await read();
      await applyBound("redo");
      const redoOccurrence = await read();
      const unboundOffered = root(0).contents.some(row => row.name === "Unbound");
      const boundTextContents = names.every((_, i) => root(i).boundTextContents);
      const saved = await send("save");
      await open(saved.data);
      const reopened = await read();
      return { initial, main, occurrence, undoOccurrence, undoMain, redoMain, redoOccurrence,
        unboundOffered, boundTextContents, reopened, draftIsIsolated, draftRevision, beforeRevision, draftOffset: draftPoint.offset,
        draftRaster: draftImage && await digest(draftImage.data), png: [...rasters.get(root(1).id)] };
    }

    async function probeSlots() {
      const rasters = new Map();
      const updateRasters = () => {
        for (const id of state.clearedImages) rasters.delete(id);
        for (const { id, data } of state.images) rasters.set(id, data);
      };
      const act = async (kind, fields) => {
        await apply(kind, fields);
        updateRasters();
      };
      const open = async data => {
        start();
        rasters.clear();
        await send("open", { name: "Slots.fig", data });
        updateRasters();
      };
      const ids = await (await fetch("/slot-targets.json")).json();
      await open(new Uint8Array(await (await fetch("/slots.fig")).arrayBuffer()));
      const root = name => state.rows.find(row => row.name === name).id;
      const card = root("Card");
      const read = async name => {
        const id = root(name);
        await act("select", { ids: [id] });
        const image = rasters.get(id);
        return {
          definitions: state.componentPropertyDefinitions,
          assigned: Object.keys(state.componentPropertyAssignments ?? {}),
          raster: [...new Uint8Array(await crypto.subtle.digest("SHA-256", image))]
            .map(byte => byte.toString(16).padStart(2, "0")).join(""),
        };
      };
      const initial = await read("Card");
      const owned = await read("Card occurrence");
      const accent = initial.definitions.find(def => def.name === "Accent").id;
      await act("slotCreate", { id: ids.Body });
      const converted = await read("Card");
      const body = converted.definitions.find(def => def.name === "Body").id;
      await act("select", { ids: [ids.B, ids.A] });
      await act("slotCreate");
      const wrapped = await read("Card");
      await act("undo");
      const undoneWrap = await read("Card");
      await act("redo");
      const redoneWrap = await read("Card");
      const patch = { name: "Card content", description: "Default content", preferredValues: ["preferred-card"],
        slotSettings: { minChildren: 1, maxChildren: 3, allowPreferredValuesOnly: true } };
      await act("slotUpdate", { id: card, propertyId: body, patch });
      const updated = await read("Card");
      const beforeRefusals = state.revision;
      const refusals = [];
      for (const intent of [
        { kind: "slotCreate", id: card },
        { kind: "slotCreate", id: "missing" },
        { kind: "slotUpdate", id: card, propertyId: body, patch: { name: "bad\0name" } },
        { kind: "slotUpdate", id: card, propertyId: body, patch: { slotSettings: { maxChildren: 0 } } },
        { kind: "slotRemove", id: card, propertyId: "missing" },
      ]) refusals.push((await ask("apply", { intent })).error);
      const unchangedRevision = (await send("refreshImages")).revision === beforeRefusals;
      const beforeRemove = await read("Card occurrence");
      await act("slotRemove", { id: card, propertyId: accent });
      const removed = await read("Card occurrence");
      await act("undo");
      const undoneRemove = await read("Card occurrence");
      await act("redo");
      const redoneRemove = await read("Card occurrence");
      const saved = await send("save");
      await open(saved.data);
      const reopened = await read("Card");
      const reopenedOccurrence = await read("Card occurrence");
      const png = [...rasters.get(root("Card occurrence"))];
      await send("nextPage");
      updateRasters();
      const previouslyUnopened = await read("Card occurrence");
      return { ids, initial, owned, converted, wrapped, undoneWrap, redoneWrap, updated,
        refusals, unchangedRevision, beforeRemove, removed, undoneRemove, redoneRemove, reopened, reopenedOccurrence, previouslyUnopened, png };
    }

    async function probeVariants() {
      const rasters = new Map();
      const names = ["Inheriting instance", "Overridden instance"];
      const updateRasters = () => {
        for (const id of state.clearedImages) rasters.delete(id);
        for (const { id, data } of state.images) rasters.set(id, data);
      };
      const act = async (kind, fields) => {
        await apply(kind, fields);
        updateRasters();
      };
      const open = async data => {
        start();
        rasters.clear();
        await send("open", { name: "Variants.fig", data });
        updateRasters();
      };
      const root = i => state.rows.find(row => row.name === names[i]);
      const digest = async i => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", rasters.get(root(i).id))),
        byte => byte.toString(16).padStart(2, "0")).join("");
      const select = async i => {
        await act("select", { ids: [root(i).id] });
        return state.componentPropertyDefinitions.filter(def => def.type === "VARIANT");
      };
      const read = async () => {
        const result = { axes: null, values: [], rasters: [] };
        for (let i = 0; i < names.length; i++) {
          const axes = await select(i);
          result.axes = axes.map(({ name, variantOptions }) => [name, variantOptions]);
          result.values.push(axes.map(({ id }) => state.componentPropertyAssignments[id]));
          result.rasters.push(await digest(i));
        }
        return result;
      };
      const choose = async (i, name, value) => {
        const axis = (await select(i)).find(def => def.name === name);
        await act("instancePropertySet", { id: root(i).id, propertyId: axis.id, value });
      };
      await open(new Uint8Array(await (await fetch("/variants.fig")).arrayBuffer()));
      const instances = state.page;
      const initial = await read();
      await choose(1, "State", "Hover");
      const hovered = await read();
      await act("undo");
      const undone = await read();
      await act("redo");
      const redone = await read();
      await choose(0, "State", "Hover");
      const bothHovered = await read();

      await send("nextPage");
      updateRasters();
      const components = state.page;
      const set = state.rows.find(row => row.name === "Button").id;
      const readSet = async () => {
        await act("select", { ids: [set] });
        return state.componentPropertyDefinitions.map(({ name, variantOptions }) => [name, variantOptions]);
      };
      await readSet();
      const axis = state.componentPropertyDefinitions[0].id;
      await act("variantPropertyAdd", { id: set, name: "Size", value: "Small" });
      await readSet();
      const size = state.componentPropertyDefinitions[1].id;
      await act("variantValueAdd", { id: set, propertyId: size, value: "Large" });
      await act("variantValueRename", { id: set, propertyId: axis, previousValue: "Hover", value: "Over" });
      const variants = state.componentVariants.map(variant => variant.id);
      for (const id of variants) await act("variantValueSet", { id, propertyId: size, value: "Large" });
      const authored = await readSet();
      const variantValues = state.componentVariants.map(variant => variant.componentPropertyValues);
      const revision = state.revision;
      const refusals = [];
      for (const [kind, fields] of [
        ["variantValueRemove", { id: set, propertyId: axis, value: "Over", replacement: "Default" }],
        ["variantValueSet", { id: variants[1], propertyId: axis, value: "Default" }],
        ["variantPropertyAdd", { id: set, name: "State", value: "Again" }],
      ]) refusals.push((await ask("apply", { intent: { kind, ...fields } })).error);
      const refusedRevision = state.revision === revision;
      await act("undo");
      await readSet();
      const undoneValues = state.componentVariants.map(variant => variant.componentPropertyValues);
      await act("redo");
      await readSet();
      const redoneValues = state.componentVariants.map(variant => variant.componentPropertyValues);

      await send("previousPage");
      updateRasters();
      const renamed = await read();
      await choose(1, "State", "Default");
      const restored = await read();
      const saved = await send("save");
      await open(saved.data);
      const reopened = await read();
      await choose(1, "State", "Over");
      const reswitched = await read();
      const png = [...rasters.get(root(1).id)];
      await open(new Uint8Array(await (await fetch("/variants-unlisted.fig")).arrayBuffer()));
      const unlisted = [(await read()).axes];
      await choose(1, "State", "Hover");
      const unlistedValues = (await read()).values;
      await send("nextPage");
      updateRasters();
      await act("select", { ids: [state.rows.find(row => row.name === "Button").id] });
      unlisted.push(state.componentPropertyDefinitions.map(({ name, variantOptions }) => [name, variantOptions]));
      return { initial, hovered, undone, redone, bothHovered, components, instances, authored, variantValues,
        refusals, refusedRevision, undoneValues, redoneValues, renamed, restored, reopened, reswitched,
        unlisted, unlistedValues, png };
    }

    async function probeNestedExposure() {
      const rasters = new Map();
      const applyNested = async (kind, fields) => {
        await apply(kind, fields);
        for (const id of state.clearedImages) rasters.delete(id);
        for (const { id, data } of state.images) rasters.set(id, data);
      };
      const digest = async id => {
        const data = rasters.get(id);
        return data ? await crypto.subtle.digest("SHA-256", data)
          .then(bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("")) : null;
      };
      start();
      const nestedBytes = new Uint8Array(await (await fetch("/nested-exposure.fig")).arrayBuffer());
      await send("open", { name: "Nested.fig", data: nestedBytes });
      for (const { id, data } of state.images) rasters.set(id, data);
      const card = state.rows.find(row => row.name === "Card").id;
      await applyNested("select", { ids: [card] });
      const [action] = state.exposableInstances ?? [];
      if (!action) throw Error("Missing exposable Action on Card");
      const emptyDefinition = state.exposedInstances;
      await applyNested("instanceCreate", { componentId: card, x: 280, y: 0 });
      const cardInstance = state.selection[0];
      const original = await digest(cardInstance);
      const sourceBefore = await digest(card);
      const emptyOccurrence = state.exposedInstances;
      const toggle = exposed => applyNested("instanceExposureSet", { id: action.id, exposed });
      await toggle(true);
      const [occurrence] = state.exposedInstances ?? [];
      if (!occurrence) throw Error("Missing exposed Action on Card instance");
      await applyNested("undo");
      const undoneExposure = state.exposedInstances;
      await applyNested("redo");
      const redoneExposure = state.exposedInstances;
      const nestedProperty = occurrence.componentPropertyDefinitions[0];
      const assignment = { id: occurrence.id, propertyId: nestedProperty.id, value: "Upgrade" };
      await applyNested("instancePropertySet", assignment);
      const changed = await digest(cardInstance);
      const sourceAfter = await digest(card);
      const assigned = state.exposedInstances[0].componentPropertyAssignments;
      await applyNested("undo");
      const undone = [await digest(cardInstance), state.exposedInstances[0].componentPropertyAssignments];
      await applyNested("redo");
      const redone = [await digest(cardInstance), state.exposedInstances[0].componentPropertyAssignments];
      await toggle(false);
      const hidden = [await digest(cardInstance), state.exposedInstances];
      const revision = state.revision;
      const refused = (await ask("apply", { intent: { kind: "instancePropertySet", ...assignment, value: "Hidden" } })).error;
      await toggle(false);
      const unchangedNestedRevision = state.revision === revision;
      await toggle(true);
      const shownAgain = [await digest(cardInstance), state.exposedInstances[0].componentPropertyAssignments];
      const savedNested = await send("save");
      start();
      rasters.clear();
      await send("open", { name: "Nested.fig", data: savedNested.data });
      for (const { id, data } of state.images) rasters.set(id, data);
      await select(cardInstance);
      const [reopenedAction] = state.exposedInstances;
      return {
        action, emptyDefinition, emptyOccurrence, occurrence, undoneExposure, redoneExposure, nestedProperty,
        original, changed, sourceBefore, sourceAfter, assigned, undone, redone, hidden, refused, unchangedNestedRevision, shownAgain, reopenedAction,
        reopenedDigest: await digest(cardInstance), png: [...rasters.get(cardInstance)],
      };
    }
  });
  const { short, wide } = trace;
  assert.deepEqual(external, []);
  for (const { action, refused, revision, size } of trace.bindingBounds) {
    if (action === "text" || action === "detachText" || action === "moveText") {
      assert.deepEqual(refused, ["Unsupported page contents", 0, [8160, 64]]);
      assert.deepEqual([revision, size], [1, [8160, 64]]);
      continue;
    }
    const before = action === "detach" ? 3 : 0;
    assert.deepEqual(refused, ["Unsupported page contents", before, [8032, 32]]);
    assert.deepEqual([revision, size], [before + 1, [8064, 32]]);
  }
  for (const { file, refused, revision, size } of trace.swapBounds) {
    if (file === "moved" || file === "detached") {
      assert.deepEqual([revision, size], [2, [file === "moved" ? 8032 : 8064, 32]]);
      continue;
    }
    const initialWidth = file === "swap-width" ? 8064 : 8032;
    assert.deepEqual(refused, ["Unsupported page contents", 0, true, [initialWidth, 32]]);
    assert.deepEqual([revision, size], [file === "swap-bind" ? 2 : 1, [8064, 32]]);
  }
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
  assert.match(publication.swapId, /^prop:/);
  for (const [index, bytes] of publication.swapFiles.entries())
    await writeFile(join(assets, "workspace-swap-" + (index + 1) + ".fig"), Uint8Array.from(bytes));
  await writeFile(join(assets, "workspace-swap-id.json"), JSON.stringify(publication.swapId));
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
  const textProperty = trace.textProperty;
  const { id: textPropertyId } = textProperty.textDefinition;
  assert.match(textPropertyId, /^prop:/);
  assert.deepEqual(textProperty.textDefinition, { id: textPropertyId, name: "Label", type: "TEXT", defaultValue: "Button" });
  assert.deepEqual(textProperty.undoneTextExpose, []);
  assert.deepEqual(textProperty.redoneTextExpose, [textProperty.textDefinition]);
  assert.deepEqual(textProperty.textRefusals, ["invalid", "invalid", "invalid", "invalid", "invalid", "invalid"]);
  assert.equal(textProperty.unchangedTextRevision, true);
  assert.equal(textProperty.textDefaultValue, "Continue");
  assert.deepEqual(textProperty.textAssignments, { [textPropertyId]: "Upgrade" });
  assert.deepEqual(textProperty.undoTextAssignments, {});
  assert.equal(new Set(textProperty.initialText).size, 1);
  assert.equal(new Set(textProperty.changedText).size, 1);
  assert.notEqual(textProperty.changedText[0], textProperty.initialText[0]);
  assert.deepEqual(textProperty.assignedText.slice(0, 2), textProperty.changedText.slice(0, 2));
  assert.notEqual(textProperty.assignedText[2], textProperty.changedText[2]);
  assert.notEqual(textProperty.assignedText[2], textProperty.initialText[2]);
  assert.deepEqual(textProperty.unassignedText, textProperty.changedText);
  assert.deepEqual(textProperty.restoredTextDefault, textProperty.initialText);
  assert.deepEqual(textProperty.redoneTextDefault, textProperty.changedText);
  assert.deepEqual(textProperty.redoneTextAssignment, textProperty.assignedText);
  assert.deepEqual(textProperty.reopenedText, textProperty.assignedText);
  const reopenedTextPropertyId = textProperty.reopenedTextDefinition.id;
  assert.deepEqual(textProperty.reopenedTextDefinition, {
    ...textProperty.textDefinition, id: reopenedTextPropertyId, defaultValue: "Continue",
  });
  assert.deepEqual(textProperty.reopenedTextAssignments, { [reopenedTextPropertyId]: "Upgrade" });
  if (process.env.STEP9_CAPTURE_DIR) {
    await mkdir(process.env.STEP9_CAPTURE_DIR, { recursive: true });
    const file = join(process.env.STEP9_CAPTURE_DIR, "0301-property-text.png");
    await writeFile(file, Uint8Array.from(textProperty.textPropertyPng));
    console.log("Reopened text property instance raster:", file);
  }
  const mutation = trace.mutation;
  const beforeMutation = {
    definition: [textProperty.reopenedTextDefinition],
    assignments: textProperty.reopenedTextAssignments,
    raster: textProperty.reopenedText,
  };
  const renamed = { ...beforeMutation, definition: [{ ...beforeMutation.definition[0], name: "Caption" }] };
  const deleted = { definition: [], assignments: {}, raster: textProperty.changedText };
  assert.deepEqual(mutation.beforeMutation, beforeMutation);
  assert.deepEqual(mutation.mutationRefusals, ["invalid", "invalid", "invalid", "invalid", "unknown-layer"]);
  assert.equal(mutation.revisionAfterRefusals, mutation.mutationRevision);
  assert.equal(mutation.renamedRevision, mutation.mutationRevision + 1);
  assert.equal(mutation.renameNoOpRevision, mutation.renamedRevision);
  assert.deepEqual(mutation.renamed, renamed);
  assert.deepEqual(mutation.undoneRename, beforeMutation);
  assert.deepEqual(mutation.redoneRename, renamed);
  assert.deepEqual(mutation.deleted, deleted);
  assert.deepEqual(mutation.undoneDelete, renamed);
  assert.deepEqual(mutation.redoneDelete, deleted);
  assert.deepEqual(mutation.reopenedDelete, { ...deleted, raster: beforeMutation.raster });
  const bound = trace.boundText;
  const withState = ({ raster, ...state }) => state;
  assert.deepEqual(withState(bound.initial), {
    defaultValue: "Buy", assignments: [null, "Upgrade"], texts: [["Buy", "Buy"], ["Buy", "Buy"], ["Upgrade", "Upgrade"]],
  });
  assert.deepEqual(withState(bound.main), {
    defaultValue: "Buy now", assignments: [null, "Upgrade"], texts: [["Buy now", "Buy now"], ["Buy now", "Buy now"], ["Upgrade", "Upgrade"]],
  });
  assert.deepEqual(withState(bound.occurrence), {
    defaultValue: "Buy now", assignments: ["Later", "Upgrade"], texts: [["Buy now", "Buy now"], ["Later", "Later"], ["Upgrade", "Upgrade"]],
  });
  assert.notEqual(bound.main.raster[0], bound.initial.raster[0]);
  assert.notEqual(bound.main.raster[1], bound.initial.raster[1]);
  assert.equal(bound.main.raster[2], bound.initial.raster[2]);
  assert.notEqual(bound.occurrence.raster[1], bound.main.raster[1]);
  assert.equal(bound.occurrence.raster[0], bound.main.raster[0]);
  assert.equal(bound.occurrence.raster[2], bound.main.raster[2]);
  assert.deepEqual(bound.undoOccurrence, bound.main);
  assert.deepEqual(bound.undoMain, bound.initial);
  assert.deepEqual(bound.redoMain, bound.main);
  assert.deepEqual(bound.redoOccurrence, bound.occurrence);
  assert.deepEqual(bound.reopened, bound.occurrence);
  assert.equal(bound.unboundOffered, false);
  assert.equal(bound.boundTextContents, true);
  assert.equal(typeof bound.draftRaster, "string");
  assert.notEqual(bound.draftRaster, bound.initial.raster[0]);
  assert.equal(bound.draftIsIsolated, true);
  assert.equal(bound.draftRevision, bound.beforeRevision);
  assert.equal(typeof bound.draftOffset, "number");
  console.log("Direct bound text history and FIG reopen:", JSON.stringify(bound.reopened));
  if (process.env.STEP12_CAPTURE_DIR) {
    const file = join(process.env.STEP12_CAPTURE_DIR, "0301-direct-bound-text.png");
    await writeFile(file, Uint8Array.from(bound.png));
    console.log("Reopened directly edited instance raster:", file);
  }
  const variant = trace.variants;
  const axes = [["State", ["Default", "Hover"]]];
  const [plain, custom] = variant.initial.rasters;
  const [hovered, customHovered] = variant.bothHovered.rasters;
  assert.deepEqual([variant.initial.axes, variant.initial.values], [axes, [["Default"], ["Default"]]]);
  assert.equal(new Set([plain, custom, hovered, customHovered]).size, 4, "Switched instances must keep their override");
  assert.deepEqual(variant.hovered, { axes, values: [["Default"], ["Hover"]], rasters: [plain, customHovered] });
  assert.deepEqual(variant.undone, variant.initial);
  assert.deepEqual(variant.redone, variant.hovered);
  assert.deepEqual(variant.bothHovered.values, [["Hover"], ["Hover"]]);
  assert.notEqual(variant.components, variant.instances);
  const authoredAxes = [["State", ["Default", "Over"]], ["Size", ["Small", "Large"]]];
  assert.deepEqual(variant.authored, authoredAxes);
  assert.deepEqual(variant.variantValues, [{ State: "Default", Size: "Large" }, { State: "Over", Size: "Large" }]);
  assert.deepEqual(variant.refusals, ["invalid", "invalid", "invalid"]);
  assert.equal(variant.refusedRevision, true);
  assert.deepEqual(variant.undoneValues, [variant.variantValues[0], { State: "Over", Size: "Small" }]);
  assert.deepEqual(variant.redoneValues, variant.variantValues);
  const over = ["Over", "Large"];
  assert.deepEqual(variant.renamed, { axes: authoredAxes, values: [over, over], rasters: [hovered, customHovered] });
  assert.deepEqual(variant.restored,
    { axes: authoredAxes, values: [over, ["Default", "Large"]], rasters: [hovered, custom] });
  assert.deepEqual(variant.reopened, variant.restored);
  assert.deepEqual(variant.reswitched, variant.renamed);
  assert.deepEqual(variant.unlisted, [axes, axes]);
  assert.deepEqual(variant.unlistedValues, [["Default"], ["Hover"]]);
  console.log("Variant authoring and compatible override after FIG reopen:", JSON.stringify(variant.reopened));
  if (process.env.STEP13_CAPTURE_DIR) {
    const file = join(process.env.STEP13_CAPTURE_DIR, "0301-variant-override.png");
    await writeFile(file, Uint8Array.from(variant.png));
    console.log("Reopened and switched overridden instance raster:", file);
  }
  const slots = trace.slots;
  const names = ({ definitions }) => definitions.map(({ name }) => name);
  assert.deepEqual(names(slots.initial), ["Accent"]);
  assert.deepEqual(names(slots.converted), ["Accent", "Body"]);
  assert.deepEqual(slots.converted.definitions[1].frameIds, [slots.ids.Body]);
  assert.deepEqual(names(slots.wrapped), ["Accent", "Body", "Slot"]);
  assert.equal(slots.wrapped.definitions[2].frameIds.length, 1);
  assert.notEqual(slots.wrapped.raster, slots.converted.raster);
  assert.deepEqual(slots.undoneWrap, slots.converted);
  assert.deepEqual(slots.redoneWrap, slots.wrapped);
  assert.deepEqual(slots.updated.definitions[1], {
    ...slots.converted.definitions[1], name: "Card content", description: "Default content",
    preferredValues: ["preferred-card"],
    slotSettings: { minChildren: 1, maxChildren: 3, allowPreferredValuesOnly: true,
      displayEmptyByDefault: false, stretchChildOnInsert: false },
  });
  assert.deepEqual(slots.refusals, ["invalid", "unknown-layer", "invalid", "invalid", "invalid"]);
  assert.equal(slots.unchangedRevision, true);
  assert.deepEqual(names(slots.removed), ["Card content", "Slot"]);
  assert.deepEqual(slots.removed.assigned, []);
  assert.notEqual(slots.removed.raster, slots.undoneRemove.raster);
  assert.deepEqual(slots.undoneRemove.assigned, slots.owned.assigned);
  assert.deepEqual(slots.undoneRemove, slots.beforeRemove);
  assert.deepEqual(slots.redoneRemove, slots.removed);
  const savedFields = ({ definitions }) => definitions.map(({ id, frameIds, ...fields }) => ({
    ...fields, boundFrames: frameIds.length,
  }));
  assert.deepEqual(savedFields(slots.reopened), savedFields(slots.updated).slice(1));
  assert.deepEqual(savedFields(slots.reopenedOccurrence), savedFields(slots.removed));
  assert.notEqual(slots.reopenedOccurrence.raster, slots.undoneRemove.raster);
  assert.deepEqual(slots.previouslyUnopened.assigned, []);
  assert.equal(slots.previouslyUnopened.raster, slots.reopenedOccurrence.raster);
  console.log("Slot authoring and removal after FIG reopen:", JSON.stringify({
    slots: savedFields(slots.reopened), beforeRemoval: slots.undoneRemove.raster, afterRemoval: slots.removed.raster,
  }));
  if (process.env.STEP14_CAPTURE_DIR) {
    const file = join(process.env.STEP14_CAPTURE_DIR, "0301-slot-authoring.png");
    await writeFile(file, Uint8Array.from(slots.png));
    console.log("Reopened slot authoring raster:", file);
  }
  const nested = trace.nestedExposure;
  assert.deepEqual(nested.emptyDefinition, []);
  assert.deepEqual(nested.emptyOccurrence, []);
  assert.equal(nested.action.isExposedInstance, false);
  assert.equal(nested.occurrence.isExposedInstance, true);
  assert.equal(nested.occurrence.name, "Action");
  assert.notEqual(nested.occurrence.id, nested.action.id);
  assert.deepEqual(nested.undoneExposure, []);
  assert.deepEqual(nested.redoneExposure, [nested.occurrence]);
  assert.deepEqual(nested.nestedProperty, {
    id: nested.nestedProperty.id, name: "Caption", type: "TEXT", defaultValue: "Continue",
  });
  assert.deepEqual(nested.assigned, { [nested.nestedProperty.id]: "Upgrade" });
  assert.ok(nested.original && nested.changed && nested.original !== nested.changed, "Nested Action must repaint its outer instance");
  assert.ok(nested.sourceBefore && nested.sourceAfter === nested.sourceBefore, "Nested Action must not repaint the definition differently");
  assert.deepEqual(nested.undone, [nested.original, {}]);
  assert.deepEqual(nested.redone, [nested.changed, nested.assigned]);
  assert.deepEqual(nested.hidden, [nested.changed, []]);
  assert.equal(nested.refused, "invalid");
  assert.equal(nested.unchangedNestedRevision, true);
  assert.deepEqual(nested.shownAgain, [nested.changed, nested.assigned]);
  assert.equal(nested.reopenedDigest, nested.changed);
  const reopenedNestedProperty = nested.reopenedAction.componentPropertyDefinitions[0];
  assert.deepEqual(reopenedNestedProperty, { ...nested.nestedProperty, id: reopenedNestedProperty.id });
  assert.deepEqual(nested.reopenedAction.componentPropertyAssignments, { [reopenedNestedProperty.id]: "Upgrade" });
  if (process.env.STEP10_CAPTURE_DIR) {
    const file = join(process.env.STEP10_CAPTURE_DIR, "0301-exposed-nested-instance.png");
    await writeFile(file, Uint8Array.from(nested.png));
    console.log("Reopened exposed nested instance raster:", file);
  }
  if (process.env.STEP11_CAPTURE_DIR) {
    const file = join(process.env.STEP11_CAPTURE_DIR, "0301-property-rename-delete.png");
    await writeFile(file, Uint8Array.from(mutation.png));
    console.log("Reopened instance raster after deleting its text property:", file);
  }
  console.log("Passed FIG component commands, swap raster, undo/redo, refusals and FIG reopen in Chromium", browser.version());
  console.log("Passed component propagation to a second visible page on edit, undo and redo");
  console.log("Passed local FIG library discovery, preview PNGs, selective update, disconnect, undo/redo and reopen");
  console.log("Passed local FIG library publishing, republishing, hidden-page asset discovery, insertion, refusals, undo/redo and reopen");
  console.log("Passed Boolean visibility defaults, instance assignments, raster pixels, refusals, undo/redo and FIG reopen");
  console.log("Passed Text property defaults, instance assignments, raster pixels, refusals, undo/redo and FIG reopen");
  console.log("Passed nested instance exposure, isolated property assignment, raster SHA-256, history and FIG reopen");
  console.log("Passed component property rename and delete, raster SHA-256, history, refusals and FIG reopen");
  console.log("Passed variant axis and value authoring, override preservation, raster SHA-256, history, refusals and FIG reopen");
} finally {
  await browser.close();
  server.close();
}
