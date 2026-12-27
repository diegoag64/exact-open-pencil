import { basename, dirname, isAbsolute, parse, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const fs = typeof process !== "undefined" && process.versions?.node ? await import("node:fs") : null;

const accessRank = Object.freeze({ read: 0, move: 1, edit: 2 });
const adapters = ["sdk", "cli", "mcp-stdio", "mcp-http", "browser-bridge"];
const originRequired = new Set(["mcp-http", "browser-bridge"]);
const deferred = ["cloud-pairing", "hosted-mcp", "cloud-oauth"];

const string = { type: "string", minLength: 1 };
const number = { type: "number" };
const positive = { ...number, exclusiveMinimum: 0 };
const object = (properties = {}, optional = {}) => ({
  type: "object", properties: { ...properties, ...optional }, required: Object.keys(properties), additionalProperties: false,
});
const array = (items, minItems = 0) => ({ type: "array", items, minItems });
const position = { x: number, y: number };
const move = object({ id: string, ...position });
const tool = (name, access, inputSchema = object(), optIn = false) => ({ name, inputSchema, access, optIn });
const tools = [
  tool("inspect", "read"),
  tool("select", "read", object({ ids: array(string) })),
  tool("create", "edit", object({ name: string, ...position, width: positive, height: positive }, {
    shape: { type: "string", enum: ["RECTANGLE", "ELLIPSE", "FRAME", "SECTION", "POLYGON", "STAR"] },
    parentId: string,
  })),
  tool("move", "move", move),
  tool("resize", "edit", object({ id: string, ...position, width: positive, height: positive })),
  tool("duplicate", "edit", move),
  tool("reparent", "edit", object({ id: string, parentId: string }, { index: { type: "integer", minimum: 0 } })),
  tool("batch", "move", object({ items: array(move, 1) })),
  tool("delete", "edit", object({ id: string })),
  tool("opacity", "edit", object({ id: string, value: { ...number, minimum: 0, maximum: 1 } })),
  tool("undo", "move"),
  tool("redo", "move"),
  tool("export", "read", object({ format: { type: "string", enum: ["json"] } })),
  tool("eval", "read", object({ code: { ...string, maxLength: 16384 } }), true),
];

function freeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const entry of Object.values(value)) freeze(entry);
    Object.freeze(value);
  }
  return value;
}

export const AUTOMATION_INVENTORY = freeze({ adapters, tools, deferred: { plan: "0403", features: deferred } });
export const listAdapters = () => [...adapters];
export const listTools = () => structuredClone(tools);
const byName = new Map(tools.map(entry => [entry.name, entry]));

const key = value => typeof value === "string" && value.length > 0;
const validAccess = value => typeof value === "string" && Object.hasOwn(accessRank, value);
const validClientName = value =>
  typeof value === "string" && value.trim().length > 0 && [...value].length <= 128 && !/[\x00-\x1f\x7f]/.test(value);
const record = value => value !== null && typeof value === "object" &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const ok = result => ({ ok: true, result });
const refuse = code => ({ ok: false, error: { code } });
const invalid = () => refuse("invalid_usage");
const sameTab = (a, b) => (a ?? null) === (b ?? null);
const cancelled = () => refuse("cancelled");

function normalizeRoots(roots) {
  if (!Array.isArray(roots) || Array.from(roots).some(root => !key(root) || root.includes("\0") || !isAbsolute(root)))
    throw new TypeError("invalid automation roots");
  return [...new Set(roots.map(root => resolve(root)))];
}

function within(root, path) {
  const rest = relative(root, path);
  return rest !== ".." && !rest.startsWith(".." + sep) && !isAbsolute(rest);
}

function realAncestor(path) {
  try {
    fs.lstatSync(path);
  } catch (error) {
    if (error.code !== "ENOENT" || dirname(path) === path) throw error;
    return resolve(realAncestor(dirname(path)), basename(path));
  }
  return fs.realpathSync(path);
}

