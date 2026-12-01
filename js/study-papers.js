// study-papers.js — each student's own old papers, stored ONLY in this browser (IndexedDB).
// One database per user id, so papers are private to that student and never uploaded to any server.
const wrap = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = (t) => new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });

export function openPapers(uid) {
  const dbp = new Promise((res, rej) => {
    const r = indexedDB.open("studyPapers_" + uid, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("meta", { keyPath: "id" }); r.result.createObjectStore("blobs"); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const tx = async (stores, mode) => (await dbp).transaction(stores, mode);
  return {
    async list() { return wrap((await tx("meta", "readonly")).objectStore("meta").getAll()); },
    async add(file, meta) {
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      const t = await tx(["meta", "blobs"], "readwrite");
      t.objectStore("blobs").put(file, id);
      t.objectStore("meta").put({ id, ...meta, name: file.name, type: file.type, size: file.size, ts: Date.now() });
      await done(t); return id;
    },
    async blob(id) { return wrap((await tx("blobs", "readonly")).objectStore("blobs").get(id)); },
    async remove(id) {
      const t = await tx(["meta", "blobs"], "readwrite");
      t.objectStore("meta").delete(id); t.objectStore("blobs").delete(id);
      await done(t);
    }
  };
}
// Ask the browser not to auto-evict the files when storage is low
export const keepSafe = () => { try { navigator.storage?.persist?.(); } catch (e) { /* ignore */ } };
