import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/600.css";
import "./releve.css";
import { strFromU8, strToU8, unzipSync, zipSync } from "three/addons/libs/fflate.module.js";
import { SWATCH } from "./categories.js";
import { direction, fromStrip, levelRotation, straighten, turn, uvOf } from "./photo360.js";
import { ETATS, heightFromMeasure, OUVERTURES, solveReleve, toWorld, wallLengths } from "./releve.js";
import { slug } from "./visite-points.js";

const $ = (id) => document.getElementById(id);
const TYPES = { prise: "Prise", interrupteur: "Interrupteur", luminaire: "Luminaire", tableau: "Tableau", autre: "Remarque" };
const PAR_DEFAUT = { prise: "T13", interrupteur: "Schéma 0", luminaire: "", tableau: "", autre: "" };
const MODES = { angles: "Angles", ouvertures: "Portes", appareils: "Appareils", traces: "Tracés", plan: "Plan" };

let releve = { epaisseur: 0.12, pieces: [], liens: [] };
let nom = "";
let photos = new Map(); // nom de fichier → Blob
let solved = solveReleve(releve);
let here = 0; // pièce
let shot = 0; // photo dans la pièce
let mode = "angles";
let tool = null; // sous-outil : "plafond", "aplomb", "coin", "porte"…
let draft = []; // pointés en attente
let corner = 0;
let picked = null; // appareil ouvert, ou mur choisi sur le plan
const undo = [];
const form = { categorie: "prise", type: "T13", circuit: "", etat: "existant", note: "" };
const door = { type: "porte" };

const piece = () => releve.pieces[here];
const shots = (p) => [p, ...(p.autres || [])];
const current = () => piece() && shots(piece())[shot];
const room = () => solved.rooms.find((r) => r.id === piece()?.id);
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const k in props) if (k.includes("-")) node.setAttribute(k, props[k]);
  node.append(...kids.filter((k) => k != null));
  return node;
};
const button = (text, onclick, props = {}) => el("button", { type: "button", textContent: text, onclick, ...props });
const field = (text, input) => el("label", { className: "champ" }, text, input);
const say = (text = "") => ($("message").textContent = text);
const m2 = (v) => `${v.toFixed(2)} m`;

/* ---------- état ---------- */
function change(fn) {
  undo.push(JSON.stringify(releve));
  if (undo.length > 60) undo.shift();
  fn();
  update();
}
function update() {
  solved = solveReleve(releve);
  save();
  show();
}
let saveTimer = 0;
function store(kind, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("repere-releve", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("releve");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const req = fn(open.result.transaction("releve", kind).objectStore("releve"));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    };
  });
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      store("readwrite", (s) => s.put({ nom, releve, photos: [...photos] }, "courant")).catch(() => {});
    } catch {
      /* stockage fermé : il reste le bouton Enregistrer */
    }
  }, 400);
}
const freeId = (list, prefix) => {
  let n = list.length + 1;
  while (list.some((o) => o.id === `${prefix}${n}`)) n++;
  return `${prefix}${n}`;
};

/* ---------- photo ---------- */
const canvas = $("photo");
const gl = canvas.getContext("webgl", { antialias: false });
const view = { yaw: 0, pitch: -0.15, fov: 1.3 };
let texture = null;
const program = gl.createProgram();
for (const [type, source] of [
  [gl.VERTEX_SHADER, "attribute vec2 p; varying vec2 q; void main(){ q=p; gl_Position=vec4(p,0.,1.); }"],
  [
    gl.FRAGMENT_SHADER,
    `precision highp float; varying vec2 q; uniform sampler2D t; uniform vec3 f,r,u; uniform vec2 k;
    void main(){ vec3 d=normalize(f+r*q.x*k.x+u*q.y*k.y);
      gl_FragColor=texture2D(t,vec2(fract(atan(d.z,d.x)/6.28318530718+.5),.5-asin(clamp(d.y,-1.,1.))/3.14159265359)); }`,
  ],
]) {
  const s = gl.createShader(type);
  gl.shaderSource(s, source);
  gl.compileShader(s);
  gl.attachShader(program, s);
}
gl.linkProgram(program);
gl.useProgram(program);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0);
gl.bindAttribLocation(program, 0, "p");
gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);

const MAX = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE));
let shown = "";
async function loadShot() {
  const name = current()?.photo;
  if (name === shown) return;
  shown = name;
  const blob = photos.get(name);
  const image = blob && (await createImageBitmap(blob).catch(() => null));
  if (shown !== name) return;
  if (!image) return say("La photo de cette pièce manque.");
  gl.deleteTexture(texture);
  texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  image.close();
  draw();
}

