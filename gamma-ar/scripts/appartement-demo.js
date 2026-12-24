/**
 * Appartement inventé pour la démo de la visite. Mètres, Y vers le haut, sol à 0.
 * Données seules : le GLB et les photos de synthèse partent de la même liste.
 */
export const H = 2.5;
const T = 0.15;
export const parts = [];

function add(category, name, size, pos, extra = {}) {
  parts.push({ meta: { category, name, ...extra }, size, pos });
}

/** Mur le long de X ou de Z, avec ouvertures { a, b, y0, y1 } le long de l'axe. */
function wall(name, axis, fixed, from, to, openings = []) {
  const piece = (a, b, y0, y1, n) => {
    if (b - a < 0.001 || y1 - y0 < 0.001) return;
    const size = axis === "x" ? [b - a, y1 - y0, T] : [T, y1 - y0, b - a];
    const pos = axis === "x" ? [(a + b) / 2, (y0 + y1) / 2, fixed] : [fixed, (y0 + y1) / 2, (a + b) / 2];
    add("mur", n ? `${name} (${n})` : name, size, pos, { type: "Mur" });
  };
  let cursor = from;
  let n = 1;
  for (const o of [...openings].sort((p, q) => p.a - q.a)) {
    piece(cursor, o.a, 0, H, n++);
    piece(o.a, o.b, 0, o.y0, n++);
    piece(o.a, o.b, o.y1, H, n++);
    cursor = o.b;
  }
  piece(cursor, to, 0, H, n);
}

const door = (a, b) => ({ a, b, y0: 0, y1: 2.1 });
const e = T / 2;
wall("Façade ouest", "z", 0, -e, 7 + e, [{ a: 1.4, b: 3.4, y0: 0.9, y1: 2.2 }]);
wall("Façade nord", "x", 0, e, 10.2 - e, [door(5.7, 6.6)]);
wall("Façade sud", "x", 7, e, 10.2 - e, [{ a: 1.4, b: 3.9, y0: 0, y1: 2.2 }]);
wall("Façade est", "z", 10.2, -e, 7 + e, [{ a: 1.2, b: 2.8, y0: 0.9, y1: 2.2 }]);
wall("Cloison séjour", "z", 5.4, e, 7 - e, [door(3, 3.95)]);
wall("Cloison chambre et salle d'eau", "z", 6.8, e, 7 - e, [door(1.4, 2.3), door(4.7, 5.55)]);
wall("Cloison entre chambre et salle d'eau", "x", 3.8, 6.8 + e, 10.2 - e);
add("dalle", "Sol", [10.35, 0.2, 7.15], [5.1, -0.1, 3.5], { type: "Dalle" });
add("dalle", "Plafond", [10.35, 0.2, 7.15], [5.1, H + 0.1, 3.5], { type: "Dalle", plafond: true });

/** Direction vers l'intérieur de la pièce, depuis la face du mur. */
const FACE = { "+x": [1, 0], "-x": [-1, 0], "+z": [0, 1], "-z": [0, -1] };

const conduit = (local, circuit, name, size, pos) =>
  add("chemin", name, size, pos, { type: "Tube M20", circuit, local });

/** Boîte apparente contre un mur, avec son tube jusqu'au plafond. */
function box(category, name, type, circuit, local, tag, face, x, y, z, w = 0.08, h = 0.08) {
  const [dx, dz] = FACE[face];
  const d = 0.045;
  const px = x + dx * (e + d / 2);
  const pz = z + dz * (e + d / 2);
  add(category, name, dx ? [d, h, w] : [w, h, d], [px, y, pz], { type, circuit, local, tag });
  conduit(local, circuit, `Tube de ${tag}`, [0.02, H - y - h / 2, 0.02], [x + dx * (e + 0.012), (H + y + h / 2) / 2, z + dz * (e + 0.012)]);
}

const P = (name, circuit, local, tag, face, x, z, y = 0.3, type = "T13") =>
  box("prise", name, type, circuit, local, tag, face, x, y, z);
const I = (name, circuit, local, tag, face, x, z, type = "Schéma 0") =>
  box("interrupteur", name, type, circuit, local, tag, face, x, 1.1, z);

