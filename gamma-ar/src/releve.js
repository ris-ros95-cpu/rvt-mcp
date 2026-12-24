/**
 * Relevé sur photos 360°, sans Three.js : des angles pointés sur la photo aux pièces cotées.
 *
 * Un point pointé est [u, v] : u de 0 à 1 de gauche à droite, v de 0 à 1 de haut en bas de l'image 2:1.
 * L'objectif est à une hauteur connue. Un angle au sol vu sous l'horizon donne donc sa distance.
 * Repère d'une pièce : l'objectif de sa première photo à l'origine, le centre de cette photo regarde +X,
 * la droite de l'image va vers +Z, sol à y = 0. Longueurs en mètres.
 */
const TAU = Math.PI * 2;
const EPS = 1e-9;

export const ETATS = ["existant", "à poser", "à déposer"];
export const OUVERTURES = { porte: "Porte", passage: "Passage", fenetre: "Fenêtre" };
/** Largeur, hauteur, épaisseur en mètres. */
export const TAILLES = { prise: [0.08, 0.08, 0.03], interrupteur: [0.08, 0.08, 0.03], luminaire: [0.3, 0.3, 0.05], tableau: [0.4, 0.6, 0.12], autre: [0.12, 0.12, 0.04] };

const azimuth = (uv) => (uv[0] - 0.5) * TAU;
const elevation = (uv) => (0.5 - uv[1]) * Math.PI;
const rot = ([x, z], a) => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (a) => Math.hypot(a[0], a[1]);
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];

export function area(poly) {
  return poly.reduce((s, p, i) => s + cross(p, poly[(i + 1) % poly.length]), 0) / 2;
}

/** Point du sol visé. Null au-dessus de l'horizon, ou trop près de lui pour donner une distance. */
export function floorPoint(uv, h) {
  const down = -elevation(uv);
  if (down < 0.03) return null;
  const d = h / Math.tan(down);
  return [d * Math.cos(azimuth(uv)), d * Math.sin(azimuth(uv))];
}

/**
 * Angles de la pièce. Un pointé au-dessus de l'horizon est un angle au plafond : sur un lieu meublé,
 * c'est souvent le seul visible. Il faut alors la hauteur de plafond, donnée ou lue à l'aplomb d'un angle au sol.
 */
function corners(piece, h) {
  const list = piece.sol || [];
  const floor = list.map((uv) => floorPoint(uv, h));
  let H = piece.hauteurPlafond || 0;
  if (!H && piece.plafond) {
    const a = azimuth(piece.plafond);
    const off = (uv) => Math.abs(Math.sin((azimuth(uv) - a) / 2));
    let best = -1;
    list.forEach((uv, i) => floor[i] && (best < 0 || off(uv) < off(list[best])) && (best = i));
    if (best >= 0) H = h + len(floor[best]) * Math.tan(elevation(piece.plafond));
  }
  if (H <= h + 0.1) H = 0;
  const points = list.map((uv, i) => {
    if (floor[i]) return floor[i];
    const up = elevation(uv);
    if (up < 0.03) throw new Error(`${piece.nom} : un angle est trop près de l'horizon.`);
    if (!H) throw new Error(`${piece.nom} : un angle est pointé au plafond. Il faut aussi la hauteur de plafond.`);
    const d = (H - h) / Math.tan(up);
    return [d * Math.cos(azimuth(uv)), d * Math.sin(azimuth(uv))];
  });
  return { points, H };
}

/** Erreur probable d'un angle, en mètres, pour un pointé à 0,2° et des hauteurs à 1 cm près. */
export function cornerError(uv, h, H = 2.5) {
  const gap = elevation(uv) < 0 ? h : Math.max(0.2, H - h);
  const d = gap / Math.tan(Math.max(0.03, Math.abs(elevation(uv))));
  return Math.hypot(((d * d + gap * gap) / gap) * 0.0035, (d / gap) * 0.01);
}

function meet(p, d, q, e) {
  const k = cross(d, e);
  if (Math.abs(k) < 0.02) return null;
  return add(p, d.map((v) => v * (cross(sub(q, p), e) / k)));
}

/** Direction principale des murs, modulo 90°. */
export function mainAngle(poly) {
  let c = 0;
  let s = 0;
  poly.forEach((p, i) => {
    const e = sub(poly[(i + 1) % poly.length], p);
    const a = 4 * Math.atan2(e[1], e[0]);
    c += len(e) * Math.cos(a);
    s += len(e) * Math.sin(a);
  });
  return Math.atan2(s, c) / 4;
}

