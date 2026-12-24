import * as THREE from "three";
import { area, buildParts } from "./releve.js";

/** Volume vertical sur un contour en plan, faces tournées vers l'extérieur. */
export function prismGeometry(poly, y0, y1) {
  const p = area(poly) < 0 ? [...poly].reverse() : poly;
  const out = [];
  const v = (q, y) => out.push(q[0], y, q[1]);
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length];
    v(a, y0); v(a, y1); v(b, y1);
    v(a, y0); v(b, y1); v(b, y0);
  });
  for (const tri of THREE.ShapeUtils.triangulateShape(p.map((q) => new THREE.Vector2(q[0], q[1])), [])) {
    const [a, b, c] = tri.map((k) => p[k]);
    const [m, n] = area([a, b, c]) > 0 ? [c, b] : [b, c];
    v(a, y1); v(m, y1); v(n, y1);
    v(a, y0); v(n, y0); v(m, y0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
  return g;
}

/** Relevé résolu → même forme qu'un GLB : des maillages avec leurs données, plus les pièces. */
export function sceneFromReleve(solved) {
  const parts = buildParts(solved);
  const group = new THREE.Group();
  const put = (geometry, data) => {
    const mesh = new THREE.Mesh(geometry);
    mesh.userData = data;
    group.add(mesh);
    return mesh;
  };
  for (const { poly, y0, y1, ...data } of parts.prisms) put(prismGeometry(poly, y0, y1), data);
  for (const { at, size, yaw, ...data } of parts.objects) {
    const mesh = put(new THREE.BoxGeometry(...size), { ...data, appareil: true });
    mesh.position.set(...at);
    mesh.rotation.y = -yaw;
  }
  for (const { a, b, ...data } of parts.lines) {
    const from = new THREE.Vector3(...a);
    const to = new THREE.Vector3(...b);
    const d = to.clone().sub(from);
    if (d.length() < 0.01) continue;
    const mesh = put(new THREE.CylinderGeometry(0.012, 0.012, d.length(), 10), { ...data, appareil: true });
    mesh.position.lerpVectors(from, to, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  }
  const rooms = parts.spaces.map((s) => ({
    name: s.nom,
    min: new THREE.Vector3(Math.min(...s.poly.map((p) => p[0])), s.y0, Math.min(...s.poly.map((p) => p[1]))),
    max: new THREE.Vector3(Math.max(...s.poly.map((p) => p[0])), s.y1, Math.max(...s.poly.map((p) => p[1]))),
    poly: s.poly,
    surface: s.surface,
    hauteur: s.H,
    erreur: s.error,
  }));
  return { group, rooms };
}
