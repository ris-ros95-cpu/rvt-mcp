import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/600.css";
import "./visite.css";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import QRCode from "qrcode";
import { CATEGORIES, categoryLabel, deviceType, ELECTRICAL, SWATCH } from "./categories.js";
import { ETATS, pointsFromReleve, solveReleve } from "./releve.js";
import { sceneFromReleve } from "./releve-scene.js";
import { firstLook, measureText, nearestPoint, nextPoint, pointsFromRooms, readVisite, roomAt, slug } from "./visite-points.js";

const $ = (id) => document.getElementById(id);
const canvas = $("vue");
const query = new URLSearchParams(location.search);
const editing = query.has("reglage");
const dossier = `./visites/${(query.get("v") || document.documentElement.dataset.visite || "demo").replace(/[^\w-]/g, "")}/`;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const up = new THREE.Vector3(0, 1, 0);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.setClearColor(0x101418);
renderer.xr.enabled = true;
const labels = new CSS2DRenderer({ element: $("etiquettes") });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, 1, 0.03, 600);
const rig = new THREE.Group();
rig.add(camera);
scene.add(rig);

const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = !calm;
orbit.addEventListener("change", () => draw());

const state = {
  vue: null,
  visite: null,
  rooms: [],
  floorY: 0,
  here: null,
  room: null,
  yaw: 0,
  pitch: -0.08,
  zoom: 1,
  mix: 0.35,
  hidden: new Set(),
  hiddenEtat: new Set(),
  selected: null,
  measuring: false,
  measure: [],
  adding: false,
  flight: null,
};

/* ---------- dessin à la demande : la batterie du téléphone compte ---------- */
let dirty = true;
function draw() {
  dirty = true;
}
renderer.setAnimationLoop((time) => {
  if (state.flight) state.flight(time);
  if (orbit.enabled) orbit.update();
  if (!dirty && !renderer.xr.isPresenting) return;
  dirty = false;
  renderer.render(scene, camera);
  if (!renderer.xr.isPresenting) labels.render(scene, camera);
});

function resize() {
  const w = innerWidth;
  const h = innerHeight;
  renderer.setSize(w, h, false);
  labels.setSize(w, h);
  camera.aspect = w / h;
  applyLens();
}
function lens() {
  if (state.vue === "plan") return 9;
  if (state.vue === "maquette") return 45;
  return Math.max(22, Math.min(100, (camera.aspect < 1 ? 82 : 66) / state.zoom));
}
function applyLens(fov = lens()) {
  camera.fov = fov;
  // Vu de haut et de loin, un plan proche trop court fait se mélanger sols et murs.
  camera.near = state.vue === "visite" || state.vue === null ? 0.03 : 0.5;
  camera.updateProjectionMatrix();
  draw();
}
addEventListener("resize", resize);

/* ---------- matières ---------- */
const VERTEX = "varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }";
const COMMON = `varying vec3 vW;
  vec3 normale(){ return normalize(cross(dFdx(vW),dFdy(vW))); }
  float ombre(){ return .66+.34*abs(dot(normale(),normalize(vec3(.45,.8,.25)))); }
  vec3 photo(sampler2D t, vec3 c, float angle){
    vec3 d=normalize(vW-c);
    float u=fract((atan(d.z,d.x)-angle)/6.28318530718+.5);
    return texture2D(t,vec2(u,asin(clamp(d.y,-1.,1.))/3.14159265359+.5)).rgb;
  }`;

/** Deux photos en fondu, projetées depuis leur point de vue sur les murs du modèle. */
const blank = new THREE.DataTexture(new Uint8Array([40, 48, 54, 255]), 1, 1);
blank.needsUpdate = true;
const side = () => ({ tex: { value: blank }, at: { value: new THREE.Vector3() }, angle: { value: 0 }, has: { value: 0 } });
const A = side();
const B = side();
const fade = { value: 0 };
const planMix = { value: 0 };
const walkUniforms = {
  tA: A.tex, cA: A.at, aA: A.angle, hA: A.has,
  tB: B.tex, cB: B.at, aB: B.angle, hB: B.has,
  fade, planMix,
};
function walkMaterial(hex, options = {}) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...walkUniforms, base: { value: new THREE.Color(hex) } },
    vertexShader: VERTEX,
    fragmentShader: `${COMMON}
      uniform sampler2D tA,tB; uniform vec3 cA,cB,base; uniform float aA,aB,hA,hB,fade,planMix;
      void main(){
        vec3 plein=base*ombre();
        vec3 a=mix(plein,photo(tA,cA,aA),hA), b=mix(plein,photo(tB,cB,aB),hB);
        gl_FragColor=vec4(mix(mix(a,b,fade),plein,planMix),1.);
        #include <colorspace_fragment>
      }`,
    ...options,
  });
}

/** Vue de dessus et maquette : chaque pièce reçoit sa photo, seulement sur ses faces intérieures. */
function roomMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: { ...uniforms, planMix, base: { value: new THREE.Color("#aab4ba") } },
    vertexShader: VERTEX,
    fragmentShader: `${COMMON}
      uniform sampler2D tex; uniform vec3 at,lo,hi,base; uniform float angle,has,planMix;
      void main(){
        if(any(lessThan(vW,lo-vec3(.03,.06,.03)))||any(greaterThan(vW,hi+vec3(.03,-.002,.03)))) discard;
        // La photo ne voit pas le dos des murs : on ne l'y colle pas.
        if(has>.5&&dot(normale(),at-vW)<0.) discard;
        vec3 plein=base*ombre();
        gl_FragColor=vec4(mix(mix(plein,photo(tex,at,angle),has),plein,planMix),1.);
        #include <colorspace_fragment>
      }`,
  });
}
/** Dessus des murs, blanc. Bleuté sous 2 m : l'allège d'une fenêtre. */
const slabMaterial = new THREE.MeshBasicMaterial({ color: 0x59636a, side: THREE.DoubleSide });
const capMaterial = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: { floorY: { value: 0 } },
  vertexShader: VERTEX,
  fragmentShader: `${COMMON}
    uniform float floorY;
    void main(){
      float h=vW.y-floorY;
      if(abs(normale().y)<.5||h<.05) discard;
      gl_FragColor=vec4(h<2.?vec3(.32,.62,.72):vec3(.9),1.);
      #include <colorspace_fragment>
    }`,
});

