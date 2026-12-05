import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { buildIfcGroup } from "./ifc-scene.js";
import { pickProp } from "./ifc-extract.js";

const tri = () => ({
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  index: new Uint32Array([0, 1, 2]),
});

test("IFC data becomes groups: storey, space flag, shared geometry, colour kept", () => {
  const data = {
    storeys: [{ id: 1, name: "RDC", elevation: 0 }],
    geometries: { 7: tri() },
    elements: [
      { expressID: 10, name: "Prise", typeName: "IfcOutlet", objectType: "", tag: "", globalId: "a", category: "prise", props: { Circuit: "C2" }, storey: "RDC", isSpace: false,
        meshes: [{ geometryId: 7, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], color: [1, 0, 0] }] },
      { expressID: 11, name: "Atelier", typeName: "IfcSpace", objectType: "", tag: "", globalId: "b", category: "limite", props: {}, storey: "RDC", isSpace: true,
        meshes: [{ geometryId: 7, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], color: null }] },
    ],
  };
  const root = buildIfcGroup(data);
  assert.equal(root.userData.storeys[0].name, "RDC");
  assert.equal(root.children.length, 2);
  const [prise, space] = root.children;
  assert.equal(prise.userData.circuit, "C2");
  assert.equal(prise.userData.storey, "RDC");
  assert.equal(space.userData.isSpace, true);
  assert.equal(prise.children[0].geometry, space.children[0].geometry, "geometry is shared, not copied");
  assert.equal(prise.children[0].userData.fileColor, new THREE.Color(1, 0, 0).getHex());
  assert.equal(space.children[0].userData.fileColor, new THREE.Color(0xcccccc).getHex());
});

test("missing geometry is refused", () => {
  assert.throws(() => buildIfcGroup({ storeys: [], geometries: {}, elements: [] }), /Aucune géométrie/);
});

test("property lookup by pattern", () => {
  assert.equal(pickProp({ Circuit: "C2", Other: "x" }, /circuit/i), "C2");
  assert.equal(pickProp({}, /circuit/i), "");
});
