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

function refuse(response, status, id, code, data) {
  send(response, status, id, { error: { code, message: data, data: { code: data } } });
}

async function handle(request, response, host, target) {
  if (request.url !== "/mcp") return refuse(response, 404, null, -32600, "not_found");
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return refuse(response, 405, null, -32600, "method_not_allowed");
  }

  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > maxBodyBytes) {
      response.setHeader("Connection", "close");
      return refuse(response, 413, null, -32600, "request_too_large");
    }
    chunks.push(chunk);
  }
  let envelope;
  try {
    envelope = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return refuse(response, 400, null, -32700, "invalid_json");
  }
  const id = validId(envelope?.id) ? envelope.id : null;
  if (!record(envelope) || envelope.jsonrpc !== "2.0" || !validId(envelope.id) ||
      typeof envelope.method !== "string" || !envelope.method ||
      (envelope.params !== undefined && !record(envelope.params) && !Array.isArray(envelope.params)))
    return refuse(response, 400, id, -32600, "invalid_request");

  const { origin, authorization } = request.headers;
  const credential = /^Bearer[ \t]+(\S+)$/i.exec(authorization?.trim() ?? "")?.[1] ?? "";
  const adapter = createMcpAdapter(host, "http", { origin, credential });
  const { ok, result, error } = await adapter.request(target, envelope.method, envelope.params);
  if (ok) return send(response, 200, id, { result });
  const code = error.code;
  if (["wrong_origin", "invalid_credential", "forbidden", "wrong_session"].includes(code))
    return refuse(response, 403, id, -32000, code);
  if (code === "invalid_usage") {
    const knownMethod = ["tools/list", "tools/call"].includes(envelope.method);
    return refuse(response, 200, id, knownMethod ? -32602 : -32601, code);
  }
  return refuse(response, 200, id, -32000, code);
}

export async function startMcpHttpServer({ host, target, hostname = "127.0.0.1", port = 0 }) {
  if (!["127.0.0.1", "::1"].includes(hostname)) throw new TypeError("MCP requires a loopback address");
  const boundTarget = structuredClone(target);
  const server = createServer((request, response) => {
    handle(request, response, host, boundTarget).catch(() => {
      if (!response.destroyed) refuse(response, 500, null, -32603, "automation_error");
    });
  });
  const listening = once(server, "listening");
  server.listen(port, hostname);
  await listening;
  const boundPort = server.address().port;
  const address = hostname === "::1" ? "[::1]" : hostname;
  return {
    url: `http://${address}:${boundPort}/mcp`,
    port: boundPort,
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  };
}
