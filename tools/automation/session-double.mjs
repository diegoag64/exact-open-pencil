import { randomUUID } from "node:crypto";

// One blank, synthetic page; only the intents used by the automation slice.
export function openDocument(doc, generateId = randomUUID) {
  const incarnation = randomUUID(), page = generateId();
  const views = new Map(), replies = new Map();
  const past = [], future = [];
  let rows = [], revision = 0, sequence = 0, closed = false;
  const header = () => ({ doc, incarnation, revision, sequence });
  const refuse = reason => ({ ...header(), reason });
  const exists = id => rows.some(row => row.id === id);
  const clone = structuredClone;

  return {
    ready: () => closed ? refuse("closed") : { ...header(), pageIds: [page] },
    attach(id, access = "edit") {
      if (closed || !id || views.has(id) || !["read", "move", "edit"].includes(access))
        throw Error("invalid attachment");
      const attachment = randomUUID(), visit = 0;
      const view = { selection: [] };
      views.set(id, view);
      const active = () => !closed && views.get(id) === view;
      const mayReverse = step => !!step && (access === "edit" || (access === "move" && step.owner === attachment));
      const metadata = () => clone({ ...header(), page, visit, guides: [], view: id, attachment,
        access, selection: view.selection, camera: { x: 0, y: 0, zoom: 1 }, dirty: past.length > 0,
        undo: mayReverse(past.at(-1)) ? past.at(-1).label : null,
        redo: mayReverse(future.at(-1)) ? future.at(-1).label : null });
      const snapshot = () => active() ? { ...metadata(), rows: clone(rows) } : refuse("detached");
      function execute(intent) {
        const { kind, id: layer, x, y, width, height, name, ids, value } = intent ?? {};
        if (access !== "edit" && kind !== "select" && (access !== "move" ||
            !["move", "batch", "undo", "redo"].includes(kind))) return refuse("forbidden");
        const moves = list => list.flatMap(item => item.kind === "batch" ? moves(item.items) : [item]);
        const edits = kind === "batch" ? moves(intent.items) : [intent];
        if (["move", "batch", "delete", "opacity"].includes(kind) && !edits.every(item => exists(item.id)))
          return refuse("unknown-layer");
        if (kind === "select" && !ids.every(exists)) return refuse("unknown-layer");
        if ((kind === "undo" || kind === "redo") && access === "move" &&
            !mayReverse((kind === "undo" ? past : future).at(-1))) return refuse("forbidden");
        if ((kind === "undo" && !past.length) || (kind === "redo" && !future.length))
          return refuse("empty-history");
        if (kind === "opacity" && rows.find(row => row.id === layer).opacity === value) return metadata();
        const before = rows, oldSelection = view.selection;
        let created, label;
        sequence++;
        switch (kind) {
          case "select": view.selection = [...new Set(ids)]; break;
          case "create":
            created = generateId();
            rows = [...rows, { id: created, parentId: page, name, x, y, width, height, opacity: 1 }];
            view.selection = [created];
            label = "Create rectangle";
            break;
          case "move":
          case "batch":
            for (const item of edits) rows = rows.map(row => row.id === item.id && (row.x !== item.x || row.y !== item.y)
              ? { ...row, x: item.x, y: item.y } : row);
            label = "Move layers";
            break;
          case "delete":
            rows = rows.filter(row => row.id !== layer);
            label = "Delete";
            break;
          case "opacity":
            rows = rows.map(row => row.id === layer ? { ...row, opacity: value } : row);
            label = "Change opacity";
            break;
          case "undo": {
            const step = past.pop();
            rows = step.before;
            view.selection = step.oldSelection;
            future.push(step);
            break;
          }
          case "redo": {
            const step = future.pop();
            rows = step.after;
            view.selection = step.selection;
            past.push(step);
            break;
          }
        }
        if (rows.length !== before.length || rows.some((row, i) => row !== before[i])) {
          if (label) {
            past.push({ before, after: rows, oldSelection, selection: view.selection, label, owner: attachment });
            future.length = 0;
          }
          revision++;
          for (const attached of views.values()) {
            attached.selection = attached.selection.filter(exists);
            attached.delta = {
              page, changed: rows.filter(row => !before.includes(row)),
              removed: before.filter(row => !exists(row.id)).map(row => row.id),
              order: rows.map(row => row.id),
            };
          }
        }
        return { ...metadata(), created };
      }
      return {
        request(intent, requestId = randomUUID(), baseRevision = revision, requestVisit = visit) {
          return clone({ doc, incarnation, attachment, requestId, baseRevision, visit: requestVisit, intent });
        },
        apply(request) {
          if (!active()) return refuse("detached");
          if (!request || request.doc !== doc || request.incarnation !== incarnation || request.attachment !== attachment)
            return refuse("wrong-session");
          const { baseRevision, requestId, visit: requestedVisit = 0, intent } = request;
          if (!requestId || !Number.isSafeInteger(baseRevision) || !Number.isSafeInteger(requestedVisit) || requestedVisit < 0)
            return refuse("invalid");
          const signature = JSON.stringify([attachment, baseRevision, requestedVisit, intent]);
          const prior = replies.get(requestId);
          if (prior) return prior.signature === signature ? clone(prior.result) : refuse("request-conflict");
          const result = baseRevision === revision && requestedVisit === visit ? execute(intent) : refuse("stale");
          replies.set(requestId, { signature, result });
          return clone(result);
        },
        sync(lastRevision, lastVisit = 0) {
          if (!active()) return refuse("detached");
          if (lastVisit !== visit) return snapshot();
          if (lastRevision === revision) return metadata();
          if (view.delta && lastRevision === revision - 1) return { ...metadata(), delta: clone(view.delta) };
          return snapshot();
        },
        snapshot,
        detach() {
          if (active()) views.delete(id);
        },
      };
    },
    close() {
      closed = true;
      views.clear();
      replies.clear();
    },
  };
}
