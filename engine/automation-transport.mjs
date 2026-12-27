import { once } from "node:events";
import { createServer } from "node:http";
import { createMcpAdapter } from "./automation.mjs";

const maxBodyBytes = 1024 * 1024;
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const validId = id => id === null || typeof id === "string" || Number.isFinite(id);

function send(response, status, id, payload) {
  const body = JSON.stringify({ jsonrpc: "2.0", id, ...payload });
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(body);
}

function sendJson(response, status, payload) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(payload));
}

function refuse(response, status, id, code, data) {
  send(response, status, id, { error: { code, message: data, data: { code: data } } });
}

async function readBody(request) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > maxBodyBytes) return { tooLarge: true };
    chunks.push(chunk);
  }
  return { raw: Buffer.concat(chunks).toString("utf8") };
}

async function handleSessions(request, response, host, boundTarget) {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    return sendJson(response, 405, { ok: false, error: { code: "method_not_allowed" } });
  }
  const reply = host.discover("mcp-http", { origin: request.headers.origin });
  if (!reply.ok) return sendJson(response, 403, reply);
  if (boundTarget) {
    reply.result.sessions = reply.result.sessions.filter(entry =>
      entry.docId === boundTarget.docId && entry.incarnation === boundTarget.incarnation);
  }
  return sendJson(response, 200, reply);
}

async function handleConsent(request, response, host, boundTarget) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return sendJson(response, 405, { ok: false, error: { code: "method_not_allowed" } });
  }
  const { raw, tooLarge } = await readBody(request);
  if (tooLarge) {
    response.setHeader("Connection", "close");
    return sendJson(response, 413, { ok: false, error: { code: "request_too_large" } });
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return sendJson(response, 400, { ok: false, error: { code: "invalid_json" } });
  }
  const origin = request.headers.origin;
  const controller = new AbortController();
  const onClose = () => {
    if (!response.writableEnded) controller.abort();
  };
  response.once("close", onClose);
  let reply;
  try {
    reply = await host.requestGrant("mcp-http", { origin }, body, { boundTarget, signal: controller.signal });
  } finally {
    response.off("close", onClose);
  }
  if (controller.signal.aborted || response.destroyed) return;
  if (reply.ok) return sendJson(response, 200, reply);
  const code = reply.error.code;
  const status = code === "invalid_usage" ? 400
    : ["wrong_origin", "consent_denied", "wrong_session"].includes(code) ? 403 : 500;
  return sendJson(response, status, reply);
}

async function handle(request, response, host, boundTarget, pending) {
  if (request.url === "/sessions") return handleSessions(request, response, host, boundTarget);
  if (request.url === "/consent") return handleConsent(request, response, host, boundTarget);
  if (request.url !== "/mcp") return refuse(response, 404, null, -32600, "not_found");
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return refuse(response, 405, null, -32600, "method_not_allowed");
  }

  const { raw, tooLarge } = await readBody(request);
  if (tooLarge) {
    response.setHeader("Connection", "close");
    return refuse(response, 413, null, -32600, "request_too_large");
  }
  let envelope;
  try {
    envelope = JSON.parse(raw);
  } catch {
    return refuse(response, 400, null, -32700, "invalid_json");
  }
  const id = validId(envelope?.id) ? envelope.id : null;
  const cancelling = envelope?.method === "notifications/cancelled" && !Object.hasOwn(envelope, "id");
  if (!record(envelope) || envelope.jsonrpc !== "2.0" || (!cancelling && !validId(envelope.id)) ||
      typeof envelope.method !== "string" || !envelope.method ||
      (envelope.params !== undefined && !record(envelope.params) && !Array.isArray(envelope.params)))
    return refuse(response, 400, id, -32600, "invalid_request");

  const { origin, authorization } = request.headers;
  const credential = /^Bearer[ \t]+(\S+)$/i.exec(authorization?.trim() ?? "")?.[1] ?? "";
  const docHeader = request.headers["x-openpencil-doc"];
  const incHeader = request.headers["x-openpencil-incarnation"];
  const requestKey = id => JSON.stringify([origin, credential, docHeader, incHeader, id]);
  if (cancelling) {
    const { params } = envelope;
    if (!record(params) || params.requestId == null || !validId(params.requestId) ||
        (params.reason !== undefined && typeof params.reason !== "string"))
      return refuse(response, 400, null, -32602, "invalid_usage");
    pending.get(requestKey(params.requestId))?.abort();
    response.writeHead(202).end();
    return;
  }
  if (response.destroyed) return;
  const key = requestKey(id);
  if (pending.has(key)) return refuse(response, 400, id, -32600, "invalid_request");
  const controller = new AbortController();
  pending.set(key, controller);
  const onClose = () => {
    if (!response.writableEnded) controller.abort();
  };
  response.once("close", onClose);
  try {
    await dispatchMcp(response, host, boundTarget, { origin, credential, docHeader, incHeader },
      envelope, controller.signal);
  } finally {
    pending.delete(key);
    response.off("close", onClose);
  }
}

