// Install the receive handler before Core finishes asynchronous WASM startup.
const engine = import("./session.mjs");

// One dedicated worker per document. Only the owning shell has this port.
// Pointer samples stay in the view. Apply carries the final intent and the
// revision the caller actually saw, even if another view has edited since.
let session, ready;
const handles = new Map();

function dispatch(message, openDocument) {
  const { op, doc, incarnation, attachment } = message;
  if (op === "open") {
    if (session) return { reason: "already-open" };
    session = openDocument(doc);
    ready = session.ready();
    return ready;
  }
  if (!session || doc !== ready.doc || incarnation !== ready.incarnation) {
    return { reason: "wrong-session" };
  }
  if (op === "close") {
    session.close();
    session = ready = null;
    handles.clear();
    return { closed: true };
  }
  if (op === "attach") {
    const view = session.attach(message.view, message.access);
    const snapshot = view.snapshot();
    handles.set(snapshot.attachment, view);
    return snapshot;
  }
  const view = handles.get(attachment);
  if (!view) return { reason: "detached" };
  switch (op) {
    case "apply":
      return view.apply(message);
    case "applySpec":
      return view.applySpec(message);
    case "sync":
      return view.sync(message.lastRevision, message.lastVisit);
    case "find":
      return view.find(message.options);
    case "statusReview":
      return view.statusReview(message.workflow, message.moves);
    case "detach":
      view.detach();
      handles.delete(attachment);
      return { detached: true };
    default:
      return { reason: "invalid" };
  }
}

self.onmessage = async ({ data }) => {
  try {
    const { openDocument } = await engine;
    self.postMessage({ call: data.call, result: await dispatch(data, openDocument) });
  } catch (error) {
    self.postMessage({ call: data?.call, error: error.message });
  }
};
