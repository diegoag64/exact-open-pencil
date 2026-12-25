import { headReader, loadInstalledFace, readInstalledFaces } from "@open-pencil/core/text";
import { normalizeFontFamily } from "@open-pencil/scene-graph/font-style";

// The Mac host lists font files and reads their bytes. Core reads the names and
// picks the face, as in OpenPencil's desktop app. A failed read is tried again
// the next time a font is needed.
const known = new Map();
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

function facesOf(file) {
  if (known.has(file.path)) return known.get(file.path);
  let failed = false;
  const reader = headReader({
    size: file.size,
    async read(from, length) {
      // A malformed font can ask for bytes past its end.
      if (from + length > file.size) return null;
      return read(file, from, length).catch(() => { failed = true; return null; });
    },
  });
  const found = readInstalledFaces(reader, face => ({ file, face })).then(faces => {
    if (failed) known.delete(file.path);
    return { faces, failed };
  });
  known.set(file.path, found);
  return found;
}

async function filesFaces(files) {
  const read = await Promise.all(files.map(facesOf));
  return { faces: read.flatMap(({ faces }) => faces), failed: read.some(({ failed }) => failed) };
}

function everyFace() {
  every ??= list().then(filesFaces).then(({ faces, failed }) => {
    if (failed) every = undefined;
    return faces;
  }, error => { every = undefined; throw error; });
  return every;
}

async function data({ file, face }) {
  return { data: await read(file, 0, file.size), index: face.index };
}

export async function loadInstalledFont(family, style = "Regular") {
  const names = [...new Set([family, normalizeFontFamily(family)])];
  const { faces } = await filesFaces((await Promise.all(names.map(list))).flat());
  // A font can name itself apart from the family macOS lists it under.
  return await loadInstalledFace(faces, family, style, data) ??
    loadInstalledFace(await everyFace(), family, style, data);
}
