import * as THREE from "three";
import { extractIfc, pickProp } from "./ifc-extract.js";

/** Turns the plain data from extractIfc into Three.js objects. Runs on the main thread. */
export function buildIfcGroup(data) {
  const root = new THREE.Group();
  root.name = "IFC";
  root.userData.storeys = data.storeys;
  const cache = new Map();
  const geometryFor = (id) => {
    if (cache.has(id)) return cache.get(id);
    const g = data.geometries[id];
    if (!g) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(g.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(g.normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(g.index, 1));
    cache.set(id, geometry);
    return geometry;
  };

  for (const el of data.elements) {
    const props = el.props;
    const meta = {
      category: el.category,
      name: el.name,
      type: el.objectType || el.typeName,
      tag: el.tag,
      globalId: el.globalId,
      ifcType: el.typeName,
      circuit: pickProp(props, /circuit/i),
      local: pickProp(props, /space|local|room|pi[eè]ce/i),
      height: pickProp(props, /height|hauteur|elevation/i),
      props,
      expressID: el.expressID,
      storey: el.storey,
      isSpace: el.isSpace,
    };
    const element = new THREE.Group();
    element.name = el.name;
    element.userData = meta;
    for (const m of el.meshes) {
      const geometry = geometryFor(m.geometryId);
      if (!geometry) continue;
      const color = m.color ? new THREE.Color(m.color[0], m.color[1], m.color[2]) : new THREE.Color(0xcccccc);
      const mesh = new THREE.Mesh(geometry);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.fromArray(m.matrix);
      mesh.userData = { ...meta, fileColor: color.getHex() };
      element.add(mesh);
    }
    if (element.children.length) root.add(element);
  }
  if (!root.children.length) throw new Error("Aucune géométrie dans ce IFC");
  return root;
}

/** Sync path used by scripts/ifc-to-glb.mjs (Node, no worker). */
export function ifcToGroup(ifcApi, bytes, { onProgress } = {}) {
  return buildIfcGroup(extractIfc(ifcApi, bytes, { onProgress }));
}
