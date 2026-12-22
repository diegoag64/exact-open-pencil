export async function rectangleX(): Promise<number> {
  const bytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
  if (bytes.length !== 8) return 100;
  if (typeof WebAssembly === "undefined") return 199;
  const engine = new WebAssembly.Module(bytes);
  return 200 + WebAssembly.Module.exports(engine).length;
}
