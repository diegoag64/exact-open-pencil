import { realpathSync } from "node:fs";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createAutomationHost, createCliAdapter } from "./automation.mjs";

const refuse = code => ({ ok: false, error: { code } });
const token = value => typeof value === "string" && /^[\x21-\x7e]+$/.test(value);

export function parseConnection(argv, env, { requireCredential = true } = {}) {
  const flags = new Map();
  let index = 0;
  while (argv[index]?.startsWith("--")) {
    const flag = argv[index++];
    if (flags.has(flag)) return;
    if (flag === "--local") flags.set(flag, true);
    else if (["--url", "--origin", "--doc", "--incarnation"].includes(flag) &&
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
  const doc = flags.get("--doc"), incarnation = flags.get("--incarnation");
  if ((doc !== undefined) !== (incarnation !== undefined)) return;
  if (doc !== undefined && (!url || !token(doc) || !token(incarnation))) return;
  const origin = flags.get("--origin"), credential = env.OPENPENCIL_AUTOMATION_CREDENTIAL?.trim() ?? "";
  if (origin && (!token(origin) || (requireCredential && !token(credential)))) return;
  return { url, origin, credential, doc, incarnation, rest: argv.slice(index) };
}

function parse(argv, env) {
  const connection = parseConnection(argv, env, { requireCredential: false });
  if (!connection) return;
  const { rest, ...options } = connection;
  const [command, name, input, ...extra] = rest;
  if (command === "sessions") {
    if (!options.url || options.doc !== undefined || name !== undefined) return;
    return { ...options, command };
  }
  if (command === "consent") {
    if (!options.url || options.doc !== undefined || !name || input !== undefined) return;
    const body = JSON.parse(name);
    if (body === null || typeof body !== "object" || Array.isArray(body)) return;
    return { ...options, command, body };
  }
  if (options.url && !token(options.credential)) return;
  if (command === "tools" && name === undefined) return { ...options, command };
  if (command !== "call" || !name || name.startsWith("-") || extra.length) return;
  const args = input === undefined ? {} : JSON.parse(input);
  if (args === null || typeof args !== "object" || Array.isArray(args)) return;
  return { ...options, command, name, args };
}

async function loadLocalSession() {
  if (process.versions.bun) return import("./session.mjs");
  const { registerHooks } = await import("node:module");
  let figSource;
  try {
    figSource = pathToFileURL(realpathSync(new URL("../node_modules/@open-pencil/fig/src", import.meta.url))).href + "/";
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return import("./session.mjs");
  }
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      try {
        return nextResolve(specifier, context);
      } catch (error) {
        if (!context.parentURL?.startsWith(figSource) || !/^\.\.?\//.test(specifier)) throw error;
        const target = new URL(specifier, context.parentURL);
        if (!target.href.startsWith(figSource) || extname(target.pathname) || target.search || target.hash) throw error;
        if (error.code === "ERR_UNSUPPORTED_DIR_IMPORT")
          target.pathname = target.pathname.replace(/\/$/, "") + "/index.ts";
        else if (error.code === "ERR_MODULE_NOT_FOUND") target.pathname += ".ts";
        else throw error;
        return nextResolve(target.href, context);
      }
    },
  });
  try {
    return await import("./session.mjs");
  } finally {
    hooks.deregister();
  }
}

let localSession;
export async function openLocalDocument() {
  const { openDocument } = await (localSession ??= loadLocalSession());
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

export async function requestMcpHttp({ url, origin, credential, doc, incarnation }, method, params, { signal } = {}) {
  const id = crypto.randomUUID();
  const timeout = AbortSignal.timeout(10000);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json", Origin: origin, Authorization: "Bearer " + credential,
      ...(doc && incarnation && { "X-OpenPencil-Doc": doc, "X-OpenPencil-Incarnation": incarnation }),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const reply = await response.json();
  if (reply?.jsonrpc !== "2.0" || reply.id !== id) return refuse("transport_error");
  const code = reply.error?.data?.code;
  if (typeof code === "string") return refuse(code);
  if (response.ok && Object.hasOwn(reply, "result")) return { ok: true, result: reply.result };
  return refuse("transport_error");
}

async function requestJson(url, options) {
  const response = await fetch(url, { ...options, redirect: "error", signal: AbortSignal.timeout(10000) });
  const reply = await response.json();
  if (reply?.ok === true && response.ok && Object.hasOwn(reply, "result")) return reply;
  if (reply?.ok === false && typeof reply.error?.code === "string") return reply;
  return refuse("transport_error");
}

export function discoverSessions({ url, origin }) {
  return requestJson(new URL("/sessions", url), { method: "GET", headers: { Origin: origin } });
}

export function requestConsentHttp({ url, origin }, body) {
  return requestJson(new URL("/consent", url), {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(body),
  });
}

function remote(options) {
  const { command, name, args, body } = options;
  if (command === "sessions") return discoverSessions(options);
  if (command === "consent") return requestConsentHttp(options, body);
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
