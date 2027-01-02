import { isInternalError } from "diagnostic-error";

// Classify before crossing the worker boundary. Edit errors can quote the
// document or arguments in their message, stack and even a custom name.
export function editDiagnostic({ tool, durationMs, failed, cause }) {
  const name = tool === "resize" || tool === "update_node" ? tool : "move";
  const attributes = { tool: name, durationMs, mutates: true, failed };
  if (!failed) return { level: "info", attributes };
  if (cause !== undefined) {
    const type = [TypeError, RangeError, ReferenceError, Error].find(Type => cause instanceof Type);
    attributes.errorName = type?.name ?? "UnknownError";
  }
  return { level: isInternalError(cause) ? "error" : "warning", attributes };
}
