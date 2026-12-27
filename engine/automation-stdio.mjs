import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createMcpAdapter, listTools } from "./automation.mjs";
import { openLocalDocument, parseConnection, requestMcpHttp } from "./automation-cli.mjs";

const maxLineBytes = 1024 * 1024;
const protocolVersions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const refusalsBeforeExecution = ["wrong_origin", "invalid_credential", "forbidden", "wrong_session"];

const toolNames = new Set(listTools().map(tool => tool.name));

const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const validId = id => typeof id === "string" || Number.isFinite(id);
const failure = (code, data) => ({ error: { code, message: data, data: { code: data } } });
const knownCall = ({ name, arguments: args, ...extra }) =>
  toolNames.has(name) && (args === undefined || record(args)) && !Object.keys(extra).length;

async function answer(request, method, params, signal) {
  if (method === "initialize") {
    const asked = params?.protocolVersion;
    if (typeof asked !== "string") return failure(-32602, "invalid_usage");
    return { result: {
      protocolVersion: protocolVersions.includes(asked) ? asked : protocolVersions[0],
      capabilities: { tools: {} },
      serverInfo: { name: "openpencil-automation", version: "0.1.0" },
    } };
  }
  if (method === "ping") return { result: {} };
  if (!["tools/list", "tools/call", "roots/list"].includes(method)) return failure(-32601, "method_not_found");
  if (params !== undefined && !record(params)) return failure(-32602, "invalid_usage");
  const { _meta, ...rest } = params ?? {};
  const { ok, result, error } = await request(method, rest, { signal });
  if (ok) {
    return { result: method !== "tools/call" ? result
      : { content: [{ type: "text", text: JSON.stringify(result) }] } };
  }
  const { code } = error;
  if (code === "invalid_usage" && !(method === "tools/call" && knownCall(rest))) return failure(-32602, code);
  if (code === "transport_error") return failure(-32603, code);
  if (method !== "tools/call" || refusalsBeforeExecution.includes(code)) return failure(-32000, code);
  return { result: { content: [{ type: "text", text: JSON.stringify({ error: code }) }], isError: true } };
}

const invalidRequest = message =>
  ({ id: validId(message?.id) ? message.id : null, ...failure(-32600, "invalid_request") });

async function reply(request, message, signal) {
  const invalid = invalidRequest(message);
  if (!record(message) || message.jsonrpc !== "2.0") return invalid;
  const { id, method, params } = message;
  if (method === undefined && (Object.hasOwn(message, "result") || Object.hasOwn(message, "error"))) return;
  if (typeof method !== "string" || !method) return invalid;
  if (!Object.hasOwn(message, "id")) return;
  if (!validId(id)) return invalid;
  try {
    return { id, ...await answer(request, method, params, signal) };
  } catch {
    return { id, ...failure(-32603, "automation_error") };
  }
}

// Yields each newline-terminated line, or null once for a line over the limit.
async function* lines(input) {
  let chunks = [], bytes = 0;
  for await (const chunk of input) {
    let rest = Buffer.from(chunk);
    while (rest.length) {
      const end = rest.indexOf(10);
      const part = end < 0 ? rest : rest.subarray(0, end);
      rest = end < 0 ? rest.subarray(rest.length) : rest.subarray(end + 1);
      const fits = bytes <= maxLineBytes;
      bytes += part.length;
      if (bytes <= maxLineBytes) chunks.push(part);
      else if (fits) {
        chunks = [];
        yield null;
      }
      if (end < 0) continue;
      if (bytes <= maxLineBytes) yield Buffer.concat(chunks).toString("utf8");
      chunks = [];
      bytes = 0;
    }
  }
}