/** Remet d'équerre les murs qui le sont presque. Un vrai mur biais (plus de 12°) reste biais. */
export function squareUp(poly) {
  const main = mainAngle(poly);
  const lines = poly.map((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const e = sub(q, p);
    const a = Math.atan2(e[1], e[0]);
    const near = main + Math.round((a - main) / (Math.PI / 2)) * (Math.PI / 2);
    const k = Math.abs(a - near) < 0.21 ? near : a;
    return { p: lerp(p, q, 0.5), d: [Math.cos(k), Math.sin(k)] };
  });
  return poly.map((p, i) => {
    const before = lines[(i + poly.length - 1) % poly.length];
    const x = meet(before.p, before.d, lines[i].p, lines[i].d);
    return x && len(sub(x, p)) < 1 ? x : p;
  });
}

export function inside(poly, [x, z]) {
  let yes = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) yes = !yes;
  }
  return yes;
}

/** Place une deuxième photo d'après des angles déjà connus : rotation et position, sans changer l'échelle. */
export function fitPose(from, to) {
  const n = from.length;
  if (n < 2) return null;
  const mean = (l) => l.reduce(add, [0, 0]).map((v) => v / n);
  const a = mean(from);
  const b = mean(to);
  let c = 0;
  let s = 0;
  from.forEach((p, i) => {
    const u = sub(p, a);
    const v = sub(to[i], b);
    c += u[0] * v[0] + u[1] * v[1];
    s += cross(u, v);
  });
  const angle = Math.atan2(s, c);
  const at = sub(b, rot(a, angle));
  const error = Math.max(...from.map((p, i) => len(sub(add(rot(p, angle), at), to[i]))));
  return { at, angle, error };
}

/**
 * Affine la place d'une photo sur les angles eux-mêmes : loin, la direction est sûre et la distance ne l'est pas.
 * pairs : [{ uv, to:[x, z], y }]. Moindres carrés sur les visées, trois inconnues.
 */
export function refinePose(pose, pairs, h) {
  const residuals = ([x, z, a]) =>
    pairs.flatMap(({ uv, to, y }) => {
      const d = [to[0] - x, to[1] - z];
      const off = Math.atan2(d[1], d[0]) - a - azimuth(uv);
      return [Math.atan2(Math.sin(off), Math.cos(off)) * Math.cos(elevation(uv)), Math.atan2(y - h, len(d)) - elevation(uv)];
    });
  const cost = (r) => r.reduce((s, v) => s + v * v, 0);
  let p = [...pose.at, pose.angle];
  let res = residuals(p);
  for (let turn = 0; turn < 12; turn++) {
    const J = p.map((_, k) => residuals(p.map((v, i) => v + (i === k ? 1e-5 : 0))).map((v, i) => (v - res[i]) / 1e-5));
    const A = J.map((u) => J.map((v) => u.reduce((s, w, i) => s + w * v[i], 0)));
    const b = J.map((u) => -u.reduce((s, w, i) => s + w * res[i], 0));
    const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const D = det(A);
    if (Math.abs(D) < 1e-12) break;
    const next = p.map((v, k) => v + det(A.map((row, i) => row.map((w, j) => (j === k ? b[i] : w)))) / D);
    const after = residuals(next);
    if (!(cost(after) < cost(res))) break;
    p = next;
    res = after;
  }
  return { at: [p[0], p[1]], angle: p[2], error: Math.max(...res.map(Math.abs)) };
}

/**
 * Croise les visées d'un même angle depuis plusieurs photos. Chacune est sûre en travers et floue en profondeur.
 * views : [{ from:[x, z], a, d, along, across }], écarts en mètres.
 */
function crossViews(views) {
  let xx = 0, xz = 0, zz = 0, bx = 0, bz = 0;
  for (const { from, a, d, along, across } of views) {
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const [k, l] = [1 / along ** 2, 1 / across ** 2];
    const m = [k * c * c + l * s * s, (k - l) * c * s, k * s * s + l * c * c];
    const p = [from[0] + c * d, from[1] + s * d];
    xx += m[0]; xz += m[1]; zz += m[2];
    bx += m[0] * p[0] + m[1] * p[1];
    bz += m[1] * p[0] + m[2] * p[1];
  }
  const D = xx * zz - xz * xz;
  return [(bx * zz - bz * xz) / D, (bz * xx - bx * xz) / D];
}