function basis() {
  const { yaw: a, pitch: p } = view;
  const f = [Math.cos(p) * Math.cos(a), Math.sin(p), Math.cos(p) * Math.sin(a)];
  const r = [-Math.sin(a), 0, Math.cos(a)];
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const h = Math.tan(view.fov / 2);
  return { f, r, u, kx: (h * canvas.clientWidth) / canvas.clientHeight, ky: h };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function toScreen(d, b = basis()) {
  const z = dot(d, b.f);
  if (z < 0.05 * Math.hypot(...d)) return null;
  return [(dot(d, b.r) / z / b.kx + 1) * 0.5 * canvas.clientWidth, (1 - dot(d, b.u) / z / b.ky) * 0.5 * canvas.clientHeight];
}
function toUV(x, y, b = basis()) {
  const sx = ((x / canvas.clientWidth) * 2 - 1) * b.kx;
  const sy = (1 - (y / canvas.clientHeight) * 2) * b.ky;
  return uvOf([0, 1, 2].map((i) => b.f[i] + b.r[i] * sx + b.u[i] * sy));
}

let queued = false;
function draw() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    if (mode === "plan") drawPlan();
    else drawPhoto();
  });
}
function fit(c) {
  const k = Math.min(devicePixelRatio || 1, 2);
  const [w, h] = [Math.round(c.clientWidth * k), Math.round(c.clientHeight * k)];
  if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
  return k;
}
/** Points déplaçables de la photo affichée. */
function handles() {
  const p = piece();
  if (!p) return [];
  const list = [];
  const push = (holder, key, color, label) => holder?.[key] && list.push({ holder, key, color, label });
  if (tool === "aplomb" || tool === "deux" || tool === "trace") draft.forEach((_, i) => push(draft, i, "#ff5a36"));
  if (tool === "aplomb") return list;
  if (mode === "angles") {
    if (shot === 0) {
      (p.sol || []).forEach((_, i) => push(p.sol, i, "#ffd23f", String(i + 1)));
      push(p, "plafond", "#3ddcff", "Plafond");
    } else (current().coins || []).forEach((c) => push(c, 1, "#ffd23f", String(c[0] + 1)));
  }
  if (mode === "ouvertures") for (const o of p.ouvertures || []) if ((o.photo || 0) === shot) push(o, "a", "#3ddcff"), push(o, "b", "#3ddcff");
  if (mode === "appareils") for (const d of p.appareils || []) if ((d.photo || 0) === shot) push(d, "at", SWATCH[d.categorie], d === picked ? d.type || TYPES[d.categorie] : "");
  if (mode === "traces") for (const t of p.traces || []) if ((t.photo || 0) === shot) t.points.forEach((_, i) => push(t.points, i, "#b7c4ce"));
  return list;
}
function drawPhoto() {
  fit(canvas);
  const k = fit($("traits"));
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0.063, 0.078, 0.094, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  const b = basis();
  const uni = (n) => gl.getUniformLocation(program, n);
  if (texture) {
    gl.uniform3fv(uni("f"), b.f);
    gl.uniform3fv(uni("r"), b.r);
    gl.uniform3fv(uni("u"), b.u);
    gl.uniform2f(uni("k"), b.kx, b.ky);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const c = $("traits").getContext("2d");
  c.setTransform(k, 0, 0, k, 0, 0);
  c.clearRect(0, 0, 1e4, 1e4);
  if (!piece()) return;
  const r = room();
  const s = r?.photos[shot];
  const line = (a, q, color, width = 2) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    let pen = false;
    for (let i = 0; i <= 16; i++) {
      const w = [0, 1, 2].map((j) => a[j] + ((q[j] - a[j]) * i) / 16);
      const [dx, dz] = [w[0] - s.at[0], w[2] - s.at[1]];
      const at = toScreen([dx * Math.cos(s.angle) + dz * Math.sin(s.angle), w[1] - s.h, dz * Math.cos(s.angle) - dx * Math.sin(s.angle)], b);
      if (at) pen ? c.lineTo(...at) : c.moveTo(...at);
      pen = Boolean(at);
    }
    c.stroke();
  };
  if (r && s && s.placed !== false && tool !== "aplomb") {
    r.poly.forEach((p, i) => {
      const q = r.poly[(i + 1) % r.poly.length];
      line([p[0], 0, p[1]], [q[0], 0, q[1]], "#ffd23f", 2.5);
      line([p[0], r.H, p[1]], [q[0], r.H, q[1]], r.hSupposee ? "rgba(255,210,63,.45)" : "#ffd23f");
      line([p[0], 0, p[1]], [p[0], r.H, p[1]], "#ffd23f");
    });
    for (const o of r.openings) {
      const p = r.poly[o.wall];
      const q = r.poly[(o.wall + 1) % r.poly.length];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const at = (t, y) => [p[0] + ((q[0] - p[0]) * t) / L, y, p[1] + ((q[1] - p[1]) * t) / L];
      const box = [at(o.s0, o.y0), at(o.s1, o.y0), at(o.s1, o.y1), at(o.s0, o.y1)];
      box.forEach((a, i) => line(a, box[(i + 1) % 4], "#3ddcff"));
    }
    for (const t of r.traces) t.pts.slice(1).forEach((q, i) => line([t.pts[i].at[0], t.pts[i].y, t.pts[i].at[1]], [q.at[0], q.y, q.at[1]], "#e4edf3", 4));
  }
  c.font = "600 15px 'IBM Plex Sans', sans-serif";
  if (tool === "aplomb") {
    for (let i = 0; i + 1 < draft.length; i += 2) {
      const [p, q] = [draft[i], draft[i + 1]].map((uv) => toScreen(direction(uv), b));
      if (!p || !q) continue;
      c.strokeStyle = "#ff5a36";
      c.beginPath();
      c.moveTo(...p);
      c.lineTo(...q);
      c.stroke();
    }
  }
  for (const h of handles()) {
    const at = toScreen(direction(h.holder[h.key]), b);
    if (!at) continue;
    c.beginPath();
    c.arc(...at, 9, 0, 7);
    c.fillStyle = "rgba(16,20,24,.35)";
    c.fill();
    c.strokeStyle = h.color;
    c.lineWidth = 3;
    c.stroke();
    c.fillStyle = h.color;
    c.fillRect(at[0] - 1.5, at[1] - 1.5, 3, 3);
    if (!h.label) continue;
    c.lineWidth = 4;
    c.strokeStyle = "#101418";
    c.strokeText(h.label, at[0] + 14, at[1] - 10);
    c.fillText(h.label, at[0] + 14, at[1] - 10);
  }
}