/** Électricité : `xray` passe devant les murs pour la pièce où l'on est. */
const elecOpacity = { value: 1 };
const elecMaterials = {};
function elecMaterial(category, xray) {
  const key = `${category}${xray}`;
  elecMaterials[key] ||= new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthTest: !xray,
    depthWrite: false,
    uniforms: { base: { value: new THREE.Color(SWATCH[category]) }, opacity: elecOpacity },
    vertexShader: VERTEX,
    fragmentShader: `${COMMON} uniform vec3 base; uniform float opacity;
      void main(){ gl_FragColor=vec4(base*ombre(),opacity); 
        #include <colorspace_fragment>
      }`,
  });
  return elecMaterials[key];
}

/* ---------- modèle ---------- */
const walls = new THREE.Group();
const caps = new THREE.Group();
const roomPasses = new THREE.Group();
const elec = new THREE.Group();
const rings = new THREE.Group();
const names = new THREE.Group();
const tools = new THREE.Group();
scene.add(walls, caps, roomPasses, elec, rings, names, tools);
const sky = new THREE.Mesh(new THREE.SphereGeometry(200, 48, 32), walkMaterial("#1b2329", { side: THREE.BackSide, depthWrite: false }));
sky.renderOrder = -1;
sky.frustumCulled = false;
scene.add(sky);

function boxOf(mesh) {
  return new THREE.Box3().setFromObject(mesh);
}

/** Ce qui reste à faire se voit de loin : cercle jaune à poser, cercle rouge à déposer. L'existant n'en a pas. */
const ETAT_TEINTE = { "à poser": "#ffd23f", "à déposer": "#ff3b3b" };
function markEtat(mesh) {
  const { etat, surface } = mesh.userData;
  if (!ETAT_TEINTE[etat] || !surface) return;
  const { width, height, depth } = mesh.geometry.parameters;
  const flat = surface !== "mur";
  const r = Math.hypot(width, flat ? depth : height) / 2 + 0.03;
  const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.025, 40), new THREE.MeshBasicMaterial({ color: ETAT_TEINTE[etat], side: THREE.DoubleSide }));
  if (flat) {
    ring.rotation.x = Math.PI / 2;
    ring.position.y = (surface === "sol" ? 1 : -1) * (height / 2 + 0.004);
  } else ring.position.z = depth / 2 + 0.004;
  mesh.add(ring);
}

/** Le GLB peut mettre les données sur le groupe parent. */
function dataOf(mesh) {
  let data = {};
  for (let o = mesh; o; o = o.parent) data = { ...o.userData, ...data };
  return data;
}

function buildModel(root) {
  root.updateWorldMatrix(true, true);
  const wallMaterials = {};
  const meshes = [];
  root.traverse((m) => m.isMesh && meshes.push(m));
  for (const source of meshes) {
    const data = dataOf(source);
    const category = data.category || "autre";
    const mesh = new THREE.Mesh(source.geometry);
    source.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.userData = { ...data, category };
    mesh.updateMatrixWorld();
    const box = boxOf(mesh);
    mesh.userData.box = box;
    if (data.isSpace) {
      state.rooms.push({ name: data.name || "Pièce", min: box.min.clone(), max: box.max.clone() });
    } else if (ELECTRICAL.has(category) || data.appareil) {
      elec.add(mesh);
      markEtat(mesh);
    } else if (category !== "limite") {
      mesh.material = wallMaterials[category] ||= walkMaterial(SWATCH[category] || SWATCH.autre);
      mesh.userData.walk = mesh.material;
      walls.add(mesh);
    }
  }
  for (const mesh of elec.children) {
    const centre = mesh.userData.box.getCenter(new THREE.Vector3());
    mesh.userData.centre = centre;
    mesh.userData.room = state.rooms.find((r) => r.name === mesh.userData.local && roomAt([r], centre, 0.4)) || roomAt(state.rooms, centre, 0.2);
  }
}

function isCeiling(mesh) {
  const { box, category } = mesh.userData;
  return category !== "mur" && box.min.y > state.floorY + 1.9;
}
function onStorey(box) {
  const mid = (box.min.y + box.max.y) / 2;
  return mid > state.floorY - 0.5 && box.min.y < state.floorY + 3;
}

