import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { once } from "node:events";

const assets = new Map([
  ["/", ["text/html", "<!doctype html>"]],
  ["/suite.js", ["text/javascript", await readFile("suite.js")]],
  ["/worker.js", ["text/javascript", await readFile("worker.js")]],
  ["/taffy.wasm", ["application/wasm", await readFile("taffy.wasm")]],
]);
const browser = await chromium.launch();
const server = createServer((req, res) => {
  const asset = assets.get(req.url);
  if (!asset) return res.writeHead(404).end();
  res.setHeader("content-type", asset[0]);
  res.end(asset[1]);
});
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const page = await browser.newPage();
  const external = [];
  await page.context().route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && assets.has(url.pathname)) return route.continue();
    external.push(url.href);
    return route.abort();
  });
  await page.goto(origin);
  const result = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const worker = new Worker("/suite.js", { type: "module" });
        worker.onmessage = (event) => resolve(event.data);
        worker.onerror = (event) => reject(Error(event.message + " at " + event.lineno));
        setTimeout(() => reject(Error("worker timeout")), 30000);
      }),
  );
  // Exercise the actual message boundary separately from the in-worker suite.
  const transport = await page.evaluate(async () => {
    const worker = new Worker("/worker.js", { type: "module" });
    let call = 0;
    function ask(message) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(Error("message timeout " + message.op + " " + call)),
          5000,
        );
        worker.onerror = (event) => reject(Error(event.message));
        worker.onmessage = ({ data }) => {
          clearTimeout(timer);
          if (data.call !== call || data.error) reject(Error(JSON.stringify(data)));
          else resolve(data.result);
        };
        worker.postMessage({ ...message, call: ++call });
      });
    }
    const open = { op: "open", doc: "A" };
    const ready = await ask(open);
    const attach = { ...ready, op: "attach" };
    const a = await ask({ ...attach, view: "a" });
    const b = await ask({ ...attach, view: "b" });
    const r = await ask({ ...attach, view: "r", access: "read" });
    const create = {
      ...ready,
      attachment: a.attachment,
      op: "apply",
      baseRevision: 0,
      requestId: "1",
      intent: { kind: "create", name: "Witness", x: 16, y: 20, width: 80, height: 60 },
    };
    const created = await ask(create);
    const query = { ...ready, attachment: b.attachment, op: "find", options: { query: "itn" } };
    const found = await ask(query);
    const foundMatch = found.matches?.[0];
    if (found.doc !== ready.doc || found.incarnation !== ready.incarnation || found.revision !== 1 ||
        found.matches?.length !== 1 || foundMatch.nodeId !== created.created || foundMatch.pageId !== a.page ||
        foundMatch.field !== "name" || foundMatch.start !== 1 || foundMatch.end !== 4) {
      throw Error("Worker Find: " + JSON.stringify(found));
    }
    const readReplace = await ask({
      ...ready, attachment: r.attachment, op: "apply", baseRevision: 1, requestId: "read-replace",
      intent: { kind: "replaceFindMatches", matches: found.matches, replacement: "X", keepCase: false },
    });
    if (readReplace.reason !== "forbidden") throw Error("Worker read-only replace: " + JSON.stringify(readReplace));
    const move = {
      ...create,
      requestId: "2",
      baseRevision: 1,
      intent: { kind: "move", id: created.created, x: 48, y: 12 },
    };
    const commit = await ask(move);
    const retry = await ask(move);
    const sync = { ...ready, attachment: b.attachment, op: "sync", lastRevision: b.revision };
    const recovered = await ask(sync);
    const late = await ask({ ...move, requestId: "3", baseRevision: b.revision });
    await ask({ ...sync, op: "detach" });
    const detached = await ask(sync);
    const detachedFind = await ask(query);
    const place = {
      ...create, op: "applySpec", requestId: "spec-place", baseRevision: commit.revision,
      intent: { kind: "specPlaceMarkdown", x: 30, y: 40, markdown: "# Browser spec\n" },
    };
    const spec = await ask(place);
    const edited = await ask({
      ...place, requestId: "spec-edit", baseRevision: spec.revision,
      intent: { kind: "specSetMarkdown", id: spec.created, markdown: "# Browser spec\n\nReady.\n" },
    });
    await ask({ ...ready, op: "close" });
    const reopened = await ask(open);
    const old = await ask(move);
    await ask({ ...reopened, op: "close" });
    worker.terminate();
    return [
      commit.revision,
      retry.revision,
      recovered.rows.length,
      recovered.rows[0].x,
      late.reason,
      detached.reason,
      old.reason,
      spec.revision,
      edited.revision,
      edited.undo,
      detachedFind.reason,
    ];
  });
  if (
    JSON.stringify(transport) !==
    JSON.stringify([2, 2, 1, 48, "stale", "detached", "wrong-session", 3, 4, "Edit spec", "detached"])
  ) {
    throw Error(JSON.stringify(transport));
  }
  console.log("Worker transport", transport);
  if (external.length || !result.passed) throw Error(JSON.stringify({ external, result }));
  console.log("Chromium", browser.version(), result);
} finally {
  await browser.close();
  server.close();
}