/* ---------- pointer ---------- */
function put(uv) {
  const p = piece();
  if (!p) return;
  const photo = shot || undefined;
  if (tool === "aplomb" || tool === "trace") {
    draft.push(uv);
    return show();
  }
  if (mode === "angles") {
    if (shot > 0) {
      return change(() => {
        const list = (current().coins ||= []);
        const old = list.find((c) => c[0] === corner);
        if (old) old[1] = uv;
        else list.push([corner, uv]);
        corner = (corner + 1) % p.sol.length;
      });
    }
    return change(() => {
      if (tool === "plafond") {
        p.plafond = uv;
        p.hauteurPlafond = null;
        tool = null;
      } else (p.sol ||= []).push(uv);
    });
  }
  if (!room()) return say("Pointe d'abord les angles de la pièce.");
  if (mode === "ouvertures") {
    draft.push(uv);
    tool = "deux";
    if (draft.length < 2) return show();
    const [a, b] = draft;
    draft = [];
    tool = null;
    return change(() => {
      const list = (p.ouvertures ||= []);
      list.push({ id: freeId(list, "o"), type: door.type, a, b, photo });
      const read = solveReleve(releve).rooms.find((r) => r.id === p.id)?.openings;
      if (!read?.some((o) => o.id === list.at(-1).id)) {
        list.pop();
        say("Ouverture illisible. Touche un coin en bas, puis le coin opposé en haut, sur le même mur.");
      } else say();
    });
  }
  if (mode === "appareils") {
    change(() => {
      const d = { ...form, at: uv, photo };
      (p.appareils ||= []).push(d);
      picked = null;
    });
  }
}
const fingers = new Map();
let start = null;
let grab = null;
let pinch = 0;
const board = $("traits");
board.addEventListener("pointerdown", (e) => {
  board.setPointerCapture(e.pointerId);
  const at = [e.offsetX, e.offsetY];
  fingers.set(e.pointerId, at);
  pinch = 0;
  start = fingers.size === 1 ? at : null;
  grab = null;
  if (!start) return;
  let best = 26;
  for (const h of handles()) {
    const s = toScreen(direction(h.holder[h.key]));
    const d = s && Math.hypot(s[0] - at[0], s[1] - at[1]);
    if (s && d < best) (best = d), (grab = { ...h, from: s, before: JSON.stringify(releve), moved: false });
  }
});
board.addEventListener("pointermove", (e) => {
  const last = fingers.get(e.pointerId);
  if (!last) return;
  const at = [e.offsetX, e.offsetY];
  fingers.set(e.pointerId, at);
  if (fingers.size === 2) {
    const [a, b] = [...fingers.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (pinch) zoom(pinch / d);
    pinch = d;
    return;
  }
  if (start && Math.hypot(at[0] - start[0], at[1] - start[1]) < 6) return;
  if (grab && start) {
    // Le point suit le doigt sans se mettre dessous : on garde l'écart du départ.
    start = [start[0], start[1]];
    grab.moved = true;
    grab.holder[grab.key] = toUV(grab.from[0] + at[0] - start[0], grab.from[1] + at[1] - start[1]);
    solved = solveReleve(releve);
    return draw();
  }
  const k = view.fov / canvas.clientHeight;
  view.yaw -= (at[0] - last[0]) * k;
  view.pitch = Math.max(-1.5, Math.min(1.5, view.pitch + (at[1] - last[1]) * k));
  if (start) start = [1e9, 1e9];
  draw();
});
function release(e) {
  if (!fingers.delete(e.pointerId)) return;
  pinch = 0;
  const at = [e.offsetX, e.offsetY];
  if (grab?.moved) {
    undo.push(grab.before);
    update();
  } else if (e.type === "pointerup" && start && Math.hypot(at[0] - start[0], at[1] - start[1]) < 8) {
    if (grab && mode === "appareils") {
      picked = piece().appareils.find((d) => d === grab.holder) || null;
      show();
    } else if (!grab) put(toUV(...at));
  }
  start = null;
  grab = null;
}
board.addEventListener("pointerup", release);
board.addEventListener("pointercancel", release);
function zoom(k) {
  view.fov = Math.max(0.12, Math.min(1.75, view.fov * k));
  draw();
}
board.addEventListener("wheel", (e) => {
  e.preventDefault();
  zoom(Math.exp(e.deltaY * 0.0012));
}, { passive: false });
board.addEventListener("keydown", (e) => {
  const step = view.fov / 8;
  const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
  if (!move) return;
  e.preventDefault();
  view.yaw += move[0];
  view.pitch = Math.max(-1.5, Math.min(1.5, view.pitch + move[1]));
  draw();
});

/* ---------- plan ---------- */
const plan = $("plan");
let scale = null;
function drawPlan() {
  const k = fit(plan);
  const c = plan.getContext("2d");
  c.setTransform(k, 0, 0, k, 0, 0);
  const [W, H] = [plan.clientWidth, plan.clientHeight];
  c.fillStyle = "#101418";
  c.fillRect(0, 0, W, H);
  if (!solved.rooms.length) return;
  const all = solved.rooms.map((r) => r.poly.map((p) => toWorld(r.pose, p)));
  const xs = all.flat().map((p) => p[0]);
  const zs = all.flat().map((p) => p[1]);
  const box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
  const s = Math.min((W - 60) / (box[2] - box[0]), (H - 60) / (box[3] - box[1]));
  if (!planDrag) scale = { s, x: (W - s * (box[0] + box[2])) / 2, z: (H - s * (box[1] + box[3])) / 2 };
  const px = (p) => [p[0] * scale.s + scale.x, p[1] * scale.s + scale.z];
  c.textAlign = "center";
  c.textBaseline = "middle";
  solved.rooms.forEach((r, n) => {
    const poly = all[n];
    const active = r.id === piece()?.id;
    c.beginPath();
    poly.forEach((p, i) => (i ? c.lineTo(...px(p)) : c.moveTo(...px(p))));
    c.closePath();
    c.fillStyle = active ? "#2a2d25" : "#1b2329";
    c.fill();
    c.strokeStyle = "#f4f1ea";
    c.lineWidth = 4;
    c.stroke();
    const seg = (i, a, b, color, width) => {
      const [p, q] = [poly[i], poly[(i + 1) % poly.length]];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const at = (t) => px([p[0] + ((q[0] - p[0]) * t) / L, p[1] + ((q[1] - p[1]) * t) / L]);
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(...at(a));
      c.lineTo(...at(b));
      c.stroke();
    };
    for (const o of r.openings) seg(o.wall, o.s0, o.s1, o.type === "fenetre" ? "#3ddcff" : "#101418", 6);
    const lengths = wallLengths(r);
    if (active && Number.isInteger(picked)) seg(picked, 0, lengths[picked], "#ffd23f", 6);
    c.font = "15px 'IBM Plex Sans', sans-serif";
    lengths.forEach((L, i) => {
      // Sur petit écran, seules les cotes de la pièce choisie restent lisibles.
      if (L * scale.s < 44 || (!active && scale.s < 70)) return;
      const [p, q] = [px(poly[i]), px(poly[(i + 1) % poly.length])];
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      c.save();
      c.translate((p[0] + q[0]) / 2 - ((q[1] - p[1]) / d) * 13, (p[1] + q[1]) / 2 + ((q[0] - p[0]) / d) * 13);
      let a = Math.atan2(q[1] - p[1], q[0] - p[0]);
      if (a > Math.PI / 2 + 0.01 || a <= -Math.PI / 2 + 0.01) a += Math.PI;
      c.rotate(a);
      c.fillStyle = "#ffd23f";
      c.fillText(L.toFixed(2), 0, 0);
      c.restore();
    });
    for (const d of r.devices) {
      const [x, y] = px(toWorld(r.pose, d.hit.at));
      c.fillStyle = SWATCH[d.categorie];
      c.fillRect(x - 4, y - 4, 8, 8);
    }
    const mid = px(poly.reduce((a, p) => [a[0] + p[0] / poly.length, a[1] + p[1] / poly.length], [0, 0]));
    c.fillStyle = "#f4f1ea";
    c.font = "600 15px 'IBM Plex Sans', sans-serif";
    const wide = (Math.max(...poly.map((p) => p[0])) - Math.min(...poly.map((p) => p[0]))) * scale.s;
    c.fillText(r.nom, mid[0], mid[1] - 9, wide - 10);
    if (wide < 70) return;
    c.font = "14px 'IBM Plex Sans', sans-serif";
    c.fillText(`${r.poly.reduce((t, p, i) => t + (p[0] * r.poly[(i + 1) % r.poly.length][1] - r.poly[(i + 1) % r.poly.length][0] * p[1]) / 2, 0).toFixed(1)} m²`, mid[0], mid[1] + 9);
  });
}
let planDrag = null;
const linked = (id) => releve.liens.some((l) => l[0][0] === id || l[1][0] === id);
plan.addEventListener("pointerdown", (e) => {
  if (!scale) return;
  const at = [(e.offsetX - scale.x) / scale.s, (e.offsetY - scale.z) / scale.s];
  let best = null;
  for (const r of solved.rooms) {
    const poly = r.poly.map((p) => toWorld(r.pose, p));
    let inside = false;
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length];
      if (p[1] > at[1] !== q[1] > at[1] && at[0] < ((q[0] - p[0]) * (at[1] - p[1])) / (q[1] - p[1]) + p[0]) inside = !inside;
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const t = Math.max(0, Math.min(1, ((at[0] - p[0]) * (q[0] - p[0]) + (at[1] - p[1]) * (q[1] - p[1])) / L ** 2));
      const d = Math.hypot(p[0] + (q[0] - p[0]) * t - at[0], p[1] + (q[1] - p[1]) * t - at[1]) * scale.s;
      if (d < 22 && (!best || best.wall == null || d < best.d)) best = { r, wall: i, d };
    });
    if (inside && !best) best = { r, wall: null };
  }
  if (!best) return;
  plan.setPointerCapture(e.pointerId);
  planDrag = { ...best, x: e.offsetX, y: e.offsetY, pose: { ...best.r.pose }, moved: false };
});
plan.addEventListener("pointermove", (e) => {
  if (!planDrag) return;
  const [dx, dy] = [e.offsetX - planDrag.x, e.offsetY - planDrag.y];
  if (!planDrag.moved && Math.hypot(dx, dy) < 8) return;
  if (planDrag.r.id === releve.pieces[0].id || linked(planDrag.r.id)) return;
  planDrag.moved = true;
  const p = releve.pieces.find((q) => q.id === planDrag.r.id);
  p.pose = { x: planDrag.pose.x + dx / scale.s, z: planDrag.pose.z + dy / scale.s, angle: planDrag.pose.angle };
  solved = solveReleve(releve);
  draw();
});
plan.addEventListener("pointerup", () => {
  if (!planDrag) return;
  here = releve.pieces.findIndex((p) => p.id === planDrag.r.id);
  shot = 0;
  picked = planDrag.moved ? null : planDrag.wall;
  planDrag = null;
  update();
});

