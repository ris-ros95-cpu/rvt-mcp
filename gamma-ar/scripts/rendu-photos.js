/**
 * Photos 360° de synthèse pour la démo : le même appartement, en chantier.
 * Lancé par render-photos-demo.mjs dans un navigateur. window.rendre(id) renvoie un JPEG en data URL.
 */
import * as THREE from "three";
import { asBuilt, H, parts, points } from "./appartement-demo.js";

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcfe2ee);

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function texture(draw, repeat = 1) {
  const c = document.createElement("canvas");
  c.width = c.height = 1024;
  draw(c.getContext("2d"), 1024);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.repeat.set(repeat, repeat);
  return t;
}
function noise(g, n, amount, dots = 26000) {
  for (let i = 0; i < dots; i += 1) {
    g.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${rnd() * amount})` : `rgba(0,0,0,${rnd() * amount})`;
    const r = rnd() * 2.4;
    g.fillRect(rnd() * n, rnd() * n, r, r);
  }
}
function stains(g, n, color, count) {
  for (let i = 0; i < count; i += 1) {
    const x = rnd() * n, y = rnd() * n, r = 40 + rnd() * 170;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, color);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
}
// 1 répétition = 2 m : plots de 50 x 25 cm.
const blocks = texture((g, n) => {
  g.fillStyle = "#8f8b84";
  g.fillRect(0, 0, n, n);
  for (let row = 0; row < 8; row += 1) {
    for (let col = -1; col < 4; col += 1) {
      const v = 176 + Math.floor(rnd() * 26);
      g.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
      g.fillRect(col * 256 + (row % 2) * 128 + 3, row * 128 + 3, 250, 122);
    }
  }
  stains(g, n, "rgba(90,80,70,0.10)", 14);
  noise(g, n, 0.13, 60000);
});
const screed = texture((g, n) => {
  g.fillStyle = "#97948e";
  g.fillRect(0, 0, n, n);
  stains(g, n, "rgba(60,58,55,0.16)", 26);
  stains(g, n, "rgba(235,232,225,0.14)", 16);
  noise(g, n, 0.12, 50000);
});
const concrete = texture((g, n) => {
  g.fillStyle = "#b4b2ad";
  g.fillRect(0, 0, n, n);
  stains(g, n, "rgba(120,118,112,0.16)", 20);
  g.strokeStyle = "rgba(70,68,64,0.35)";
  g.lineWidth = 3;
  g.strokeRect(0, 0, n, n / 2);
  g.strokeRect(0, n / 2, n, n / 2);
  noise(g, n, 0.08, 40000);
});

const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.92, ...o });
const mats = { mur: std({ map: blocks }), sol: std({ map: screed }), plafond: std({ map: concrete }) };
const looks = {
  prise: std({ color: 0xc9571d, roughness: 0.6 }),
  interrupteur: std({ color: 0xc9571d, roughness: 0.6 }),
  luminaire: std({ color: 0xffffff, emissive: 0xfff0d0, emissiveIntensity: 2.2 }),
  chemin: std({ color: 0x73777a, roughness: 0.55 }),
  tableau: std({ color: 0xe9e9e6, roughness: 0.5 }),
};

/** UV en mètres du monde : la taille des plots reste la même partout. */
function worldUV(geometry, pos) {
  const p = geometry.attributes.position, n = geometry.attributes.normal, uv = geometry.attributes.uv;
  for (let i = 0; i < p.count; i += 1) {
    const x = p.getX(i) + pos[0], y = p.getY(i) + pos[1], z = p.getZ(i) + pos[2];
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    if (ay > 0.5) uv.setXY(i, x / 2, z / 2);
    else if (ax > 0.5) uv.setXY(i, z / 2, y / 2);
    else uv.setXY(i, x / 2, y / 2);
  }
}
function put(geometry, material, pos, rot) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
  return m;
}

for (const { meta, size, pos } of parts) {
  const tag = meta.tag || meta.name.replace("Tube de ", "");
  if (asBuilt.missing.includes(tag)) continue;
  const shift = asBuilt.moved[tag] || [0, 0, 0];
  const at = pos.map((v, i) => v + shift[i]);
  if (meta.category === "luminaire") {
    // En chantier : une ampoule provisoire par spot.
    put(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 24), looks.luminaire, at).castShadow = false;
    const lamp = new THREE.PointLight(0xffe7c4, 2.6, 7, 1.7);
    lamp.position.set(at[0], at[1] - 0.2, at[2]);
    scene.add(lamp);
    continue;
  }
  const geometry = new THREE.BoxGeometry(...size);
  worldUV(geometry, at);
  const material = meta.category === "mur" ? mats.mur : meta.category === "dalle" ? (meta.plafond ? mats.plafond : mats.sol) : looks[meta.category];
  put(geometry, material, at);
  if (["prise", "interrupteur"].includes(meta.category)) {
    // Couvercle clair sur la face de la boîte.
    const lid = size.map((v) => (Math.abs(v - 0.045) < 1e-6 ? v + 0.004 : v * 0.72));
    put(new THREE.BoxGeometry(...lid), std({ color: 0xe8e4dc, roughness: 0.5 }), at);
  }
}

// Fenêtres : cadres de chantier et ciel derrière.
const frame = std({ color: 0x33383c, roughness: 0.4 });
function windowFrame(axis, fixed, a, b, y0, y1) {
  const mid = (a + b) / 2;
  const bar = (u, y, w, h) => put(new THREE.BoxGeometry(axis === "x" ? w : 0.07, h, axis === "x" ? 0.07 : w), frame, axis === "x" ? [u, y, fixed] : [fixed, y, u]);
  for (const u of [a + 0.03, mid, b - 0.03]) bar(u, (y0 + y1) / 2, 0.06, y1 - y0);
  for (const y of [y0 + 0.03, y1 - 0.03]) bar(mid, y, b - a, 0.06);
}
windowFrame("z", 0, 1.4, 3.4, 0.9, 2.2);
windowFrame("x", 7, 1.4, 3.9, 0, 2.2);
windowFrame("z", 10.2, 1.2, 2.8, 0.9, 2.2);
put(new THREE.PlaneGeometry(200, 200), std({ color: 0x7d8f63 }), [5, -3, 3], [-Math.PI / 2, 0, 0]).castShadow = false;
put(new THREE.BoxGeometry(0.9, 2.1, 0.05), std({ color: 0x8a7a63 }), [6.15, 1.05, 0]);

// Le désordre d'un chantier, hors des murs équipés.
const wood = std({ color: 0xb48a57 }), alu = std({ color: 0xb9bec2, roughness: 0.35, metalness: 0.5 });
const card = std({ color: 0xa67c4e }), yellow = std({ color: 0xe0b020, roughness: 0.6 }), dark = std({ color: 0x24282b });
function ladder(x, z, r) {
  const g = new THREE.Group();
  for (const side of [-1, 1]) for (const lean of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.75, 0.03), alu);
    leg.position.set(side * 0.22, 0.85, lean * 0.24);
    leg.rotation.x = lean * 0.27 * -1;
    g.add(leg);
  }
  for (let i = 0; i < 5; i += 1) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.1), alu);
    step.position.set(0, 0.25 + i * 0.32, 0.4 - i * 0.085);
    g.add(step);
  }
  g.position.set(x, 0, z);
  g.rotation.y = r;
  g.traverse((m) => { m.castShadow = m.receiveShadow = true; });
  scene.add(g);
}
ladder(2.9, 2.6, 0.7);
ladder(8.9, 5.9, -0.5);
for (let i = 0; i < 4; i += 1) put(new THREE.BoxGeometry(1.2, 0.09, 0.8), i % 2 ? card : wood, [4.3, 0.05 + i * 0.1, 6.2], [0, 0.12 + i * 0.03, 0]);
put(new THREE.CylinderGeometry(0.15, 0.13, 0.3, 24), dark, [0.7, 0.15, 3.4]);
put(new THREE.CylinderGeometry(0.15, 0.13, 0.3, 24), yellow, [9.7, 0.15, 0.6]);
put(new THREE.TorusGeometry(0.2, 0.05, 12, 40), dark, [3.2, 0.05, 1.3], [Math.PI / 2, 0, 0]);
put(new THREE.TorusGeometry(0.2, 0.05, 12, 40), yellow, [7.4, 0.05, 1.1], [Math.PI / 2, 0, 0]);
put(new THREE.BoxGeometry(0.5, 0.35, 0.35), card, [7.3, 0.175, 6.5], [0, 0.4, 0]);
put(new THREE.BoxGeometry(2.4, 0.05, 0.2), wood, [8.6, 0.03, 3.2], [0, 0.08, 0]);

scene.add(new THREE.HemisphereLight(0xdfe9f2, 0x8a8378, 0.85));
const sun = new THREE.DirectionalLight(0xfff1d8, 3.4);
sun.position.set(-6, 9, 17);
sun.target.position.set(4, 0, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
sun.shadow.bias = -0.0006;
scene.add(sun, sun.target);

const target = new THREE.WebGLCubeRenderTarget(2048, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
const cube = new THREE.CubeCamera(0.03, 300, target);
scene.add(cube);

// Même convention que src/visite-points.js : le centre de l'image regarde +X, la droite va vers +Z.
const flat = new THREE.Mesh(
  new THREE.PlaneGeometry(2, 2),
  new THREE.ShaderMaterial({
    uniforms: { env: { value: target.texture } },
    vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }",
    fragmentShader: `uniform samplerCube env; varying vec2 vUv;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
      void main(){
        float a=(vUv.x-.5)*6.28318530718, e=(vUv.y-.5)*3.14159265359;
        vec3 d=vec3(cos(e)*cos(a),sin(e),cos(e)*sin(a));
        vec3 c=aces(textureCube(env,d).rgb*.62);
        gl_FragColor=vec4(pow(c,vec3(1./2.2)),1.);
      }`,
  }),
);
const flatScene = new THREE.Scene();
flatScene.add(flat);
const flatCamera = new THREE.Camera();

window.rendre = (id) => {
  const p = points.find((q) => q.id === id);
  cube.position.set(p.x, 1.5, p.z);
  renderer.setSize(4096, 2048, false);
  cube.update(renderer, scene);
  renderer.render(flatScene, flatCamera);
  return renderer.domElement.toDataURL("image/jpeg", 0.8);
};
window.pret = true;