async function dispatchMcp(response, host, boundTarget, context, { id, method, params }, signal) {
  const { origin, credential, docHeader, incHeader } = context;
  const stop = () => {
    if (!signal.aborted) return false;
    if (!response.destroyed) response.writeHead(202).end();
    return true;
  };
  let target = boundTarget;
  if (docHeader !== undefined || incHeader !== undefined) {
    if (typeof docHeader !== "string" || !docHeader || typeof incHeader !== "string" || !incHeader)
      return refuse(response, 400, id, -32600, "invalid_request");
    if (boundTarget && (docHeader !== boundTarget.docId || incHeader !== boundTarget.incarnation)) {
      const resolved = await host.resolveTarget("mcp-http", { origin, credential }, { signal });
      if (stop()) return;
      return refuse(response, 403, id, -32000, resolved.ok ? "wrong_session" : resolved.error.code);
    }
    target = { docId: docHeader, incarnation: incHeader };
  } else if (!target) {
    const resolved = await host.resolveTarget("mcp-http", { origin, credential }, { signal });
    if (stop()) return;
    if (!resolved.ok) return refuse(response, 403, id, -32000, resolved.error.code);
    target = resolved.result;
  }

  const adapter = createMcpAdapter(host, "http", { origin, credential });
  const { ok, result, error } = await adapter.request(target, method, params, { signal });
  if (stop()) return;
  if (ok) return send(response, 200, id, { result });
  const code = error.code;
  if (["wrong_origin", "invalid_credential", "forbidden", "wrong_session"].includes(code))
    return refuse(response, 403, id, -32000, code);
  if (code === "invalid_usage") {
    const knownMethod = ["tools/list", "tools/call", "roots/list"].includes(method);
    return refuse(response, 200, id, knownMethod ? -32602 : -32601, code);
  }
  return refuse(response, 200, id, -32000, code);
}

export async function startMcpHttpServer({ host, target, hostname = "127.0.0.1", port = 0 }) {
  if (!["127.0.0.1", "::1"].includes(hostname)) throw new TypeError("MCP requires a loopback address");
  const boundTarget = target === undefined ? null : structuredClone(target);
  const pending = new Map();
  const server = createServer((request, response) => {
    handle(request, response, host, boundTarget, pending).catch(() => {
      if (!response.destroyed) refuse(response, 500, null, -32603, "automation_error");
    });
  });
  const listening = once(server, "listening");
  server.listen(port, hostname);
  await listening;
  const boundPort = server.address().port;
  const address = hostname === "::1" ? "[::1]" : hostname;
  const base = `http://${address}:${boundPort}`;
  return {
    url: `${base}/mcp`,
    sessionsUrl: `${base}/sessions`,
    consentUrl: `${base}/consent`,
    port: boundPort,
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  };
}
