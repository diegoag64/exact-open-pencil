import { drawableEffects } from "./layer-effects.mjs";
import { drawableFill } from "./shader-fills.mjs";
import { createAutomationHost } from "./automation.mjs";
import { attachBrowserAutomationTransport } from "./automation-browser.mjs";
import { createPortRoomTransport } from "./room-port.mjs";
import { randomGuestColor } from "./room-info.mjs";
import { openYjsRoom } from "./yjs-room.mjs";
import { liveReplies } from "@open-pencil/scene-graph/comments";
import { darkenForContrast } from "@open-pencil/scene-graph/color";
import { createAgentHost } from "./agent-host.mjs";
import { editDiagnostic } from "./diagnostics-tool.mjs";

// One worker owns the loaded graph, the editor and its original archive.
// Queue requests from startup, including while Taffy initializes.
let queue = import("./fig-document.mjs").then(module => {
  // A local widget has no access to the editor's persisted font cache.
  if (self.name !== "pencil-widget") module.keepOnlineFonts();
  return module;
});
const waiting = new Set();
let fontList = 0;
const consents = new Map();
const transports = new Set();
const automationHosts = new Map();
let automationTab, automationClosed = false;
let exportAbort;
let activeRoom;

function enqueueRoomEvent(action) {
  queue = queue.then(module => {
    try { action(); }
    catch (error) { console.error("[Collab]", error); }
    return module;
  });
}

function leaveRoom() {
  activeRoom?.room.leave();
}

// PersonAvatar uses the first peer color for guest comments without an author color.
function pinFill(color = { r: 0.96, g: 0.26, b: 0.21 }) {
  const { r, g, b } = darkenForContrast({ ...color, a: 1 });
  return `rgb(${[r, g, b].map(channel => Math.floor(channel * 255)).join(" ")})`;
}

function attachRoom(module, { roomId, seed, guestName }, port) {
  const session = module.automationSession();
  if (!session || !port || activeRoom) throw Error("Cannot attach room to this document");
  const binding = { publish, documentChanged, includeComments: true };
  function documentChanged(deletedIds = []) {
    if (activeRoom !== binding) return;
    binding.includeComments = true;
    self.postMessage({ roomChanged: true, deletedIds });
    publish();
  }
  function publish() {
    if (binding.pending) return;
    binding.pending = true;
    queueMicrotask(() => {
      binding.pending = false;
      if (activeRoom !== binding) return;
      const { room } = binding;
      const roomState = { roomId, hasDocument: room.hasDocument(), peers: room.getPeers(),
        following: room.getFollowingPeerId() };
      // Cursor and viewport updates must not re-send the document's threads.
      if (binding.includeComments) {
        const threads = room.getComments({ includeResolved: true, numbered: true });
        binding.hasAnchors = threads.some(thread => thread.nodeId);
        roomState.comments = threads.map(thread => ({
          id: thread.id, pageId: thread.pageId, author: thread.author, text: thread.text, resolved: thread.resolved,
          number: thread.number, createdAt: thread.createdAt, pageName: thread.pageName, nodeName: thread.nodeName,
          displayPageName: thread.displayPageName,
          ...room.commentPosition(thread), fill: pinFill(thread.authorColor),
          replies: liveReplies(thread).map(({ id, author, text }) => ({ id, author, text })),
        }));
        binding.includeComments = false;
      }
      self.postMessage({ roomState });
    });
  }
  binding.room = openYjsRoom({
    roomId, session, seed, guestColor: randomGuestColor(), joinRoom: () => createPortRoomTransport(port, enqueueRoomEvent),
    onPresenceChange: publish,
    // Local layer edits already refresh the canvas but can also move anchored threads.
    onLocalEdit() {
      if (!binding.hasAnchors) return;
      binding.includeComments = true;
      publish();
    },
    onDocumentChange: documentChanged,
    onFollowViewport: roomViewport => self.postMessage({ roomViewport }),
    onLeave: () => {
      if (activeRoom !== binding) return;
      activeRoom = undefined;
      port.close();
      self.postMessage({ roomState: { roomId, left: true } });
    },
  });
  activeRoom = binding;
  binding.room.setGuestName(guestName);
  publish();
}

