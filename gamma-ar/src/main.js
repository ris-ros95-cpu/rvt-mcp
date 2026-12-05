import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./styles.css";
import jsQR from "jsqr";
import QRCode from "qrcode";
import { CATEGORIES, categoryLabel, deviceType, SWATCH } from "./categories.js";
import { alignYaw, composeAlignment, horizontalDistance, sheetYaw } from "./align.js";
import { notesToBcf, notesToPdf } from "./export-notes.js";
import { probeOrientation, requestOrientationPermission, watchMotion } from "./orientation.js";
import { MOVED_COPY, probeImmersiveAR, TRACKING_COPY, trackingMode } from "./tracking.js";
import {
  fingerprint,
  loadAlignment,
  loadMeta,
  loadModel,
  loadNotes,
  saveAlignment,
  saveMeta,
  saveModel,
  saveNotes,
} from "./store.js";
import { Box3, Vector3 } from "three";
import { createViewer } from "./viewer.js";

const QR_TEXT = "repere:zero:v2";
const STEPS = ["modelA", "modelB", "worldA", "worldB"];
const STEP_COPY = {
  recal1: "Recalage — Touche le sol à l'endroit réel du coin A. Le sens ne change pas.",
  modelA: "1/4 — Touche le premier coin sur le plan, ou prends l'origine.",
  modelB: "2/4 — Touche un second coin, le plus loin possible.",
  worldA: "3/4 — Touche le sol à l'endroit réel du premier coin.",
  worldB: "4/4 — Touche le sol à l'endroit réel du second coin.",
};

const viewer = createViewer(document.getElementById("c"), document.getElementById("viewport"));
const $ = (id) => document.getElementById(id);

const state = {
  modelId: null,
  modelName: "Atelier démo",
  filename: "atelier-demo.glb",
  step: null,
  modelA: null,
  modelB: null,
  worldA: null,
  worldB: null,
  pivotLocal: null,
  pivotWorld: null,
  yaw: 0,
  flip: false,
  nudge: { x: 0, y: 0, z: 0, yaw: 0 },
  notes: [],
  qrLock: 0,
  tracking: "aucun",
};

let motion = null;

function formatWhen(iso) {
  return new Intl.DateTimeFormat("fr-CH", {
    timeZone: "Europe/Zurich",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));
}

let toastTimer = 0;
function toast(message) {
  const node = $("toast");
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    node.hidden = true;
  }, 4200);
}

function busy(text) {
  $("busy-text").textContent = text;
  $("busy").hidden = !text;
}

function setStatus(text) {
  $("net-status").textContent = text;
}

function showTab(name) {
  for (const button of document.querySelectorAll(".tab")) {
    const on = button.dataset.tab === name;
    button.classList.toggle("is-on", on);
    button.setAttribute("aria-selected", on ? "true" : "false");
  }
  $("panel-modele").hidden = name !== "modele";
  $("panel-calage").hidden = name !== "calage";
  $("panel-notes").hidden = name !== "notes";
}

function currentTransform() {
  if (!state.pivotLocal || !state.pivotWorld) return null;
  const yaw = state.yaw + (state.flip ? Math.PI : 0);
  return composeAlignment(state.pivotLocal, state.pivotWorld, yaw, state.nudge);
}

function applyAlignment() {
  viewer.setAlignment(currentTransform());
  viewer.setMarkers(state);
  updateReadout();
  if (state.modelId && state.pivotLocal) {
    saveAlignment(state.modelId, {
      modelA: state.modelA,
      modelB: state.modelB,
      worldA: state.worldA,
      worldB: state.worldB,
      pivotLocal: state.pivotLocal,
      pivotWorld: state.pivotWorld,
      yaw: state.yaw,
      flip: state.flip,
      nudge: state.nudge,
    }).catch(() => {});
  }
}