const S = "Séjour et cuisine", C = "Couloir", B = "Chambre", E = "Salle d'eau";
P("Prise séjour ouest 1", "F2 Prises séjour", S, "S-P1", "+x", 0, 0.8);
P("Prise séjour ouest 2", "F2 Prises séjour", S, "S-P2", "+x", 0, 4.6);
P("Prise TV", "F2 Prises séjour", S, "S-P3", "-x", 5.4, 5.6, 0.3, "3 x T13");
P("Prise séjour est", "F2 Prises séjour", S, "S-P4", "-x", 5.4, 2.2);
P("Prise plan de travail 1", "F3 Cuisine", S, "S-P5", "+z", 1.2, 0, 1.15, "3 x T13");
P("Prise plan de travail 2", "F3 Cuisine", S, "S-P6", "+z", 2.6, 0, 1.15, "3 x T13");
P("Raccordement plaque", "F4 Plaque 400 V", S, "S-P7", "+z", 3.6, 0, 0.5, "Boîte de raccordement");
I("Interrupteur séjour", "F1 Éclairage", S, "S-I1", "-x", 5.4, 4.2, "Schéma 3");
P("Prise couloir", "F2 Prises séjour", C, "C-P1", "+x", 5.4, 5.4);
I("Interrupteur entrée", "F1 Éclairage", C, "C-I1", "+x", 5.4, 1.1, "Schéma 3");
P("Prise lit gauche", "F5 Chambre", B, "B-P1", "-z", 7.6, 3.8);
P("Prise lit droite", "F5 Chambre", B, "B-P2", "-z", 9.4, 3.8);
P("Prise bureau", "F5 Chambre", B, "B-P3", "-x", 10.2, 3.2);
I("Interrupteur chambre", "F1 Éclairage", B, "B-I1", "+x", 6.8, 2.6);
P("Prise miroir", "F6 Salle d'eau", E, "E-P1", "+z", 8.2, 3.8, 1.2, "T13 avec couvercle");
I("Interrupteur salle d'eau", "F1 Éclairage", E, "E-I1", "+x", 6.8, 5.85);

const spot = (local, tag, x, z) =>
  add("luminaire", `Spot ${tag}`, [0.16, 0.05, 0.16], [x, H - 0.025, z], { type: "Spot LED", circuit: "F1 Éclairage", local, tag });
let s = 1;
for (const x of [1.4, 4]) for (const z of [1.4, 3.5, 5.6]) spot(S, `S-L${s++}`, x, z);
spot(C, "C-L1", 6.1, 1.4); spot(C, "C-L2", 6.1, 3.5); spot(C, "C-L3", 6.1, 5.4);
spot(B, "B-L1", 7.8, 1.9); spot(B, "B-L2", 9.3, 1.9);
spot(E, "E-L1", 7.8, 5.4); spot(E, "E-L2", 9.3, 5.4);

const beam = 0.02;
for (const x of [1.4, 4]) conduit(S, "F1 Éclairage", "Tube des spots", [beam, beam, 4.2], [x, H - 0.012, 3.5]);
conduit(S, "F1 Éclairage", "Tube vers le couloir", [3.95, beam, beam], [3.375, H - 0.012, 3.3]);
conduit(B, "F1 Éclairage", "Tube des spots", [2.4, beam, beam], [8.1, H - 0.012, 1.9]);
conduit(E, "F1 Éclairage", "Tube des spots", [2.4, beam, beam], [8.1, H - 0.012, 5.4]);
add("chemin", "Chemin de câbles du couloir", [0.2, 0.06, 6.5], [6.6, 2.34, 3.5], { type: "Chemin 200 mm", circuit: "Distribution", local: C, tag: "C-CH1" });
add("tableau", "Tableau d'appartement", [0.55, 0.85, 0.14], [6.1, 1.5, 7 - e - 0.07], { type: "Coffret 3 rangées", circuit: "Arrivée", local: C, tag: "TA" });

/** Pièces pleines : elles servent au nom de la pièce et au plan. */
export const rooms = [
  { name: S, x: [e, 5.4 - e], z: [e, 7 - e] },
  { name: C, x: [5.4 + e, 6.8 - e], z: [e, 7 - e] },
  { name: B, x: [6.8 + e, 10.2 - e], z: [e, 3.8 - e] },
  { name: E, x: [6.8 + e, 10.2 - e], z: [3.8 + e, 7 - e] },
];

export const points = [
  { id: "sejour-1", piece: S, x: 1.7, z: 1.9 },
  { id: "sejour-2", piece: S, x: 3.9, z: 3.5 },
  { id: "sejour-3", piece: S, x: 1.8, z: 5.3 },
  { id: "couloir-1", piece: C, x: 6.05, z: 1.6 },
  { id: "couloir-2", piece: C, x: 6.05, z: 3.5 },
  { id: "couloir-3", piece: C, x: 6.05, z: 5.2 },
  { id: "chambre-1", piece: B, x: 8.4, z: 1.9 },
  { id: "eau-1", piece: E, x: 8.4, z: 5.2 },
];

/** Écarts mis exprès dans les photos, pour montrer à quoi sert la superposition. */
export const asBuilt = { moved: { "S-P2": [0, 0, 0.18] }, missing: ["B-P2"] };
