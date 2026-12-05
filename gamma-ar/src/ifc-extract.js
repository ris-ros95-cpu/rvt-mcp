/**
 * Reads an IFC buffer into plain data: no Three.js here, so it runs in a worker.
 * Geometry is copied out of wasm, then the model is closed.
 */
import { categoryFor } from "./categories.js";

function unwrap(node) {
  if (node == null) return "";
  if (typeof node === "string" || typeof node === "number" || typeof node === "boolean") return node;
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

function typeCode(ifcApi, name) {
  try {
    return ifcApi.GetTypeCodeFromName(name);
  } catch {
    return null;
  }
}

function indexProperties(ifcApi, modelID) {
  const map = new Map();
  const relType = typeCode(ifcApi, "IFCRELDEFINESBYPROPERTIES");
  if (relType == null) return map;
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
      const items = [].concat(def.HasProperties || []).concat(def.Quantities || []);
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

/** Storeys (IfcBuildingStorey) and which element sits on which storey. */
function indexStoreys(ifcApi, modelID) {
  const storeys = [];
  const storeyIds = new Set();
  const storeyType = typeCode(ifcApi, "IFCBUILDINGSTOREY");
  if (storeyType != null) {
    const ids = ifcApi.GetLineIDsWithType(modelID, storeyType);
    for (let i = 0; i < ids.size(); i++) {
      const id = ids.get(i);
      let line;
      try {
        line = ifcApi.GetLine(modelID, id);
      } catch {
        continue;
      }
      const elevation = Number(unwrap(line.Elevation));
      storeys.push({
        id,
        name: readScalar(ifcApi, line.Name) || `Niveau ${id}`,
        elevation: Number.isFinite(elevation) ? elevation : null,
      });
      storeyIds.add(id);
    }
    ids.delete?.();
  }
  const storeyOf = new Map();
  const relType = typeCode(ifcApi, "IFCRELCONTAINEDINSPATIALSTRUCTURE");
  if (relType != null && storeys.length) {
    const byId = new Map(storeys.map((s) => [s.id, s.name]));
    const rels = ifcApi.GetLineIDsWithType(modelID, relType);
    for (let i = 0; i < rels.size(); i++) {
      let rel;
      try {
        rel = ifcApi.GetLine(modelID, rels.get(i));
      } catch {
        continue;
      }
      const structure = refId(rel.RelatingStructure);
      if (!storeyIds.has(structure)) continue;
      for (const related of rel.RelatedElements || []) {
        const id = refId(related);
        if (id != null) storeyOf.set(id, byId.get(structure));
      }
    }
    rels.delete?.();
    // Spaces hang off the storey by aggregation (IfcRelAggregates), not by containment.
    const aggType = typeCode(ifcApi, "IFCRELAGGREGATES");
    if (aggType != null) {
      const aggs = ifcApi.GetLineIDsWithType(modelID, aggType);
      for (let i = 0; i < aggs.size(); i++) {
        let rel;
        try {
          rel = ifcApi.GetLine(modelID, aggs.get(i));
        } catch {
          continue;
        }
        const parent = refId(rel.RelatingObject);
        if (!storeyIds.has(parent)) continue;
        for (const related of rel.RelatedObjects || []) {
          const id = refId(related);
          if (id != null && !storeyOf.has(id)) storeyOf.set(id, byId.get(parent));
        }
      }
      aggs.delete?.();
    }
  }
  storeys.sort((a, b) => (a.elevation ?? 0) - (b.elevation ?? 0));
  return { storeys, storeyOf };
}

export function pickProp(props, pattern) {
  for (const [key, value] of Object.entries(props)) {
    if (pattern.test(key)) return value;
  }
  return "";
}

/**
 * Returns { storeys, geometries, elements, total }.
 * geometries: { [id]: { positions, normals, index } } (typed arrays, transferable).
 * elements: meta + meshes[{ geometryId, matrix, color: [r, g, b] | null }].
 */
export function extractIfc(ifcApi, bytes, { onProgress } = {}) {
  const modelID = ifcApi.OpenModel(bytes);
  if (modelID < 0) throw new Error("IFC illisible");
  const geometries = {};
  const elements = [];
  try {
    const propsById = indexProperties(ifcApi, modelID);
    const { storeys, storeyOf } = indexStoreys(ifcApi, modelID);
    const seen = new Set();
    const handle = (flatMesh) => {
      const expressID = flatMesh.expressID;
      if (seen.has(expressID)) return;
      seen.add(expressID);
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
      const meshes = [];
      const placed = flatMesh.geometries;
      for (let i = 0; i < placed.size(); i++) {
        const item = placed.get(i);
        if (item.color && item.color.w < 0.02) continue;
        const geometryId = item.geometryExpressID;
        if (!(geometryId in geometries)) {
          const ifcGeom = ifcApi.GetGeometry(modelID, geometryId);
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
            geometries[geometryId] = { positions, normals, index: new Uint32Array(rawIndex) };
          } finally {
            ifcGeom.delete?.();
          }
        }
        if (!(geometryId in geometries)) continue;
        const c = item.color;
        const color = c ? [c.x, c.y, c.z] : null;
        meshes.push({ geometryId, matrix: Array.from(item.flatTransformation), color });
      }
      if (meshes.length) {
        elements.push({
          expressID,
          name,
          typeName,
          objectType,
          tag,
          globalId,
          category,
          props,
          storey: storeyOf.get(expressID) || null,
          isSpace: typeName.toUpperCase() === "IFCSPACE",
          meshes,
        });
      }
      flatMesh.delete?.();
    };
    ifcApi.StreamAllMeshes(modelID, (flatMesh, index, total) => {
      onProgress?.(index, total);
      handle(flatMesh);
    });
    // web-ifc's stream skips IfcSpace: read those one by one.
    const spaceType = typeCode(ifcApi, "IFCSPACE");
    if (spaceType != null) {
      const spaceIds = ifcApi.GetLineIDsWithType(modelID, spaceType);
      for (let i = 0; i < spaceIds.size(); i++) {
        const id = spaceIds.get(i);
        if (seen.has(id)) continue;
        try {
          handle(ifcApi.GetFlatMesh(modelID, id));
        } catch {
          /* space without a readable shape */
        }
      }
      spaceIds.delete?.();
    }
    if (!elements.length) throw new Error("Aucune géométrie dans ce IFC");
    return { storeys, geometries, elements, total: elements.length };
  } finally {
    ifcApi.CloseModel(modelID);
  }
}
