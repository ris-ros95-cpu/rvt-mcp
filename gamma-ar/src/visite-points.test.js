import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { directionToUV, firstLook, measureText, nearestPoint, nextPoint, pointsFromRooms, readVisite, roomAt, slug } from "./visite-points.js";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} au lieu de ${b}`);

test("photo : le centre regarde l'angle donné, la droite va vers +Z", () => {
  near(directionToUV({ x: 1, y: 0, z: 0 }).u, 0.5);
  near(directionToUV({ x: 0, y: 0, z: 1 }).u, 0.75);
  near(directionToUV({ x: 0, y: 0, z: 1 }, 90).u, 0.5);
  near(directionToUV({ x: 0, y: 1, z: 0 }).v, 1);
});

test("lien de pièce lisible, sans accent", () => {
  assert.equal(slug("Salle d'eau"), "salle-d-eau");
  assert.equal(slug("Séjour et cuisine"), "sejour-et-cuisine");
});

test("avance vers le point le plus proche dans l'axe, jamais à travers un mur", () => {
  const from = { x: 0, y: 0, z: 0 };
  const a = { x: 2, y: 0, z: 0.1 };
  const b = { x: 5, y: 0, z: 0 };
  const back = { x: -1, y: 0, z: 0 };
  const up = { x: 1, y: 3, z: 0 };
  const all = [from, b, a, back, up];
  assert.equal(nextPoint(all, from, 0), a);
  assert.equal(nextPoint(all, from, Math.PI), back);
  assert.equal(nextPoint(all, from, 0, { canReach: (p) => p !== a }), b);
  assert.equal(nextPoint(all, from, Math.PI / 2), null);
});

test("pièces : point au centre, pièce d'un point, premier regard", () => {
  const room = { name: "Chambre", min: { x: 0, y: 0, z: 0 }, max: { x: 4, y: 2.5, z: 2 } };
  const [p] = pointsFromRooms([room]);
  assert.deepEqual([p.id, p.x, p.y, p.z], ["chambre-1", 2, 0, 1]);
  assert.equal(roomAt([room], { x: 1, y: 1, z: 1 }), room);
  assert.equal(roomAt([room], { x: 9, y: 1, z: 1 }), null);
  near(firstLook({ x: 1, z: 0.5 }, room), Math.atan2(1.5, 3));
  near(firstLook({ x: 3, z: 1.5 }, room), Math.atan2(-1.5, -3));
  assert.equal(nearestPoint([p], { x: 9, y: 0, z: 1 }, 2), null);
});

test("visite.json : phrase claire quand il manque quelque chose", () => {
  assert.throws(() => readVisite({}), /modèle/);
  assert.throws(() => readVisite({ modele: "a.glb", points: [{ id: "x" }] }), /position/);
  assert.throws(() => readVisite({ modele: "a.glb", points: [{ id: "x", x: 0, z: 0 }, { id: "x", x: 1, z: 0 }] }), /Deux points/);
  const demo = readVisite(JSON.parse(readFileSync(new URL("../public/visites/demo/visite.json", import.meta.url))));
  assert.equal(demo.points.length, 8);
});

test("mesure : hauteur au premier point, distance au second", () => {
  assert.match(measureText({ x: 0, y: 3.3, z: 0 }, null, 3), /0\.30 m/);
  assert.match(measureText({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 }), /^5\.00 m \(à plat 3\.00 m, en hauteur 4\.00 m\)$/);
});