/** Distance horizontale au mur `i` dans la direction donnée. */
function wallDistance(poly, i, from, a) {
  const p = poly[i];
  const e = sub(poly[(i + 1) % poly.length], p);
  const d = [Math.cos(a), Math.sin(a)];
  const k = cross(d, e);
  if (Math.abs(k) < EPS) return null;
  const w = sub(p, from);
  const t = cross(w, e) / k;
  return t > 0 ? { t, s: cross(w, d) / k } : null;
}

/** Surface visée dans la pièce : mur, sol ou plafond. */
export function hitRoom(room, uv, photo = 0) {
  const shot = room.photos[photo] || room.photos[0];
  const a = azimuth(uv) + shot.angle;
  const slope = Math.tan(elevation(uv));
  let best = null;
  room.poly.forEach((_, i) => {
    const h = wallDistance(room.poly, i, shot.at, a);
    if (h && h.s >= -0.002 && h.s <= 1.002 && (!best || h.t < best.t)) best = { ...h, i };
  });
  if (!best) return null;
  const along = (t) => add(shot.at, [Math.cos(a) * t, Math.sin(a) * t]);
  const y = shot.h + slope * best.t;
  if (y < 0) return { on: "sol", at: along(shot.h / -slope), y: 0, yaw: 0 };
  if (y > room.H) return { on: "plafond", at: along((room.H - shot.h) / slope), y: room.H, yaw: 0 };
  const e = sub(room.poly[(best.i + 1) % room.poly.length], room.poly[best.i]);
  return { on: "mur", at: along(best.t), y, wall: best.i, yaw: Math.atan2(e[1], e[0]) };
}

function readOpening(room, o) {
  const shot = room.photos[o.photo || 0] || room.photos[0];
  const [a, b] = [o.a, o.b].map((uv) => azimuth(uv) + shot.angle);
  let turn = (b - a) % TAU;
  if (turn > Math.PI) turn -= TAU;
  if (turn < -Math.PI) turn += TAU;
  // Le mur se choisit au milieu de l'ouverture : près d'un angle, un pointé peut tomber sur le mur voisin.
  const mid = a + turn / 2;
  let wall = null;
  room.poly.forEach((_, i) => {
    const h = wallDistance(room.poly, i, shot.at, mid);
    if (h && h.s >= 0 && h.s <= 1 && (!wall || h.t < wall.t)) wall = { ...h, i };
  });
  if (!wall) return null;
  const ends = [a, b].map((k) => wallDistance(room.poly, wall.i, shot.at, k));
  if (!ends[0] || !ends[1]) return null;
  const L = len(sub(room.poly[(wall.i + 1) % room.poly.length], room.poly[wall.i]));
  const s = ends.map((e) => Math.max(0, Math.min(1, e.s)) * L).sort((p, q) => p - q);
  const ys = [o.a, o.b].map((uv, k) => shot.h + Math.tan(elevation(uv)) * ends[k].t).sort((p, q) => p - q);
  const ground = o.type !== "fenetre";
  const y0 = ground ? 0 : Math.max(0, ys[0]);
  const y1 = Math.min(room.H, ys[1]);
  if (s[1] - s[0] < 0.1 || y1 - y0 < 0.1) return null;
  return { id: o.id, type: o.type, wall: wall.i, s0: s[0], s1: s[1], y0, y1 };
}

