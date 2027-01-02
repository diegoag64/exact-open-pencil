// Bundled against the pinned app. The browser runner owns the only HTTP sink.
import { effectScope, nextTick } from "vue";
import { until } from "@vueuse/core";
import { appPreferences, updateSharingPreferences } from "@/app/settings/preferences/store";
import { diagnostics, recordDocumentFailure, recordModelStepCompleted, useDiagnosticsSettings } from "@/app/diagnostics";
import { diagnosticsEnvironment } from "@/app/diagnostics/environment";
import { recordDiagnostic } from "@/app/diagnostics/recorder";
import { useRecentDiagnostics } from "@/app/diagnostics/settings/recent";
import { summarizeDiagnosticEvent } from "@/app/diagnostics/summary";
import { scrubDiagnosticText } from "@/app/diagnostics/scrub";
import { openReportDialog, reportDialogOpen, REPORTS_ENABLED } from "@/app/reports/state";
import { useReportDialog } from "@/app/reports/dialog";
import { offerUsageStatsPrompt, setUsageStatsConsent, trackDocumentFormat, usageStatsPrompt } from "@/app/telemetry";
import { resolveUsageStatsQuestion } from "@/app/telemetry/consent";
import { sharingClient } from "@/app/telemetry/instance";
import { sharingState } from "@/app/telemetry/state";
import { campaigns } from "@/app/campaigns";
import { donate } from "@/app/donation";

const { diagnosticsEnabled, usageEnabled, diagnosticsRetention } = useDiagnosticsSettings();

export { recordChatCompleted, recordChatFailed, recordChatStopped, recordToolCompleted } from "@/app/diagnostics/events/ai";
export { moveDiagnostic } from "diagnostics-tool";
export { recordPreparationOutcome, recordRuntimeError } from "@/app/diagnostics";
export { diagnosticErrorDetails } from "@/app/diagnostics/error";
export { diagnostics, diagnosticsEnabled, recordDocumentFailure };

export async function defaults() {
  await resolveUsageStatsQuestion();
  offerUsageStatsPrompt("welcome");
  return {
    diagnostics: diagnosticsEnabled.value, usage: usageEnabled.value, retention: diagnosticsRetention.value,
    sharing: appPreferences.value.sharing, state: sharingState.value,
    prompt: usageStatsPrompt.value, reports: REPORTS_ENABLED,
  };
}

export async function localLog() {
  const failure = {
    operation: "open", format: "fig", errorName: "TypeError", errorCode: null, retryable: false,
    path: "/home/PRIVATE_PERSON/PRIVATE_DOC.fig",
  };
  const step = {
    provider: "openai", model: "fixture", inputTokens: 8, outputTokens: 2,
    cacheReadTokens: null, cacheWriteTokens: null, prompt: "PRIVATE_CHAT",
  };
  recordDocumentFailure(failure);
  recordModelStepCompleted(step);
  usageEnabled.value = false;
  recordModelStepCompleted({ ...step, model: "PRIVATE_DISABLED" });
  recordDocumentFailure({ ...failure, operation: "save" });
  diagnosticsEnabled.value = false;
  recordDocumentFailure({ ...failure, operation: "export" });
  const log = JSON.parse(await diagnostics.export(diagnosticsEnvironment()));
  const scrubbed = scrubDiagnosticText("PRIVATE_MAIL@example.test https://example.test/?q=PRIVATE_QUERY Bearer PRIVATE_KEY");
  return { log, scrubbed };
}

export async function clearLog() {
  await diagnostics.clear();
  return { recent: diagnostics.recent(), stored: await diagnostics.list(), enabled: diagnosticsEnabled.value };
}

export async function pruneLog() {
  diagnosticsEnabled.value = true;
  for (let timestamp = 1; timestamp <= 52; timestamp++)
    recordDiagnostic({ timestamp, name: "document.operation.failed", category: "document", level: "error" });
  diagnosticsEnabled.value = false;
  diagnosticsRetention.value = 50;
  await diagnostics.prune(diagnosticsRetention.value);
  return [diagnostics.recent(), await diagnostics.list()].map(events => events.map(event => event.timestamp));
}

