// Loads the pinned app stores over an in-memory localStorage and prints what they read.
import { join } from "node:path";

const [source, entries] = process.argv.slice(2);
const values = new Map(Object.entries(JSON.parse(entries)));
const localStorage = {
  getItem: key => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: key => values.delete(key),
};
globalThis.Storage = class Storage {};
globalThis.localStorage = localStorage;
globalThis.window = { localStorage, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
globalThis.document = { addEventListener() {}, removeEventListener() {}, createElement: () => ({}) };
console.warn = console.error = () => {};

const app = path => import(join(source, "src/app/ai", path));
const { aiModelSettings } = await app("models/store.ts");
const { aiToolOverrides } = await app("tools/preferences.ts");
const { skillPreferences } = await app("skills/preferences.ts");
console.log(JSON.stringify({
  models: aiModelSettings.value,
  tools: aiToolOverrides.value,
  skills: skillPreferences.value,
}));