/** Une pièce, dans son propre repère. Lève une phrase lisible si les pointés ne donnent pas une pièce. */
export function solveRoom(piece) {
  const h = piece.hauteur || 1.5;
  if ((piece.sol || []).length < 3) throw new Error(`${piece.nom} : pointe au moins trois angles.`);
  const { points: raw, H } = corners(piece, h);
  let order = raw.map((_, i) => i);
  let poly = piece.droits === false ? raw : squareUp(raw);
  if (area(poly) < 0) {
    poly = [...poly].reverse();
    order = [...order].reverse();
  }
  const cornerOf = (i) => poly[order.indexOf(i)];
  const room = {
    id: piece.id,
    nom: piece.nom,
    poly,
    order,
    H: H || Math.max(2.5, h + 0.5),
    hSupposee: !H,
    photos: [{ photo: piece.photo, h, at: [0, 0], angle: 0, error: 0 }],
    error: Math.max(...piece.sol.map((uv) => cornerError(uv, h, H || 2.5))),
  };
  for (const other of piece.autres || []) {
    const h2 = other.hauteur || h;
    const pairs = (other.coins || [])
      .map(([i, uv]) => ({ i, uv, to: cornerOf(i), y: elevation(uv) < 0 ? 0 : room.H }))
      .filter((c) => c.to && Math.abs(elevation(c.uv)) > 0.03);
    const seen = pairs.map(({ uv, y }) => {
      const d = (y - h2) / Math.tan(elevation(uv));
      return [d * Math.cos(azimuth(uv)), d * Math.sin(azimuth(uv))];
    });
    const first = fitPose(seen, pairs.map((c) => c.to));
    const pose = first && refinePose(first, pairs, h2);
    room.photos.push({ photo: other.photo, h: h2, ...(pose || { at: [0, 0], angle: 0, error: Infinity }), placed: Boolean(pose), pairs });
  }
  joinPhotos(room, piece, h);
  room.openings = (piece.ouvertures || []).map((o) => readOpening(room, o)).filter(Boolean);
  room.devices = (piece.appareils || []).map((d) => ({ ...d, hit: hitRoom(room, d.at, d.photo) })).filter((d) => d.hit);
  // Une hauteur saisie l'emporte sur le pointé : c'est elle qu'on perce.
  for (const d of room.devices) if (d.hit.on === "mur" && d.axe > 0 && d.axe < room.H) d.hit.y = d.axe;
  room.traces = (piece.traces || []).map((t) => ({ ...t, pts: t.points.map((uv) => hitRoom(room, uv, t.photo)).filter(Boolean) })).filter((t) => t.pts.length > 1);
  return room;
}

/** Toutes les photos de la pièce corrigent ensemble ses angles, puis se recalent dessus. */
function joinPhotos(room, piece, h) {
  const others = room.photos.filter((s) => s.placed);
  const mine = piece.sol.map((uv) => ({ uv, y: elevation(uv) < 0 ? 0 : room.H }));
  const view = (shot, { uv, y }) => {
    const d = (y - shot.h) / Math.tan(elevation(uv));
    return { from: shot.at, a: azimuth(uv) + shot.angle, d, along: cornerError(uv, shot.h, room.H), across: 0.004 + d * 0.0035 };
  };
  for (let turn = 0; others.length && turn < 12; turn++) {
    let poly = room.order.map((i) => {
      const seen = others.flatMap((s) => s.pairs.filter((c) => c.i === i).map((c) => view(s, c)));
      return crossViews([view(room.photos[0], mine[i]), ...seen]);
    });
    if (piece.droits !== false) poly = squareUp(poly);
    room.poly = poly;
    for (const s of others) Object.assign(s, refinePose(s, s.pairs.map((c) => ({ ...c, to: poly[room.order.indexOf(c.i)] })), s.h));
  }
}

const wallEnds = (room, i) => [room.poly[i], room.poly[(i + 1) % room.poly.length]];
function doorMiddle(room, o) {
  const [p, q] = wallEnds(room, o.wall);
  return lerp(p, q, (o.s0 + o.s1) / 2 / len(sub(q, p)));
}
const wallAngle = (room, i) => {
  const [p, q] = wallEnds(room, i);
  return Math.atan2(q[1] - p[1], q[0] - p[0]);
};
export const toWorld = (pose, p) => add(rot(p, pose.angle), [pose.x, pose.z]);

/**
 * Assemble les pièces par leurs portes communes. La première pièce donne l'orientation.
 * Une porte de trop dans une boucle ne déplace rien : son écart mesure la qualité du relevé.
 */