export async function recentPages() {
  const scope = effectScope();
  try {
    const list = scope.run(() => useRecentDiagnostics(event => event.timestamp, async () => {}));
    await until(list.total).toBe(50, { timeout: 2000, throwOnTimeout: true });
    const page = () => [list.visible.value, list.hasMore.value];
    const first = page();
    list.showMore();
    const second = page();
    list.showMore();
    return [first, second, page()];
  } finally {
    scope.stop();
  }
}

export function expandedEvent(event) {
  const { fields, stack } = summarizeDiagnosticEvent(event, { runtimeError: ({ name }) => name });
  return { fields, stack };
}

export async function filteredPages(entries) {
  await diagnostics.clear();
  diagnosticsRetention.value = 100;
  diagnosticsEnabled.value = true;
  for (const event of entries) recordDiagnostic(event);
  diagnosticsEnabled.value = false;
  const scope = effectScope();
  try {
    const list = scope.run(() => useRecentDiagnostics(event => event.timestamp, async () => {}));
    await until(list.total).toBe(entries.length, { timeout: 5000, throwOnTimeout: true });
    const page = () => [list.visible.value, list.total.value, list.hasMore.value];
    list.showMore();
    const all = page();
    list.level.value = "problems";
    await nextTick();
    const problems = page();
    list.showMore();
    const older = page();
    list.category.value = "ai";
    await nextTick();
    const warnings = page();
    list.category.value = "renderer";
    await nextTick();
    return [list.categories.value, all, problems, older, warnings, page()];
  } finally {
    scope.stop();
  }
}

export async function share({ consent, dailyPing, revoke, regrant }) {
  trackDocumentFormat("document_exported", "fig");
  if (dailyPing !== undefined) updateSharingPreferences({ dailyPing });
  if (consent !== undefined) setUsageStatsConsent(consent, "settings");
  trackDocumentFormat("document_opened", "fig");
  trackDocumentFormat("document_exported", "PRIVATE_DOC.fig");
  donate("settings");
  const initialId = sharingState.value.installId;
  if (revoke) setUsageStatsConsent(false, "settings");
  if (regrant) setUsageStatsConsent(true, "prompt");
  offerUsageStatsPrompt("prompt");
  await sharingClient.sendDailyPing();
  await sharingClient.sendDailyPing();
  await sharingClient.flushUsage();
  return {
    initialId, state: sharingState.value, prompt: usageStatsPrompt.value,
    campaigns: campaigns.value.map(campaign => campaign.id),
  };
}

export function disablePing() {
  updateSharingPreferences({ dailyPing: false });
  return campaigns.value.map(campaign => campaign.id);
}

const dialog = useReportDialog();
export function cancelReport() {
  reportDialogOpen.value = false;
}

export function contact(value) {
  if (value !== undefined) dialog.email.value = value;
  return { email: dialog.email.value, invalid: dialog.emailInvalid.value,
    preview: dialog.preview.value ? JSON.parse(dialog.preview.value) : null };
}

export async function preview() {
  openReportDialog();
  await nextTick();
  const empty = dialog.preview.value;
  dialog.note.value = "  Example problem  ";
  return {
    empty,
    activity: dialog.includeActivity.value, attach: dialog.attachDocument.value,
    preview: JSON.parse(dialog.preview.value),
  };
}

export async function prepare({ activity, attach }) {
  dialog.includeActivity.value = activity;
  dialog.attachDocument.value = attach;
  await nextTick();
  await until(dialog.preparingDocument).toBe(false, { timeout: 2000, throwOnTimeout: true });
  return JSON.parse(dialog.preview.value);
}

export async function send() {
  await dialog.send();
  return dialog.failure.value;
}
