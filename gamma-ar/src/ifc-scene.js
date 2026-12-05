import * as THREE from "three";
import { categoryFor } from "./categories.js";

function unwrap(node) {
  if (node == null) return "";
  if (typeof node === "string" || typeof node === "number" || typeof node === "boolean") {
    return node;
  }
  if (typeof node === "object" && "value" in node) return unwrap(node.value);
  return "";
}

function refId(node) {
  if (node && typeof node === "object" && typeof node.value === "number") return node.value;
  return null;
}

function readScalar(ifcApi, node) {
  const raw = unwrap(node);
  if (typeof raw === "string" && raw.includes("\\")) {
    try {
      const decoded = ifcApi.DecodeText(raw);
      if (decoded) return String(decoded);
    } catch {
      /* keep the raw STEP text */
    }
  }
  return raw == null ? "" : String(raw);
}

function indexProperties(ifcApi, modelID) {
  const map = new Map();
  let relType;
  try {
    relType = ifcApi.GetTypeCodeFromName("IFCRELDEFINESBYPROPERTIES");
  } catch {
    return map;
  }
  const rels = ifcApi.GetLineIDsWithType(modelID, relType);
  try {
    for (let i = 0; i < rels.size(); i++) {
      let rel;
      try {
        rel = ifcApi.GetLine(modelID, rels.get(i));
      } catch {
        continue;
      }
      const defId = refId(rel.RelatingPropertyDefinition);
      if (defId == null) continue;
      let def;
      try {
        def = ifcApi.GetLine(modelID, defId);
      } catch {
        continue;
      }
      const props = {};
      const items = []
        .concat(def.HasProperties || [])
        .concat(def.Quantities || []);
      for (const item of items) {
        const pid = refId(item);
        if (pid == null) continue;
        let line;
        try {
          line = ifcApi.GetLine(modelID, pid);
        } catch {
          continue;
        }
        const key = readScalar(ifcApi, line.Name);
        const value = readScalar(
          ifcApi,
          line.NominalValue ?? line.LengthValue ?? line.AreaValue ?? line.VolumeValue ?? line.CountValue,
        );
        if (key && value) props[key] = value;
      }
      for (const related of rel.RelatedObjects || []) {
        const id = refId(related);
        if (id == null) continue;
        const bag = map.get(id) || {};
        Object.assign(bag, props);
        map.set(id, bag);
      }
    }
  } finally {
    rels.delete?.();
  }
  return map;
}

function pickProp(props, pattern) {
  for (const [key, value] of Object.entries(props)) {
    if (pattern.test(key)) return value;
  }
  return "";
}

/**
 * Build a Three.js group from an IFC buffer. `ifcApi` must already be Init()'d.
 * Geometry is copied out of wasm, then the model is closed.
 */
export function ifcToGroup(ifcApi, bytes, { onProgress } = {}) {
  const modelID = ifcApi.OpenModel(bytes);
  if (modelID < 0) throw new Error("IFC illisible");

  const propsById = indexProperties(ifcApi, modelID);
  const root = new THREE.Group();
  root.name = "IFC";
  const cache = new Map();

  try {
    ifcApi.StreamAllMeshes(modelID, (flatMesh, index, total) => {
      onProgress?.(index, total);
      const expressID = flatMesh.expressID;
      let typeName = "";
      try {
        typeName = ifcApi.GetNameFromTypeCode(ifcApi.GetLineType(modelID, expressID)) || "";
      } catch {
        typeName = "";
      }

      let name = typeName || `Élément ${expressID}`;
      let objectType = "";
      let tag = "";
      let globalId = "";
      try {
        const line = ifcApi.GetLine(modelID, expressID);
        name = readScalar(ifcApi, line.Name) || name;
        objectType = readScalar(ifcApi, line.ObjectType) || readScalar(ifcApi, line.PredefinedType);
        tag = readScalar(ifcApi, line.Tag);
        globalId = readScalar(ifcApi, line.GlobalId);
      } catch {
        /* geometry without a readable entity */
      }

      const props = propsById.get(expressID) || {};
      const category = categoryFor({ typeName, name, objectType, props });
      const meta = {
        category,
        name,
        type: objectType || typeName,
        tag,
        globalId,
        ifcType: typeName,
        circuit: pickProp(props, /circuit/i),
        local: pickProp(props, /space|local|room|pi[eè]ce/i),
        height: pickProp(props, /height|hauteur|elevation/i),
        props,
        expressID,
      };

      const element = new THREE.Group();
      element.name = name;
      element.userData = meta;

      const placed = flatMesh.geometries;
      for (let i = 0; i < placed.size(); i++) {
        const item = placed.get(i);
        if (item.color && item.color.w < 0.02) continue;
        let geometry = cache.get(item.geometryExpressID);
        if (!geometry) {
          const ifcGeom = ifcApi.GetGeometry(modelID, item.geometryExpressID);
          try {
            const rawVerts = ifcApi.GetVertexArray(ifcGeom.GetVertexData(), ifcGeom.GetVertexDataSize());
            const rawIndex = ifcApi.GetIndexArray(ifcGeom.GetIndexData(), ifcGeom.GetIndexDataSize());
            if (!rawVerts?.length || !rawIndex?.length) continue;
            const verts = new Float32Array(rawVerts);
            const positions = new Float32Array(verts.length / 2);
            const normals = new Float32Array(verts.length / 2);
            for (let v = 0, p = 0; v < verts.length; v += 6, p += 3) {
              positions[p] = verts[v];
              positions[p + 1] = verts[v + 1];
              positions[p + 2] = verts[v + 2];
              normals[p] = verts[v + 3];
              normals[p + 1] = verts[v + 4];
              normals[p + 2] = verts[v + 5];
            }
            geometry = new THREE.BufferGeometry();
            geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
            geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
            geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(rawIndex), 1));
            cache.set(item.geometryExpressID, geometry);
          } finally {
            ifcGeom.delete?.();
          }
        }
        if (!geometry) continue;
        const color = item.color
          ? new THREE.Color(item.color.x, item.color.y, item.color.z)
          : new THREE.Color(0xcccccc);
        const mesh = new THREE.Mesh(geometry);
        mesh.matrixAutoUpdate = false;
        mesh.matrix.fromArray(item.flatTransformation);
        mesh.userData = { ...meta, fileColor: color.getHex() };
        element.add(mesh);
      }

      if (element.children.length) root.add(element);
      flatMesh.delete?.();
      onProgress?.();
    });
  } finally {
    ifcApi.CloseModel(modelID);
  }

  if (!root.children.length) throw new Error("Aucune géométrie dans ce IFC");
  return root;
}
