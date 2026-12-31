import { diagnosticErrorDetails as describe } from "@/app/diagnostics/error";
import { scrubDiagnosticText } from "@/app/diagnostics/scrub";
import { createCanvasId } from "@/app/storage/id";

export { describeDiagnosticError, isInternalError } from "@/app/diagnostics/error";

// One run per page, without mounting the reference recovery service.
export const recoverySessionId = createCanvasId();

export function diagnosticErrorDetails(error) {
  const details = describe(error);
  // Other bundles can throw ACP errors with a different constructor.
  if (details.errorName === "RequestError") {
    details.message = null;
    details.stack = null;
  }
  // Custom errors can put caller-controlled text in either metadata field.
  details.errorName = scrubDiagnosticText(details.errorName).slice(0, 100);
  if (details.errorCode) details.errorCode = scrubDiagnosticText(details.errorCode).slice(0, 100);
  return details;
}