/* ---------- panneau ---------- */
function remove(list, item) {
  list.splice(list.indexOf(item), 1);
}
const PANELS = {
  angles() {
    const p = piece();
    const r = room();
    const c = current();
    const rows = [];
    if (tool === "aplomb") {
      const done = draft.length >> 1;
      return [
        el("p", { textContent: `Touche le haut puis le bas d'une arête verticale : angle de mur, montant de porte. ${done} sur 2 au moins, prises dans des directions différentes.` }),
        el("div", { className: "rang" }, button("Annuler", () => ((tool = null), (draft = []), show())), button("Redresser la photo", level, { className: "fort", disabled: done < 2 })),
      ];
    }
    if (shot > 0) {
      rows.push(el("p", { textContent: `Deuxième photo : touche au sol l'angle ${corner + 1}, puis au moins un autre. Les numéros sont ceux de la première photo.` }));
      rows.push(el("div", { className: "rang" }, ...p.sol.map((_, i) => button(String(i + 1), () => ((corner = i), show()), { "aria-pressed": String(i === corner) }))));
    } else {
      rows.push(
        el("p", {
          textContent:
            tool === "plafond"
              ? "Touche le plafond, juste au-dessus d'un angle dont tu vois le sol."
              : (p.sol || []).length < 3
                ? "Fais le tour de la pièce et touche chaque angle au sol. Angle caché par un meuble : touche-le au plafond."
                : "Le trait jaune doit coller aux murs. Tire un point pour corriger.",
        }),
      );
      rows.push(
        el(
          "div",
          { className: "rang" },
          button("Plafond", () => ((tool = tool === "plafond" ? null : "plafond"), show()), { "aria-pressed": String(tool === "plafond") }),
          button("Effacer le dernier angle", () => change(() => p.sol.pop()), { disabled: !(p.sol || []).length }),
        ),
      );
    }
    const num = (value, set, step = "0.01") => el("input", { type: "number", inputMode: "decimal", step, value: value ?? "", onchange: (e) => change(() => set(e.target.value === "" ? null : Number(e.target.value.replace(",", ".")))) });
    rows.push(
      el(
        "div",
        { className: "rang" },
        field("Hauteur de l'objectif (m)", num(c.hauteur, (v) => (c.hauteur = v > 0.2 ? v : 1.5))),
        shot === 0 ? field("Hauteur de plafond (m)", num(p.hauteurPlafond ?? (r && !r.hSupposee ? Number(r.H.toFixed(2)) : null), (v) => ((p.hauteurPlafond = v), v && (p.plafond = null)))) : null,
      ),
    );
    if (r) rows.push(el("p", { className: "doux", textContent: `Murs : ${wallLengths(r).map((l) => l.toFixed(2)).join(", ")} m. Erreur probable par angle : ${Math.round(r.error * 100)} cm.` }));
    rows.push(
      el(
        "div",
        { className: "rang" },
        button("Photo penchée", () => ((tool = "aplomb"), (draft = []), show())),
        shot === 0 ? button(p.droits === false ? "Murs libres" : "Murs d'équerre", () => change(() => (p.droits = p.droits === false)), { "aria-pressed": String(p.droits !== false) }) : null,
        button("Autre photo ici", () => pick("autre"), { disabled: !r }),
        button("Supprimer", erase),
      ),
    );
    return rows;
  },
  ouvertures() {
    const p = piece();
    const names = releve.pieces.flatMap((q) => (q === p ? [] : (q.ouvertures || []).filter((o) => o.type !== "fenetre").map((o, i) => ({ ref: [q.id, o.id], text: `${q.nom}, ${OUVERTURES[o.type].toLowerCase()} ${i + 1}` }))));
    const same = (a, b) => a[0] === b[0] && a[1] === b[1];
    const r = room();
    return [
      el("p", { textContent: draft.length ? "Touche maintenant le coin opposé, en haut." : "Touche un coin de l'ouverture en bas, puis le coin opposé en haut." }),
      el("div", { className: "rang" }, ...Object.entries(OUVERTURES).map(([id, text]) => button(text, () => ((door.type = id), show()), { "aria-pressed": String(door.type === id) }))),
      el(
        "ul",
        {},
        ...(p.ouvertures || []).map((o) => {
          const read = r?.openings.find((q) => q.id === o.id);
          const me = [p.id, o.id];
          const link = releve.liens.find((l) => same(l[0], me) || same(l[1], me));
          const to = link && (same(link[0], me) ? link[1] : link[0]);
          const select = el("select", {
            onchange: (e) =>
              change(() => {
                const ref = names[Number(e.target.value)]?.ref;
                releve.liens = releve.liens.filter((l) => !l.some((q) => same(q, me) || (ref && same(q, ref))));
                if (ref) releve.liens.push([ref, me]);
              }),
          }, el("option", { value: "-1", textContent: "Rien de relevé" }), ...names.map((n, i) => el("option", { value: String(i), textContent: n.text, selected: Boolean(to && same(n.ref, to)) })));
          return el(
            "li",
            {},
            el("span", {}, OUVERTURES[o.type], el("small", { textContent: read ? `${m2(read.s1 - read.s0)} × ${m2(read.y1 - read.y0)}${read.y0 ? `, allège ${m2(read.y0)}` : ""}` : "Illisible" })),
            button("Supprimer", () => change(() => (remove(p.ouvertures, o), (releve.liens = releve.liens.filter((l) => !l.some((q) => same(q, me))))))),
            o.type === "fenetre" ? null : el("div", { className: "rang" }, field("Donne sur", select)),
          );
        }),
      ),
    ];
  },
  appareils() {
    const p = piece();
    const target = picked && typeof picked === "object" ? picked : form;
    const set = (key, value) => (target === form ? ((form[key] = value), show()) : change(() => (target[key] = value)));
    const text = (key, label, props = {}) => field(label, el("input", { type: "text", value: target[key] || "", onchange: (e) => set(key, e.target.value.trim()), ...props }));
    const r = room();
    return [
      el("p", { textContent: target === form ? "Remplis, puis touche l'appareil sur la photo, ou l'endroit où il faut le poser." : "Appareil choisi. Tire son point pour le déplacer." }),
      el("div", { className: "rang" }, ...Object.entries(TYPES).map(([id, t]) => button(t, () => famille(target, id), { "aria-pressed": String(target.categorie === id) }))),
      el("div", { className: "rang" }, ...ETATS.map((e) => button(e[0].toUpperCase() + e.slice(1), () => set("etat", e), { "aria-pressed": String(target.etat === e) }))),
      el("div", { className: "rang" }, text("type", "Type", { placeholder: "T13, 3×T13, Schéma 3" }), text("circuit", "Circuit", { placeholder: "F2" }), field("Hauteur d'axe (m)", el("input", { type: "text", inputMode: "decimal", placeholder: "lue sur la photo", value: target.axe ?? "", onchange: (e) => set("axe", Number(e.target.value.replace(",", ".")) || undefined) })), text("note", "Remarque")),
      target === form ? null : el("div", { className: "rang" }, button("Nouvel appareil", () => ((picked = null), show())), button("Supprimer", () => change(() => (remove(p.appareils, target), (picked = null))))),
      el(
        "ul",
        {},
        ...(p.appareils || []).map((d) => {
          const hit = r?.devices.find((q) => q.at === d.at)?.hit;
          return el("li", {}, el("span", {}, `${TYPES[d.categorie]} ${d.type || ""}`, el("small", { textContent: [d.etat, hit ? (hit.on === "mur" ? `axe à ${m2(hit.y)}` : hit.on) : "hors de la pièce", d.circuit].filter(Boolean).join(", ") })), button("Ouvrir", () => ((picked = d), look(d.at), show())));
        }),
      ),
    ];
  },
  traces() {
    const p = piece();
    const end = () => {
      const points = draft;
      draft = [];
      tool = null;
      change(() => (p.traces ||= []).push({ points, nom: "Tube", etat: form.etat === "existant" ? "existant" : "à poser", circuit: form.circuit, photo: shot || undefined }));
    };
    if (tool === "trace") {
      return [
        el("p", { textContent: `Touche chaque changement de direction du tube, angles de murs compris. ${draft.length} points.` }),
        el("div", { className: "rang" }, button("Annuler", () => ((draft = []), (tool = null), show())), button("Terminer", end, { className: "fort", disabled: draft.length < 2 })),
      ];
    }
    return [
      el("p", { textContent: "Dessine les tubes et canaux sur les murs, le sol ou le plafond." }),
      el("div", { className: "rang" }, text2("Circuit", form.circuit, (v) => (form.circuit = v)), ...["existant", "à poser"].map((e) => button(e[0].toUpperCase() + e.slice(1), () => ((form.etat = e), show()), { "aria-pressed": String(form.etat === e) }))),
      button("Nouveau tracé", () => ((tool = "trace"), (draft = []), show()), { className: "fort", disabled: !room() }),
      el(
        "ul",
        {},
        ...(p.traces || []).map((t) => {
          const pts = room()?.traces.find((q) => q.points === t.points)?.pts || [];
          const L = pts.slice(1).reduce((s, q, i) => s + Math.hypot(q.at[0] - pts[i].at[0], q.y - pts[i].y, q.at[1] - pts[i].at[1]), 0);
          return el("li", {}, el("span", {}, t.nom, el("small", { textContent: [t.etat, m2(L), t.circuit].filter(Boolean).join(", ") })), button("Supprimer", () => change(() => remove(p.traces, t))));
        }),
      ),
    ];
  },
  plan() {
    const p = piece();
    const r = room();
    const wall = r && Number.isInteger(picked) ? picked : null;
    const free = releve.pieces[0] !== p && !linked(p.id);
    return [
      el("p", { textContent: wall == null ? "Touche un mur pour donner sa cote au laser. Toute la pièce se recale dessus." : `Mur calculé : ${m2(wallLengths(r)[wall])}.` }),
      wall == null
        ? null
        : el(
            "div",
            { className: "rang" },
            text2("Cote mesurée (m)", "", (v) => {
              const real = Number(v.replace(",", "."));
              if (real > 0.1) change(() => ((p.hauteur = Number(heightFromMeasure(p, wall, real).toFixed(3))), (picked = null)));
            }, { inputMode: "decimal" }),
          ),
      el(
        "div",
        { className: "rang" },
        text2("Niveau du sol (m)", p.niveau ?? "", (v) => change(() => (p.niveau = v === "" ? undefined : Number(v.replace(",", ".")) || 0)), { inputMode: "decimal", placeholder: "comme la pièce voisine" }),
        text2("Épaisseur des murs (m)", releve.epaisseur, (v) => change(() => (releve.epaisseur = Math.min(0.6, Math.max(0.03, Number(v.replace(",", ".")) || 0.12)))), { inputMode: "decimal" }),
        free ? button("Tourner de 90°", () => change(() => (p.pose = { x: r.pose.x, z: r.pose.z, angle: r.pose.angle + Math.PI / 2 })), { disabled: !r }) : null,
      ),
      free ? el("p", { className: "doux", textContent: "Pièce libre : tire-la sur le plan, ou relie-la par une porte dans Portes." }) : null,
      el("ul", {}, ...solved.warnings.map((w) => el("li", {}, w))),
    ];
  },
};
/** Change de famille. Un type jamais modifié suit, un type saisi reste. */
function famille(target, id) {
  const apply = () => {
    if (target.type === PAR_DEFAUT[target.categorie]) target.type = PAR_DEFAUT[id];
    target.categorie = id;
  };
  if (target === form) (apply(), show());
  else change(apply);
}
function text2(label, value, set, props = {}) {
  return field(label, el("input", { type: "text", value, onchange: (e) => set(e.target.value.trim()), ...props }));
}
function look(uv) {
  const d = direction(uv);
  view.yaw = Math.atan2(d[2], d[0]);
  view.pitch = Math.asin(d[1]);
}
function go(i, k = 0) {
  here = i;
  shot = k;
  tool = null;
  draft = [];
  picked = null;
  corner = 0;
  show();
}
function show() {
  const p = piece();
  $("accueil").hidden = Boolean(p);
  document.querySelector("aside").hidden = !p;
  document.body.style.gridTemplate = p ? "" : "minmax(0, 1fr) / minmax(0, 1fr)";
  if (!p) return;
  $("nom").value = nom;
  $("pieces").replaceChildren(
    ...releve.pieces.flatMap((q, i) =>
      shots(q).map((_, k) =>
        button(k ? `${q.nom} (${k + 1})` : q.nom, () => {
          if (i === here && k === shot && k === 0) rename(q);
          else go(i, k);
        }, { role: "tab", "aria-selected": String(i === here && k === shot) }),
      ),
    ),
    button("Ajouter une pièce", () => pick("piece")),
  );
  $("modes").replaceChildren(...Object.entries(MODES).map(([id, text]) => button(text, () => ((mode = id), (tool = null), (draft = []), (picked = null), say(), show()), { role: "tab", "aria-selected": String(id === mode) })));
  const flat = mode === "plan";
  plan.hidden = !flat;
  canvas.hidden = board.hidden = flat;
  const panel = PANELS[mode]().filter(Boolean);
  if (undo.length && !tool) panel.push(button("Annuler la dernière action", back));
  $("etape").replaceChildren(...panel);
  $("voir").disabled = !solved.rooms.length;
  loadShot();
  draw();
}
function rename(p) {
  const input = el("input", { type: "text", value: p.nom, "aria-label": "Nom de la pièce" });
  const end = () => input.isConnected && change(() => (p.nom = input.value.trim() || p.nom));
  input.addEventListener("blur", end);
  input.addEventListener("keydown", (e) => e.key === "Enter" && input.blur());
  $("pieces").children[releve.pieces.slice(0, here).reduce((n, q) => n + shots(q).length, 0)].replaceWith(input);
  input.select();
}
function back() {
  releve = JSON.parse(undo.pop());
  here = Math.min(here, releve.pieces.length - 1);
  shot = 0;
  picked = null;
  say();
  update();
}
let sure = 0;
function erase() {
  if (Date.now() - sure > 4000) {
    sure = Date.now();
    return say(shot ? "Touche encore Supprimer pour retirer cette photo." : `Touche encore Supprimer pour retirer ${piece().nom}.`);
  }
  sure = 0;
  say();
  change(() => {
    const p = piece();
    if (shot) p.autres.splice(shot - 1, 1);
    else {
      releve.pieces.splice(here, 1);
      releve.liens = releve.liens.filter((l) => !l.some((q) => q[0] === p.id));
      here = Math.max(0, here - 1);
    }
    shot = 0;
  });
}