function updateReadout() {
  const node = $("calage-readout");
  if (state.modelA && state.modelB && state.worldA && state.worldB) {
    const modelD = horizontalDistance(state.modelA, state.modelB);
    const worldD = horizontalDistance(state.worldA, state.worldB);
    const delta = worldD - modelD;
    const warn = Math.abs(delta) > Math.max(0.15, modelD * 0.08);
    node.textContent = `Plan ${modelD.toFixed(2)} m · chantier ${worldD.toFixed(2)} m · écart ${delta >= 0 ? "+" : ""}${(delta * 100).toFixed(0)} cm${warn ? ". Les coins ne correspondent pas à la même distance : recommence." : "."}`;
    return;
  }
  if (state.pivotLocal) {
    node.textContent = "Calage en place. Les boutons X, Z, haut et rotation le corrigent sans changer l'échelle.";
    return;
  }
  node.textContent = "Aucun calage pour l'instant.";
}

function setStep(step) {
  state.step = step;
  const coach = $("coach");
  if (!step) {
    coach.hidden = true;
    viewer.setPickMode("inspect");
    $("xr-status").textContent = "Calage terminé. Quitte l'AR ou ajuste au pad.";
    return;
  }
  coach.hidden = false;
  $("coach-kicker").textContent = "Calage";
  $("coach-text").textContent = STEP_COPY[step];
  $("xr-status").textContent = STEP_COPY[step];
  viewer.setPickMode(step.startsWith("model") ? "model" : "world");
  showTab("calage");
}

function advanceFrom(step) {
  const index = STEPS.indexOf(step);
  if (index < STEPS.length - 1) setStep(STEPS[index + 1]);
  else finishAlignment();
}

function finishAlignment() {
  const fit = alignYaw(state.modelA, state.modelB, state.worldA, state.worldB);
  if (!fit.ok) {
    toast("Les deux coins sont trop proches. Éloigne-les d'au moins 20 cm.");
    setStep("modelA");
    return;
  }
  state.pivotLocal = { ...state.modelA };
  state.pivotWorld = { ...state.worldA };
  state.yaw = fit.yaw;
  state.flip = false;
  state.nudge = { x: 0, y: 0, z: 0, yaw: 0 };
  setStep(null);
  applyAlignment();
  viewer.frame();
  toast("Plan calé. Isole l'électricité si tu ne veux voir que les appareils.");
}

function renderCategories() {
  const counts = viewer.counts();
  const { visibility, grosOpacity } = viewer.getAppearance();
  const root = $("categories");
  root.replaceChildren();
  for (const category of CATEGORIES) {
    const label = document.createElement("label");
    label.className = "cat";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = visibility[category.id] !== false;
    input.addEventListener("change", () => {
      viewer.setCategoryVisible(category.id, input.checked);
      renderElements();
    });
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = SWATCH[category.id];
    const name = document.createElement("span");
    name.textContent = category.label;
    const count = document.createElement("span");
    count.className = "count";
    count.textContent = String(counts[category.id] || 0);
    label.append(input, swatch, name, count);
    root.append(label);
  }
  $("opacity").value = String(grosOpacity);
  $("opacity-value").textContent = `${Math.round(grosOpacity * 100)} %`;
}

function elementText(object) {
  const data = object.userData || {};
  return [data.name, data.type, data.circuit, data.local, data.tag].filter(Boolean).join(" ");
}

function renderElements() {
  const query = $("element-filter").value.trim().toLowerCase();
  const { visibility } = viewer.getAppearance();
  const list = $("element-list");
  list.replaceChildren();
  const selected = viewer.selected();
  for (const object of viewer.listElements()) {
    const category = object.userData.category || "autre";
    if (visibility[category] === false) continue;
    const blob = elementText(object).toLowerCase();
    if (query && !blob.includes(query)) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "element";
    if (object === selected) button.classList.add("is-selected");
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = SWATCH[category] || SWATCH.autre;
    const name = document.createElement("span");
    name.textContent = object.userData.name || object.name || "Élément";
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = categoryLabel(category);
    button.append(swatch, name, meta);
    button.addEventListener("click", () => {
      viewer.select(object);
    });
    list.append(button);
  }
}

