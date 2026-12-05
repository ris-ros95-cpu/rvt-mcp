import "./file-reader-polyfill.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { SWATCH } from "../src/categories.js";

const root = new THREE.Group();
root.name = "Atelier démo";
root.userData = { datum: { x: 0, y: 0, z: 0 }, modelName: "Atelier démo" };

function add(meta, size, position) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(size[0], size[1], size[2]),
    new THREE.MeshBasicMaterial({ color: SWATCH[meta.category], side: THREE.DoubleSide }),
  );
  mesh.name = meta.name;
  mesh.userData = { ...meta };
  const group = new THREE.Group();
  group.name = meta.name;
  group.position.set(position[0], position[1], position[2]);
  group.userData = { ...meta };
  group.add(mesh);
  root.add(group);
}

const local = "Atelier";

add({ category: "dalle", name: "Dalle atelier", type: "Dalle", local }, [6, 0.12, 4], [3, -0.06, 2]);
add({ category: "mur", name: "Mur sud — gauche", type: "Cloison", local }, [2.15, 2.6, 0.16], [1.075, 1.3, -0.08]);
add({ category: "mur", name: "Mur sud — droite", type: "Cloison", local }, [2.75, 2.6, 0.16], [4.625, 1.3, -0.08]);
add({ category: "mur", name: "Linteau porte sud", type: "Cloison", local }, [1.1, 0.5, 0.16], [2.7, 2.35, -0.08]);
add({ category: "mur", name: "Mur ouest", type: "Cloison", local }, [0.16, 2.6, 4], [-0.08, 1.3, 2]);
add({ category: "mur", name: "Mur nord", type: "Cloison", local }, [6, 2.6, 0.16], [3, 1.3, 4.08]);
add({ category: "mur", name: "Mur est", type: "Cloison", local }, [0.16, 2.6, 4], [6.08, 1.3, 2]);

add({ category: "limite", name: "Limite sud", type: "Limite de pièce", local }, [6, 0.02, 0.03], [3, 0.02, 0.05]);
add({ category: "limite", name: "Limite nord", type: "Limite de pièce", local }, [6, 0.02, 0.03], [3, 0.02, 3.95]);
add({ category: "limite", name: "Limite ouest", type: "Limite de pièce", local }, [0.03, 0.02, 4], [0.05, 0.02, 2]);
add({ category: "limite", name: "Limite est", type: "Limite de pièce", local }, [0.03, 0.02, 4], [5.95, 0.02, 2]);
add(
  { category: "limite", name: "Point zéro", type: "Origine du plan", local, height: "0.00 m" },
  [0.08, 0.08, 0.08],
  [0.04, 0.04, 0.04],
);

const prise = (name, position) =>
  add(
    { category: "prise", name, type: "T13", circuit: "C2 Prises", local, height: "0.30 m" },
    [0.09, 0.09, 0.04],
    position,
  );
prise("Prise T13 — sud 1", [1, 0.3, 0.02]);
prise("Prise T13 — sud 2", [5, 0.3, 0.02]);
prise("Prise T13 — nord 1", [1.2, 0.3, 3.98]);
prise("Prise T13 — nord 2", [3, 0.3, 3.98]);
prise("Prise T13 — nord 3", [4.8, 0.3, 3.98]);
prise("Prise T13 — est", [5.98, 0.3, 1.6]);

const interrupteur = (name, position) =>
  add(
    { category: "interrupteur", name, type: "Va-et-vient", circuit: "C1 Éclairage", local, height: "1.10 m" },
    [0.08, 0.12, 0.03],
    position,
  );
interrupteur("Interrupteur — porte", [3.55, 1.1, 0.02]);
interrupteur("Interrupteur — ouest", [0.02, 1.1, 0.9]);
interrupteur("Interrupteur — est", [5.98, 1.1, 3.1]);

const spot = (name, x, z) =>
  add(
    { category: "luminaire", name, type: "Spot encastré", circuit: "C1 Éclairage", local, height: "2.55 m" },
    [0.18, 0.04, 0.18],
    [x, 2.55, z],
  );
spot("Spot 1", 1.5, 1.3);
spot("Spot 2", 4.5, 1.3);
spot("Spot 3", 1.5, 2.8);
spot("Spot 4", 4.5, 2.8);
add(
  { category: "luminaire", name: "Suspension atelier", type: "Suspension", circuit: "C1 Éclairage", local, height: "2.20 m" },
  [0.42, 0.06, 0.42],
  [3, 2.2, 2],
);

add(
  { category: "chemin", name: "Chemin de câbles nord", type: "Chemin 200 mm", circuit: "C2 Prises", local, height: "2.42 m" },
  [5.2, 0.08, 0.22],
  [3, 2.42, 3.86],
);
add(
  { category: "tableau", name: "Tableau atelier", type: "TGBT local", circuit: "Arrivée", local, height: "1.45 m" },
  [0.16, 0.9, 0.58],
  [0.1, 1.45, 2.3],
);

const counts = {};
root.traverse((object) => {
  if (object.parent === root && object.userData.category) {
    counts[object.userData.category] = (counts[object.userData.category] || 0) + 1;
  }
});
const expected = { dalle: 1, mur: 6, limite: 5, prise: 6, interrupteur: 3, luminaire: 5, chemin: 1, tableau: 1 };
for (const [key, value] of Object.entries(expected)) {
  if (counts[key] !== value) {
    throw new Error(`Exemple incomplet : ${key} = ${counts[key] ?? 0}, attendu ${value}`);
  }
}

const exporter = new GLTFExporter();
const binary = await exporter.parseAsync(root, { binary: true });
mkdirSync("public/models", { recursive: true });
writeFileSync("public/models/atelier-demo.glb", Buffer.from(binary));
console.log(`atelier-demo.glb (${Buffer.from(binary).length} octets)`);
