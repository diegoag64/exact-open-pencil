import { fontManager, installedFamilies, headReader, loadInstalledFace, readInstalledFaces } from "@open-pencil/core/text";
import { normalizeFontFamily } from "@open-pencil/scene-graph/font-style";

// The Mac host lists font files and reads their bytes. Core reads the names and
// picks the face, as in OpenPencil's desktop app. A file that cannot be read is
// tried again the next time a font is needed, up to three times.
const known = new Map(), tries = new Map(), absent = new Set();
let every;
const catalog = new Map(), refreshed = new Set();

// Publish the same names Core reads from the files the host already
// listed. A targeted lookup must not trigger an all-font scan.
function rememberFamilies(faces) {
  let changed = false;
  for (const entry of installedFamilies(faces.filter(face => face.drawable))) {
    const prior = catalog.get(entry.family);
    if (!refreshed.has(entry.family) || !prior || prior.faces.length < entry.faces.length) {
      refreshed.add(entry.family);
      catalog.set(entry.family, entry);
      changed = true;
    }
  }
  if (changed) fontManager.setHostFontCatalog([...catalog.values()]);
}

async function list(family) {
  const response = await fetch("fonts" + (family === undefined ? "" : "?family=" + encodeURIComponent(family)));
  return response.json();
}

async function read(file, from, length) {
  if (length === 0) return new Uint8Array();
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
    if (failed) tries.set(file.path, (tries.get(file.path) ?? 0) + 1);
    const again = failed && tries.get(file.path) < 3;
    if (again) known.delete(file.path);
    return { faces, again };
  });
  known.set(file.path, found);
  return found;
}

async function filesFaces(files) {
  const read = await Promise.all(files.map(facesOf));
  return { faces: read.flatMap(({ faces }) => faces), again: read.some(({ again }) => again) };
}

function everyFace() {
  every ??= list().then(filesFaces).then(found => {
    rememberFamilies(found.faces);
    if (found.again) every = undefined;
    return found;
  }, error => { every = undefined; throw error; });
  return every;
}

async function data({ file, face }) {
  return { data: await read(file, 0, file.size), index: face.index };
}

// List the fonts again, in case one was installed since.
export function forgetInstalledFonts() {
  every = undefined;
  // Core keeps already loaded fonts. Preserve their menus until the next
  // lookup replaces the metadata, even if that lookup finds fewer faces.
  for (const found of [known, tries, absent, refreshed]) found.clear();
}

export async function loadInstalledFont(family, style = "Regular") {
  const key = family + "|" + style;
  if (absent.has(key)) return null;
  const names = [...new Set([family, normalizeFontFamily(family)])];
  const listed = await filesFaces((await Promise.all(names.map(list))).flat());
  rememberFamilies(listed.faces);
  const font = await loadInstalledFace(listed.faces, family, style, data);
  if (font) return font;
  // A font can name itself apart from the family macOS lists it under.
  const all = await everyFace();
  const found = await loadInstalledFace(all.faces, family, style, data);
  // Core asks again for every layer that names a font the Mac does not have.
  if (!found && !listed.again && !all.again) absent.add(key);
  return found;
}