/** Vues de dessus : reconstruites quand l'étage change. */
let overviewFloor = null;
function buildOverview() {
  if (overviewFloor === state.floorY) return;
  overviewFloor = state.floorY;
  for (const group of [caps, roomPasses, names]) group.clear();
  capMaterial.uniforms.floorY.value = state.floorY;
  const shown = walls.children.filter((m) => onStorey(m.userData.box) && !isCeiling(m));
  for (const m of shown) {
    if (m.userData.category !== "mur") continue;
    const cap = new THREE.Mesh(m.geometry, capMaterial);
    cap.position.copy(m.position);
    cap.quaternion.copy(m.quaternion);
    cap.scale.copy(m.scale);
    cap.userData.lintel = m.userData.box.min.y > state.floorY + 1.8;
    caps.add(cap);
  }
  for (const room of state.rooms) {
    if (Math.abs(room.min.y - state.floorY) > 1) continue;
    const centre = { x: (room.min.x + room.max.x) / 2, y: room.min.y, z: (room.min.z + room.max.z) / 2 };
    const point = nearestPoint(state.visite.points.filter((p) => roomAt([room], { ...p, y: p.y + 0.5 })), centre);
    room.point = point;
    const uniforms = {
      tex: { value: blank },
      at: { value: new THREE.Vector3() },
      angle: { value: 0 },
      has: { value: 0 },
      lo: { value: room.min },
      hi: { value: room.max },
    };
    if (point?.photo) {
      uniforms.at.value.set(point.x, point.y + point.hauteur, point.z);
      uniforms.angle.value = THREE.MathUtils.degToRad(point.angle);
      smallPhoto(point).then((tex) => {
        uniforms.tex.value = tex;
        uniforms.has.value = 1;
        draw();
      }, () => {});
    }
    const material = roomMaterial(uniforms);
    // Box3 garde les vecteurs qu'on lui donne : sans copie, expandByScalar agrandirait la pièce elle-même.
    const reach = new THREE.Box3(room.min.clone(), room.max.clone()).expandByScalar(0.03);
    for (const m of shown) {
      if (room.poly ? m.userData.local !== room.name : !m.userData.box.intersectsBox(reach)) continue;
      const part = new THREE.Mesh(m.geometry, material);
      part.position.copy(m.position);
      part.quaternion.copy(m.quaternion);
      part.scale.copy(m.scale);
      roomPasses.add(part);
    }
    const tag = document.createElement("button");
    tag.type = "button";
    tag.className = "nom-piece";
    tag.textContent = room.name;
    tag.addEventListener("click", () => enterRoom(room));
    const label = new CSS2DObject(tag);
    label.position.set(centre.x, state.floorY + 0.4, centre.z);
    label.center.set(0.5, 1.15);
    names.add(label);
  }
}

/* ---------- photos ---------- */
const loader = new THREE.ImageLoader();
const photos = new Map();
const smalls = new Map();
const photoUrl = (p) => (/^blob:/.test(p.photo) ? p.photo : dossier + p.photo);

/** Essai depuis la page de relevé : elle envoie la visite et ses photos, rien ne passe par le réseau. */
function brouillon() {
  return new Promise((resolve) => {
    addEventListener("message", (e) => {
      if (e.source !== parent || !e.data?.brouillon) return;
      const json = structuredClone(e.data.brouillon);
      for (const piece of json.releve.pieces) {
        for (const shot of [piece, ...(piece.autres || [])]) {
          const file = e.data.photos[shot.photo];
          shot.photo = file ? URL.createObjectURL(file) : null;
        }
      }
      resolve(json);
    });
    parent.postMessage({ visitePrete: true }, "*");
  });
}

async function loadModel(name) {
  // Un .glb est servi comme téléchargement sur certains hébergeurs : le même contenu en JSON passe partout.
  if (!name.endsWith(".json")) return (await new GLTFLoader().loadAsync(dossier + name)).scene;
  const { glb } = await (await fetch(dossier + name)).json();
  const bytes = Uint8Array.from(atob(glb), (c) => c.charCodeAt(0));
  return (await new GLTFLoader().parseAsync(bytes.buffer, "")).scene;
}

function toTexture(image) {
  const tex = new THREE.Texture(image);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
function resized(image, max) {
  const w = Math.min(image.width, max);
  if (w === image.width) return image;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = w / 2;
  c.getContext("2d").drawImage(image, 0, 0, c.width, c.height);
  return c;
}
/** Trois photos gardées en mémoire au plus : un téléphone n'en tient pas beaucoup. */
async function bigPhoto(point) {
  const url = photoUrl(point);
  if (!photos.has(url)) {
    const job = loader.loadAsync(url).then((image) => toTexture(resized(image, Math.min(4096, renderer.capabilities.maxTextureSize))));
    photos.set(url, job);
    job.catch(() => photos.delete(url));
  }
  const job = photos.get(url);
  photos.delete(url);
  photos.set(url, job);
  const tex = await job;
  for (const [key, old] of photos) {
    if (photos.size <= 3) break;
    const t = await old.catch(() => null);
    if (t === A.tex.value || t === B.tex.value || t === tex) continue;
    photos.delete(key);
    t?.dispose();
  }
  return tex;
}
function smallPhoto(point) {
  const url = photoUrl(point);
  if (!smalls.has(url)) smalls.set(url, loader.loadAsync(url).then((image) => toTexture(resized(image, 1536))));
  return smalls.get(url);
}

/* ---------- déplacement ---------- */
function eye(p) {
  return new THREE.Vector3(p.x, p.y + p.hauteur, p.z);
}
function lookVector(yaw = state.yaw, pitch = state.pitch) {
  return new THREE.Vector3(Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw));
}
function aim() {
  camera.up.copy(up);
  camera.lookAt(camera.getWorldPosition(new THREE.Vector3()).add(lookVector()));
  draw();
}
function setSide(s, point, tex) {
  s.tex.value = tex || blank;
  s.has.value = tex ? 1 : 0;
  s.at.value.copy(eye(point));
  s.angle.value = THREE.MathUtils.degToRad(point.angle);
}

function fly(ms, step, done) {
  if (calm || ms === 0) {
    step(1);
    state.flight = null;
    done?.();
    return;
  }
  let start = null;
  state.flight = (time) => {
    start ??= time;
    const t = Math.min(1, (time - start) / ms);
    step(t * t * (3 - 2 * t));
    draw();
    if (t === 1) {
      state.flight = null;
      done?.();
    }
  };
}