function worldBox(object) {
  const box = new Box3().setFromObject(object);
  if (box.isEmpty()) return null;
  const center = box.getCenter(new Vector3());
  return {
    midY: (box.min.y + box.max.y) / 2,
    center: { x: center.x, y: center.y, z: center.z },
  };
}

/** Axis height from the model when the file has no property for it. */
function axisLabel(object) {
  const h = viewer.axisHeight(object);
  return h == null ? "absente du fichier" : `${h.toFixed(2)} m (mesurée sur le modèle)`;
}

function renderInspector(object) {
  const panel = $("inspector");
  const body = $("inspector-body");
  body.replaceChildren();
  if (!object) {
    panel.hidden = true;
    renderElements();
    return;
  }
  panel.hidden = false;
  const data = object.userData || {};
  const MISSING = "absent du fichier";
  const rows = [
    ["Nom", data.name || object.name],
    ["Catégorie", categoryLabel(data.category)],
    ["Type", deviceType(data) || data.type || MISSING],
    ["Circuit", data.circuit || MISSING],
    ["Local", viewer.roomNameOf(object) || data.local || "non trouvé dans le fichier"],
    ["Étage", data.storey || MISSING],
    ["Hauteur d'axe", data.height || axisLabel(object)],
    ["Repère", data.tag || MISSING],
    ["IFC", data.ifcType],
  ];
  const measured = worldBox(object);
  if (measured) rows.push(["Hauteur calée", `${measured.midY.toFixed(2)} m`]);
  const shown = new Set(["circuit", "height", "reference", "name"]);
  for (const [key, value] of Object.entries(data.props || {})) {
    if (shown.has(key.toLowerCase())) continue;
    if (rows.length > 14) break;
    rows.push([key, value]);
  }
  for (const [label, value] of rows) {
    if (!value) continue;
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = String(value);
    if (value === MISSING || value.startsWith("non trouvé")) dd.className = "missing";
    body.append(dt, dd);
  }
  renderElements();
}

function renderNotes() {
  const list = $("notes-list");
  list.replaceChildren();
  if (!state.notes.length) {
    const empty = document.createElement("li");
    empty.className = "readout";
    empty.textContent = "Pas encore de note.";
    list.append(empty);
    return;
  }
  for (const note of state.notes) {
    const item = document.createElement("li");
    item.className = "note";
    const text = document.createElement("span");
    text.textContent = note.elementName || "Point libre";
    const body = document.createElement("span");
    body.textContent = note.text || "Photo";
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = formatWhen(note.createdAt);
    item.append(text, body, meta);
    list.append(item);
  }
}

