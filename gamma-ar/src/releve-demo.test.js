import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { asBuilt, parts, rooms } from "../scripts/appartement-demo.js";
import { buildParts, pointsFromReleve, solveReleve } from "./releve.js";

/**
 * Le relevé de démo a été pointé à l'œil sur les huit photos, sans le plan.
 * On le compare ici à l'appartement qui a servi à faire les photos.
 */
const { releve } = JSON.parse(readFileSync(new URL("../public/visites/releve/visite.json", import.meta.url)));
const truth = JSON.parse(readFileSync(new URL("../public/visites/demo/visite.json", import.meta.url))).points;
const solved = solveReleve(releve);
const found = buildParts(solved);
const shots = pointsFromReleve(solved);
const photo = (p) => p.photo.split("/").pop();
const origin = truth.find((p) => p.photo === photo(shots[0]));
const [ox, oz] = [origin.x - shots[0].x, origin.z - shots[0].z];

test("pièces : cotes à 5 cm, place à 5 cm, hauteur à 3 cm", () => {
  assert.deepEqual(solved.warnings, []);
  for (const room of rooms) {
    const s = found.spaces.find((q) => q.nom === room.name);
    for (const [k, axis, shift] of [[0, "x", ox], [1, "z", oz]]) {
      const v = s.poly.map((p) => p[k] + shift);
      const [a, b] = [Math.min(...v), Math.max(...v)];
      assert.ok(Math.abs(b - a - (room[axis][1] - room[axis][0])) < 0.05, `${room.name} ${axis} : ${(b - a).toFixed(3)} au lieu de ${(room[axis][1] - room[axis][0]).toFixed(3)}`);
      assert.ok(Math.abs(a - room[axis][0]) < 0.05, `${room.name} ${axis} : décalée de ${(a - room[axis][0]).toFixed(3)}`);
    }
    assert.ok(Math.abs(s.H - 2.5) < 0.03, `${room.name} : plafond à ${s.H.toFixed(3)}`);
  }
});

test("photos : retrouvées à 5 cm et 1°", () => {
  for (const p of shots) {
    const t = truth.find((q) => q.photo === photo(p));
    assert.ok(Math.hypot(p.x + ox - t.x, p.z + oz - t.z) < 0.05, `${t.id} à ${Math.hypot(p.x + ox - t.x, p.z + oz - t.z).toFixed(3)} m`);
    assert.ok(Math.abs(p.angle - t.angle) < 1, `${t.id} tournée de ${p.angle.toFixed(2)}°`);
  }
});

test("appareils : posés comme sur les photos, pas comme au plan", () => {
  assert.equal(found.objects.filter((o) => o.category === "prise" && o.etat === "existant").length, parts.filter((p) => p.meta.category === "prise").length - asBuilt.missing.length);
  for (const { meta, pos } of parts.filter((p) => ["prise", "interrupteur", "luminaire"].includes(p.meta.category) && !asBuilt.missing.includes(p.meta.tag))) {
    const [dx, dy, dz] = asBuilt.moved[meta.tag] || [0, 0, 0];
    const d = Math.min(...found.objects.filter((o) => o.category === meta.category).map((o) => Math.hypot(o.at[0] + ox - pos[0] - dx, o.at[1] - pos[1] - dy, o.at[2] + oz - pos[2] - dz)));
    assert.ok(d < (meta.category === "luminaire" ? 0.14 : 0.08), `${meta.name} (${meta.tag}) : ${d.toFixed(3)} m`);
  }
});