// Requests run in arrival order, but cancellations don't wait for queued work.
export async function serveMcpStdio({ request, input, output }) {
  const send = message => new Promise((done, fail) => {
    output.write(JSON.stringify(message) + "\n", error => error ? fail(error) : done());
  });
  const envelope = message => message && { jsonrpc: "2.0", ...message };
  // Only 2025-03-26 has JSON-RPC batches, and initialize may not be in one.
  let batches = false;
  const pending = new Map();
  let tail = Promise.resolve();
  let writeError;
  function enqueue(respond, finish) {
    tail = tail.then(async () => {
      let message;
      try {
        if (!writeError) message = await respond();
      } finally {
        finish?.();
      }
      if (message) await send(message);
    }).catch(error => { writeError ??= error; });
  }
  function prepare(message, batch) {
    if (batch && message?.method === "initialize") return { respond: () => invalidRequest(message) };
    if (record(message) && message.jsonrpc === "2.0" && message.method === "notifications/cancelled" &&
        !Object.hasOwn(message, "id")) {
      const { params } = message;
      if (record(params) && validId(params.requestId) && (params.reason === undefined || typeof params.reason === "string"))
        pending.get(params.requestId)?.abort();
      return { respond: () => undefined };
    }
    const { id, method } = message ?? {};
    if (!record(message) || message.jsonrpc !== "2.0" || !validId(id) || typeof method !== "string" || !method)
      return { respond: () => reply(request, message) };
    if (pending.has(id)) return { respond: () => invalidRequest(message) };
    if (method === "initialize" && typeof message.params?.protocolVersion === "string")
      batches = message.params.protocolVersion === "2025-03-26";
    const controller = new AbortController();
    pending.set(id, controller);
    return {
      signal: controller.signal,
      finish: () => pending.delete(id),
      respond: () => controller.signal.aborted ? undefined : reply(request, message, controller.signal),
    };
  }

  function enqueueRequests(entries, batch) {
    enqueue(async () => {
      const answers = [];
      for (const entry of entries) answers.push(await entry.respond());
      const visible = answers.filter((answer, i) => answer && !entries[i].signal?.aborted).map(envelope);
      return batch && visible.length ? visible : visible[0];
    }, () => {
      for (const entry of entries) entry.finish?.();
    });
  }
  try {
    for await (const line of lines(input)) {
      if (line === null) {
        enqueue(() => envelope({ id: null, ...failure(-32600, "request_too_large") }));
        continue;
      }
      if (!line.trim()) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        enqueue(() => envelope({ id: null, ...failure(-32700, "invalid_json") }));
        continue;
      }
      if (batches && Array.isArray(message) && message.length) {
        enqueueRequests(message.map(entry => prepare(entry, true)), true);
      } else {
        enqueueRequests([prepare(message, false)], false);
      }
    }
  } finally {
    for (const controller of pending.values()) controller.abort();
    await tail;
  }
  if (writeError) throw writeError;
}

export async function runStdio(argv, { stdin, stdout, stderr, env } = process) {
  let connection;
  try {
    connection = parseConnection(argv, env);
  } catch {
    // Invalid URL.
  }
  if (!connection || connection.rest.length) {
    stderr.write("invalid_usage: --local | --url <loopback>/mcp --origin <origin> [--doc <id> --incarnation <inc>] with OPENPENCIL_AUTOMATION_CREDENTIAL\n");
    return 2;
  }
  let session;
  try {
    let request;
    if (connection.url) {
      request = (method, params, options) => requestMcpHttp(connection, method, params, options)
        .catch(() => ({ ok: false, error: { code: "transport_error" } }));
    } else {
      const local = await openLocalDocument();
      session = local.session;
      const adapter = createMcpAdapter(local.host, "stdio", {});
      request = (method, params, options) => adapter.request(local.target, method, params, options);
    }
    stdout.on("error", () => {});
    await serveMcpStdio({ request, input: stdin, output: stdout });
    return 0;
  } catch {
    stderr.write("automation_error\n");
    return 1;
  } finally {
    session?.close();
  }
}

if (import.meta.main || (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url))
  process.exitCode = await runStdio(process.argv.slice(2));