export function solveReleve(releve) {
  const t = releve.epaisseur || 0.12;
  const warnings = [];
  const rooms = [];
  for (const piece of releve.pieces || []) {
    try {
      rooms.push(Object.assign(solveRoom(piece), { source: piece }));
    } catch (error) {
      warnings.push(error.message);
    }
  }
  const find = (ref) => {
    const room = rooms.find((r) => r.id === ref[0]);
    const door = room?.openings.find((o) => o.id === ref[1]);
    return door ? { room, door } : null;
  };
  const links = (releve.liens || []).map((l) => [find(l[0]), find(l[1])]).filter((l) => l[0] && l[1] && l[0].room !== l[1].room);
  const place = (from, to) => {
    const angle = from.room.pose.angle + wallAngle(from.room, from.door.wall) + Math.PI - wallAngle(to.room, to.door.wall);
    const out = from.room.pose.angle + wallAngle(from.room, from.door.wall) - Math.PI / 2;
    const target = add(toWorld(from.room.pose, doorMiddle(from.room, from.door)), [Math.cos(out) * t, Math.sin(out) * t]);
    const at = sub(target, rot(doorMiddle(to.room, to.door), angle));
    return { x: at[0], z: at[1], angle, y: from.room.pose.y };
  };
  const spread = () => {
    for (let moved = true; moved; ) {
      moved = false;
      for (const [a, b] of links) {
        for (const [from, to] of [[a, b], [b, a]]) {
          if (!from.room.pose || to.room.pose) continue;
          to.room.pose = place(from, to);
          if (Number.isFinite(to.room.source.niveau)) to.room.pose.y = to.room.source.niveau;
          moved = true;
        }
      }
    }
  };
  let right = 0;
  rooms.forEach((room, i) => {
    if (room.pose) return;
    const own = room.source.pose;
    const angle = own?.angle ?? -mainAngle(room.poly);
    const minX = Math.min(...room.poly.map((p) => rot(p, angle)[0]));
    room.pose = { x: own?.x ?? (i ? right + 1 - minX : 0), z: own?.z ?? 0, angle, y: room.source.niveau || 0 };
    if (i && !own) warnings.push(`${room.nom} n'est reliée à aucune pièce. Elle est posée à côté.`);
    spread();
    right = Math.max(right, ...rooms.filter((r) => r.pose).flatMap((r) => r.poly.map((p) => toWorld(r.pose, p)[0])));
  });
  let loop = 0;
  for (const [a, b] of links) {
    const p = place(a, b);
    const gap = len(sub(toWorld(p, doorMiddle(b.room, b.door)), toWorld(b.room.pose, doorMiddle(b.room, b.door))));
    loop = Math.max(loop, gap);
  }
  if (loop > 0.1) warnings.push(`Les pièces ne se referment pas : ${Math.round(loop * 100)} cm d'écart à une porte.`);
  for (const r of rooms) if (r.hSupposee) warnings.push(`${r.nom} : hauteur de plafond supposée à ${r.H.toFixed(2)} m.`);
  for (const r of rooms) for (const s of r.photos) if (s.placed === false) warnings.push(`${r.nom} : une photo de plus n'est pas encore placée.`);
  for (const r of rooms) for (const s of r.photos) if (s.placed && s.error > 0.026) warnings.push(`${r.nom} : une photo de plus colle mal (${((s.error * 180) / Math.PI).toFixed(1)}°). Vérifie ses angles.`);
  return { rooms, warnings, loop, t };
}

/** Contour extérieur d'un mur, coupé d'onglet aux angles. */
function outerRing(poly, t) {
  const n = poly.length;
  const lines = poly.map((p, i) => {
    const e = sub(poly[(i + 1) % n], p);
    const L = len(e) || 1;
    const d = [e[0] / L, e[1] / L];
    return { p: add(p, [d[1] * t, -d[0] * t]), d };
  });
  return poly.map((p, i) => {
    const x = meet(lines[(i + n - 1) % n].p, lines[(i + n - 1) % n].d, lines[i].p, lines[i].d);
    return x && len(sub(x, p)) < 4 * t ? x : lines[i].p;
  });
}

/**
 * Volumes du relevé, en coordonnées du monde.
 * prismes : { poly, y0, y1, category, local, name }. objets : { at:[x,y,z], size, yaw, … }. traits : { a, b, … }.
 */
