import "./file-reader-polyfill.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { SWATCH } from "../src/categories.js";
import { H, parts, points, rooms } from "./appartement-demo.js";

const root = new THREE.Group();
root.name = "Appartement démo";
function add(meta, size, pos) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial({ color: SWATCH[meta.category] }));
  mesh.name = meta.name;
  mesh.position.set(...pos);
  mesh.userData = { ...meta };
  root.add(mesh);
}
for (const part of parts) add(part.meta, part.size, part.pos);
for (const room of rooms) {
  const [x0, x1] = room.x;
  const [z0, z1] = room.z;
  add({ category: "limite", name: room.name, isSpace: true }, [x1 - x0, H, z1 - z0], [(x0 + x1) / 2, H / 2, (z0 + z1) / 2]);
}

const dir = "public/visites/demo";
mkdirSync(dir, { recursive: true });
const binary = await new GLTFExporter().parseAsync(root, { binary: true });
writeFileSync(`${dir}/modele.glb`, Buffer.from(binary));
writeFileSync(
  `${dir}/visite.json`,
  `${JSON.stringify(
    {
      nom: "Appartement démo",
      modele: "modele.glb",
      note: "Photos de synthèse, pas un vrai chantier. Deux erreurs de pose y sont cachées.",
      points: points.map((p) => ({ ...p, y: 0, hauteur: 1.5, photo: `${p.id}.jpg`, angle: 0 })),
    },
    null,
    2,
  )}\n`,
);
console.log(`visite démo : ${parts.length} éléments, ${points.length} points`);