/* ---------- fichiers ---------- */
let asked = "piece";
function pick(kind) {
  asked = kind;
  $("fichier").value = "";
  $("fichier").click();
}
const pixels = (image, w, h) => {
  const c = el("canvas", { width: w, height: h });
  const x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(image, 0, 0, w, h);
  return x.getImageData(0, 0, w, h);
};
function toJpeg({ data, width, height }) {
  const c = el("canvas", { width, height });
  c.getContext("2d").putImageData(new ImageData(data, width, height), 0, 0);
  return new Promise((resolve) => c.toBlob(resolve, "image/jpeg", 0.88));
}
$("fichier").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) return say("Cette image ne s'ouvre pas. Prends un JPEG.");
  if (Math.abs(image.width / image.height - 2) < 0.03) {
    const w = Math.min(MAX, image.width);
    return addShot(await toJpeg(pixels(image, w, Math.round(w / 2))));
  }
  if (image.width / image.height < 1.6) return say("Une photo normale ne suffit pas. Il faut une photo 360°, ou un panoramique fait le tour complet de la pièce.");
  const show = () => {
    $("tour-v").textContent = `${$("tour").value}°`;
    $("horizon-v").textContent = `${$("horizon").value} %`;
  };
  $("tour").oninput = $("horizon").oninput = show;
  show();
  $("bande-non").onclick = () => $("bande").close();
  $("bande-oui").onclick = async () => {
    $("bande").close();
    const w = Math.min(6000, image.width);
    addShot(await toJpeg(fromStrip(pixels(image, w, Math.round((w * image.height) / image.width)), { tour: Number($("tour").value), horizon: Number($("horizon").value) / 100, width: MAX })), true);
  };
  $("bande").showModal();
});
function addShot(blob, strip = false) {
  let n = photos.size + 1;
  while (photos.has(`photo-${n}.jpg`)) n++;
  const photo = `photo-${n}.jpg`;
  photos.set(photo, blob);
  const hauteur = current()?.hauteur || 1.5;
  Object.assign(view, { yaw: 0, pitch: -0.15, fov: 1.3 });
  say(strip ? "Bande étalée. Mesure un mur au laser et donne sa cote dans Plan, sinon les cotes ne valent rien." : "");
  mode = "angles";
  change(() => {
    if (asked === "autre" && piece()) {
      (piece().autres ||= []).push({ photo, hauteur, coins: [] });
      go(here, piece().autres.length);
    } else {
      releve.pieces.push({ id: freeId(releve.pieces, "piece-"), nom: `Pièce ${releve.pieces.length + 1}`, photo, hauteur, sol: [] });
      go(releve.pieces.length - 1);
    }
  });
}
async function level() {
  const edges = [];
  for (let i = 0; i + 1 < draft.length; i += 2) edges.push([draft[i], draft[i + 1]]);
  const r = levelRotation(edges);
  if (!r) return say("Ces arêtes sont dans la même direction. Prends-en une sur un autre mur.");
  if (r.tilt > 45) return say("Redressement impossible. Vérifie que chaque arête est bien verticale.");
  say("Je redresse la photo…");
  await new Promise((ok) => setTimeout(ok, 30));
  const c = current();
  const image = await createImageBitmap(photos.get(c.photo));
  const fresh = await toJpeg(straighten(pixels(image, image.width, image.height), r.m));
  let n = photos.size + 1;
  while (photos.has(`photo-${n}.jpg`)) n++;
  const photo = `photo-${n}.jpg`;
  photos.set(photo, fresh);
  tool = null;
  draft = [];
  const move = (uv) => uvOf(turn(r.m, direction(uv)));
  change(() => {
    const p = piece();
    c.photo = photo;
    if (shot === 0) {
      p.sol = (p.sol || []).map(move);
      if (p.plafond) p.plafond = move(p.plafond);
    } else for (const q of c.coins || []) q[1] = move(q[1]);
    for (const o of p.ouvertures || []) if ((o.photo || 0) === shot) (o.a = move(o.a)), (o.b = move(o.b));
    for (const d of p.appareils || []) if ((d.photo || 0) === shot) d.at = move(d.at);
    for (const t of p.traces || []) if ((t.photo || 0) === shot) t.points = t.points.map(move);
  });
  say(`Photo redressée de ${r.tilt.toFixed(1)}°.`);
}