let travel = 0;
async function go(point, { yaw = null, instant = false } = {}) {
  if (!point || (point === state.here && state.vue === "visite")) return;
  const ticket = ++travel;
  let tex = null;
  if (point.photo) {
    const slow = setTimeout(() => say("Chargement de la photo…"), 250);
    try {
      tex = await bigPhoto(point);
      if (ticket === travel) say("");
    } catch {
      say("Photo absente. Tu vois le modèle seul.", 4000);
    }
    clearTimeout(slow);
  }
  if (ticket !== travel) return;
  // Un déplacement en cours s'arrête là où il est, la photo affichée reste la base.
  if (state.flight && fade.value > 0.5) copySide(B, A);
  const fromOverview = state.vue !== "visite";
  setSide(B, point, tex);
  if (fromOverview) setSide(A, point, tex);
  const from = camera.position.clone();
  const q0 = camera.quaternion.clone();
  const fov0 = camera.fov;
  if (yaw != null) state.yaw = yaw;
  if (fromOverview) state.pitch = -0.08;
  const to = eye(point);
  const q1 = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(to, to.clone().add(lookVector()), up));
  orbit.enabled = false;
  if (!fromOverview) arrive(point);
  if (renderer.xr.isPresenting) {
    copySide(B, A);
    fade.value = 0;
    rig.position.copy(to);
    return;
  }
  fly(
    instant ? 0 : fromOverview ? 1100 : 750,
    (t) => {
      camera.position.lerpVectors(from, to, t);
      if (fromOverview) {
        camera.quaternion.slerpQuaternions(q0, q1, t);
        applyLens(fov0 + (Math.max(22, camera.aspect < 1 ? 82 : 66) - fov0) * t);
      } else {
        fade.value = t;
        aim();
      }
      sky.position.copy(camera.position);
    },
    () => {
      copySide(B, A);
      fade.value = 0;
      if (fromOverview) {
        state.zoom = 1;
        setVue("visite");
        arrive(point);
        applyLens();
      }
      aim();
      preload(point);
    },
  );
}
function copySide(from, to) {
  to.tex.value = from.tex.value;
  to.at.value.copy(from.at.value);
  to.angle.value = from.angle.value;
  to.has.value = from.has.value;
}
function preload(point) {
  const next = nextPoint(state.visite.points, point, state.yaw, { canReach: (p) => clear(point, p) });
  if (next?.photo) bigPhoto(next).catch(() => {});
}

let greeted = false;
function arrive(point) {
  state.here = point;
  state.floorY = point.y;
  state.room = roomAt(state.rooms, { x: point.x, y: point.y + 0.5, z: point.z });
  $("piece").textContent = state.room?.name || point.piece || state.visite.nom;
  if (!greeted) say("Touche un cercle au sol pour avancer.", 5000);
  greeted = true;
  if (!editing) {
    try {
      history.replaceState(null, "", `#piece-${slug(state.room?.name || point.piece || point.id)}`);
    } catch {
      /* cadre fermé */
    }
  }
  refresh();
  if (editing) fillEditor();
}

function enterRoom(room) {
  closeCards();
  const point = room.point || state.visite.points.find((p) => roomAt([room], { ...p, y: p.y + 0.5 }));
  if (!point) {
    say(`Pas de point de visite dans ${room.name}.`, 4000);
    return;
  }
  go(point, { yaw: firstLook(point, room), instant: false });
}

function setVue(vue) {
  const before = state.vue;
  state.vue = vue;
  for (const b of document.querySelectorAll("[data-vue]")) b.setAttribute("aria-pressed", String(b.dataset.vue === vue));
  orbit.enabled = vue !== "visite";
  document.body.dataset.vue = vue;
  if (vue !== "visite") {
    buildOverview();
    $("piece").textContent = vue === "plan" ? "Plan de l'étage" : "Maquette";
    frameOverview(before);
  }
  refresh();
}

function storeyBox() {
  const box = new THREE.Box3();
  for (const m of walls.children) if (onStorey(m.userData.box)) box.union(m.userData.box);
  return box;
}
function frameOverview() {
  const box = storeyBox();
  const centre = box.getCenter(new THREE.Vector3()).setY(state.floorY);
  const size = box.getSize(new THREE.Vector3());
  const plan = state.vue === "plan";
  applyLens();
  const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  // Place gardée en bas pour la barre, et sur les côtés.
  const wide = size.x / 2 / (half * camera.aspect) / 0.92;
  const tall = (size.z / 2 / half) / 0.66;
  const distance = plan ? Math.max(wide, tall) : Math.max(wide * 1.15, tall * 0.95) + size.z * 0.3;
  camera.up.copy(up);
  orbit.target.copy(centre);
  if (plan) orbit.target.z += size.z * 0.04;
  camera.position.copy(orbit.target).add(plan ? new THREE.Vector3(0, distance, 0.001) : new THREE.Vector3(0.32, 0.92, 0.85).normalize().multiplyScalar(distance));
  orbit.enableRotate = !plan;
  orbit.maxPolarAngle = plan ? Math.PI : Math.PI * 0.47;
  orbit.mouseButtons.LEFT = plan ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
  orbit.touches.ONE = plan ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
  orbit.minDistance = distance * 0.2;
  orbit.maxDistance = distance * 2;
  orbit.update();
  draw();
}