function resolveWithinRoots(roots, candidate, anchors) {
  if (typeof candidate !== "string") return invalid();
  if (!roots.length || !candidate || candidate.includes("\0")) return refuse("outside_root");
  const segments = path => path.slice(parse(path).root.length).split(sep === "\\" ? /[\\/]/ : "/")
    .filter(part => part && part !== ".");
  const absolute = isAbsolute(candidate);
  if (!absolute && parse(candidate).root) return refuse("outside_root");
  const parts = segments(candidate);
  const candidateVolume = parse(candidate).root;
  for (const root of roots) {
    try {
      const realRoot = realAncestor(root);
      if (anchors && realRoot !== anchors.get(root)) continue;
      let remaining = parts;
      if (absolute) {
        const prefix = [root, realRoot].filter(path => parse(path).root === candidateVolume)
          .map(segments).find(prefix => prefix.every((part, index) => parts[index] === part));
        if (!prefix) continue;
        remaining = parts.slice(prefix.length);
      }
      let path = realRoot;
      for (const part of remaining) {
        if (part === ".." && path === realRoot) {
          path = null;
          break;
        }
        path = realAncestor(resolve(path, part));
        if (!within(realRoot, path)) {
          path = null;
          break;
        }
      }
      if (path !== null) return ok({ path });
    } catch {
      // Inaccessible paths and dangling symlinks cannot be verified.
    }
  }
  return refuse("outside_root");
}

export function resolveRootPath(roots, candidate) {
  return resolveWithinRoots(normalizeRoots(roots), candidate);
}

