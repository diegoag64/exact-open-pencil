// IndexedDB assigns a fresh key for each copy. Never request write access
// to the file selected by Open. A download can be retried from the shelf.
async function copies(mode, start) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open("pencil-local", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("copies", { autoIncrement: true });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("copies", mode);
      tx.onabort = () => reject(tx.error || Error("Write cancelled"));
      const request = start(tx.objectStore("copies"));
      tx.oncomplete = () => resolve(request.result);
    });
  } finally {
    db.close();
  }
}
export const storeCopy = (file) => copies("readwrite", (store) => store.add(file));
export const getCopy = (key) => copies("readonly", (store) => store.get(key));
export const keys = () => copies("readonly", (store) => store.getAllKeys());
