// Core's optional remote font providers statically import Node builtins.
// Fail closed if the rectangle suite starts depending on font discovery.
export const providers = {};
export function createUnifont() {
  throw Error("Remote font discovery unavailable in the session worker");
}
