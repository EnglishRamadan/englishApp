// Tiny IndexedDB store for user-provided media files (e.g. an adhkar recording), kept on the device.
const DB = 'coach-files', STORE = 'files';

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function tx(mode, fn) {
  return open().then(db => new Promise((res, rej) => {
    const t = db.transaction(STORE, mode); const st = t.objectStore(STORE);
    const req = fn(st);
    t.oncomplete = () => { db.close(); res(req?.result); };
    t.onerror = () => { db.close(); rej(t.error); };
  }));
}
export const blobStore = {
  put: (key, blob) => tx('readwrite', st => st.put(blob, key)),
  get: (key) => tx('readonly', st => st.get(key)),
  del: (key) => tx('readwrite', st => st.delete(key)),
  available: () => typeof indexedDB !== 'undefined',
};