export function buildParts(solved) {
  const prisms = [];
  const objects = [];
  const lines = [];
  const spaces = [];
  for (const room of solved.rooms) {
    const { poly, H, pose } = room;
    const n = poly.length;
    const y = pose.y;
    const world = (l) => l.map((p) => toWorld(pose, p));
    const outer = outerRing(poly, solved.t);
    const prism = (l, y0, y1, category, name) => y1 - y0 > 0.005 && prisms.push({ poly: world(l), y0: y + y0, y1: y + y1, category, name, local: room.nom });
    prism(poly, -0.1, 0, "dalle", "Sol");
    prism(poly, H, H + 0.1, "dalle", "Plafond");
    spaces.push({ nom: room.nom, poly: world(poly), y0: y, y1: y + H, error: room.error, surface: area(poly), H });
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % n];
      const L = len(sub(q, p));
      if (L < 0.01) return;
      const d = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
      const inner = (s) => add(p, [d[0] * s, d[1] * s]);
      const outside = (s) => (s <= 0 ? outer[i] : s >= L ? outer[(i + 1) % n] : add(inner(s), [d[1] * solved.t, -d[0] * solved.t]));
      const quad = (a, b) => [inner(a), inner(b), outside(b), outside(a)];
      let s = 0;
      const holes = room.openings.filter((o) => o.wall === i).sort((a, b) => a.s0 - b.s0);
      for (const o of holes) {
        if (o.s0 > s) prism(quad(s, o.s0), 0, H, "mur", "Mur");
        const from = Math.max(s, o.s0);
        if (o.s1 > from) {
          prism(quad(from, o.s1), 0, o.y0, "mur", "Allège");
          prism(quad(from, o.s1), o.y1, H, "mur", "Linteau");
          if (o.y0 === 0) prism(quad(from, o.s1), -0.1, 0, "dalle", "Seuil");
        }
        s = Math.max(s, o.s1);
      }
      if (s < L - 0.005) prism(quad(s, L), 0, H, "mur", "Mur");
    });
    for (const device of room.devices) {
      const { hit } = device;
      const at = toWorld(pose, hit.at);
      const [w, h, e] = TAILLES[device.categorie] || TAILLES.autre;
      const flat = hit.on !== "mur";
      const shift = e / 2;
      // Le nu du mur est à l'intérieur : l'appareil avance vers la pièce.
      const inward = hit.yaw + pose.angle + Math.PI / 2;
      objects.push({
        at: flat ? [at[0], y + hit.y + (hit.on === "sol" ? shift : -shift), at[1]] : [at[0] + Math.cos(inward) * shift, y + hit.y, at[1] + Math.sin(inward) * shift],
        size: flat ? [w, e, h] : [w, h, e],
        yaw: hit.yaw + pose.angle,
        category: device.categorie,
        local: room.nom,
        name: device.nom || "",
        type: device.type || "",
        circuit: device.circuit || "",
        tag: device.repere || "",
        etat: device.etat || "existant",
        note: device.note || "",
        axeSaisi: hit.on === "mur" && hit.y === device.axe,
        surface: hit.on,
      });
    }
    for (const trace of room.traces) {
      trace.pts.slice(1).forEach((b, i) => {
        const [p, q] = [trace.pts[i], b].map((k) => {
          const w = toWorld(pose, k.at);
          return [w[0], y + k.y, w[1]];
        });
        lines.push({ a: p, b: q, category: "chemin", local: room.nom, name: trace.nom || "Tracé", type: trace.type || "", circuit: trace.circuit || "", etat: trace.etat || "à poser" });
      });
    }
  }
  return { prisms, objects, lines, spaces };
}

/** Points de visite : un par photo, déjà calés puisque la pièce vient de la photo. */
export function pointsFromReleve(solved) {
  return solved.rooms.flatMap((room) =>
    room.photos
      .filter((s) => s.photo && s.placed !== false)
      .map((s, i) => {
        const [x, z] = toWorld(room.pose, s.at);
        return { id: `${room.id}-${i + 1}`, piece: room.nom, x, y: room.pose.y, z, hauteur: s.h, photo: s.photo, angle: (Math.atan2(Math.sin(s.angle + room.pose.angle), Math.cos(s.angle + room.pose.angle)) * 180) / Math.PI };
      }),
  );
}

/** Une cote mesurée au laser corrige la hauteur d'objectif, donc toute la pièce. */
export function heightFromMeasure(piece, wall, metres) {
  const room = solveRoom({ ...piece, ouvertures: [], appareils: [], traces: [], autres: [] });
  const [p, q] = wallEnds(room, wall);
  return ((piece.hauteur || 1.5) * metres) / len(sub(q, p));
}

export function wallLengths(room) {
  return room.poly.map((_, i) => {
    const [p, q] = wallEnds(room, i);
    return len(sub(q, p));
  });
}
