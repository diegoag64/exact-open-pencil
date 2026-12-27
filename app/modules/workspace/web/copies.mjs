// IndexedDB assigns a fresh key for each copy. Never request write access
// to the file selected by Open. A download can be retried from the shelf.
function isFig(bytes) {
  const head = new TextDecoder().decode(bytes.subarray(0, 8));
  return head.startsWith("PK\u0003\u0004") || head === "fig-kiwi";
}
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
      const tx = mode === "readwrite"
        ? db.transaction("copies", mode, { durability: "strict" })
        : db.transaction("copies", mode);
      tx.onabort = () => reject(tx.error || Error("Write cancelled"));
      const request = start(tx.objectStore("copies"));
      tx.oncomplete = () => resolve(request.result);
    });
  } finally {
    db.close();
  }
}
export async function storeCopy(file) {
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (!isFig(head)) throw new Error("Invalid FIG copy");
  return copies("readwrite", (store) => store.add(file));
}
export const getCopy = (key) => copies("readonly", (store) => store.get(key));
export const keys = () => copies("readonly", (store) => store.getAllKeys());
