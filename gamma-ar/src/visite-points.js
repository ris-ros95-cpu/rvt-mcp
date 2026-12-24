/**
 * Calculs de la visite, sans Three.js.
 * Directions : angle = atan2(z, x). 0 regarde +X, 90° regarde +Z.
 * Photo 360° : image 2:1, horizon droit. Le centre de l'image regarde `angle` (en degrés), la droite va vers +Z.
 */
import { inside } from "./releve.js";

const TAU = Math.PI * 2;

export function directionToUV({ x, y, z }, angleDeg = 0) {
  const turn = (Math.atan2(z, x) - (angleDeg * Math.PI) / 180) / TAU + 0.5;
  return { u: turn - Math.floor(turn), v: Math.asin(y / Math.hypot(x, y, z)) / Math.PI + 0.5 };
}

/** Nom de pièce utilisable dans un lien : « Salle d'eau » devient « salle-d-eau ». */
export function slug(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Pièce qui contient le point. rooms : [{ name, min, max, poly? }]. Le contour départage deux pièces dont les boîtes se chevauchent. */
export function roomAt(rooms, p, margin = 0) {
  const near = rooms.filter((r) => ["x", "y", "z"].every((k) => p[k] >= r.min[k] - margin && p[k] <= r.max[k] + margin));
  return near.find((r) => r.poly && inside(r.poly, [p.x, p.z])) || near.find((r) => margin > 0 || !r.poly) || null;
}

/** Un point au centre de chaque pièce, quand la visite n'en donne pas. */
export function pointsFromRooms(rooms) {
  return rooms.map((r, i) => ({
    id: `${slug(r.name) || "piece"}-${i + 1}`,
    piece: r.name,
    x: (r.min.x + r.max.x) / 2,
    y: r.min.y,
    z: (r.min.z + r.max.z) / 2,
  }));
}

const num = (v, fallback) => (Number.isFinite(v) ? v : fallback);

/** Lit visite.json. Lève une phrase lisible si le fichier est inutilisable. */
export function readVisite(json) {
  if (!json || typeof json !== "object") throw new Error("Le fichier de la visite est vide.");
  if (!json.modele && !json.releve) throw new Error("Le fichier de la visite ne donne pas le modèle.");
  const ids = new Set();
  const points = (json.points || []).map((p, i) => {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) throw new Error(`Le point ${p.id || i + 1} n'a pas de position.`);
    const id = p.id || `point-${i + 1}`;
    if (ids.has(id)) throw new Error(`Deux points portent le nom ${id}.`);
    ids.add(id);
    return { id, piece: p.piece || null, x: p.x, y: num(p.y, 0), z: p.z, hauteur: num(p.hauteur, 1.5), photo: p.photo || null, angle: num(p.angle, 0) };
  });
  return { nom: json.nom || "Visite", modele: json.modele, releve: json.releve || null, note: json.note || "", points };
}

/**
 * Point suivant dans la direction regardée. Un point proche et dans l'axe passe avant un point loin ou de côté.
 * canReach écarte les points derrière un mur.
 */
export function nextPoint(points, from, angle, { maxAngle = Math.PI / 3, canReach = () => true } = {}) {
  let best = null;
  let bestScore = Infinity;
  for (const p of points) {
    if (p === from || Math.abs(p.y - from.y) > 1.5) continue;
    const dx = p.x - from.x;
    const dz = p.z - from.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) continue;
    let off = Math.abs(Math.atan2(dz, dx) - angle) % TAU;
    if (off > Math.PI) off = TAU - off;
    if (off > maxAngle) continue;
    const score = d * (1 + 2 * off);
    if (score < bestScore && canReach(p)) {
      best = p;
      bestScore = score;
    }
  }
  return best;
}

export function nearestPoint(points, p, maxDistance = Infinity) {
  let best = null;
  let bestD = maxDistance;
  for (const q of points) {
    const d = Math.hypot(q.x - p.x, q.z - p.z) + 2 * Math.abs((q.y ?? 0) - (p.y ?? 0));
    if (d < bestD) {
      best = q;
      bestD = d;
    }
  }
  return best;
}

/** Premier regard dans une pièce : vers l'angle le plus loin, pour voir deux murs et non un mur nu. */
export function firstLook(point, room) {
  if (!room) return 0;
  const dx = Math.abs(room.max.x - point.x) >= Math.abs(point.x - room.min.x) ? room.max.x - point.x : room.min.x - point.x;
  const dz = Math.abs(room.max.z - point.z) >= Math.abs(point.z - room.min.z) ? room.max.z - point.z : room.min.z - point.z;
  return Math.atan2(dz, dx);
}

/** Texte d'une mesure entre deux points, en mètres. */
export function measureText(a, b, floorY = 0) {
  const m = (v) => `${v.toFixed(2)} m`;
  if (!b) return `Hauteur depuis le sol : ${m(a.y - floorY)}. Touche le second point.`;
  const h = Math.hypot(b.x - a.x, b.z - a.z);
  const v = Math.abs(b.y - a.y);
  return `${m(Math.hypot(h, v))} (à plat ${m(h)}, en hauteur ${m(v)})`;
}