function visite() {
  return { nom: nom || "Relevé", note: "Relevé sur photos. Cotes à contrôler sur place avant de commander ou de percer.", releve };
}
const used = () => new Set(releve.pieces.flatMap((p) => shots(p).map((s) => s.photo)));
async function exporter() {
  const files = { "visite.json": strToU8(JSON.stringify(visite(), null, 1)) };
  for (const name of used()) if (photos.has(name)) files[name] = [new Uint8Array(await photos.get(name).arrayBuffer()), { level: 0 }];
  const data = new Blob([zipSync(files)], { type: "application/zip" });
  const filename = `${slug(nom) || "releve"}.zip`;
  if (window.claude) {
    const downloads = await window.claude.use("downloads");
    if (!downloads) return say("L'enregistrement n'est pas possible dans cette fenêtre. Le relevé reste gardé sur cet appareil.");
    try {
      await downloads.save({ filename, data });
      say("Relevé enregistré. Envoie ce fichier .zip à Claude pour en faire un lien.");
    } catch {
      say("Enregistrement annulé.");
    }
    return;
  }
  const a = el("a", { href: URL.createObjectURL(data), download: filename });
  a.click();
  say("Relevé enregistré.");
}
$("ouvrir").addEventListener("change", async (e) => {
  try {
    const files = unzipSync(new Uint8Array(await e.target.files[0].arrayBuffer()));
    const json = JSON.parse(strFromU8(files["visite.json"]));
    if (!json.releve?.pieces?.length) throw new Error();
    nom = json.nom || "";
    releve = json.releve;
    releve.liens ||= [];
    photos = new Map(Object.entries(files).filter(([n]) => n !== "visite.json").map(([n, d]) => [n, new Blob([d], { type: "image/jpeg" })]));
    mode = "plan";
    update();
  } catch {
    $("accueil").querySelector("p").textContent = "Ce fichier n'est pas un relevé.";
  }
});
$("commencer").addEventListener("click", () => pick("piece"));
$("nom").addEventListener("change", (e) => {
  nom = e.target.value.trim();
  save();
});
$("exporter").addEventListener("click", exporter);
$("voir").addEventListener("click", () => {
  const ready = (e) => {
    if (e.source !== $("cadre").contentWindow || !e.data?.visitePrete) return;
    removeEventListener("message", ready);
    const shotsUsed = used();
    e.source.postMessage({ brouillon: visite(), photos: Object.fromEntries([...photos].filter(([n]) => shotsUsed.has(n))) }, "*");
  };
  addEventListener("message", ready);
  $("essai").showModal();
  $("cadre").src = "./visite.html#brouillon";
});
$("essai").addEventListener("close", () => $("cadre").removeAttribute("src"));
$("essai-ferme").addEventListener("click", () => $("essai").close());
addEventListener("resize", draw);
new ResizeObserver(draw).observe($("vue"));

store("readonly", (s) => s.get("courant")).then((old) => {
  if (!old?.releve?.pieces?.length || releve.pieces.length) return;
  ({ nom, releve } = old);
  photos = new Map(old.photos);
  update();
}).catch(() => {}).finally(show);
if (import.meta.env.DEV) window.__releve = { get releve() { return releve; }, get solved() { return solved; }, view, draw, toScreen, direction, set(r, p, n) { releve = r; photos = p; nom = n; update(); } };