const roomActions = {
  roomSetGuestName: (room, data) => room.setGuestName(data.name),
  roomSetCursor: (room, data) => room.setCursor(data.point, data.pageId),
  roomSetViewport: (room, data) => room.setViewport(data.viewport, data.pageId,
    { localInteraction: false, selection: data.selection }),
  roomFollowPeer: (room, data) => room.followPeer(data.peerId),
  roomUnfollow: room => room.unfollow(),
  roomSetBackgrounded: (room, data) => room.setBackgrounded(data.backgrounded),
};
let agentHost, agentClosed = false;

function requestConsent({ clientName, origin, target, access }, { signal }) {
  if (signal.aborted || automationClosed) return { approved: false };
  const id = crypto.randomUUID();
  return new Promise(resolve => {
    const finish = decision => {
      consents.delete(id);
      signal.removeEventListener("abort", abort);
      resolve(decision);
    };
    const abort = () => {
      finish({ approved: false });
      self.postMessage({ automationConsentCancelled: id });
    };
    signal.addEventListener("abort", abort, { once: true });
    consents.set(id, finish);
    self.postMessage({ automationConsent: { id, clientName, origin, ...target, access } });
  });
}

function attachAutomation(module, { origin, tabId, allowedOrigins }, port) {
  const session = module.automationSession();
  if (!session || automationClosed || (automationTab && automationTab !== tabId)) return port.close();
  automationTab = tabId;
  const allowed = allowedOrigins.includes(origin) ? origin : null;
  if (!automationHosts.has(allowed)) {
    const host = createAutomationHost({ allowedOrigins: allowed === null ? [] : [allowed], requestConsent });
    const unregister = allowed === null ? null : host.registerSession(session);
    automationHosts.set(allowed, {
      unregister,
      host: { ...host, route: (...args) => {
        const reply = queue.then(async () => {
          if (!module.canRunAutomation()) return { ok: false, error: { code: "busy" } };
          const revision = session.ready().revision;
          const result = await host.route(...args);
          if (session.ready().revision !== revision) self.postMessage({ automationChanged: true });
          return result.error?.code === "forbidden" ? { ok: false, error: { code: "insufficient_access" } } : result;
        });
        queue = reply.then(() => module, () => module);
        return reply;
      } },
    });
  }
  const { doc: docId, incarnation } = session.ready();
  const transport = attachBrowserAutomationTransport({
    host: automationHosts.get(allowed).host, target: { docId, incarnation, tabId }, port, origin, tabId,
  });
  transports.add(transport);
  port.addEventListener("close", () => transports.delete(transport), { once: true });
}

function enqueue(work) {
  const done = queue.then(async module => {
    await work(module);
    return module;
  });
  queue = done.catch(() => import("./fig-document.mjs"));
  return done;
}

function attachAgent(module, port) {
  const views = !agentClosed && module.agentViews();
  if (!views) return port.close();
  agentHost ??= createAgentHost({
    ...views, enqueue,
    ready: module.canRunAutomation,
    publish: state => self.postMessage({ agentState: state }),
    toolCompleted: outcome => self.postMessage({ agentTool: editDiagnostic(outcome) }),
    changed: () => self.postMessage({ agentChanged: true }),
  });
  agentHost.connect(port);
}

// Controls that arrive before the provider attaches wait behind it.
function controlAgent({ action, prompt, replyId }) {
  const run = () => agentHost?.control(action, prompt, replyId)
    .catch(error => console.warn("Could not control the agent", error));
  if (agentHost) run();
  // Do not return the control to the queue it is waiting on.
  else enqueue(() => { run(); });
}

