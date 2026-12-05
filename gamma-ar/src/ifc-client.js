/** Main-thread side of the IFC worker. Resolves with the plain data from extractIfc. */
export function extractInWorker(buffer, onProgress) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./ifc-worker.js", import.meta.url), { type: "module" });
    const finish = () => worker.terminate();
    worker.onmessage = (event) => {
      const m = event.data;
      if (m.type === "progress") onProgress?.(m.index, m.total);
      else if (m.type === "done") {
        finish();
        resolve(m.data);
      } else if (m.type === "error") {
        finish();
        reject(new Error(m.message));
      }
    };
    worker.onerror = () => {
      finish();
      reject(new Error("Le lecteur IFC a planté. Essaie le script ifc-to-glb sur le bureau."));
    };
    // Copy: the caller keeps its buffer for IndexedDB.
    const copy = buffer.slice(0);
    worker.postMessage({ buffer: copy }, [copy]);
  });
}
