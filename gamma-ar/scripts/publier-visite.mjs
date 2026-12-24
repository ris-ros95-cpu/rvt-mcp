/**
 * Prépare un dossier à mettre en ligne avec UNE visite, ou avec l'outil de relevé, sans le reste de Repère.
 * Usage : node scripts/publier-visite.mjs <dossier de la visite> <sortie>
 *         node scripts/publier-visite.mjs --releve <sortie>
 * La visite n'a pas besoin d'être dans le dépôt : un lieu réel n'a rien à y faire, il est public.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { readVisite } from "../src/visite-points.js";

const [source, sortie] = process.argv.slice(2);
if (!source || !sortie) {
  console.error("Usage : node scripts/publier-visite.mjs <dossier de la visite | --releve> <sortie>");
  process.exit(1);
}
const outil = source === "--releve";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const from = path.resolve(source);
const out = path.resolve(sortie);
const visite = outil ? { points: [] } : readVisite(JSON.parse(readFileSync(path.join(from, "visite.json"), "utf8")));
const shots = visite.releve ? visite.releve.pieces.flatMap((p) => [p, ...(p.autres || [])]) : visite.points;
const photos = [...new Set(shots.map((p) => p.photo).filter(Boolean))];
const flat = (f) => path.basename(f);
if (new Set(photos.map(flat)).size < photos.length) {
  console.error("Deux photos différentes portent le même nom. Renomme-les.");
  process.exit(1);
}
const files = [visite.modele, ...photos].filter(Boolean);
const missing = files.filter((f) => !existsSync(path.join(from, f)));
if (missing.length) {
  console.error(`Fichiers absents : ${missing.join(", ")}`);
  process.exit(1);
}
if (existsSync(out) && readdirSync(out).length && !existsSync(path.join(out, "visites")) && !existsSync(path.join(out, "visite.html"))) {
  console.error("Le dossier de sortie contient autre chose qu'une visite. Choisis-en un vide.");
  process.exit(1);
}
rmSync(out, { recursive: true, force: true });
await build({
  root,
  configFile: false,
  logLevel: "warn",
  base: "./",
  publicDir: false,
  build: { target: "es2022", outDir: out, emptyOutDir: true, chunkSizeWarningLimit: 900, rollupOptions: { input: (outil ? ["releve.html", "visite.html"] : ["visite.html"]).map((f) => path.join(root, f)) } },
});
// Le lecteur choisit toujours le woff2 latin, le reste ne sert à rien ici.
for (const f of readdirSync(path.join(out, "assets"))) if (/\.woff$|(cyrillic|greek|vietnamese).*\.woff2$/.test(f)) rmSync(path.join(out, "assets", f));
if (outil) renameSync(path.join(out, "releve.html"), path.join(out, "index.html"));
else {
  const page = readFileSync(path.join(out, "visite.html"), "utf8");
  rmSync(path.join(out, "visite.html"));
  const title = visite.nom.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  writeFileSync(
    path.join(out, "index.html"),
    page.replace('<html lang="fr">', '<html lang="fr" data-visite="lieu">').replace(/<title>.*?<\/title>/, () => `<title>${title}</title>`),
  );
  const target = path.join(out, "visites/lieu");
  mkdirSync(target, { recursive: true });
  for (const f of photos) cpSync(path.join(from, f), path.join(target, flat(f)));
  const json = JSON.parse(readFileSync(path.join(from, "visite.json"), "utf8"));
  for (const p of json.releve?.pieces || []) for (const s of [p, ...(p.autres || [])]) if (s.photo) s.photo = flat(s.photo);
  if (visite.modele) {
    // Sur un lien public, claude.ai ne sert pas les .glb aux visiteurs. Le JSON passe.
    json.modele = "modele.json";
    writeFileSync(path.join(target, "modele.json"), JSON.stringify({ glb: readFileSync(path.join(from, visite.modele)).toString("base64") }));
  }
  writeFileSync(path.join(target, "visite.json"), JSON.stringify(json));
}
if (existsSync(path.join(root, "public/icon.svg"))) cpSync(path.join(root, "public/icon.svg"), path.join(out, "icon.svg"));

const all = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) statSync(path.join(dir, f)).isDirectory() ? walk(path.join(dir, f)) : all.push(path.join(dir, f));
})(out);
console.log(`${photos.length} photos, ${all.length} fichiers, ${(all.reduce((n, f) => n + statSync(f).size, 0) / 1e6).toFixed(1)} Mo`);
for (const f of all) console.log(path.relative(out, f));