self.onmessage = ({ data, ports }) => {
  if (Object.hasOwn(roomActions, data.op)) {
    queue = queue.then(async module => {
      if (activeRoom?.room.roomId === data.roomId) {
        try {
          await roomActions[data.op](activeRoom.room, data);
          if (activeRoom) {
            if (data.op === "roomSetBackgrounded" && !data.backgrounded) activeRoom.room.setGuestName(data.name);
            if (["roomFollowPeer", "roomUnfollow", "roomSetBackgrounded"].includes(data.op)) activeRoom.publish();
          }
        } catch (error) { console.error("[Collab]", error); }
      }
      return module;
    });
    return;
  }
  if (data.roomClose) {
    enqueueRoomEvent(() => {
      try { leaveRoom(); }
      finally { self.postMessage({ roomClosed: true }); }
    });
    return;
  }
  if (data.agentAttach && ports[0]) {
    enqueue(module => attachAgent(module, ports[0])).catch(error => {
      ports[0].close();
      console.warn("Could not attach an agent", error);
    });
    return;
  }
  if (data.agentControl) {
    controlAgent(data.agentControl);
    return;
  }
  if (data.agentClose) {
    agentClosed = true;
    agentHost?.close();
    self.postMessage({ agentClosed: true });
    return;
  }
  if (data.automationAttach && ports[0]) {
    const attached = queue.then(module => {
      attachAutomation(module, data.automationAttach, ports[0]);
      return module;
    });
    queue = attached.catch(error => {
      ports[0].close();
      console.warn("Could not attach automation", error);
      return import("./fig-document.mjs");
    });
    return;
  }
  if (data.automationConsentReply) {
    const { id, decision } = data.automationConsentReply;
    consents.get(id)?.(decision);
    return;
  }
  if (data.automationClose) {
    automationClosed = true;
    for (const transport of transports) transport.close();
    transports.clear();
    for (const { unregister } of automationHosts.values()) unregister?.();
    automationHosts.clear();
    self.postMessage({ automationClosed: true });
    return;
  }
  if (data.stopOnlineFonts) {
    // Ahead of the queue. Requests sent earlier must not turn them on again.
    for (const request of waiting) request.onlineFonts = false;
    self.dispatchEvent(new Event("stoponlinefonts"));
    return;
  }
  if (data.cancelExport) {
    // Ahead of the queue, like the opt-out above, so that it reaches the export in progress.
    exportAbort?.abort();
    return;
  }
  if (data.op === "export") {
    exportAbort = new AbortController();
    data.signal = exportAbort.signal;
    if (data.cancelled) exportAbort.abort();
  }
  waiting.add(data);
  queue = queue.then(
    async (module) => {
      try {
        if (data.op === "roomAddComment" || data.op === "roomMoveComment" ||
            data.op === "roomResolveComment" || data.op === "roomReopenComment" ||
            data.op === "roomDeleteComment" || data.op === "roomDeleteReply") {
          waiting.delete(data);
          if (!activeRoom || activeRoom.room.roomId !== data.roomId) throw Error("Room changed");
          module.editRoomComment(activeRoom.room, data);
          activeRoom.documentChanged();
          self.postMessage({ result: true });
          return module;
        }
        if (data.op === "roomAttach" || data.op === "roomLeave") {
          waiting.delete(data);
          if (data.op === "roomAttach") attachRoom(module, data, ports[0]);
          else leaveRoom();
          self.postMessage({ result: true });
          return module;
        }
        if ((data.fontList ?? 0) !== fontList) {
          await module.useBrowserFonts(data.fontList ?? 0);
          fontList = data.fontList ?? 0;
        }
        // An opt-out can arrive while the page supplies its installed list.
        // Keep this request cancellable until dispatch consumes the setting.
        waiting.delete(data);
        const result = await module.dispatch(data, pageRasterizer(data.effectInput), progress => self.postMessage({ progress }));
        if (data.op === "prepareVectorizeImage" && result) {
          self.postMessage({ result }, [result.pngBytes.buffer]);
        } else self.postMessage({ result });
      } catch (error) {
        waiting.delete(data);
        if (data.op === "roomAttach") ports[0]?.close();
        self.postMessage({ error: error.message, unsupportedPage: error instanceof module.UnsupportedPage });
      }
      return module;
    },
    (error) => {
      waiting.delete(data);
      self.postMessage({ error: error.message });
      throw error;
    },
  );
};

// Request only listed shaders and settings, and Core-rendered layer pixels.
// Imported textures and URLs never reach the browser renderer. Keep saved
// frames on unsupported hosts and bound the time spent preparing a page.
function pageRasterizer(effectInput) {
  let deadline;
  return {
    effectInput,
    render(preset, { width, height }, input) {
      const { components, ...rest } = preset;
      if (!(input ? effectInput && drawableEffects(preset) : drawableFill(preset)) || Object.keys(rest).length ||
          ![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 2048)) return null;
      deadline ??= performance.now() + 5000;
      const remaining = deadline - performance.now();
      if (remaining <= 0) return null;
      return new Promise(resolve => {
        const { port1, port2 } = new MessageChannel();
        const finish = bytes => {
          clearTimeout(timer);
          port1.close();
          if (!bytes) deadline = 0;
          resolve(bytes);
        };
        const timer = setTimeout(() => finish(null), remaining);
        port1.onmessage = event => finish(event.data);
        self.postMessage({ procedural: { components, width, height, input } }, [port2]);
      });
    },
  };
}
