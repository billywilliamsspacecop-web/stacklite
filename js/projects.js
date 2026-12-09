// Saved projects, kept in this browser (IndexedDB), like HueLite's shelf.
//
//   meta   { id, name, created, modified, thumb: Blob|null, info: {objects, colours, bytes} }
//   data   "<id>" -> the project as serialize(project, true) writes it
//
// Listing reads only the small meta records; a project's data is read when it
// is opened. Storage belongs to the address the app was opened from, so the
// play link and the Claude page each keep their own projects.

const DB_NAME = "stacklite";
const DB_VERSION = 1;
let dbPromise = null;

function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains("meta")) d.createObjectStore("meta", { keyPath: "id" });
        if (!d.objectStoreNames.contains("data")) d.createObjectStore("data");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    // ask once to be kept when the browser clears space; it may quietly say no
    navigator.storage?.persist?.().catch(() => {});
  }
  return dbPromise;
}

const done = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

async function tx(stores, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(stores, mode);
    let out;
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error("the browser stopped the save"));
    out = fn(...[stores].flat().map((s) => t.objectStore(s)));
  });
}

export const available = () => typeof indexedDB !== "undefined";
export const newPid = () => "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** Every saved project, newest change first (no project data, just the cards). */
export async function list() {
  const d = await db();
  const all = await done(d.transaction("meta").objectStore("meta").getAll());
  return all.sort((a, b) => (b.modified || 0) - (a.modified || 0));
}

export async function meta(id) {
  const d = await db();
  return done(d.transaction("meta").objectStore("meta").get(id));
}

/** The saved project text, ready for deserialize. */
export async function load(id) {
  const d = await db();
  return done(d.transaction("data").objectStore("data").get(id));
}

/** Save a project: its text, and its card. thumb undefined keeps the old picture. */
export async function save(id, { name, data, thumb, info }) {
  const old = await meta(id);
  const now = Date.now();
  const rec = { id, name: name || old?.name || "Untitled", created: old?.created || now, modified: now,
    thumb: thumb === undefined ? old?.thumb ?? null : thumb, info: { ...(info || old?.info || {}), bytes: data.length } };
  await tx(["meta", "data"], "readwrite", (m, d) => { m.put(rec); d.put(data, id); });
  return rec;
}

export async function rename(id, name) {
  const rec = await meta(id);
  if (!rec) return;
  rec.name = name;
  await tx("meta", "readwrite", (m) => m.put(rec));
}

/** A copy under a new id, named "… copy". Returns the new card. */
export async function duplicate(id, name) {
  const [rec, data] = await Promise.all([meta(id), load(id)]);
  if (!rec || data == null) throw new Error("that project is gone");
  const nid = newPid(), now = Date.now();
  const copy = { ...rec, id: nid, name: name || rec.name + " copy", created: now, modified: now };
  await tx(["meta", "data"], "readwrite", (m, d) => { m.put(copy); d.put(data, nid); });
  return copy;
}

export async function remove(id) {
  await tx(["meta", "data"], "readwrite", (m, d) => { m.delete(id); d.delete(id); });
}

/** How much this browser has given the app, when it says. */
export async function usage() {
  try { const e = await navigator.storage?.estimate?.(); return e ? { used: e.usage || 0, quota: e.quota || 0 } : null; } catch { return null; }
}
