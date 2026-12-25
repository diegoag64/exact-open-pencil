import { fontManager, headReader, loadInstalledFace, readInstalledFaces } from "@open-pencil/core/text";
import { normalizeFontFamily } from "@open-pencil/scene-graph/font-style";

// The Mac host lists font files and reads their bytes. Core reads the names and
// picks the face, as in OpenPencil's desktop app.
const faces = new Map();
let every;

async function list(family) {
  const response = await fetch("fonts" + (family === undefined ? "" : "?family=" + encodeURIComponent(family)));
  return response.json();
}

async function read(file, from, length) {
  const response = await fetch(`font?from=${from}&length=${length}&path=${encodeURIComponent(file.path)}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== length) throw Error("Cannot read " + file.path);
  return bytes;
}

async function facesOf(files) {
  const read = await Promise.all(files.map(file => {
    if (!faces.has(file.path)) faces.set(file.path, readInstalledFaces(reader(file), face => ({ file, face })));
    return faces.get(file.path);
  }));
  return read.flat();
}

function reader(file) {
  return headReader({
    size: file.size,
    // A malformed font can ask for bytes past its end.
    read: async (from, length) => from + length > file.size ? null : read(file, from, length),
  });
}

async function data({ file, face }) {
  return { data: await read(file, 0, file.size), index: face.index };
}

async function load(family, style = "Regular") {
  const names = [...new Set([family, normalizeFontFamily(family)])];
  const files = (await Promise.all(names.map(list))).flat();
  // A font can name itself apart from the family macOS lists it under.
  return await loadInstalledFace(await facesOf(files), family, style, data) ??
    loadInstalledFace(await (every ??= list().then(facesOf)), family, style, data);
}

export function useInstalledFonts() {
  fontManager.setFallbackUserAgent(navigator.userAgent);
  fontManager.setHostFontLoader(load);
}
