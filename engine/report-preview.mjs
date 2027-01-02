import { buildReport } from "@/app/reports/build";
import { email, is, pipe, string } from "valibot";

// Match useReportDialog's field feedback. The builder separately enforces
// the report schema's length limit on the trimmed address.
const addressSchema = pipe(string(), email());
export function invalidReportEmail(input) {
  const value = input.trim();
  return value !== "" && !is(addressSchema, value);
}

// Both hosts take the events from this window's memory. Even scrubbed
// runtime text can quote user data, so project only classified fields.
const fields = new Map([
  ["runtime.error", ["source"]],
  ["document.operation.failed", ["operation", "format", "errorName", "errorCode", "retryable"]],
  ["editor.preparation.finished", ["kind", "outcome", "cancellationReason", "failureCode", "terminalPhase", "durationBucket"]],
  ["chat.stopped", []],
  ["chat.completed", ["finishReason"]],
  ["chat.failed", ["errorName", "errorCode"]],
  ["tool.completed", ["tool", "durationMs", "mutates", "failed", "errorName"]],
]);

export function problemPreview(note, recent, build, email = "") {
  const activity = recent?.filter(event => fields.has(event.name)).map(event => ({
    name: event.name, category: event.category, level: event.level, timestamp: event.timestamp,
    attributes: Object.fromEntries(Object.entries(event.attributes)
      .filter(([key]) => fields.get(event.name).includes(key))),
  }));
  const report = buildReport({ exceptions: null, note, email, activity, attachments: [] }, {
    build: { ...build, version: "0.0.0-exact" },
    installId: null,
  });
  return report ? JSON.stringify(report, null, 2) : "";
}