async function untilAbort(signal, execute) {
  if (!signal) return execute();
  if (signal.aborted) throw signal.reason;
  let abort;
  const interrupted = new Promise((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    return await Promise.race([interrupted, Promise.resolve().then(() => {
      signal.throwIfAborted();
      return execute();
    })]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

function mintCredential() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

function valid(schema, value) {
  switch (schema.type) {
    case "string":
      return typeof value === "string" &&
        [...value].length >= (schema.minLength ?? 0) &&
        [...value].length <= (schema.maxLength ?? Infinity) &&
        (!schema.enum || schema.enum.includes(value));
    case "number":
      return Number.isFinite(value) && value >= (schema.minimum ?? -Infinity) &&
        value <= (schema.maximum ?? Infinity) && value > (schema.exclusiveMinimum ?? -Infinity);
    case "integer":
      return Number.isInteger(value) && value >= (schema.minimum ?? -Infinity);
    case "array":
      return Array.isArray(value) && value.length >= schema.minItems &&
        Array.from(value).every(item => valid(schema.items, item));
    case "object":
      return record(value) && schema.required.every(name => Object.hasOwn(value, name)) &&
        Object.entries(value).every(([name, entry]) =>
          Object.hasOwn(schema.properties, name) && valid(schema.properties[name], entry));
    default:
      return false;
  }
}

function validTarget(target) {
  return record(target) && key(target.docId) && key(target.incarnation) &&
    (target.tabId == null || key(target.tabId));
}

function projection({ doc, incarnation, revision, sequence, page, visit, selection, rows, dirty, undo, redo, created }) {
  return { docId: doc, incarnation, revision, sequence, page, visit, selection, rows, dirty, undo, redo,
    ...(created !== undefined && { created }) };
}

function intentFor(name, input) {
  if (name === "batch") return { kind: name, items: input.items.map(item => ({ ...item, kind: "move" })) };
  if (name === "opacity") return { ...input, kind: name, gesture: crypto.randomUUID() };
  return { ...input, kind: name };
}

// validateCredential resolves to a pre-registered client ID. Only the trusted
// owner can bind a client to a session and grant its attachment access.
export function createAutomationHost({
  allowedOrigins = [], allowedRoots = [], validateCredential, requestConsent, allowEval = false, evaluateIsolated,
} = {}) {
  const origins = new Set(allowedOrigins);
  const hostRoots = normalizeRoots(allowedRoots);
  const rootAnchors = new Map(hostRoots.map(root => [root, realAncestor(root)]));
  const sessions = new Map();
  const clients = new Map();
  const grants = new Map();
  let registration = 0;

  function registerSession(session, { offer = true } = {}) {
    const { doc, incarnation, reason } = session.ready();
    if (reason || !key(doc) || !key(incarnation) || typeof offer !== "boolean" || sessions.has(doc))
      throw new Error("invalid automation session");
    const entry = { session, incarnation, offer, clients: new Set() };
    sessions.set(doc, entry);
    return () => {
      if (sessions.get(doc) !== entry) return;
      for (const id of entry.clients) clients.get(id).revoke();
      sessions.delete(doc);
    };
  }

  function bindClient(id, target, access, { origin = null, credential = null, roots = hostRoots } = {}) {
    if (!key(id) || clients.has(id) || !validTarget(target) || !validAccess(access))
      throw new Error("invalid automation client");
    const { docId, incarnation, tabId = null } = target;
    const entry = sessions.get(docId);
    if (entry?.incarnation !== incarnation) throw new Error("unknown automation session");
    const view = entry.session.attach("automation:" + crypto.randomUUID(), access);
    const client = { view, docId, incarnation, tabId, access, origin, roots, registered: ++registration, revoke() {
      if (clients.get(id) !== client) return;
      clients.delete(id);
      if (credential !== null) grants.delete(credential);
      entry.clients.delete(id);
      view.detach();
    } };
    clients.set(id, client);
    if (credential !== null) grants.set(credential, id);
    entry.clients.add(id);
    return client.revoke;
  }

  function registerClient(id, target, access, { roots = hostRoots } = {}) {
    const scoped = normalizeRoots(roots);
    if (scoped.some(root => !hostRoots.includes(root))) throw new TypeError("invalid automation roots");
    return bindClient(id, target, access, { roots: scoped });
  }

  function listSessions() {
    const offered = [];
    for (const [docId, entry] of sessions) {
      if (!entry.offer) continue;
      const ready = entry.session.ready();
      if (ready.reason || ready.incarnation !== entry.incarnation) continue;
      offered.push({ docId, incarnation: entry.incarnation });
    }
    offered.sort((a, b) => a.docId < b.docId ? -1 : a.docId > b.docId ? 1 : 0);
    return offered;
  }

  function discover(adapter, context = {}) {
    if (!adapters.includes(adapter)) return invalid();
    const origin = context?.origin;
    if (originRequired.has(adapter) && (!key(origin) || !origins.has(origin))) return refuse("wrong_origin");
    return ok({ sessions: listSessions() });
  }

  async function resolveClient(adapter, context) {
    const { origin, credential } = context ?? {};
    if (originRequired.has(adapter) && (!key(origin) || !origins.has(origin))) return refuse("wrong_origin");
    if (adapter === "mcp-http" && !key(credential)) return refuse("invalid_credential");
    const started = registration;
    let id = key(credential) ? grants.get(credential) : undefined;
    if (id === undefined) {
      try {
        id = await validateCredential?.(credential, { adapter, origin });
      } catch {
        return refuse("invalid_credential");
      }
    }
    const client = clients.get(id);
    if (!client || client.registered > started) return refuse("invalid_credential");
    if (client.origin !== null && client.origin !== origin) return refuse("wrong_origin");
    return ok({ client, active: () => clients.get(id) === client });
  }

  async function resolveTarget(adapter, context = {}, { signal = null } = {}) {
    if (!adapters.includes(adapter)) return invalid();
    const resolved = await untilAbort(signal, () => resolveClient(adapter, context))
      .catch(() => signal?.aborted ? cancelled() : refuse("automation_error"));
    if (signal?.aborted) return cancelled();
    if (!resolved.ok) return resolved;
    const { client } = resolved.result;
    const contextTab = context?.tabId;
    if (adapter === "browser-bridge" && (!key(contextTab) || !sameTab(contextTab, client.tabId)))
      return refuse("wrong_session");
    if (!sameTab(contextTab, client.tabId)) return refuse("wrong_session");
    return ok({ docId: client.docId, incarnation: client.incarnation,
      ...(client.tabId !== null && { tabId: client.tabId }) });
  }

  async function requestGrant(adapter, context = {}, request, { boundTarget = null, signal = null } = {}) {
    if (!adapters.includes(adapter)) return invalid();
    const { origin, tabId: contextTab } = context ?? {};
    if (originRequired.has(adapter) && (!key(origin) || !origins.has(origin))) return refuse("wrong_origin");
    let copy;
    try {
      copy = structuredClone(request);
    } catch {
      return invalid();
    }
    if (!record(copy) || !Object.keys(copy).every(name => ["clientName", "target", "access", "roots"].includes(name)) ||
        !validClientName(copy.clientName) || !validTarget(copy.target) || !validAccess(copy.access))
      return invalid();
    let requestedRoots;
    try {
      requestedRoots = Object.hasOwn(copy, "roots") ? normalizeRoots(copy.roots) : hostRoots;
    } catch {
      return invalid();
    }
    if (requestedRoots.some(root => !hostRoots.includes(root))) return refuse("consent_denied");
    const { clientName, access } = copy;
    const target = { docId: copy.target.docId, incarnation: copy.target.incarnation,
      ...(copy.target.tabId != null && { tabId: copy.target.tabId }) };
    if (adapter === "browser-bridge" && (!key(contextTab) || !key(target.tabId))) return refuse("wrong_session");
    if (!sameTab(contextTab, target.tabId)) return refuse("wrong_session");
    if (boundTarget && (target.docId !== boundTarget.docId || target.incarnation !== boundTarget.incarnation ||
        !sameTab(target.tabId, boundTarget.tabId)))
      return refuse("wrong_session");
    const entry = sessions.get(target.docId);
    if (!entry?.offer || entry.incarnation !== target.incarnation || entry.session.ready().reason)
      return refuse("wrong_session");
    if (typeof requestConsent !== "function" || signal?.aborted) return refuse("consent_denied");
    let decision;
    try {
      const prompt = structuredClone({
        adapter, origin: origin ?? null, clientName, target, access,
        ...((Object.hasOwn(copy, "roots") || hostRoots.length) && { roots: requestedRoots }),
      });
      decision = await untilAbort(signal, () => requestConsent(prompt, { signal }));
    } catch {
      return refuse("consent_denied");
    }
    if (signal?.aborted) return refuse("consent_denied");
    let grantedAccess;
    if (decision === true) grantedAccess = access;
    else if (record(decision) && decision.approved === true) grantedAccess = decision.access ?? access;
    else return refuse("consent_denied");
    if (!validAccess(grantedAccess) || accessRank[grantedAccess] > accessRank[access])
      return refuse("consent_denied");
    let grantedRoots;
    try {
      grantedRoots = record(decision) && Object.hasOwn(decision, "roots") ? normalizeRoots(decision.roots) : requestedRoots;
    } catch {
      return refuse("consent_denied");
    }
    if (grantedRoots.some(root => !requestedRoots.includes(root))) return refuse("consent_denied");
    if (sessions.get(target.docId) !== entry || entry.incarnation !== target.incarnation || entry.session.ready().reason)
      return refuse("wrong_session");
    const credential = mintCredential();
    const clientId = "grant:" + crypto.randomUUID();
    try {
      bindClient(clientId, target, grantedAccess, {
        origin: originRequired.has(adapter) ? origin : null,
        credential,
        roots: grantedRoots,
      });
    } catch {
      return refuse("automation_error");
    }
    return ok({ credential, target, access: grantedAccess,
      ...((Object.hasOwn(copy, "roots") || hostRoots.length) && { roots: grantedRoots }) });
  }

  async function authorize(adapter, context, { docId, incarnation, tabId }) {
    const contextTab = context?.tabId;
    const origin = context?.origin;
    if (originRequired.has(adapter) && (!key(origin) || !origins.has(origin))) return refuse("wrong_origin");
    if (adapter === "mcp-http" && !key(context?.credential)) return refuse("invalid_credential");
    if (adapter === "browser-bridge" && (!key(contextTab) || !key(tabId))) return refuse("wrong_session");
    if (!sameTab(contextTab, tabId)) return refuse("wrong_session");
    const resolved = await resolveClient(adapter, context);
    if (!resolved.ok) return resolved;
    const { client, active } = resolved.result;
    if (client.docId !== docId || client.incarnation !== incarnation || !sameTab(client.tabId, tabId))
      return refuse("wrong_session");
    return ok({ client, active });
  }

  async function scopedRoots(adapter, context, target, signal, project) {
    if (signal?.aborted) return cancelled();
    if (!adapters.includes(adapter) || !validTarget(target)) return invalid();
    const requested = { docId: target.docId, incarnation: target.incarnation, tabId: target.tabId };
    const authorized = await untilAbort(signal, () => authorize(adapter, context, requested))
      .catch(() => signal?.aborted ? cancelled() : refuse("automation_error"));
    if (signal?.aborted) return cancelled();
    if (!authorized.ok) return authorized;
    const { client, active } = authorized.result;
    if (!active()) return refuse("invalid_credential");
    const { reason } = client.view.sync(-1);
    return reason ? refuse(reason) : project(client.roots);
  }

  function listRoots(adapter, context, target, { signal = null } = {}) {
    return scopedRoots(adapter, context, target, signal, roots =>
      ok({ roots: roots.map(root => ({ uri: pathToFileURL(root).href, name: basename(root) })) }));
  }

  function resolvePath(adapter, context, target, candidate, { signal = null } = {}) {
    return scopedRoots(adapter, context, target, signal, roots => resolveWithinRoots(roots, candidate, rootAnchors));
  }

  async function route(adapter, context, target, name, input, discovery = false, { signal = null } = {}) {
    if (signal?.aborted) return cancelled();
    if (!adapters.includes(adapter)) return invalid();
    if (!discovery && deferred.includes(name)) return refuse("deferred_to_0403");
    const spec = byName.get(name);
    let requested, args;
    try {
      requested = structuredClone(target);
      args = discovery ? undefined : structuredClone(input);
    } catch {
      return invalid();
    }
    if (!validTarget(requested) || (!discovery && (!spec || !valid(spec.inputSchema, args)))) return invalid();
    let authorized;
    try {
      authorized = await untilAbort(signal, () => authorize(adapter, context, requested));
    } catch {
      return signal?.aborted ? cancelled() : refuse("automation_error");
    }
    if (signal?.aborted) return cancelled();
    if (!authorized.ok) return authorized;
    const { client: { view, access }, active } = authorized.result;
    if (!active()) return refuse("invalid_credential");
    if (!discovery && accessRank[access] < accessRank[spec.access]) return refuse("forbidden");
    if (spec?.optIn && (allowEval !== true || typeof evaluateIsolated !== "function")) return refuse("eval_disabled");

    try {
      const before = view.sync(-1);
      if (before.reason) return refuse(before.reason);
      if (discovery) return ok({ tools: listTools() });
      if (name === "inspect") return ok(projection(before));
      if (name === "export") return ok({ format: args.format, data: JSON.stringify(projection(before)) });
      if (name === "eval") {
        const value = await untilAbort(signal, () =>
          evaluateIsolated({ code: args.code, document: structuredClone(projection(before)) }, { signal }));
        if (signal?.aborted) return cancelled();
        if (!active() || view.sync(-1).reason) return refuse("detached");
        return ok(JSON.parse(JSON.stringify(value)));
      }
      const request = view.request(intentFor(name, args), undefined, before.revision, before.visit);
      if (signal?.aborted) return cancelled();
      const result = view.apply(request);
      if (result.reason) return refuse(result.reason);
      return ok(projection({ ...view.sync(-1), created: result.created }));
    } catch {
      return signal?.aborted ? cancelled() : refuse("automation_error");
    }
  }

  return { registerSession, registerClient, listSessions, discover, requestGrant, resolveTarget, route, listRoots, resolvePath };
}

function adapter(host, type, context) {
  const bound = { ...context };
  return (target, name, input = {}, options) => host.route(type, bound, target, name, input, false, options);
}

export function createSdkAdapter(host, context) {
  return { call: adapter(host, "sdk", context) };
}

export function createCliAdapter(host, context) {
  const call = adapter(host, "cli", context);
  const bound = { ...context };
  const reply = json => ({ exitCode: json.ok ? 0 : json.error.code === "invalid_usage" ? 2 : 1, json });
  return {
    async call(...args) { return reply(await call(...args)); },
    async list(target, options) { return reply(await host.route("cli", bound, target, null, null, true, options)); },
  };
}

export function createMcpAdapter(host, transport, context) {
  if (transport !== "stdio" && transport !== "http") throw new Error("invalid MCP transport");
  const type = "mcp-" + transport;
  const bound = { ...context };
  return { async request(target, method, params = {}, options) {
    if (method === "tools/list" && valid(object(), params)) return host.route(type, bound, target, null, null, true, options);
    if (method === "roots/list" && valid(object(), params)) return host.listRoots(type, bound, target, options);
    if (method === "tools/call" && record(params) && key(params.name) &&
        Object.keys(params).every(name => name === "name" || name === "arguments"))
      return host.route(type, bound, target, params.name, params.arguments === undefined ? {} : params.arguments, false, options);
    return invalid();
  } };
}

export function createBrowserBridgeAdapter(host, context) {
  return { call: adapter(host, "browser-bridge", context) };
}
