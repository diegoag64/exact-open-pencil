// Each document owns a private WebKit page and its own runtime.ts cache.
const bridge = window.webkit.messageHandlers.runtimeDiagnostics;
let knownNames = [];

export function observeRuntime(recordRuntimeError) {
  async function report(event) {
    try {
      // Ask the host before reading the thrown value or touching the cache.
      const names = await bridge.postMessage({ op: "check" });
      if (!Array.isArray(names)) return;
      knownNames = names;
      if (event.type === "unhandledrejection") return recordRuntimeError(event.reason, "rejection");
      if (!(event instanceof ErrorEvent)) return;
      if (event.error == null && event.message === "ResizeObserver loop completed with undelivered notifications.") return;
      recordRuntimeError(event.error ?? event.message, "window");
    } catch { /* A thrown object may have throwing getters, or the host may have closed. */ }
  }
  window.addEventListener("error", report);
  window.addEventListener("unhandledrejection", report);
}

// Messages and stacks are useful for distinguishing repeats only inside WebKit.
export function recordDiagnostic({ attributes: { source, errorName, errorCode } }) {
  bridge.postMessage({
    op: "record", source,
    errorName: knownNames.includes(errorName) ? errorName : "Error",
    errorCode: /^(?:[0-9]|1[0-9]|2[0-5])$/.test(errorCode) ? errorCode : null,
  }).catch(() => {});
}
