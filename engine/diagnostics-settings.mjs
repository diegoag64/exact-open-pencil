// Synchronous settings for the pinned local recorder, without Vue or sharing.
export const diagnosticsKey = "open-pencil:diagnostics-enabled";
export const retentionKey = "open-pencil:diagnostics-retention";
const minimum = 50;
const maximum = 20000;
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

// The pinned AI recorder gates model usage separately from local failures.
export function isUsageEnabled() {
  return false;
}

// Let other open settings panels re-read the log after a commit. Keep the
// channel shared within this page so it doesn't receive its own notifications.
export let diagnosticsChanges;
try {
  if (typeof window !== "undefined") diagnosticsChanges = new BroadcastChannel("pencil.diagnostics");
} catch { /* Window focus still refreshes settings when messaging is unavailable. */ }

// Reserve a turn as soon as the recorder accepts a write, before waiting
// for this tab's queue. A clear in another tab must follow accepted writes.
export function queueDiagnostics(previous, operation) {
  const run = () => previous.then(operation).then(() => {
    try { diagnosticsChanges?.postMessage(null); }
    catch { /* Notification failure must not turn a committed write into a failed one. */ }
  });
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request("open-pencil-diagnostics", run) : run();
}

export function getDiagnosticsRetention() {
  try {
    const value = localStorage.getItem(retentionKey);
    if (value?.trim() && Number.isFinite(Number(value)))
      return Math.min(maximum, Math.max(minimum, Math.round(Number(value))));
  } catch { /* Keep the default bound. */ }
  return 500;
}

export function setDiagnosticsRetention(value) {
  const count = Number(value);
  if (!/^\d+$/.test(value) || count < minimum || count > maximum) return "invalid";
  try {
    localStorage.setItem(retentionKey, String(count));
    return count;
  } catch {
    return "unavailable";
  }
}
