const DB_NAME = "repere";
const DB_VERSION = 1;

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of ["models", "notes", "align", "meta"]) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function request(store, mode, fn) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const result = fn(tx.objectStore(store));
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error);
      }),
  );
}

function get(store, key) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store, "readonly");
        const req = tx.objectStore(store).get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error);
      }),
  );
}

function put(store, key, value) {
  return request(store, "readwrite", (s) => s.put(value, key));
}

export function saveModel(id, record) {
  return put("models", id, record);
}

export function loadModel(id) {
  return get("models", id);
}

export function saveNotes(modelId, notes) {
  return put("notes", modelId, notes);
}

export function loadNotes(modelId) {
  return get("notes", modelId).then((v) => v || []);
}

export function saveAlignment(modelId, alignment) {
  return put("align", modelId, alignment);
}

export function loadAlignment(modelId) {
  return get("align", modelId);
}

export function saveMeta(key, value) {
  return put("meta", key, value);
}

export function loadMeta(key) {
  return get("meta", key);
}

export async function fingerprint(buffer) {
  const digest = await crypto.subtle.digest("SHA-1", buffer);
  return [...new Uint8Array(digest)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}
