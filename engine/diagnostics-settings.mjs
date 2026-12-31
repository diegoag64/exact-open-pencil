// Synchronous settings for the pinned local recorder, without Vue or sharing.
export const diagnosticsKey = "open-pencil:diagnostics-enabled";
let preferenceFailed = false;

export function diagnosticsState() {
  if (preferenceFailed) return "unavailable";
  try {
    const value = localStorage.getItem(diagnosticsKey);
    return value === null || value === "true" ? "on" : "off";
  } catch {
    return "unavailable";
  }
}

export function setDiagnostics(enabled) {
  try {
    localStorage.setItem(diagnosticsKey, String(enabled));
    preferenceFailed = false;
  } catch {
    // Keep recording off in this page even if the old preference is still on disk.
    preferenceFailed = true;
  }
  return diagnosticsState();
}

export function isDiagnosticsEnabled() {
  // Another window can turn recording off before its storage event arrives.
  return diagnosticsState() === "on";
}

// Reserve a turn as soon as the recorder accepts a write, before waiting
// for this tab's queue. A clear in another tab must follow accepted writes.
export function queueDiagnostics(previous, operation) {
  const run = () => previous.then(operation);
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request("open-pencil-diagnostics", run) : run();
}

export function getDiagnosticsRetention() {
  try {
    const value = localStorage.getItem("open-pencil:diagnostics-retention");
    if (value?.trim() && Number.isFinite(Number(value)))
      return Math.min(20000, Math.max(50, Math.round(Number(value))));
  } catch { /* Keep the default bound. */ }
  return 500;
}
