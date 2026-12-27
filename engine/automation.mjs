const accessRank = Object.freeze({ read: 0, move: 1, edit: 2 });
const adapters = ["sdk", "cli", "mcp-stdio", "mcp-http", "browser-bridge"];
const originRequired = new Set(["mcp-http", "browser-bridge"]);
const deferred = ["cloud-pairing", "hosted-mcp", "cloud-oauth"];

const string = { type: "string", minLength: 1 };
const number = { type: "number" };
const positive = { ...number, exclusiveMinimum: 0 };
const object = (properties = {}) => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false,
});
const array = (items, minItems = 0) => ({ type: "array", items, minItems });
const position = { x: number, y: number };
const move = object({ id: string, ...position });
const tool = (name, access, inputSchema = object(), optIn = false) => ({ name, inputSchema, access, optIn });
const tools = [
  tool("inspect", "read"),
  tool("select", "read", object({ ids: array(string) })),
  tool("create", "edit", object({ name: string, ...position, width: positive, height: positive })),
  tool("move", "move", move),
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
const record = value => value !== null && typeof value === "object" &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const ok = result => ({ ok: true, result });
const refuse = code => ({ ok: false, error: { code } });
const invalid = () => refuse("invalid_usage");
const sameTab = (a, b) => (a ?? null) === (b ?? null);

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
export function createAutomationHost({ allowedOrigins = [], validateCredential, allowEval = false, evaluateIsolated } = {}) {
  const origins = new Set(allowedOrigins);
  const sessions = new Map();
  const clients = new Map();
  let registration = 0;

  function registerSession(session) {
    const { doc, incarnation, reason } = session.ready();
    if (reason || !key(doc) || !key(incarnation) || sessions.has(doc)) throw new Error("invalid automation session");
    const entry = { session, incarnation, clients: new Set() };
    sessions.set(doc, entry);
    return () => {
      if (sessions.get(doc) !== entry) return;
      for (const id of entry.clients) clients.get(id).revoke();
      sessions.delete(doc);
    };
  }

  function registerClient(id, target, access) {
    if (!key(id) || clients.has(id) || !validTarget(target) || !Object.hasOwn(accessRank, access))
      throw new Error("invalid automation client");
    const { docId, incarnation, tabId = null } = target;
    const entry = sessions.get(docId);
    if (entry?.incarnation !== incarnation) throw new Error("unknown automation session");
    const view = entry.session.attach("automation:" + crypto.randomUUID(), access);
    const client = { view, docId, incarnation, tabId, access, registered: ++registration, revoke() {
      if (clients.get(id) !== client) return;
      clients.delete(id);
      entry.clients.delete(id);
      view.detach();
    } };
    clients.set(id, client);
    entry.clients.add(id);
    return client.revoke;
  }

  async function authorize(adapter, context, { docId, incarnation, tabId }) {
    const { origin, credential, tabId: contextTab } = context;
    if (originRequired.has(adapter) && (!key(origin) || !origins.has(origin))) return refuse("wrong_origin");
    if (adapter === "mcp-http" && !key(credential)) return refuse("invalid_credential");
    if (adapter === "browser-bridge" && (!key(contextTab) || !key(tabId))) return refuse("wrong_session");
    if (!sameTab(contextTab, tabId)) return refuse("wrong_session");
    const started = registration;
    let id;
    try {
      id = await validateCredential?.(credential, { adapter, origin });
    } catch {
      return refuse("invalid_credential");
    }
    const client = clients.get(id);
    if (!client || client.registered > started) return refuse("invalid_credential");
    if (client.docId !== docId || client.incarnation !== incarnation || !sameTab(client.tabId, tabId))
      return refuse("wrong_session");
    return ok({ client, active: () => clients.get(id) === client });
  }

  async function route(adapter, context, target, name, input, discovery = false) {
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
    const authorized = await authorize(adapter, context, requested);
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
        const value = await evaluateIsolated({ code: args.code, document: structuredClone(projection(before)) });
        if (!active() || view.sync(-1).reason) return refuse("detached");
        return ok(JSON.parse(JSON.stringify(value)));
      }
      const request = view.request(intentFor(name, args), undefined, before.revision, before.visit);
      const result = view.apply(request);
      if (result.reason) return refuse(result.reason);
      return ok(projection({ ...view.sync(-1), created: result.created }));
    } catch {
      return refuse("automation_error");
    }
  }

  return { registerSession, registerClient, route };
}

function adapter(host, type, context) {
  const bound = { ...context };
  return (target, name, input = {}) => host.route(type, bound, target, name, input);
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
    async list(target) { return reply(await host.route("cli", bound, target, null, null, true)); },
  };
}

export function createMcpAdapter(host, transport, context) {
  if (transport !== "stdio" && transport !== "http") throw new Error("invalid MCP transport");
  const type = "mcp-" + transport;
  const bound = { ...context };
  return { async request(target, method, params = {}) {
    if (method === "tools/list" && valid(object(), params)) return host.route(type, bound, target, null, null, true);
    if (method === "tools/call" && record(params) && key(params.name) &&
        Object.keys(params).every(name => name === "name" || name === "arguments"))
      return host.route(type, bound, target, params.name, params.arguments === undefined ? {} : params.arguments);
    return invalid();
  } };
}

export function createBrowserBridgeAdapter(host, context) {
  return { call: adapter(host, "browser-bridge", context) };
}