/* ---------- affichage ---------- */
const clampStep = (a, b, v) => Math.max(0, Math.min(1, (v - a) / (b - a)));
function refresh() {
  const visit = state.vue === "visite" || state.vue === null;
  $("note").hidden = visit || !state.visite.note;
  roomPasses.visible = caps.visible = names.visible = !visit;
  sky.visible = visit;
  planMix.value = clampStep(0.4, 1, state.mix);
  elecOpacity.value = clampStep(0, 0.25, state.mix);
  for (const m of walls.children) {
    // Vue de dessus : seul le sol reste plein, les murs viennent de leurs faces intérieures.
    m.visible = visit || (m.userData.category !== "mur" && !isCeiling(m) && onStorey(m.userData.box));
    m.material = visit ? m.userData.walk : slabMaterial;
  }
  for (const m of caps.children) m.visible = state.vue !== "plan" || !m.userData.lintel;
  for (const m of elec.children) {
    m.visible = elecOpacity.value > 0 && !state.hidden.has(m.userData.category) && !state.hiddenEtat.has(m.userData.etat) && (visit || onStorey(m.userData.box));
    const xray = visit ? Boolean(state.room) && m.userData.room === state.room : true;
    m.material = elecMaterial(m.userData.category, xray);
    m.renderOrder = xray ? 3 : 2;
  }
  for (const r of rings.children) {
    const p = r.userData.point;
    const current = p === state.here;
    r.visible = visit ? !current : Math.abs(p.y - state.floorY) < 1;
    r.scale.setScalar(visit ? 1 : 1.3);
    r.children[0].material = !visit && current ? ringHere : ringMaterial;
  }
  draw();
}
const ringMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide });
const ringHere = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide });
const hitMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
const ringShape = new THREE.RingGeometry(0.15, 0.2, 48).rotateX(-Math.PI / 2);
const hitShape = new THREE.CircleGeometry(0.34, 24).rotateX(-Math.PI / 2);
function buildRings() {
  rings.clear();
  for (const p of state.visite.points) {
    const g = new THREE.Group();
    g.userData.point = p;
    g.position.set(p.x, p.y + 0.015, p.z);
    const ring = new THREE.Mesh(ringShape, ringMaterial);
    const hit = new THREE.Mesh(hitShape, hitMaterial);
    ring.renderOrder = 1;
    g.add(ring, hit);
    rings.add(g);
  }
}

let sayTimer = 0;
function say(text, ms = 0) {
  clearTimeout(sayTimer);
  $("consigne").textContent = text;
  if (ms) sayTimer = setTimeout(() => {
    if (!state.measuring) $("consigne").textContent = "";
  }, ms);
}

const CARDS = ["fiche", "pieces", "calques"];
function closeCards(except = null) {
  for (const id of CARDS) if (id !== except) $(id).hidden = true;
  $("b-pieces").setAttribute("aria-pressed", String(!$("pieces").hidden));
  $("b-calques").setAttribute("aria-pressed", String(!$("calques").hidden));
  if (except !== "fiche") select(null);
}
function toggleCard(id) {
  $(id).hidden = !$(id).hidden;
  closeCards($(id).hidden ? null : id);
}

/* ---------- fiche ---------- */
const outline = new THREE.Group();
tools.add(outline);
function select(mesh) {
  state.selected = mesh;
  outline.clear();
  if (mesh) {
    const box = mesh.userData.box.clone().expandByScalar(0.012);
    const helper = new THREE.Box3Helper(box, 0xffffff);
    helper.material.depthTest = false;
    helper.renderOrder = 5;
    outline.add(helper);
  }
  draw();
}
function openFiche(mesh) {
  const d = mesh.userData;
  const absent = "absent du fichier";
  const floor = d.room?.min.y ?? state.floorY;
  const rows = [
    ["Type", deviceType(d) && !/\d x/.test(d.type || "") && !/avec/.test(d.type || "") ? deviceType(d) : d.type || absent],
    ["Circuit", d.circuit || absent],
    ["Hauteur d'axe", d.height || `${(d.centre.y - floor).toFixed(2)} m${d.etat && !d.axeSaisi ? " environ" : ""}`],
    ["Pièce", d.room?.name || d.local || absent],
    ...(d.etat ? [["État", d.etat]] : []),
    ...(d.note ? [["Note", d.note]] : []),
    ...(d.tag || !d.etat ? [["Repère", d.tag || absent]] : []),
    ["Famille", categoryLabel(d.category)],
  ];
  $("fiche-nom").textContent = d.name || d.type || categoryLabel(d.category);
  $("fiche-corps").replaceChildren(
    ...rows.flatMap(([k, v]) => {
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = k;
      dd.textContent = v;
      if (v === absent) dd.className = "absent";
      return [dt, dd];
    }),
  );
  $("fiche").hidden = false;
  closeCards("fiche");
  select(mesh);
  showAbove(mesh.userData.centre, $("fiche"));
}
/** La fiche ne doit pas cacher l'élément touché : le regard descend jusqu'à le remonter au-dessus. */
function showAbove(point, card) {
  if (state.vue !== "visite") return;
  const r = canvas.getBoundingClientRect();
  const y = ((1 - point.clone().project(camera).y) / 2) * r.height + r.top;
  const limit = card.getBoundingClientRect().top - 70;
  if (y <= limit) return;
  const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const angle = (py) => Math.atan((1 - (2 * (py - r.top)) / r.height) * half);
  const from = state.pitch;
  const to = Math.max(-1.45, from - (angle(limit) - angle(y)));
  fly(260, (t) => {
    state.pitch = from + (to - from) * t;
    aim();
  });
}

/* ---------- toucher ---------- */
const ray = new THREE.Raycaster();
function clear(a, b) {
  const from = eye(a);
  const to = eye(b);
  const d = from.distanceTo(to);
  ray.set(from, to.sub(from).normalize());
  ray.far = d;
  const blocked = ray.intersectObjects(walls.children.filter((m) => m.userData.category === "mur"), false).length > 0;
  ray.far = Infinity;
  return !blocked;
}
function rayFrom(event) {
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((event.clientX - r.left) / r.width) * 2 - 1, 1 - ((event.clientY - r.top) / r.height) * 2), camera);
}
const shownOnly = (list) => list.filter((m) => m.visible);

