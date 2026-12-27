const adapter = "browser-bridge";
const record = value => value !== null && typeof value === "object" &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const key = value => typeof value === "string" && value.length > 0;
const refuse = code => ({ ok: false, error: { code } });
const fields = (value, names) => record(value) && Object.keys(value).every(name => names.includes(name));

export function attachBrowserAutomationTransport({ host, target, port, origin, tabId }) {
  const bound = { ...structuredClone(target), tabId };
  const targetTab = target?.tabId;
  const pending = new Map();
  let closed = false;

  async function dispatch(method, params, { signal }) {
    const discovered = host.discover(adapter, { origin });
    if (!discovered.ok) return discovered;
    if (!key(tabId) || !key(bound.docId) || !key(bound.incarnation) ||
        (targetTab != null && targetTab !== tabId)) return refuse("wrong_session");
    if (method === "discover" && fields(params, [])) {
      return { ok: true, result: { sessions: discovered.result.sessions.filter(entry =>
        entry.docId === bound.docId && entry.incarnation === bound.incarnation) } };
    }
    if (method === "consent" && fields(params, ["clientName", "target", "access", "roots"])) {
      const requested = params.target === undefined ? bound : params.target;
      if (!fields(requested, ["docId", "incarnation", "tabId"])) return refuse("invalid_usage");
      if (requested.tabId != null && requested.tabId !== tabId) return refuse("wrong_session");
      const granted = await host.requestGrant(adapter, { origin, tabId },
        { ...params, target: { ...requested, tabId } }, { boundTarget: bound, signal });
      return signal.aborted ? refuse("cancelled") : granted;
    }
    const context = { credential: params.credential, origin, tabId };
    if (method === "tools/list" && fields(params, ["credential"]) && key(params.credential))
      return host.route(adapter, context, bound, null, null, true, { signal });
    if (method === "tools/call" && fields(params, ["credential", "name", "arguments"]) && key(params.credential))
      return host.route(adapter, context, bound, params.name, params.arguments === undefined ? {} : params.arguments,
        false, { signal });
    if (method === "roots/list" && fields(params, ["credential"]) && key(params.credential))
      return host.listRoots(adapter, context, bound, { signal });
    if (method === "resolvePath" && fields(params, ["credential", "candidate"]) && key(params.credential))
      return host.resolvePath(adapter, context, bound, params.candidate, { signal });
    if (["tools/list", "tools/call", "roots/list", "resolvePath"].includes(method) &&
        (params.credential == null || params.credential === "")) return refuse("invalid_credential");
    return refuse("invalid_usage");
  }

  async function onMessage({ data }) {
    if (closed || !record(data)) return;
    if (data.closed === true && fields(data, ["closed"])) return close();
    if (!key(data.requestId)) return;
    const { method, requestId, params } = data;
    if (method === "cancel" && fields(data, ["method", "requestId"])) {
      pending.get(requestId)?.abort();
      return;
    }
    if (pending.has(requestId)) return;
    const controller = new AbortController();
    pending.set(requestId, controller);
    let reply;
    try {
      reply = fields(data, ["method", "requestId", "params"]) && record(params)
        ? await dispatch(method, params, controller) : refuse("invalid_usage");
    } catch {
      reply = refuse("automation_error");
    } finally {
      pending.delete(requestId);
    }
    if (!closed) port.postMessage({ requestId, reply });
  }

  function close() {
    if (closed) return;
    closed = true;
    port.removeEventListener("message", onMessage);
    port.removeEventListener("close", close);
    for (const controller of pending.values()) controller.abort();
    port.postMessage({ closed: true });
    port.close();
  }
  port.addEventListener("message", onMessage);
  port.addEventListener("close", close);
  port.start();
  return { close };
}

export function createBrowserAutomationClient(port) {
  const pending = new Map();
  let closed = false;

  function onMessage({ data }) {
    if (!record(data)) return;
    if (data.closed === true && fields(data, ["closed"])) close();
    else if (record(data.reply)) pending.get(data.requestId)?.(data.reply);
  }

  function request(method, params = {}, { signal } = {}) {
    if (signal?.aborted) return Promise.resolve(refuse("cancelled"));
    if (closed) return Promise.resolve(refuse("transport_error"));
    const requestId = crypto.randomUUID();
    return new Promise(resolve => {
      function finish(reply) {
        pending.delete(requestId);
        signal?.removeEventListener("abort", abort);
        resolve(reply);
      }
      function abort() {
        try {
          port.postMessage({ method: "cancel", requestId });
        } catch {
          finish(refuse("cancelled"));
        }
      }
      pending.set(requestId, finish);
      signal?.addEventListener("abort", abort, { once: true });
      try {
        port.postMessage({ method, requestId, params });
      } catch {
        finish(refuse("invalid_usage"));
      }
    });
  }

  function close() {
    if (closed) return;
    closed = true;
    port.removeEventListener("message", onMessage);
    port.removeEventListener("close", close);
    for (const finish of pending.values()) finish(refuse("transport_error"));
    port.postMessage({ closed: true });
    port.close();
  }
  port.addEventListener("message", onMessage);
  port.addEventListener("close", close);
  port.start();
  return {
    request, close,
    discover: options => request("discover", {}, options),
    consent: (params, options) => request("consent", params, options),
    listTools: (credential, options) => request("tools/list", { credential }, options),
    call: (credential, name, args = {}, options) => request("tools/call", { credential, name, arguments: args }, options),
    listRoots: (credential, options) => request("roots/list", { credential }, options),
    resolvePath: (credential, candidate, options) => request("resolvePath", { credential, candidate }, options),
  };
}
