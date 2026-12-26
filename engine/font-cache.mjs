import { openDB } from "idb";

const items = "items", generation = "cache:generation";
const files = "fonts:files:";

export function createFontCache() {
  let database;
  const open = () => database ??= openDB("open-pencil-fonts", 1, {
    upgrade: db => db.createObjectStore(items),
  }).catch(error => {
    database = undefined;
    throw error;
  });
  async function write(version, key, value) {
    const tx = (await open()).transaction(items, "readwrite");
    const current = await tx.store.get(generation) ?? 0;
    if (version === current) await tx.store.put(value, key);
    await tx.done;
    return version === current;
  }
  const get = async key => (await (await open()).get(items, key)) ?? null;
  return {
    get,
    async version() { return await get(generation) ?? 0; },
    write,
    async clear() {
      const tx = (await open()).transaction(items, "readwrite");
      const current = await tx.store.get(generation) ?? 0;
      await tx.store.clear();
      await tx.store.put(current + 1, generation);
      await tx.done;
    },
    async usage() {
      let count = 0, bytes = 0;
      for (let cursor = await (await open()).transaction(items).store.openCursor(IDBKeyRange.bound(files, files + "￿"));
           cursor; cursor = await cursor.continue()) {
        count++;
        if (ArrayBuffer.isView(cursor.value)) bytes += cursor.value.byteLength;
      }
      return { files: count, bytes };
    },
    async close() {
      const opened = database;
      database = undefined;
      (await opened?.catch(() => null))?.close();
    },
  };
}