function pickElec(event) {
  const wall = ray.intersectObjects(shownOnly(walls.children), false)[0];
  const limit = (m) => (m.material.depthTest ? (wall?.distance ?? Infinity) + 0.02 : Infinity);
  const direct = ray.intersectObjects(shownOnly(elec.children), false).filter((h) => h.distance <= limit(h.object));
  const device = direct.find((h) => h.object.userData.category !== "chemin");
  if (device) return device.object;
  // Une boîte fait quelques pixels au fond d'une pièce : le doigt a droit à 24 px d'erreur.
  let best = null;
  let bestD = 24;
  const r = canvas.getBoundingClientRect();
  const v = new THREE.Vector3();
  for (const m of shownOnly(elec.children)) {
    if (m.userData.category === "chemin") continue;
    v.copy(m.userData.centre);
    if (m.material.depthTest && wall && camera.position.distanceTo(v) > wall.distance + 0.3) continue;
    v.project(camera);
    if (v.z > 1) continue;
    const d = Math.hypot(((v.x + 1) / 2) * r.width + r.left - event.clientX, ((1 - v.y) / 2) * r.height + r.top - event.clientY);
    if (d < bestD) {
      best = m;
      bestD = d;
    }
  }
  return best || direct[0]?.object || null;
}

function tap(event) {
  if (state.flight) return;
  rayFrom(event);
  const surfaces = [...shownOnly(walls.children), ...(state.vue === "visite" ? [] : roomPasses.children)];
  if (state.adding) return addPoint();
  if (state.measuring) {
    const hit = ray.intersectObjects([...surfaces, ...shownOnly(elec.children)], false)[0];
    if (hit) addMeasure(hit.point);
    return;
  }
  const mesh = pickElec(event);
  if (mesh) return openFiche(mesh);
  closeCards();
  const visible = rings.children.filter((r) => r.visible);
  const ring = ray.intersectObjects(visible.map((r) => r.children[1]), false)[0];
  const wall = ray.intersectObjects(surfaces, false)[0];
  if (ring && (state.vue !== "visite" || !wall || ring.distance <= wall.distance + 0.05)) {
    const p = ring.object.parent.userData.point;
    return go(p, state.vue === "visite" ? {} : { yaw: firstLook(p, roomAt(state.rooms, { ...p, y: p.y + 0.5 })) });
  }
  if (!wall) return;
  if (state.vue !== "visite") {
    const p = nearestPoint(state.visite.points, { ...wall.point, y: state.floorY }, 3);
    if (p) go(p, { yaw: firstLook(p, roomAt(state.rooms, { ...p, y: p.y + 0.5 })) });
    return;
  }
  const angle = Math.atan2(wall.point.z - state.here.z, wall.point.x - state.here.x);
  const p = nextPoint(state.visite.points, state.here, angle, { maxAngle: 0.7, canReach: (q) => clear(state.here, q) });
  if (p) go(p);
}

const fingers = new Map();
let tapStart = null;
let pinch = 0;
canvas.addEventListener("pointerdown", (e) => {
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  tapStart = fingers.size === 1 ? { x: e.clientX, y: e.clientY, time: e.timeStamp } : null;
  pinch = 0;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  const last = fingers.get(e.pointerId);
  if (!last) return;
  const dx = e.clientX - last.x;
  const dy = e.clientY - last.y;
  last.x = e.clientX;
  last.y = e.clientY;
  if (state.vue !== "visite") return;
  if (fingers.size === 1) {
    if (tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) < 6) return;
    const perPixel = THREE.MathUtils.degToRad(camera.fov) / canvas.clientHeight;
    state.yaw -= dx * perPixel;
    state.pitch = Math.max(-1.45, Math.min(1.45, state.pitch + dy * perPixel));
    if (!state.flight) aim();
  } else if (fingers.size === 2) {
    const [a, b] = [...fingers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch) zoomBy(d / pinch);
    pinch = d;
  }
});
function release(e) {
  fingers.delete(e.pointerId);
  pinch = 0;
  if (e.type === "pointerup" && tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) < 8 && e.timeStamp - tapStart.time < 600) tap(e);
  tapStart = null;
}
canvas.addEventListener("pointerup", release);
canvas.addEventListener("pointercancel", release);
function zoomBy(k) {
  state.zoom = Math.max(0.8, Math.min(4, state.zoom * k));
  applyLens();
}
canvas.addEventListener("wheel", (e) => {
  if (state.vue !== "visite") return;
  e.preventDefault();
  zoomBy(Math.exp(-e.deltaY * 0.0012));
}, { passive: false });
canvas.addEventListener("keydown", (e) => {
  if (state.vue !== "visite" || state.flight) return;
  const turn = { ArrowLeft: -0.26, ArrowRight: 0.26 }[e.key];
  if (turn) {
    state.yaw += turn;
    aim();
  } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    const angle = state.yaw + (e.key === "ArrowDown" ? Math.PI : 0);
    go(nextPoint(state.visite.points, state.here, angle, { canReach: (q) => clear(state.here, q) }));
  } else return;
  e.preventDefault();
});

/* ---------- mesure ---------- */
const measureGroup = new THREE.Group();
tools.add(measureGroup);
function addMeasure(point) {
  if (state.measure.length === 2) state.measure = [];
  state.measure.push(point.clone());
  drawMeasure();
}
function drawMeasure() {
  measureGroup.clear();
  const [a, b] = state.measure;
  const material = new THREE.MeshBasicMaterial({ color: 0xffd23f, depthTest: false });
  for (const p of state.measure) {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.018, 16, 12), material);
    dot.position.copy(p);
    dot.renderOrder = 6;
    measureGroup.add(dot);
  }
  if (b) {
    const line = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 8), material);
    line.position.lerpVectors(a, b, 0.5);
    line.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
    line.scale.y = a.distanceTo(b) || 0.001;
    line.renderOrder = 6;
    const tag = document.createElement("span");
    tag.className = "cote";
    tag.textContent = `${a.distanceTo(b).toFixed(2)} m`;
    const label = new CSS2DObject(tag);
    label.position.copy(line.position);
    label.center.set(0.5, 1.6);
    measureGroup.add(line, label);
  }
  say(a ? measureText(a, b, state.floorY) : "Touche un premier point sur un mur, une boîte ou le sol.");
  draw();
}
$("b-mesure").addEventListener("click", () => {
  state.measuring = !state.measuring;
  $("b-mesure").setAttribute("aria-pressed", String(state.measuring));
  canvas.classList.toggle("vise", state.measuring);
  state.measure = [];
  closeCards();
  drawMeasure();
  if (!state.measuring) say("");
});

