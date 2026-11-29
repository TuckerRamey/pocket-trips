// Pocket Trips: everything is kept on this device in IndexedDB.
//   entries: destinations and things to do   { id, kind: "place" | "activity", ... }
//   photos:  { id, blob (full size JPEG), thumb (small JPEG), uploaded: bool }
//   kv:      small settings that sync needs   { key, value }
"use strict";
const DB = (() => {
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open("pocket-trips", 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains("entries")) d.createObjectStore("entries", { keyPath: "id" });
        if (!d.objectStoreNames.contains("photos")) d.createObjectStore("photos", { keyPath: "id" });
        if (!d.objectStoreNames.contains("kv")) d.createObjectStore("kv", { keyPath: "key" });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      const s = t.objectStore(store);
      let out;
      const r = fn(s);
      if (r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error("Couldn't save. Is the device full?"));
    });
  }
  const all = (store) => tx(store, "readonly", (s) => s.getAll());
  const get = (store, id) => tx(store, "readonly", (s) => s.get(id));
  const put = (store, rec) => tx(store, "readwrite", (s) => s.put(rec));
  const del = (store, id) => tx(store, "readwrite", (s) => s.delete(id));
  async function putMany(store, recs) {
    if (!recs.length) return;
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, "readwrite");
      const s = t.objectStore(store);
      for (const r of recs) s.put(r);
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error("Couldn't save."));
    });
  }
  async function kvGet(key, dflt) { const r = await get("kv", key); return r ? r.value : dflt; }
  const kvSet = (key, value) => put("kv", { key, value });
  // Ask the browser to keep this data even when the device is low on space.
  async function persist() { try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) { /* ignore */ } return false; }
  return { all, get, put, del, putMany, kvGet, kvSet, persist };
})();
