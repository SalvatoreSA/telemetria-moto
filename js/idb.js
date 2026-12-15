// Archivio locale: la registrazione in corso e i giri in attesa di essere caricati.
const DB = 'piega', VER = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('chunks')) d.createObjectStore('chunks', { autoIncrement: true });
      if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
      if (!d.objectStoreNames.contains('pending')) d.createObjectStore('pending', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then(d => new Promise((res, rej) => {
    const t = d.transaction(store, mode), s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then(v => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  }));
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const idb = {
  // registrazione in corso: blocchi di campioni salvati ogni pochi secondi
  addChunk: rows => tx('chunks', 'readwrite', s => { s.add(rows); }),
  allChunks: () => tx('chunks', 'readonly', s => req(s.getAll())),
  clearChunks: () => tx('chunks', 'readwrite', s => { s.clear(); }),
  setMeta: (k, v) => tx('meta', 'readwrite', s => { s.put(v, k); }),
  getMeta: k => tx('meta', 'readonly', s => req(s.get(k))),
  delMeta: k => tx('meta', 'readwrite', s => { s.delete(k); }),
  // giri finiti non ancora caricati
  putPending: ride => tx('pending', 'readwrite', s => { s.put(ride); }),
  allPending: () => tx('pending', 'readonly', s => req(s.getAll())),
  delPending: id => tx('pending', 'readwrite', s => { s.delete(id); }),
};
