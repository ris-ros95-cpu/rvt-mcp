import "./file-reader-polyfill.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { IfcAPI } from "web-ifc";
import { ELECTRICAL } from "../src/categories.js";
import { ifcToGroup } from "../src/ifc-scene.js";

const [input, output, flag] = process.argv.slice(2);
if (!input || !output) {
  console.error("Usage : node scripts/ifc-to-glb.mjs entree.ifc sortie.glb [--electricite]");
  process.exit(1);
}

const api = new IfcAPI();
await api.Init(undefined, true);
const bytes = new Uint8Array(readFileSync(input));
const group = ifcToGroup(api, bytes, {
  onProgress: (index, total) => {
    if (index % 25 === 0) process.stderr.write(`\r${index + 1}/${total || "?"}`);
  },
});
process.stderr.write("\n");

if (flag === "--electricite") {
  const drop = [];
  group.traverse((object) => {
    if (object.isMesh && !ELECTRICAL.has(object.userData.category)) drop.push(object);
  });
  for (const object of drop) object.parent?.remove(object);
}

const binary = await new GLTFExporter().parseAsync(group, { binary: true });
writeFileSync(output, Buffer.from(binary));
console.log(`${output} (${Buffer.from(binary).length} octets)`);
