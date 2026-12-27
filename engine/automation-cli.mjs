import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createAutomationHost, createCliAdapter } from "./automation.mjs";

const refuse = code => ({ ok: false, error: { code } });

export function parseConnection(argv, env) {
  const flags = new Map();
  let index = 0;
  while (argv[index]?.startsWith("--")) {
    const flag = argv[index++];
    if (flags.has(flag)) return;
    if (flag === "--local") flags.set(flag, true);
    else if (["--url", "--origin"].includes(flag) &&
        argv[index]?.trim() && !argv[index].startsWith("--")) flags.set(flag, argv[index++]);
    else return;
  }
  let url;
  if (flags.has("--local")) {
    if (flags.size !== 1) return;
  } else {
    url = new URL(flags.get("--url"));
    if (url.protocol !== "http:" || !["127.0.0.1", "[::1]"].includes(url.hostname) ||
        url.pathname !== "/mcp" || url.username || url.password || url.search || url.hash ||
        !flags.has("--origin")) return;
  }
  const origin = flags.get("--origin"), credential = env.OPENPENCIL_AUTOMATION_CREDENTIAL?.trim() ?? "";
  if (origin && (!/^[\x21-\x7e]+$/.test(origin) || !/^[\x21-\x7e]+$/.test(credential))) return;
  return { url, origin, credential, rest: argv.slice(index) };
}

function parse(argv, env) {
  const connection = parseConnection(argv, env);
  if (!connection) return;
  const { rest, ...options } = connection;
  const [command, name, input, ...extra] = rest;
  if (command === "tools" && name === undefined) return options;
  if (command !== "call" || !name || name.startsWith("-") || extra.length) return;
  const args = input === undefined ? {} : JSON.parse(input);
  if (args === null || typeof args !== "object" || Array.isArray(args)) return;
  return { ...options, name, args };
}

export async function openLocalDocument() {
  const { openDocument } = await import("./session.mjs");
  let next = 0;
  const session = openDocument("local", () => "4242:" + ++next);
  const { doc, incarnation } = session.ready();
  const target = { docId: doc, incarnation };
  const host = createAutomationHost({ validateCredential: () => "local" });
  host.registerSession(session);
  host.registerClient("local", target, "edit");
  return { session, host, target };
}

async function local({ name, args }) {
  const { session, host, target } = await openLocalDocument();
  try {
    const { incarnation } = target;
    const cli = createCliAdapter(host, {});
    const { json } = await (name ? cli.call(target, name, args) : cli.list(target));
    if (json.ok && json.result.incarnation === incarnation) json.result.incarnation = "local";
    if (json.ok && name === "export") {
      const document = JSON.parse(json.result.data);
      json.result.data = JSON.stringify({ ...document, incarnation: "local" });
    }
    return json;
  } finally {
    session.close();
  }
}

export async function requestMcpHttp({ url, origin, credential }, method, params) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin, Authorization: "Bearer " + credential },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  const reply = await response.json();
  if (reply?.jsonrpc !== "2.0" || reply.id !== 1) return refuse("transport_error");
  const code = reply.error?.data?.code;
  if (typeof code === "string") return refuse(code);
  if (response.ok && Object.hasOwn(reply, "result")) return { ok: true, result: reply.result };
  return refuse("transport_error");
}

function remote(options) {
  const { name, args } = options;
  return name ? requestMcpHttp(options, "tools/call", { name, arguments: args })
    : requestMcpHttp(options, "tools/list", {});
}

export async function runCli(argv, { stdout, env } = process) {
  let options;
  try {
    options = parse(argv, env);
  } catch {
    // Invalid URL or JSON arguments.
  }
  let json = refuse("invalid_usage");
  if (options) {
    try {
      json = await (options.url ? remote(options) : local(options));
    } catch {
      json = refuse(options.url ? "transport_error" : "automation_error");
    }
  }
  stdout.write(JSON.stringify(json) + "\n");
  return json.ok ? 0 : json.error.code === "invalid_usage" ? 2 : 1;
}

if (import.meta.main || (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url))
  process.exitCode = await runCli(process.argv.slice(2));