async function persistNotes() {
  if (state.modelId) await saveNotes(state.modelId, state.notes);
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function populateStoreys() {
  const storeys = viewer.storeys();
  const row = $("storey-row");
  const select = $("storey-select");
  select.replaceChildren();
  row.hidden = storeys.length === 0;
  if (!storeys.length) return;
  const all = document.createElement("option");
  all.value = "";
  all.textContent = "Tous les étages";
  select.append(all);
  for (const storey of storeys) {
    const option = document.createElement("option");
    option.value = storey.name;
    option.textContent = storey.name;
    select.append(option);
  }
}

$("storey-select").addEventListener("change", () => {
  viewer.setStorey($("storey-select").value || null);
  renderCategories();
  renderElements();
});
$("show-spaces").addEventListener("change", () => {
  viewer.setShowSpaces($("show-spaces").checked);
  renderCategories();
  renderElements();
});

async function openBuffer(buffer, filename, name) {
  busy("Ouverture du modèle…");
  try {
    await viewer.loadBuffer(buffer, filename);
    populateStoreys();
    renderRooms();
    state.filename = filename;
    state.modelName = name || filename.replace(/\.[^.]+$/, "");
    state.modelId = filename.endsWith("atelier-demo.glb") ? "atelier-demo" : await fingerprint(buffer);
    $("model-name").textContent = state.modelName;
    clearAlignment(false);
    state.notes = (await loadNotes(state.modelId)) || [];
    const saved = await loadAlignment(state.modelId);
    if (saved?.pivotLocal && saved?.pivotWorld) {
      Object.assign(state, {
        modelA: saved.modelA,
        modelB: saved.modelB,
        worldA: saved.worldA,
        worldB: saved.worldB,
        pivotLocal: saved.pivotLocal,
        pivotWorld: saved.pivotWorld,
        yaw: saved.yaw || 0,
        flip: Boolean(saved.flip),
        nudge: saved.nudge || { x: 0, y: 0, z: 0, yaw: 0 },
      });
      applyAlignment();
    }
    await saveModel(state.modelId, {
      id: state.modelId,
      name: state.modelName,
      filename,
      buffer,
      savedAt: new Date().toISOString(),
    });
    await saveMeta("lastModel", state.modelId);
    renderCategories();
    renderElements();
    renderNotes();
    renderInspector(null);
  } finally {
    busy("");
  }
}

function clearAlignment(persist) {
  state.step = null;
  state.modelA = null;
  state.modelB = null;
  state.worldA = null;
  state.worldB = null;
  state.pivotLocal = null;
  state.pivotWorld = null;
  state.yaw = 0;
  state.flip = false;
  state.nudge = { x: 0, y: 0, z: 0, yaw: 0 };
  setStep(null);
  viewer.setAlignment(null);
  viewer.setMarkers(state);
  updateReadout();
  if (persist && state.modelId) saveAlignment(state.modelId, null).catch(() => {});
}

function useModelPoint(point) {
  if (state.step !== "modelA" && state.step !== "modelB") setStep("modelA");
  if (state.step === "modelA") state.modelA = point;
  else state.modelB = point;
  viewer.setMarkers(state);
  advanceFrom(state.step);
}

viewer.onPick((hit) => {
  if (!state.step) return;
  if (state.step === "recal1" && hit.space === "world") {
    recalOneCorner(hit.point);
    return;
  }
  if (state.step === "modelA" && hit.space === "model") state.modelA = hit.point;
  else if (state.step === "modelB" && hit.space === "model") state.modelB = hit.point;
  else if (state.step === "worldA" && hit.space === "world") state.worldA = hit.point;
  else if (state.step === "worldB" && hit.space === "world") state.worldB = hit.point;
  else return;
  viewer.setMarkers(state);
  advanceFrom(state.step);
});

viewer.onSelect((object) => renderInspector(object));

$("btn-frame").addEventListener("click", () => viewer.frame());
$("btn-open").addEventListener("click", () => $("file-input").click());
$("file-input").addEventListener("change", async () => {
  const file = $("file-input").files?.[0];
  $("file-input").value = "";
  if (!file) return;
  try {
    await openBuffer(await file.arrayBuffer(), file.name, file.name.replace(/\.[^.]+$/, ""));
    toast(`${file.name} est sur l'appareil. Il reste disponible hors ligne.`);
  } catch (error) {
    toast(error?.message || "Impossible de lire ce fichier. Utilise un GLB ou un IFC.");
  }
});

const viewport = $("viewport");
viewport.addEventListener("dragover", (event) => {
  event.preventDefault();
  viewport.classList.add("drop");
});
viewport.addEventListener("dragleave", () => viewport.classList.remove("drop"));
viewport.addEventListener("drop", async (event) => {
  event.preventDefault();
  viewport.classList.remove("drop");
  const file = event.dataTransfer?.files?.[0];
  if (!file) return;
  try {
    await openBuffer(await file.arrayBuffer(), file.name);
  } catch (error) {
    toast(error?.message || "Dépôt refusé.");
  }
});

$("btn-elec").addEventListener("click", () => {
  viewer.applyPreset("elec");
  renderCategories();
  renderElements();
});
$("preset-all").addEventListener("click", () => {
  viewer.applyPreset("all");
  renderCategories();
  renderElements();
});
$("preset-gros").addEventListener("click", () => {
  viewer.applyPreset("gros");
  renderCategories();
  renderElements();
});

$("opacity").addEventListener("input", () => {
  const gros = Number($("opacity").value);
  viewer.setOpacity({ gros });
  $("opacity-value").textContent = `${Math.round(gros * 100)} %`;
});

$("color-mode").addEventListener("change", () => {
  viewer.setUseFileColors($("color-mode").checked);
});

$("element-filter").addEventListener("input", renderElements);

$("btn-align").addEventListener("click", () => setStep("modelA"));
$("coach-stop").addEventListener("click", () => setStep(null));
$("use-datum").addEventListener("click", () => useModelPoint(viewer.getDatum()));
$("use-far").addEventListener("click", () => useModelPoint(viewer.getFarCorner()));

$("btn-flip").addEventListener("click", () => {
  if (!state.pivotLocal) {
    toast("Cale d'abord les deux coins.");
    return;
  }
  state.flip = !state.flip;
  applyAlignment();
  viewer.frame();
});

/** Drift correction by one corner: the touched floor point becomes the calage pivot. Yaw and flip stay. */
function recalOneCorner(point) {
  state.pivotWorld = { ...point };
  state.nudge = { ...state.nudge, x: 0, y: 0, z: 0 };
  setStep(null);
  applyAlignment();
  toast("Coin recalé. Le sens ne change pas.");
}

$("btn-recal-one").addEventListener("click", () => {
  if (!state.pivotLocal) {
    toast("Cale d'abord le plan en deux points.");
    return;
  }
  setStep("recal1");
});

$("btn-recal").addEventListener("click", () => {
  if (!state.modelA || !state.modelB) {
    toast("Il manque les deux coins du plan.");
    setStep("modelA");
    return;
  }
  state.worldA = null;
  state.worldB = null;
  viewer.setMarkers(state);
  setStep("worldA");
});

$("btn-reset-align").addEventListener("click", () => clearAlignment(true));

document.querySelector(".pad").addEventListener("click", (event) => {
  const button = event.target.closest("[data-nudge]");
  if (!button) return;
  if (!state.pivotLocal) {
    toast("Cale le plan avant de le pousser.");
    return;
  }
  const fine = $("nudge-fine").checked;
  const distance = fine ? 0.01 : 0.05;
  const angle = (fine ? 1 : 5) * (Math.PI / 180);
  const key = button.dataset.nudge;
  if (key === "x-") state.nudge.x -= distance;
  if (key === "x+") state.nudge.x += distance;
  if (key === "z-") state.nudge.z -= distance;
  if (key === "z+") state.nudge.z += distance;
  if (key === "y+") state.nudge.y += distance;
  if (key === "y-") state.nudge.y -= distance;
  if (key === "yaw-") state.nudge.yaw -= angle;
  if (key === "yaw+") state.nudge.yaw += angle;
  applyAlignment();
});

$("eye-height").addEventListener("input", () => {
  const value = Number($("eye-height").value);
  $("eye-value").textContent = `${value.toFixed(2)} m`;
  viewer.setEyeHeight(value);
});

function setTracking(mode) {
  state.tracking = mode;
  $("tracking-note").textContent = TRACKING_COPY[mode];
  $("tracking-line").textContent = mode === "rotation" ? TRACKING_COPY.rotation : "";
  $("btn-xr").disabled = mode !== "suivi";
}

async function detectTracking() {
  const xrAR = await probeImmersiveAR();
  const touch = navigator.maxTouchPoints > 0;
  setTracking(trackingMode({ xrAR, orientation: touch && "DeviceOrientationEvent" in window }));
}

function showMoved(on) {
  $("moved-text").textContent = MOVED_COPY;
  $("moved-note").hidden = !on;
}

$("moved-recal").addEventListener("click", () => {
  showMoved(false);
  motion?.rearm();
  $("btn-recal").click();
});
$("moved-ok").addEventListener("click", () => {
  showMoved(false);
  motion?.rearm();
});

function stopMotion() {
  motion?.stop();
  motion = null;
  showMoved(false);
}

$("btn-camera").addEventListener("click", async () => {
  if (document.body.classList.contains("orient-live")) {
    stopMotion();
    viewer.stopCamera();
    setStatus(navigator.onLine ? "En ligne" : "Hors ligne");
    return;
  }
  try {
    await requestOrientationPermission();
    const live = await probeOrientation(1200);
    if (!live) {
      toast("Pas de boussole sur cet appareil. Cale le plan dans la vue 3D. Sur iPad, le modèle suit la tablette.");
      return;
    }
    await viewer.startCamera();
    if (state.tracking === "aucun") setTracking("rotation");
    stopMotion();
    if (state.tracking !== "suivi") {
      motion = watchMotion(() => {
        if (state.pivotLocal && !state.step) showMoved(true);
        else motion?.rearm();
      });
    }
    setStatus("Caméra");
    if (!state.step) setStep(state.modelA && state.modelB ? "worldA" : "modelA");
  } catch (error) {
    const denied = String(error?.name || error?.message || "").toLowerCase().includes("denied") || error?.message === "orientation-denied";
    toast(denied ? "Autorise la caméra et l'orientation pour superposer le plan." : "Caméra indisponible sur cet appareil.");
  }
});

$("btn-xr").addEventListener("click", async () => {
  try {
    if (!state.modelA || !state.modelB) {
      toast("Choisis d'abord les deux coins sur le plan. Le suivi AR sert à poser les coins réels.");
      setStep("modelA");
    }
    await viewer.startXR();
    if (state.modelA && state.modelB) setStep("worldA");
  } catch {
    toast("Cet appareil ne fait pas l'AR suivi. Utilise la caméra du chantier, ou AR iPhone.");
  }
});

$("xr-exit").addEventListener("click", () => viewer.stopXR());

$("btn-usdz").addEventListener("click", async () => {
  try {
    busy("Préparation du fichier iPhone…");
    const buffer = await viewer.exportUSDZ({ cornerA: state.modelA, cornerB: state.modelB });
    const blob = new Blob([buffer], { type: "model/vnd.usdz+zip" });
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (ios) {
      const link = $("usdz-link");
      if (link.href.startsWith("blob:")) URL.revokeObjectURL(link.href.split("#")[0]);
      link.href = `${URL.createObjectURL(blob)}#allowsContentScaling=0`;
      link.hidden = false;
      toast(state.modelA ? "Touche « Voir au sol ». Pose le grand piquet sur le coin A, tourne jusqu'au petit piquet sur B." : "Touche « Voir au sol ». Choisis d'abord les deux coins du plan pour avoir les piquets A et B.");
    } else {
      download(blob, "repere-chantier.usdz");
      toast("Fichier USDZ prêt. Ouvre-le sur iPhone pour le poser au sol.");
    }
  } catch {
    toast("Export iPhone impossible pour ce modèle.");
  } finally {
    busy("");
  }
});

async function openQrSheet({ title, kicker, text, note }) {
  const svg = await QRCode.toString(text, {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "H",
    color: { dark: "#101418", light: "#ffffff" },
  });
  $("qr-kicker").textContent = kicker;
  $("qr-title").textContent = title;
  $("qr-note").textContent = note;
  $("qr-svg").innerHTML = svg;
  $("qr-dialog").showModal();
}

$("btn-qr").addEventListener("click", () =>
  openQrSheet({
    title: "Point zéro",
    kicker: "Repère",
    text: QR_TEXT,
    note: "→ +X du plan, le long du mur",
  }),
);
$("qr-close").addEventListener("click", () => $("qr-dialog").close());
$("qr-print").addEventListener("click", () => {
  document.body.classList.add("printing");
  window.print();
  document.body.classList.remove("printing");
});

let notePhoto = null;
$("btn-note").addEventListener("click", () => {
  const object = viewer.selected();
  if (!object) return;
  notePhoto = null;
  $("note-photo").value = "";
  $("note-photo-name").textContent = "";
  $("note-text").value = "";
  $("note-target").textContent = object.userData.name || object.name || "Élément";
  $("note-dialog").showModal();
});
$("note-cancel").addEventListener("click", () => $("note-dialog").close());
$("note-photo").addEventListener("change", () => {
  notePhoto = $("note-photo").files?.[0] || null;
  $("note-photo-name").textContent = notePhoto ? notePhoto.name : "";
});
$("note-save").addEventListener("click", async () => {
  const text = $("note-text").value.trim();
  if (!text && !notePhoto) {
    toast("Écris une note ou ajoute une photo.");
    return;
  }
  const object = viewer.selected();
  const measured = object ? worldBox(object) : null;
  state.notes.unshift({
    id: crypto.randomUUID(),
    elementName: object?.userData?.name || object?.name || "Point libre",
    text,
    position: measured?.center || null,
    createdAt: new Date().toISOString(),
    photo: notePhoto ? await notePhoto.arrayBuffer() : null,
    photoType: notePhoto?.type || "",
  });
  await persistNotes();
  renderNotes();
  $("note-dialog").close();
  showTab("notes");
});

$("btn-pdf").addEventListener("click", () => {
  const blob = notesToPdf({ modelName: state.modelName, notes: state.notes, formatWhen });
  download(blob, "repere-notes.pdf");
});
$("btn-bcf").addEventListener("click", async () => {
  const notes = state.notes.map((note) => ({
    ...note,
    photo: note.photo ? new Uint8Array(note.photo) : null,
  }));
  const blob = await notesToBcf({ modelName: state.modelName, notes });
  download(blob, "repere-notes.bcfzip");
});

for (const button of document.querySelectorAll(".tab")) {
  button.addEventListener("click", () => showTab(button.dataset.tab));
}

function refreshNetwork() {
  if (document.body.classList.contains("orient-live")) return;
  setStatus(navigator.onLine ? "En ligne" : "Hors ligne");
}
window.addEventListener("online", refreshNetwork);
window.addEventListener("offline", refreshNetwork);

function openRoom(globalId) {
  const info = viewer.focusRoom(globalId);
  if (!info) {
    toast("Pièce inconnue dans ce plan. Vérifie que c'est le bon fichier.");
    return;
  }
  $("storey-select").value = info.storey || "";
  renderCategories();
  renderElements();
  showTab("modele");
  toast(`${info.name || "Pièce"} : ${info.count} élément${info.count > 1 ? "s" : ""}.`);
}

function renderRooms() {
  const rooms = viewer.listSpaces();
  const block = $("rooms-block");
  const list = $("rooms-list");
  list.replaceChildren();
  block.hidden = rooms.length === 0;
  for (const room of rooms) {
    const item = document.createElement("li");
    item.className = "element";
    const name = document.createElement("span");
    name.textContent = room.name || "Pièce";
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = room.storey || "";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ghost";
    button.textContent = "Feuille QR";
    button.addEventListener("click", () =>
      openQrSheet({
        title: room.name || "Pièce",
        kicker: room.storey || "Pièce",
        text: `repere:room:v1:${room.globalId}`,
        note: "Colle cette feuille sur le plan papier. Scan-la depuis Repère, en mode caméra.",
      }),
    );
    item.append(name, meta, button);
    list.append(item);
  }
}

let scanTimer = 0;
function startQrScan() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  scanTimer = window.setInterval(() => {
    if (!document.body.classList.contains("orient-live")) return;
    if (performance.now() < state.qrLock) return;
    const video = viewer.videoElement();
    if (!video || video.readyState < 2) return;
    const width = 360;
    const height = Math.max(1, Math.round((video.videoHeight / video.videoWidth) * width));
    canvas.width = width;
    canvas.height = height;
    context.drawImage(video, 0, 0, width, height);
    const image = context.getImageData(0, 0, width, height);
    const code = jsQR(image.data, width, height, { inversionAttempts: "dontInvert" });
    if (!code) return;
    if (code.data.startsWith("repere:room:v1:")) {
      state.qrLock = performance.now() + 4000;
      openRoom(code.data.slice("repere:room:v1:".length));
      return;
    }
    if (!code.data.startsWith("repere:zero")) return;
    const loc = code.location;
    const toVideo = (p) => ({ x: p.x * (video.videoWidth / width), y: p.y * (video.videoHeight / height) });
    const corner = (p) => {
      const v = toVideo(p);
      return viewer.floorPointFromVideo(v.x, v.y);
    };
    const c = toVideo({
      x: (loc.topLeftCorner.x + loc.topRightCorner.x + loc.bottomRightCorner.x + loc.bottomLeftCorner.x) / 4,
      y: (loc.topLeftCorner.y + loc.topRightCorner.y + loc.bottomRightCorner.y + loc.bottomLeftCorner.y) / 4,
    });
    const point = viewer.floorPointFromVideo(c.x, c.y);
    if (!point) return;
    // Calage already done: the QR only corrects the position (drift). The yaw stays.
    const hadCalage = Boolean(state.pivotLocal);
    // v2 sheets carry the +X arrow: their yaw is measured on the first placement only.
    const sheet = !hadCalage && code.data === "repere:zero:v2"
      ? sheetYaw({
          topLeft: corner(loc.topLeftCorner),
          topRight: corner(loc.topRightCorner),
          bottomLeft: corner(loc.bottomLeftCorner),
          bottomRight: corner(loc.bottomRightCorner),
        })
      : { ok: false, reason: "v1" };
    state.qrLock = performance.now() + 4000;
    state.pivotLocal = viewer.getDatum();
    state.pivotWorld = point;
    state.nudge = { ...state.nudge, x: 0, y: 0, z: 0 };
    if (hadCalage) {
      applyAlignment();
      toast("Plan recalé sur le QR. Le sens ne change pas.");
    } else if (sheet.ok) {
      state.yaw = sheet.yaw;
      state.flip = false;
      state.nudge.yaw = 0;
      applyAlignment();
      toast("Point zéro et sens posés sur le QR.");
    } else {
      applyAlignment();
      toast(
        sheet.reason === "tilted"
          ? "Point zéro posé. Feuille trop inclinée pour le sens : le sens reste celui d'avant. Tiens la feuille à plat."
          : "Point zéro posé. Le sens ne change pas (feuille v1 ou non lisible).",
      );
    }
  }, 700);
}