/* ---------- barre, pièces, calques ---------- */
for (const b of document.querySelectorAll("[data-vue]")) {
  b.addEventListener("click", () => {
    if (state.flight || b.dataset.vue === state.vue) return;
    closeCards();
    if (b.dataset.vue !== "visite") return setVue(b.dataset.vue);
    const p = state.here || state.visite.points[0];
    go(p, { yaw: state.yaw });
  });
}
for (const b of document.querySelectorAll("[data-ferme]")) b.addEventListener("click", () => closeCards());
$("b-pieces").addEventListener("click", () => toggleCard("pieces"));
$("b-calques").addEventListener("click", () => toggleCard("calques"));
$("curseur").addEventListener("input", (e) => {
  state.mix = Number(e.target.value);
  refresh();
});

function fillLists() {
  $("pieces-liste").replaceChildren(
    ...state.rooms.map((room) => {
      const inside = elec.children.filter((m) => m.userData.room === room);
      const count = (id, one, many) => {
        const n = inside.filter((m) => m.userData.category === id).length;
        return n ? `${n} ${n > 1 ? many : one}` : null;
      };
      const todo = inside.filter((m) => m.userData.etat === "à poser" && m.userData.category !== "chemin").length;
      const li = document.createElement("li");
      const open = document.createElement("button");
      open.type = "button";
      const small = document.createElement("small");
      small.textContent =
        [room.surface && `${room.surface.toFixed(1)} m², hauteur ${room.hauteur.toFixed(2)} m`, count("prise", "prise", "prises"), count("interrupteur", "interrupteur", "interrupteurs"), count("luminaire", "luminaire", "luminaires"), count("tableau", "tableau", "tableaux"), todo && `${todo} à poser`]
          .filter(Boolean)
          .join(", ") || "Rien d'électrique dans le fichier";
      open.append(room.name, small);
      open.addEventListener("click", () => enterRoom(room));
      li.append(open);
      // Le lien n'a de sens que si la visite est la page elle-même, pas un cadre.
      if (window.top === window) {
        const link = document.createElement("button");
        link.type = "button";
        link.className = "lien";
        link.textContent = "QR";
        link.setAttribute("aria-label", `QR de la pièce ${room.name}`);
        link.addEventListener("click", () => openQr(room));
        li.append(link);
      }
      return li;
    }),
  );
  const layer = (name, colour, count, set, key) => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = true;
    input.addEventListener("change", () => {
      set[input.checked ? "delete" : "add"](key);
      refresh();
    });
    const swatch = document.createElement("i");
    swatch.style.background = colour;
    const small = document.createElement("small");
    small.textContent = String(count);
    const text = document.createElement("span");
    text.textContent = name;
    label.append(input, swatch, text, small);
    return label;
  };
  const number = (test) => elec.children.filter((m) => test(m.userData)).length;
  const etats = ETATS.filter((e) => number((d) => d.etat === e));
  $("calques-liste").replaceChildren(
    ...(etats.length > 1 ? etats.map((e) => layer(e[0].toUpperCase() + e.slice(1), ETAT_TEINTE[e] || "#8b98a1", number((d) => d.etat === e && d.category !== "chemin"), state.hiddenEtat, e)) : []),
    ...CATEGORIES.filter((c) => c.tone === "elec" || number((d) => d.category === c.id)).map((c) =>
      layer(c.id === "chemin" ? "Tubes et chemins de câbles" : c.id === "autre" ? "Remarques" : c.label, SWATCH[c.id], number((d) => d.category === c.id), state.hidden, c.id),
    ),
  );
}
async function openQr(room) {
  const url = new URL(location.href);
  url.hash = `piece-${slug(room.name)}`;
  $("qr-nom").textContent = room.name;
  $("qr-svg").innerHTML = await QRCode.toString(url.href, { type: "svg", margin: 2, errorCorrectionLevel: "Q" });
  $("qr").showModal();
}
$("qr-ferme").addEventListener("click", () => $("qr").close());
$("qr-imprime").addEventListener("click", () => print());

