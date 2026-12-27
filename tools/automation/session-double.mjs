import { randomUUID } from "node:crypto";

// One blank, synthetic page; only the intents used by the automation slice.
export function openDocument(doc, generateId = randomUUID) {
  const incarnation = randomUUID(), page = generateId();
  const views = new Map(), replies = new Map();
  const past = [], future = [];
  let rows = [], revision = 0, sequence = 0, closed = false;
  const header = () => ({ doc, incarnation, revision, sequence });
  const refuse = reason => ({ ...header(), reason });
  const find = id => rows.find(row => row.id === id);
  const exists = id => !!find(id);
  const children = (id, source = rows) => source.filter(row => row.parentId === id);
  const ancestry = function* (row) {
    while (row) {
      yield row;
      row = find(row.parentId);
    }
  };
  const positions = row => [...ancestry(row)].reduce(({ x, y }, parent) =>
    ({ x: x + parent.x, y: y + parent.y }), { x: 0, y: 0 });
  const project = source => children(page, source).map(({ type, ...row }) => ({
    ...row, ...(["FRAME", "SECTION"].includes(type) && !children(row.id, source).length && { emptyFrame: true }),
  }));
  const clone = structuredClone;

  return {
    ready: () => closed ? refuse("closed") : { ...header(), pageIds: [page] },
    children: id => clone(children(id)),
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
      const snapshot = () => active() ? { ...metadata(), rows: clone(project(rows)) } : refuse("detached");
      function execute(intent) {
        const { kind, id: layer, x, y, width, height, name, ids, value, parentId, index, shape = "RECTANGLE" } = intent ?? {};
        if (access !== "edit" && kind !== "select" && (access !== "move" ||
            !["move", "batch", "undo", "redo"].includes(kind))) return refuse("forbidden");
        const moves = list => list.flatMap(item => item.kind === "batch" ? moves(item.items) : [item]);
        const edits = kind === "batch" ? moves(intent.items) : [intent];
        if (["move", "batch", "delete", "opacity", "resize", "duplicate", "reparent"].includes(kind) &&
            !edits.every(item => exists(item.id)))
          return refuse("unknown-layer");
        if (kind === "select" && !ids.every(exists)) return refuse("unknown-layer");
        if ((kind === "undo" || kind === "redo") && access === "move" &&
            !mayReverse((kind === "undo" ? past : future).at(-1))) return refuse("forbidden");
        if ((kind === "undo" && !past.length) || (kind === "redo" && !future.length))
          return refuse("empty-history");
        if (kind === "opacity" && rows.find(row => row.id === layer).opacity === value) return metadata();
        const node = find(layer), parent = find(parentId);
        if (kind === "create" && ((parentId !== undefined && (shape !== "RECTANGLE" || parent?.type !== "FRAME" ||
            [...ancestry(parent)].some(row => row.locked))) || (shape !== "RECTANGLE" && Math.max(width, height) > 4096)))
          return refuse("invalid");
        if (kind === "resize") {
          if (node.parentId === page && node.locked) return refuse("locked");
          if (node.parentId !== page || children(layer).length) return refuse("unknown-layer");
          if (node.x === x && node.y === y && node.width === width && node.height === height) return metadata();
        }
        if (kind === "duplicate" && [...ancestry(node)].some(row => row.locked)) return refuse("locked");
        let siblings, at;
        if (kind === "reparent") {
          if (parentId !== page && !parent) return refuse("unknown-layer");
          if ([...ancestry(parent)].some(row => row.id === layer)) return refuse("cycle");
          if ([...ancestry(node), ...ancestry(parent)].some(row => row.locked)) return refuse("locked");
          if ([...ancestry(find(node.parentId)), ...ancestry(parent)].some(row => row.type !== "FRAME"))
            return refuse("unknown-layer");
          const ordered = children(parentId);
          siblings = ordered.filter(row => row !== node);
          at = Math.min(index ?? siblings.length, siblings.length);
          if (node.parentId === parentId && ordered.indexOf(node) === at) return metadata();
        }
        const before = rows, oldSelection = view.selection;
        let created, label;
        sequence++;
        switch (kind) {
          case "select": view.selection = [...new Set(ids)]; break;
          case "create":
            created = generateId();
            rows = [...rows, { id: created, parentId: parentId ?? page, type: shape, name, x, y, width, height, opacity: 1 }];
            view.selection = [created];
            label = "Create " + shape.toLowerCase();
            break;
          case "move":
          case "batch":
            for (const item of edits) rows = rows.map(row => row.id === item.id && (row.x !== item.x || row.y !== item.y)
              ? { ...row, x: item.x, y: item.y } : row);
            label = "Move layers";
            break;
          case "resize":
            rows = rows.map(row => row === node ? { ...row, x, y, width, height } : row);
            label = "Resize";
            break;
          case "duplicate": {
            const copies = [];
            function copy(row, parent, position) {
              const id = generateId();
              copies.push({ ...row, ...position, id, parentId: parent });
              for (const child of children(row.id)) copy(child, id);
              return id;
            }
            created = copy(node, node.parentId, { x, y });
            rows = [...rows, ...copies];
            view.selection = [created];
            label = "Duplicate";
            break;
          }
          case "reparent": {
            const world = positions(node), offset = positions(parent);
            rows = rows.filter(row => row !== node);
            const insert = siblings[at] ? rows.indexOf(siblings[at]) : rows.length;
            rows.splice(insert, 0, { ...node, parentId, x: world.x - offset.x, y: world.y - offset.y });
            label = "Reorder";
            break;
          }
          case "delete":
            rows = rows.filter(row => ![...ancestry(row)].some(parent => parent.id === layer));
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
          const prior = new Map(project(before).map(row => [row.id, JSON.stringify(row)]));
          const current = project(rows);
          for (const attached of views.values()) {
            attached.selection = attached.selection.filter(exists);
            attached.delta = {
              page, changed: current.filter(row => prior.get(row.id) !== JSON.stringify(row)),
              removed: [...prior.keys()].filter(id => !current.some(row => row.id === id)),
              order: current.map(row => row.id),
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
