import assert from "node:assert/strict";
import { test } from "node:test";
import { area, buildParts, fitPose, heightFromMeasure, inside, pointsFromReleve, solveReleve, solveRoom, squareUp, wallLengths } from "./releve.js";

const TAU = Math.PI * 2;
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} au lieu de ${b}`);
/** Pointé exact d'un point du monde vu depuis une photo. */
function shoot([x, y, z], [cx, cz], h, angle = 0) {
  const dx = x - cx;
  const dz = z - cz;
  const u = (((Math.atan2(dz, dx) - angle) / TAU + 0.5) % 1 + 1) % 1;
  return [u, 0.5 - Math.atan2(y - h, Math.hypot(dx, dz)) / Math.PI];
}
/** Deux pièces de part et d'autre d'un mur de 12 cm, photos tournées n'importe comment. */
function flat() {
  const a = { c: [1.5, 1.2], h: 1.5, k: 0.7 };
  const b = { c: [6, 2], h: 1.42, k: -2.1 };
  const A = (p) => shoot(p, a.c, a.h, a.k);
  const B = (p) => shoot(p, b.c, b.h, b.k);
  return {
    epaisseur: 0.12,
    pieces: [
      {
        id: "a", nom: "Séjour", photo: "a.jpg", hauteur: 1.5,
        sol: [[0, 0, 0], [4, 0, 0], [4, 0, 3], [0, 0, 3]].map(A),
        plafond: A([4, 2.4, 3]),
        ouvertures: [{ id: "p1", type: "porte", a: A([4, 0, 1]), b: A([4, 2, 1.9]) }, { id: "f1", type: "fenetre", a: A([1, 0.9, 0]), b: A([2.5, 2.1, 0]) }],
        appareils: [{ categorie: "prise", nom: "Prise", type: "T13", at: A([0, 0.3, 2]) }, { categorie: "luminaire", at: A([2.2, 2.4, 1.5]) }],
        traces: [{ points: [A([0, 2.4, 2]), A([0, 0.3, 2])] }],
        autres: [{ photo: "a2.jpg", hauteur: 1.6, coins: [[1, shoot([4, 0, 0], [3, 2], 1.6, 1.1)], [3, shoot([0, 0, 3], [3, 2], 1.6, 1.1)]] }],
      },
      {
        id: "b", nom: "Chambre", photo: "b.jpg", hauteur: 1.42,
        sol: [[4.12, 0, 0], [4.12, 0, 4], [7.12, 0, 4], [7.12, 0, 0]].map(B),
        hauteurPlafond: 2.4,
        ouvertures: [{ id: "p1", type: "porte", a: B([4.12, 0, 1]), b: B([4.12, 2, 1.9]) }],
      },
    ],
    liens: [[["a", "p1"], ["b", "p1"]]],
  };
}

test("une pièce retrouve ses cotes, sa hauteur et ses ouvertures", () => {
  const room = solveRoom(flat().pieces[0]);
  near(area(room.poly), 12);
  near(room.H, 2.4);
  const [door, win] = room.openings;
  near(door.s1 - door.s0, 0.9);
  near(door.y1, 2);
  near(win.y0, 0.9);
  near(win.y1, 2.1);
  assert.equal(room.devices[0].hit.on, "mur");
  near(room.devices[0].hit.y, 0.3);
  assert.equal(room.devices[1].hit.on, "plafond");
});

test("la deuxième photo d'une pièce se place par deux angles", () => {
  const s = solveRoom(flat().pieces[0]).photos[1];
  near(s.at[0], rotX(1.5, 0.8));
  function rotX(dx, dz) {
    return dx * Math.cos(-0.7) - dz * Math.sin(-0.7);
  }
  near(s.error, 0);
});

test("les pièces s'assemblent par la porte, quel que soit le sens des photos", () => {
  const solved = solveReleve(flat());
  assert.deepEqual(solved.warnings, []);
  near(solved.loop, 0);
  const [a, b, c] = pointsFromReleve(solved);
  near(Math.hypot(b.x - a.x, b.z - a.z), Math.hypot(1.5, 0.8));
  near(Math.hypot(c.x - a.x, c.z - a.z), Math.hypot(4.5, 0.8));
  const parts = buildParts(solved);
  const [s1, s2] = parts.spaces;
  near(s2.surface, 12);
  assert.ok(s2.poly.every((p) => !inside(s1.poly, p)));
  // Murs d'équerre sur les axes.
  s1.poly.forEach((p, i) => {
    const q = s1.poly[(i + 1) % 4];
    assert.ok(Math.min(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])) < 1e-6);
  });
  assert.ok(parts.prisms.some((p) => p.name === "Linteau") && parts.prisms.some((p) => p.name === "Allège"));
  assert.equal(parts.lines.length, 1);
});

test("l'équerrage corrige un pointé imprécis sans redresser un vrai biais", () => {
  const sq = squareUp([[0, 0], [4, 0.05], [3.96, 3], [0.03, 2.95]]);
  const e = (i) => Math.atan2(sq[(i + 1) % 4][1] - sq[i][1], sq[(i + 1) % 4][0] - sq[i][0]);
  near(Math.abs(e(1) - e(0)), Math.PI / 2);
  const biais = squareUp([[0, 0], [4, 0], [3, 3], [0, 3]]);
  near(biais[2][0], 3, 0.05);
});

test("une cote au laser recale la hauteur de l'objectif", () => {
  const piece = { ...flat().pieces[0], hauteur: 1.4 };
  const i = wallLengths(solveRoom(piece)).findIndex((l) => l > 3.5);
  near(heightFromMeasure(piece, i, 4), 1.5);
});

test("une pièce sans lien est posée à côté et signalée", () => {
  const solved = solveReleve({ ...flat(), liens: [] });
  assert.match(solved.warnings[0], /reliée à aucune pièce/);
  assert.throws(() => solveRoom({ nom: "WC", sol: [] }), /trois angles/);
  assert.equal(fitPose([[0, 0]], [[1, 1]]), null);
});

test("un angle caché par un meuble se pointe au plafond", () => {
  const piece = flat().pieces[0];
  const up = shoot([0, 2.4, 0], [1.5, 1.2], 1.5, 0.7);
  const room = solveRoom({ ...piece, sol: [up, ...piece.sol.slice(1)] });
  near(area(room.poly), 12);
  near(room.H, 2.4);
  assert.throws(() => solveRoom({ ...piece, plafond: null, sol: [up, ...piece.sol.slice(1)] }), /hauteur de plafond/);
});