/* ---------- réglage des photos (?reglage) ---------- */
function fillEditor() {
  const p = state.here;
  $("reglage").hidden = false;
  $("r-id").textContent = p.id;
  $("r-angle").value = p.angle;
  $("r-haut").value = p.hauteur;
  $("r-angle-v").textContent = `${p.angle.toFixed(1)}°`;
  $("r-haut-v").textContent = `${p.hauteur.toFixed(2)} m`;
}
function edited() {
  const p = state.here;
  A.at.value.copy(eye(p));
  A.angle.value = THREE.MathUtils.degToRad(p.angle);
  camera.position.copy(eye(p));
  rings.children.find((r) => r.userData.point === p)?.position.set(p.x, p.y + 0.015, p.z);
  overviewFloor = null;
  fillEditor();
  aim();
}
function addPoint() {
  const hit = ray.intersectObjects(shownOnly(walls.children), false)[0];
  if (!hit) return;
  const p = { id: `point-${state.visite.points.length + 1}`, piece: null, x: hit.point.x, y: state.floorY, z: hit.point.z, hauteur: 1.5, photo: null, angle: 0 };
  p.piece = roomAt(state.rooms, { ...p, y: p.y + 0.5 })?.name || null;
  state.visite.points.push(p);
  state.adding = false;
  canvas.classList.remove("vise");
  overviewFloor = null;
  buildRings();
  go(p, { yaw: state.yaw });
}
if (editing) {
  $("r-angle").addEventListener("input", (e) => {
    state.here.angle = Number(e.target.value);
    edited();
  });
  $("r-haut").addEventListener("input", (e) => {
    state.here.hauteur = Number(e.target.value);
    edited();
  });
  for (const b of document.querySelectorAll("[data-pas]")) {
    b.addEventListener("click", () => {
      const [axis, step] = b.dataset.pas.split(",");
      state.here[axis] += Number(step);
      edited();
    });
  }
  $("r-photo").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const p = state.here;
    const image = await loader.loadAsync(URL.createObjectURL(file)).catch(() => null);
    if (!image) return say("Cette image ne s'ouvre pas. Prends un JPEG.", 5000);
    if (Math.abs(image.width / image.height - 2) > 0.02) return say("Ce n'est pas une photo 360° : la largeur doit faire deux fois la hauteur.", 6000);
    p.photo = image.src;
    p.fichier = file.name;
    setSide(A, p, await bigPhoto(p));
    overviewFloor = null;
    draw();
  });
  $("r-ajout").addEventListener("click", () => {
    state.adding = true;
    canvas.classList.add("vise");
    say("Touche le sol à l'endroit de la photo.", 6000);
  });
  $("r-json").addEventListener("click", () => {
    const r = (v) => Math.round(v * 1000) / 1000;
    const { nom, modele, note, points } = state.visite;
    const clean = points.map((p) => ({ id: p.id, piece: p.piece, x: r(p.x), y: r(p.y), z: r(p.z), hauteur: r(p.hauteur), photo: p.fichier || p.photo, angle: r(p.angle) }));
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify({ nom, modele, note, points: clean }, null, 2)], { type: "application/json" }));
    link.download = "visite.json";
    link.click();
    say("Mets visite.json et les photos dans le même dossier que le modèle.", 6000);
  });
}

/* ---------- casque ---------- */
navigator.xr?.isSessionSupported?.("immersive-vr").then((ok) => {
  $("casque").hidden = !ok;
}, () => {});
$("casque").addEventListener("click", async () => {
  try {
    if (state.vue !== "visite") await go(state.here || state.visite.points[0], { instant: true });
    const session = await navigator.xr.requestSession("immersive-vr");
    renderer.xr.setReferenceSpaceType("local");
    camera.position.set(0, 0, 0);
    rig.position.copy(eye(state.here));
    await renderer.xr.setSession(session);
    session.addEventListener("end", () => {
      rig.position.set(0, 0, 0);
      camera.position.copy(eye(state.here));
      resize();
      aim();
    });
  } catch {
    say("Le casque n'a pas ouvert la visite.", 4000);
  }
});
for (const i of [0, 1]) {
  const controller = renderer.xr.getController(i);
  rig.add(controller);
  controller.addEventListener("select", () => {
    const from = controller.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(controller.getWorldQuaternion(new THREE.Quaternion()));
    ray.set(from, dir);
    const hit = ray.intersectObjects(shownOnly(rings.children).map((r) => r.children[1]), false)[0];
    go(hit?.object.parent.userData.point || nextPoint(state.visite.points, state.here, Math.atan2(dir.z, dir.x), { canReach: (q) => clear(state.here, q) }));
  });
}

/* ---------- départ ---------- */
function roomFromHash() {
  const wanted = decodeURIComponent(location.hash).replace(/^#piece-/, "");
  return wanted ? state.rooms.find((r) => slug(r.name) === wanted) : null;
}
addEventListener("hashchange", () => {
  const room = roomFromHash();
  if (room && room !== state.room) enterRoom(room);
});

async function start() {
  try {
    if (location.hash === "#brouillon" && parent !== window) {
      state.visite = readVisite(await brouillon());
    } else {
      const answer = await fetch(`${dossier}visite.json`);
      if (!answer.ok) throw new Error("Visite introuvable. Vérifie le lien.");
      state.visite = readVisite(await answer.json());
    }
    document.title = state.visite.nom;
    $("nom").textContent = state.visite.nom;
    $("note").textContent = state.visite.note;
    if (state.visite.releve) {
      const solved = solveReleve(state.visite.releve);
      const { group, rooms } = sceneFromReleve(solved);
      state.rooms = rooms;
      state.visite.points = readVisite({ ...state.visite, points: pointsFromReleve(solved) }).points;
      buildModel(group);
    } else {
      buildModel(await loadModel(state.visite.modele));
    }
    if (!state.visite.points.length) state.visite.points = readVisite({ modele: "-", points: pointsFromRooms(state.rooms) }).points;
    if (!state.visite.points.length) throw new Error("Ce modèle ne contient ni pièce ni point de visite.");
    state.floorY = state.visite.points[0].y;
    buildRings();
    fillLists();
    resize();
    const room = roomFromHash();
    const first = state.visite.points[0];
    setVue("maquette");
    if (room) {
      enterRoom(room);
    } else if (editing || calm) {
      go(first, { yaw: firstLook(first, roomAt(state.rooms, { ...first, y: first.y + 0.5 })), instant: true });
    } else {
      const touched = () => clearTimeout(timer);
      const timer = setTimeout(() => {
        go(first, { yaw: firstLook(first, roomAt(state.rooms, { ...first, y: first.y + 0.5 })) });
      }, 1600);
      addEventListener("pointerdown", touched, { once: true });
    }
  } catch (error) {
    console.error(error);
    $("piece").textContent = "La visite ne s'ouvre pas";
    say(error.message);
  }
}
start();

if (import.meta.env.PROD && window.top === window && "serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
if (import.meta.env.DEV) window.__visite = { state, camera, THREE, elec, A, walls, caps, roomPasses, draw, orbit, renderer };