async function boot() {
  refreshNetwork();
  detectTracking();
  startQrScan();
  try {
    const last = await loadMeta("lastModel");
    if (last && last !== "atelier-demo") {
      const record = await loadModel(last);
      if (record?.buffer) {
        await openBuffer(record.buffer, record.filename, record.name);
        setStatus(navigator.onLine ? "Plan enregistré sur l'appareil" : "Hors ligne");
        return;
      }
    }
    try {
      const response = await fetch("/models/atelier-demo.glb");
      if (!response.ok) throw new Error("Modèle exemple introuvable");
      await openBuffer(await response.arrayBuffer(), "atelier-demo.glb", "Atelier démo");
    } catch (error) {
      const record = await loadModel("atelier-demo");
      if (!record?.buffer) throw error;
      await openBuffer(record.buffer, "atelier-demo.glb", "Atelier démo");
    }
    setStatus(navigator.onLine ? "Exemple électrique" : "Hors ligne");
    viewer.resize();
  } catch (error) {
    toast(error?.message || "Le modèle exemple n'a pas pu être chargé.");
    setStatus("Erreur");
  }
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").then(() => {
    if ($("net-status").textContent !== "Erreur") setStatus(navigator.onLine ? "Prêt hors ligne" : "Hors ligne");
  }).catch(() => {});
}

boot();
