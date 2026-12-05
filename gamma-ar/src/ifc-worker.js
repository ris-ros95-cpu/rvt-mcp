/// Runs web-ifc off the main thread. Messages: progress | done | error.
import { IfcAPI } from "web-ifc";
import { extractIfc } from "./ifc-extract.js";

let apiPromise = null;
function readyApi() {
  if (!apiPromise) {
    apiPromise = (async () => {
      const api = new IfcAPI();
      api.SetWasmPath("/wasm/", true);
      await api.Init(undefined, true);
      return api;
    })().catch((error) => {
      apiPromise = null;
      throw error;
    });
  }
  return apiPromise;
}

self.onmessage = async (event) => {
  try {
    const api = await readyApi();
    const data = extractIfc(api, new Uint8Array(event.data.buffer), {
      onProgress: (index, total) => self.postMessage({ type: "progress", index, total }),
    });
    const transfer = [];
    for (const g of Object.values(data.geometries)) transfer.push(g.positions.buffer, g.normals.buffer, g.index.buffer);
    self.postMessage({ type: "done", data }, transfer);
  } catch (error) {
    self.postMessage({ type: "error", message: error?.message || "IFC illisible" });
  }
};
