import { Buffer } from "node:buffer";
import { isAbsolute, parse, sep } from "node:path";
import { acpAgentFor } from "@open-pencil/core/constants";

const maxRetainedBytes = 1024 * 1024;
const redacted = "[redacted]";
const failure = (code, message) => Object.assign(new Error(message), { code });
const sessionOpeners = new Set(["session/new", "session/load", "session/resume", "session/fork"]);
const ownServer = "open-pencil";
const agentStartupTimeoutMs = 60_000;
const finishedSubagentStates = new Set(["idle", "unknown"]);
const subagentStates = new Set(["running", "idle", "requires_action", "unknown"]);
const turnUpdates = new Set(["user_message_chunk", "agent_message_chunk", "agent_thought_chunk",
  "tool_call", "tool_call_update", "plan"]);
const resumeFailureCode = Symbol();

function acpResumeFailure(error, agentID) {
  const missingRollout = value => typeof value === "string" && value.includes("no rollout found for thread id");
  if (error.code === -32002 || (agentID === "codex" && error.code === -32603 &&
      (missingRollout(error.message) || missingRollout(error.data?.details)))) return "resume_unavailable";
  return error.code === -32000 ? "auth_required" : "resume_retryable";
}

export function redactText(text, secrets = []) {
  const known = [...new Set(secrets.filter(secret => typeof secret === "string" && secret))]
    .sort((a, b) => b.length - a.length);
  for (const secret of known) text = text.replaceAll(secret, redacted);
  return text
    .replace(/(\b[a-z][a-z\d+.-]*:\/\/)[^/@\s]+:[^/@\s]+@/gi, `$1${redacted}@`)
    .replace(/(\bAuthorization["']?\s*[:=]\s*["']?(?:(?:Bearer|Basic|Token)\s+)?)(?!\[redacted\])[^\s"',;]+/gi, `$1${redacted}`)
    .replace(/(\bBearer\s+)(?!\[redacted\])[^\s"',;]+/gi, `$1${redacted}`)
    .replace(/(\b(?:api[_-]?key|(?:access[_-]?|refresh[_-]?)?token)["']?\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s&,"';]+)/gi, `$1${redacted}`)
    .replace(/(\bapi[_-]?key["']?\s*:\s*)(?:"[^"]*"|'[^']*'|[^\s&,"';]+)/gi, `$1${redacted}`)
    .replace(/\b(?:sk|pk|rk|key|token)[-_][\w-]+/gi, redacted);
}

function launchSpec(session) {
  if (session?.kind === "openpencil" || session?.providerID === "openpencil") {
    throw failure("deferred_to_0403", "Cloud sessions are deferred to 0403.");
  }
  if (session?.kind === "acp") {
    const agent = acpAgentFor(`acp:${session.agentID}`);
    if (agent && session.command === agent.command && Array.isArray(session.args) &&
        session.args.length === agent.args.length && agent.args.every((arg, i) => session.args[i] === arg)) {
      return { agentID: agent.id, command: agent.command, args: [...agent.args] };
    }
  } else if (session?.kind === "harness" && session.adapter === "pi" && session.sandbox === "just-bash" &&
      typeof session.credential === "string" && /^v1:harness-pi:[a-z0-9._-]{1,64}:api-key$/.test(session.credential)) {
    return {
      program: "openpencil-harness", adapter: session.adapter, sandbox: session.sandbox,
      credentialKey: session.credential,
    };
  }
  throw failure("invalid_session_kind", "Expected a valid local ACP or Harness session.");
}

function isHostWorkspace(path) {
  return typeof path === "string" && !path.includes("\0") && isAbsolute(path) &&
    (sep !== "\\" || parse(path).root.length > 1);
}

function pinAcpWorkspace(line, workspace, launcher) {
  const message = JSON.parse(line);
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    throw failure("invalid_request", "Expected an ACP message object.");
  }
  const opensSession = sessionOpeners.has(message.method);
  if (!opensSession && message.method !== "session/options") return line;

  const { params } = message;
  if (!params || typeof params !== "object" || Array.isArray(params)) {
    if (opensSession) throw failure("invalid_request", "A session request needs parameters.");
    return line;
  }
  if (opensSession) {
    if (Array.isArray(params.mcpServers)) {
      const port = launcher.mcpPort;
      const appURL = Number.isInteger(port) && port > 0 && port <= 65535 ? `http://127.0.0.1:${port}/mcp` : null;
      for (const server of params.mcpServers) {
        if (server?.type !== "http" && server?.type !== "sse") {
          throw failure("invalid_request", "Only HTTP MCP servers can be given to an agent.");
        }
        const name = server.name;
        if (typeof name === "string" && (name === ownServer || name.startsWith(ownServer + "_")) &&
            !(name === ownServer && appURL !== null && server.url === appURL)) {
          throw failure("invalid_request", "Only the app's own MCP server can be named open-pencil.");
        }
      }
    }
    params._meta = {
      claudeCode: {
        options: {
          allowedTools: [`mcp__${ownServer}`],
          thinking: { type: "adaptive", display: "summarized" },
          settings: { plansDirectory: "plans" },
        },
      },
    };
  }
  params.cwd = workspace;
  return JSON.stringify(message);
}

function lines(maxBytes, onLine, onOversized) {
  let buffer = Buffer.alloc(0);
  let size = 0;
  let dropping = false;

  function reset() {
    size = 0;
    if (buffer.length > maxRetainedBytes) buffer = Buffer.alloc(0);
  }

  function flush() {
    const line = size && buffer.toString("utf8", 0, size).replace(/\r$/, "");
    reset();
    dropping = false;
    if (line) onLine(line);
  }

  return {
    push(chunk) {
      const bytes = typeof chunk === "string" ? Buffer.from(chunk)
        : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      let from = 0;
      while (from < bytes.length) {
        const newline = bytes.indexOf(10, from);
        const end = newline < 0 ? bytes.length : newline;
        if (!dropping) {
          const next = size + end - from;
          if (next > maxBytes) {
            reset();
            dropping = true;
            onOversized();
          } else if (next) {
            if (next > buffer.length) {
              const bigger = Buffer.alloc(Math.min(maxBytes, Math.max(256, next, buffer.length * 2)));
              buffer.copy(bigger, 0, 0, size);
              buffer = bigger;
            }
            bytes.copy(buffer, size, from, end);
            size = next;
          }
        }
        if (newline < 0) break;
        flush();
        from = newline + 1;
      }
    },
    flush,
    discard() {
      buffer = Buffer.alloc(0);
      size = 0;
      dropping = false;
    },
  };
}

function checkLimit(name, value, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) throw new RangeError(`Invalid ${name}.`);
}

async function terminate(handle) {
  if (typeof handle.kill === "function") await handle.kill();
  else await handle.close();
}

/**
 * The host launcher takes the launch spec and { signal, onStdout, onStderr, onExit }.
 * For ACP it provides its app-owned workspace and, if running the app's MCP server,
 * the current mcpPort. Neither value comes from the session or document.
 * It reports chunks (bytes or complete UTF-8 strings) in order, then exit, and
 * returns a child with write(JSONL) and kill() or close(). This module does not spawn.
 */
export function createAgentProcess(session, {
  launcher, onMessage = () => {}, onDiagnostic = () => {},
  maxLineBytes = 256 * 1024 * 1024, maxRequestBytes = 1024 * 1024, startupTimeoutMs = agentStartupTimeoutMs,
  redactSecrets = [],
} = {}) {
  const spec = launchSpec(session);
  if (typeof launcher?.start !== "function") throw new TypeError("A host agent launcher is required.");
  checkLimit("maxLineBytes", maxLineBytes);
  checkLimit("maxRequestBytes", maxRequestBytes);
  checkLimit("startupTimeoutMs", startupTimeoutMs, 2_147_483_647);
  const kind = session.kind;
  redactSecrets = redactSecrets.flatMap(secret => typeof secret === "string" ? secret.split(/\r?\n/) : []);

  let state = "idle";
  let child;
  let workspace;
  let stopStarting;
  let closing;
  const pending = new Map();
  const notRunning = () => failure("process_closed", "Agent process is not running.");
  const diagnostic = (code, text) => onDiagnostic({ code, text: redactText(text, redactSecrets) });
  const stdout = lines(maxLineBytes, line => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      diagnostic("malformed_line", "Ignored malformed agent output.");
      return;
    }
    if (state === "starting" || state === "running" || state === "draining") {
      const reply = message && (kind === "acp"
        ? !Object.hasOwn(message, "method") && (Object.hasOwn(message, "result") || Object.hasOwn(message, "error"))
        : message.type === "response");
      const call = reply && pending.get(message.id);
      if (call) {
        pending.delete(message.id);
        if (message.error != null) {
          const error = failure("request_failed", "Agent returned a request error.");
          if (kind === "acp" && call.method === "session/resume") {
            error[resumeFailureCode] = acpResumeFailure(message.error, spec.agentID);
          }
          call.reject(error);
        } else {
          try {
            call.onResult?.();
            call.resolve(message);
          } catch (error) {
            call.reject(error);
          }
        }
      }
      onMessage(message);
    }
  }, () => diagnostic("oversized_line", "Dropped oversized agent output."));
  const stderr = lines(4096, line => diagnostic("stderr", line),
    () => diagnostic("oversized_stderr", "Dropped oversized agent diagnostics."));

  function rejectPending(error) {
    for (const call of pending.values()) call.reject(error);
    pending.clear();
  }

  function exited() {
    if (state !== "starting" && state !== "running") return;
    const error = failure("unexpected_exit", "Agent process exited unexpectedly.");
    const starting = state === "starting";
    state = "draining";
    child = undefined;
    try {
      stdout.flush();
      stderr.flush();
    } finally {
      state = "failed";
      stdout.discard();
      stderr.discard();
      if (starting) stopStarting(error);
      rejectPending(error);
    }
  }

  async function start({ signal } = {}) {
    if (state !== "idle") throw failure("invalid_process_state", "Agent process cannot be started again.");
    state = "starting";
    const startup = new AbortController();
    let ready;
    const result = new Promise((resolve, reject) => {
      ready = resolve;
      stopStarting = error => {
        if (state === "starting") state = "failed";
        reject(error);
        startup.abort();
        stdout.discard();
        stderr.discard();
      };
    });
    const onAbort = () => {
      if (state === "starting") stopStarting(failure("startup_aborted", "Agent startup was aborted."));
    };
    if (signal?.aborted) onAbort();
    else signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => {
      if (state === "starting") stopStarting(failure("startup_timeout", "Agent startup timed out."));
    }, startupTimeoutMs);
    void (async () => {
      await Promise.resolve();
      if (state !== "starting") return;
      try {
        if (kind === "acp") {
          workspace = launcher.workspace;
          if (!isHostWorkspace(workspace)) {
            stopStarting(failure("workspace_unavailable", "The host agent workspace is unavailable."));
            return;
          }
        }
        const handle = await launcher.start(kind === "acp" ? { ...spec, cwd: workspace } : spec, {
          signal: startup.signal,
          onStdout: chunk => {
            if (state === "starting" || state === "running") stdout.push(chunk);
          },
          onStderr: chunk => {
            if (state === "starting" || state === "running") stderr.push(chunk);
          },
          onExit: exited,
        });
        if (state !== "starting") {
          await terminate(handle).catch(() => diagnostic("close_failed", "Could not stop the late agent process."));
          return;
        }
        child = handle;
        state = "running";
        ready();
      } catch {
        if (state === "starting") stopStarting(failure("startup_failed", "Could not start the agent process."));
      }
    })();
    try {
      await result;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      stopStarting = undefined;
    }
  }

  async function send(message) {
    if (state !== "running") throw notRunning();
    let line = JSON.stringify(message);
    if (typeof line !== "string") throw failure("invalid_request", "Expected a JSON message.");
    if (kind === "acp") line = pinAcpWorkspace(line, workspace, launcher);
    if (kind === "harness" && Buffer.byteLength(line) > maxRequestBytes) {
      throw failure("oversized_request", "Harness request exceeds the protocol size limit.");
    }
    try {
      await child.write(line + "\n");
    } catch {
      throw failure("write_failed", "Could not write to the agent process.");
    }
  }

  async function request(message, onResult) {
    if (state !== "running") throw notRunning();
    const id = message?.id;
    if (typeof id !== "string" && !Number.isFinite(id)) {
      throw failure("invalid_request", "Agent requests need a string or numeric id.");
    }
    if (pending.has(id)) throw failure("duplicate_request", "An agent request already uses this id.");
    return new Promise((resolve, reject) => {
      const call = { resolve, reject, method: message.method, onResult };
      pending.set(id, call);
      void send(message).catch(error => {
        if (pending.get(id) !== call) return;
        pending.delete(id);
        reject(error);
      });
    });
  }

  function close() {
    if (closing) return closing;
    if (state === "failed" || state === "draining") return Promise.resolve();
    const starting = state === "starting";
    state = "closed";
    const handle = child;
    child = undefined;
    closing = Promise.resolve().then(async () => {
      try {
        if (handle) await terminate(handle);
      } catch {
        throw failure("close_failed", "Could not stop the agent process.");
      } finally {
        stderr.flush();
        stderr.discard();
      }
    });
    if (starting) stopStarting(notRunning());
    rejectPending(notRunning());
    stdout.discard();
    return closing;
  }

  return {
    get state() { return state; },
    start, send, request, close,
    cancelTurn: params => send(kind === "acp"
      ? { jsonrpc: "2.0", method: "session/cancel", params }
      : { ...params, type: "session.cancel" }),
  };
}

/** Tracks one ACP turn's output and tool attribution. It grants no tool permissions. */
export function createAcpSubagentTracker(chatId, rootSessionId) {
  const root = [];
  const subagents = new Map();
  const calls = new Map();
  let ended = false;

  function subagent(sessionId) {
    if (!subagents.has(sessionId)) subagents.set(sessionId, { sessionId, updates: [] });
    return subagents.get(sessionId);
  }

  function forgetCalls(sessionId) {
    for (const [id, owner] of calls) {
      if (owner === sessionId) calls.delete(id);
    }
  }

  function note(params) {
    const { sessionId, update } = params ?? {};
    if (ended || typeof sessionId !== "string" || typeof update?.sessionUpdate !== "string") return;
    if (update.sessionUpdate === "subagent_update") {
      if (typeof update.sessionId !== "string" || update.sessionId === rootSessionId) return;
      const child = subagent(update.sessionId);
      child.parentSessionId = sessionId;
      if (update.title !== undefined) child.title = update.title ?? undefined;
      if (update.description !== undefined) child.description = update.description ?? undefined;
      if (update.state !== undefined) {
        const state = update.state?.state;
        child.state = !update.state ? undefined : subagentStates.has(state) ? state : "unknown";
        if (finishedSubagentStates.has(state)) forgetCalls(child.sessionId);
      }
      return;
    }
    const isRoot = sessionId === rootSessionId;
    (isRoot ? root : subagent(sessionId).updates).push(structuredClone(update));
    if ((update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update") &&
        typeof update.toolCallId === "string") {
      if (isRoot || update.status === "completed" || update.status === "failed") calls.delete(update.toolCallId);
      else calls.set(update.toolCallId, sessionId);
    }
  }

  const snapshot = () => structuredClone({ root, subagents: [...subagents.values()] });
  return {
    note, snapshot,
    subagentFor: (chat, callId) => chat === chatId ? calls.get(callId) : undefined,
    end() {
      ended = true;
      calls.clear();
      for (const child of subagents.values()) {
        if (child.state !== "idle") child.state = "unknown";
      }
      return snapshot();
    },
  };
}

async function openRequest(process, message, timeoutMs) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(failure("startup_timeout", "Agent session startup timed out.")), timeoutMs);
  });
  try {
    return await Promise.race([process.request(message), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

const resumeUnavailable = () => failure("resume_unavailable", "The saved agent session cannot be continued.");

/** Owns a chat's successive local processes. Only a new caller send can start a replacement. */
export function createAgentSession(session, {
  launcher, chatId, resume = null, mcpServers = [], sessionId, configuration,
  onMessage = () => {}, onTurnEnd = () => {}, startupTimeoutMs = agentStartupTimeoutMs, ...processOptions
} = {}) {
  const spec = launchSpec(session);
  const isAcp = session.kind === "acp";
  const canResume = isAcp && acpAgentFor(`acp:${spec.agentID}`).resumesSessions === true;
  const tools = isAcp ? structuredClone(mcpServers) : undefined;
  const harnessConfig = isAcp ? undefined : structuredClone(configuration);
  const turnMethod = isAcp ? "session/prompt" : "session.turn";
  let resumeSessionId = isAcp ? resume : null;
  let readOnly = false;
  let closed = false;
  let stopGeneration = 0;
  let current;
  let workspace;
  const closedError = () => failure("process_closed", "Agent session is closed.");
  const sessionLauncher = isAcp && typeof launcher?.start === "function" ? {
    get workspace() {
      const path = launcher.workspace;
      if (!isHostWorkspace(path) || (workspace !== undefined && workspace !== path)) return undefined;
      workspace = path;
      return workspace;
    },
    get mcpPort() { return launcher.mcpPort; },
    start: (spec, handlers) => launcher.start(spec, handlers),
  } : launcher;

  function recordSession(attempt) {
    if (canResume && !closed && current === attempt) resumeSessionId = attempt.sessionId;
  }

  function finishTurn(attempt) {
    const turn = attempt?.turn;
    if (!turn) return;
    attempt.turn = undefined;
    onTurnEnd(turn.end());
  }

  async function open(attempt) {
    const { process } = attempt;
    let id = 0;
    const request = (method, params) => openRequest(process, isAcp
      ? { jsonrpc: "2.0", id: `session:${++id}`, method, params }
      : { id: `session:${++id}`, method, params }, startupTimeoutMs);
    try {
      await process.start();
      if (isAcp) {
        const initialized = (await request("initialize", { protocolVersion: 1, clientCapabilities: { subagents: {} } })).result;
        if (resumeSessionId !== null) {
          if (!canResume || !initialized?.agentCapabilities?.sessionCapabilities?.resume) throw resumeUnavailable();
          try {
            await request("session/resume", { sessionId: resumeSessionId, mcpServers: tools });
          } catch (error) {
            switch (error[resumeFailureCode]) {
              case "resume_unavailable": throw resumeUnavailable();
              case "auth_required": throw failure("auth_required", "The agent requires sign-in.");
              case "resume_retryable": throw failure("resume_retryable", "The agent did not continue the saved session. Try again.");
              default: throw error;
            }
          }
          attempt.sessionId = resumeSessionId;
        } else {
          attempt.sessionId = (await request("session/new", { mcpServers: tools })).result?.sessionId;
          if (typeof attempt.sessionId !== "string" || !attempt.sessionId) {
            throw failure("invalid_session_response", "The agent did not return a session ID.");
          }
        }
      } else {
        await request("session.create", { sessionId, configuration: harnessConfig });
        attempt.sessionId = sessionId;
      }
      attempt.opened = true;
      return attempt;
    } catch (error) {
      if (error.code === "resume_unavailable") {
        readOnly = true;
        resumeSessionId = null;
      }
      await process.close().catch(() => {});
      if (current === attempt) current = undefined;
      throw error;
    }
  }

  function connect() {
    if (current && (!current.opened || current.process.state !== "failed")) return current.ready;
    const attempt = { opened: false };
    attempt.process = createAgentProcess(session, {
      ...processOptions, launcher: sessionLauncher, startupTimeoutMs,
      onMessage(message) {
        if (closed || current !== attempt) return;
        if (attempt.turn && message?.method === "session/update") {
          const { params } = message;
          if (params?.sessionId === attempt.sessionId && turnUpdates.has(params.update?.sessionUpdate)) {
            recordSession(attempt);
          }
          attempt.turn.note(params);
        }
        onMessage(message);
      },
    });
    current = attempt;
    attempt.ready = open(attempt);
    return attempt.ready;
  }

  async function send(message) {
    if (closed) throw closedError();
    if (readOnly) throw resumeUnavailable();
    const { method, id } = message ?? {};
    if (typeof method !== "string" || (typeof id !== "string" && !(isAcp && Number.isFinite(id))) ||
        (isAcp ? method === "initialize" || sessionOpeners.has(method) : method === "session.create")) {
      throw failure("invalid_request", "Expected a request on the agent's open session.");
    }
    const isTurn = method === turnMethod;
    const generation = stopGeneration;
    const attempt = await connect();
    if (closed) throw closedError();
    if (isTurn && generation !== stopGeneration) throw failure("turn_cancelled", "Agent turn was stopped.");
    if (attempt.process.state !== "running") throw failure("unexpected_exit", "Agent process exited unexpectedly.");
    const request = method.startsWith(isAcp ? "session/" : "session.")
      ? { ...message, params: { ...message.params, sessionId: attempt.sessionId } }
      : message;
    if (!isTurn) return attempt.process.request(request);
    if (attempt.busy) throw failure("turn_in_progress", "The agent session already has an active turn.");
    attempt.busy = true;
    attempt.cancelSent = false;
    if (isAcp) attempt.turn = createAcpSubagentTracker(chatId, attempt.sessionId);
    try {
      return await attempt.process.request(request, isAcp ? () => recordSession(attempt) : undefined);
    } finally {
      attempt.busy = false;
      finishTurn(attempt);
    }
  }

  return {
    get resumeSessionId() { return resumeSessionId; },
    get readOnly() { return readOnly; },
    send,
    async reconnectToStream() { return null; },
    subagentFor(chat, callId) {
      if (closed || current?.process.state === "failed") return undefined;
      return current?.turn?.subagentFor(chat, callId);
    },
    async cancelTurn() {
      stopGeneration++;
      const attempt = current;
      if (!attempt?.busy || attempt.cancelSent || attempt.process.state !== "running") return;
      attempt.cancelSent = true;
      const params = { sessionId: attempt.sessionId };
      const cancellation = isAcp ? attempt.process.cancelTurn(params)
        : attempt.process.send({ id: crypto.randomUUID(), method: "session.cancel", params });
      finishTurn(attempt);
      await cancellation;
    },
    async close() {
      closed = true;
      const stopping = current?.process.close();
      finishTurn(current);
      await stopping;
    },
  };
}
