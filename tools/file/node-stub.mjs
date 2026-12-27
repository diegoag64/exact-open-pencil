// unifont's npm provider needs Node. The port never uses it, and a browser
// cannot load these modules.
function unavailable() { throw Error("Unavailable in the browser"); }
export const dirname = unavailable, isAbsolute = unavailable, relative = unavailable;
export const basename = unavailable, parse = unavailable, resolve = unavailable, sep = "/";
export const fileURLToPath = unavailable, pathToFileURL = unavailable;
export const env = {};
