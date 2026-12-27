import { StorageError, versionOf } from "./storage.mjs";

const records = "records";

function same(a, b) {
  return a === null || b === null ? a === b :
    a.byteLength === b.byteLength && a.every((byte, i) => byte === b[i]);
}

export function indexedDbStorage(name, factory = globalThis.indexedDB) {
  let opened;

  function database() {
    return opened ??= new Promise((resolve, reject) => {
      const request = factory.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(records);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); opened = undefined; };
        resolve(db);
      };
      request.onerror = () => { opened = undefined; reject(request.error); };
    });
  }

  // Resolve only after commit, so a reply never precedes the durable write.
  async function transaction(mode, start) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(records, mode, { durability: "strict" });
      let result, failure;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure ?? tx.error ?? Error("Write cancelled"));
      start(tx.objectStore(records), value => { result = value; }, error => { failure = error; tx.abort(); });
    });
  }

  const get = id => transaction("readonly", (store, done) => {
    const request = store.get(id);
    request.onsuccess = () => done(request.result ?? null);
  });

  return {
    read: get,
    get,
    put: (id, bytes) => transaction("readwrite", store => { store.put(bytes, id); }),
    remove: id => transaction("readwrite", store => { store.delete(id); }),
    keys: () => transaction("readonly", (store, done) => {
      const request = store.getAllKeys();
      request.onsuccess = () => done(request.result);
    }),
    async replace(id, expected, bytes) {
      const previous = await get(id);
      if (await versionOf(previous) !== expected) throw new StorageError("conflict");
      // Hashing cannot run inside the transaction. Compare the hashed bytes there instead.
      await transaction("readwrite", (store, _, fail) => {
        const request = store.get(id);
        request.onsuccess = () => {
          if (same(request.result ?? null, previous)) store.put(bytes, id);
          else fail(new StorageError("conflict"));
        };
      });
    },
  };
}
