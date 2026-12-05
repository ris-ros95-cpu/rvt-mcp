import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { USDZExporter } from "three/addons/exporters/USDZExporter.js";
import { ELECTRICAL, SWATCH } from "./categories.js";
import { trackOrientation } from "./orientation.js";

const GROS = new Set(["mur", "dalle"]);

function paletteMaterial(hex) {
  return new THREE.MeshBasicMaterial({
    color: hex,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 1,
  });
}

export function createViewer(canvas, viewport) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.xr.enabled = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 500);
  camera.position.set(8.2, 5.4, 9.6);

  const orbit = new OrbitControls(camera, canvas);
  orbit.target.set(3, 1.1, 2);
  orbit.enableDamping = true;
  orbit.maxPolarAngle = Math.PI * 0.49;
  orbit.update();

  const labels = new CSS2DRenderer();
  labels.domElement.className = "labels";
  viewport.appendChild(labels.domElement);

  const grid = new THREE.GridHelper(30, 30, 0x3a4650, 0x243038);
  grid.position.y = 0;
  scene.add(grid);

  const modelRoot = new THREE.Group();
  modelRoot.name = "model";
  scene.add(modelRoot);

  const content = new THREE.Group();
  content.name = "content";
  modelRoot.add(content);

  const localMarkers = new THREE.Group();
  localMarkers.name = "local-markers";
  modelRoot.add(localMarkers);

  const worldMarkers = new THREE.Group();
  worldMarkers.name = "world-markers";
  scene.add(worldMarkers);

  const materials = Object.fromEntries(
    Object.entries(SWATCH).map(([id, hex]) => [id, paletteMaterial(hex)]),
  );

  const savedView = {
    position: camera.position.clone(),
    target: orbit.target.clone(),
  };

  const visibility = Object.fromEntries(Object.keys(SWATCH).map((id) => [id, true]));
  let grosOpacity = 0.28;
  let elecOpacity = 1;
  let useFileColors = false;
  let pickMode = "inspect";
  let storeyFilter = null;
  let showSpaces = false;
  let roomSet = null;
  let presentation = "atelier";
  let orient = null;
  let eyeHeight = 1.6;
  let xrSession = null;
  let hitTestSource = null;
  let xrRefSpace = null;
  const raycaster = new THREE.Raycaster();
  const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const pointer = new THREE.Vector2();
  const listeners = { pick: new Set(), select: new Set() };

  const reticle = new THREE.Mesh(
    new THREE.RingGeometry(0.08, 0.11, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffd23f, side: THREE.DoubleSide }),
  );
  reticle.matrixAutoUpdate = false;
  reticle.visible = false;
  reticle.name = "reticle";
  scene.add(reticle);

  const meter = new THREE.Mesh(
    new THREE.BoxGeometry(1, 0.012, 0.012),
    new THREE.MeshBasicMaterial({ color: 0xffd23f }),
  );
  meter.userData.helper = true;
  meter.visible = false;
  modelRoot.add(meter);
  const meterTag = document.createElement("div");
  meterTag.className = "meter-tag";
  meterTag.textContent = "1 m";
  const meterLabel = new CSS2DObject(meterTag);
  meterLabel.userData.helper = true;
  meter.add(meterLabel);

  const gltfLoader = new GLTFLoader();
  function resize() {
    const w = viewport.clientWidth || 1;
    const h = viewport.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    labels.setSize(w, h);
  }

  function emit(set, payload) {
    for (const fn of set) fn(payload);
  }

  function elementOwner(object) {
    let current = object;
    while (current && current !== modelRoot && current !== content) {
      if (current.userData?.helper) {
        current = current.parent;
        continue;
      }
      const category = current.userData?.category;
      if (!category) {
        current = current.parent;
        continue;
      }
      const parent = current.parent;
      if (
        parent &&
        parent !== modelRoot &&
        parent !== content &&
        parent.userData?.category === category &&
        !parent.userData?.helper
      ) {
        current = parent;
        continue;
      }
      return current;
    }
    return null;
  }

  /** IfcSpace solids fill the room and hide the rest: hidden unless asked. Storey filter if a storey is picked. */
  function storeShown(data) {
    if (data.isSpace && !showSpaces) return false;
    if (storeyFilter && data.storey !== storeyFilter) return false;
    return true;
  }

  function applyLook() {
    content.traverse((mesh) => {
      if (!mesh.isMesh || mesh.userData.helper) return;
      const category = mesh.userData.category || "autre";
      let material = materials[category] || materials.autre;
      if (useFileColors && mesh.userData.fileColor != null) {
        if (!mesh.userData.fileMat) {
          mesh.userData.fileMat = paletteMaterial(mesh.userData.fileColor);
        }
        material = mesh.userData.fileMat;
      }
      mesh.material = material;
      const gros = GROS.has(category);
      const elec = ELECTRICAL.has(category);
      if (gros) {
        material.opacity = grosOpacity;
        material.depthWrite = grosOpacity > 0.45;
      } else if (category === "limite") {
        material.opacity = 0.9;
        material.depthWrite = false;
      } else if (elec) {
        material.opacity = elecOpacity;
        material.depthWrite = elecOpacity > 0.9;
      } else {
        material.opacity = Math.min(1, grosOpacity + 0.45);
        material.depthWrite = material.opacity > 0.55;
      }
      material.transparent = material.opacity < 0.98;
      mesh.visible = visibility[category] !== false && storeShown(mesh.userData) && (!roomSet || roomSet.has(elementOwner(mesh)));
    });
  }

  function tagLoaded(root) {
    root.traverse((object) => {
      if (!object.isMesh || object.userData.helper) return;
      if (!object.userData.category && object.parent?.userData?.category) {
        object.userData = { ...object.parent.userData, ...object.userData, category: object.parent.userData.category };
      }
      if (!object.userData.category) object.userData.category = "autre";
      const color = object.material?.color;
      if (color && object.userData.fileColor == null) object.userData.fileColor = color.getHex();
    });
  }

  function disposeTree(object) {
    const geometries = new Set();
    object.traverse((child) => {
      if (child.geometry && !geometries.has(child.geometry)) {
        geometries.add(child.geometry);
        child.geometry.dispose();
      }
      child.userData.fileMat?.dispose();
    });
  }

  function clearContent() {
    clearSelection();
    for (const child of [...content.children]) {
      content.remove(child);
      disposeTree(child);
    }
    for (const child of [...localMarkers.children]) {
      localMarkers.remove(child);
      if (child.geometry) child.geometry.dispose();
    }
    meter.visible = false;
  }

  function localBox() {
    const box = new THREE.Box3();
    const inverse = new THREE.Matrix4().copy(modelRoot.matrixWorld).invert();
    content.updateWorldMatrix(true, true);
    content.traverse((mesh) => {
      if (!mesh.isMesh || mesh.userData.helper || !mesh.geometry) return;
      const geometry = mesh.geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const piece = geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);
      box.union(piece);
    });
    return box;
  }

  function readDatum() {
    let owner = null;
    content.traverse((object) => {
      if (object.userData?.datum && !owner) owner = object;
    });
    if (owner) {
      const d = owner.userData.datum;
      const point = new THREE.Vector3(d.x, d.y, d.z);
      owner.localToWorld(point);
      modelRoot.worldToLocal(point);
      return { x: point.x, y: point.y, z: point.z };
    }
    const box = localBox();
    if (box.isEmpty()) return { x: 0, y: 0, z: 0 };
    return { x: box.min.x, y: box.min.y, z: box.min.z };
  }

  function placeMeter() {
    const datum = readDatum();
    meter.position.set(datum.x + 0.5, datum.y + 0.04, datum.z - 0.85);
    meterLabel.position.set(0.5, 0.08, 0);
    meter.visible = presentation === "atelier";
  }

  function frame() {
    frameBox(new THREE.Box3().setFromObject(content));
  }

  function frameBox(box) {
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.x, size.y, size.z) * 0.55 + 0.8;
    const direction = new THREE.Vector3(0.7, 0.48, 0.9).normalize();
    camera.position.copy(center).addScaledVector(direction, radius * 2.15);
    orbit.target.copy(center);
    orbit.update();
    savedView.position.copy(camera.position);
    savedView.target.copy(orbit.target);
  }

  let selected = null;
  const selection = new THREE.Group();
  selection.name = "selection";
  modelRoot.add(selection);

  function clearSelection() {
    selected = null;
    for (const child of [...selection.children]) {
      selection.remove(child);
      child.geometry?.dispose();
      child.material?.dispose();
    }
  }

  function selectObject(object) {
    clearSelection();
    if (!object) {
      emit(listeners.select, null);
      return;
    }
    selected = object;
    modelRoot.updateWorldMatrix(true, true);
    const toLocal = new THREE.Matrix4().copy(modelRoot.matrixWorld).invert();
    const box = new THREE.Box3().setFromObject(object);
    const size = box.getSize(new THREE.Vector3());
    object.traverse((mesh) => {
      if (!mesh.isMesh || mesh.userData.helper || !mesh.geometry) return;
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(mesh.geometry, 20),
        new THREE.LineBasicMaterial({ color: 0xfff6d8 }),
      );
      edges.userData.helper = true;
      edges.matrixAutoUpdate = false;
      edges.matrix.copy(mesh.matrixWorld).premultiply(toLocal);
      selection.add(edges);
    });
    if (!box.isEmpty()) {
      const center = modelRoot.worldToLocal(box.getCenter(new THREE.Vector3()));
      const tag = document.createElement("div");
      tag.className = "point-tag selected-tag";
      tag.textContent = object.userData.name || object.name || "Élément";
      const label = new CSS2DObject(tag);
      label.position.copy(center);
      label.position.y += Math.max(0.45, size.y * 0.5 + 0.25);
      label.userData.helper = true;
      selection.add(label);
      if (Math.max(size.x, size.y, size.z) < 2) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.34, 0.025, 10, 32),
          new THREE.MeshBasicMaterial({ color: 0xffd23f, depthTest: false }),
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.copy(center);
        ring.userData.helper = true;
        ring.renderOrder = 20;
        selection.add(ring);
      }
    }
    emit(listeners.select, object);
  }

  function ndcFromEvent(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  function floorPoint(event) {
    ndcFromEvent(event);
    raycaster.setFromCamera(pointer, camera);
    const hit = new THREE.Vector3();
    if (!raycaster.ray.intersectPlane(floor, hit)) return null;
    return { x: hit.x, y: hit.y, z: hit.z };
  }

  function modelHit(event) {
    ndcFromEvent(event);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster
      .intersectObjects(content.children, true)
      .filter((hit) => hit.object.isMesh && !hit.object.userData.helper && hit.object.visible);
    if (!hits.length) return null;
    const local = modelRoot.worldToLocal(hits[0].point.clone());
    return {
      point: { x: local.x, y: local.y, z: local.z },
      element: elementOwner(hits[0].object),
    };
  }

  let down = null;
  canvas.addEventListener("pointerdown", (event) => {
    down = { x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener("pointerup", (event) => {
    if (!down || presentation === "xr") return;
    const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
    down = null;
    if (moved > 8) return;
    if (pickMode === "world") {
      const point = floorPoint(event);
      if (point) emit(listeners.pick, { space: "world", point });
      return;
    }
    const hit = modelHit(event);
    if (!hit) {
      if (pickMode === "inspect") selectObject(null);
      return;
    }
    if (pickMode === "model") emit(listeners.pick, { space: "model", point: hit.point, element: hit.element });
    selectObject(hit.element);
  });

  function markerMaterial(color) {
    return new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 });
  }

  function setPair(group, key, point, color, label) {
    const existing = group.getObjectByName(key);
    if (!point) {
      if (existing) {
        group.remove(existing);
        existing.geometry?.dispose();
      }
      return;
    }
    let mesh = existing;
    if (!mesh) {
      mesh = new THREE.Mesh(new THREE.SphereGeometry(key.startsWith("world") ? 0.09 : 0.06, 20, 16), markerMaterial(color));
      mesh.name = key;
      mesh.userData.helper = true;
      mesh.renderOrder = 10;
      const tag = document.createElement("div");
      tag.className = "point-tag";
      tag.textContent = label;
      const object = new CSS2DObject(tag);
      object.position.y = 0.16;
      mesh.add(object);
      group.add(mesh);
    }
    mesh.position.set(point.x, point.y, point.z);
  }

  function applyTransform(transform) {
    if (!transform) {
      modelRoot.position.set(0, 0, 0);
      modelRoot.rotation.set(0, 0, 0);
      return;
    }
    modelRoot.rotation.y = transform.yaw;
    modelRoot.position.set(transform.x, transform.y, transform.z);
    modelRoot.updateMatrixWorld(true);
  }

  function setPresentation(next) {
    presentation = next;
    const cameraMode = next === "camera";
    document.body.classList.toggle("mode-camera", cameraMode);
    document.body.classList.toggle("mode-xr", next === "xr");
    grid.visible = next === "atelier";
    orbit.enabled = next === "atelier";
    labels.domElement.style.display = next === "xr" ? "none" : "";
    meter.visible = next === "atelier" && content.children.length > 0;
    if (next === "atelier") {
      camera.position.copy(savedView.position);
      orbit.target.copy(savedView.target);
      camera.up.set(0, 1, 0);
      camera.lookAt(savedView.target);
      orbit.update();
    }
  }

  const controller = renderer.xr.getController(0);
  controller.addEventListener("select", () => {
    if (!reticle.visible || pickMode !== "world") return;
    const point = new THREE.Vector3().setFromMatrixPosition(reticle.matrix);
    emit(listeners.pick, { space: "world", point: { x: point.x, y: point.y, z: point.z } });
  });
  scene.add(controller);

  renderer.setAnimationLoop((time, frame) => {
    if (presentation === "atelier") orbit.update();
    if (presentation === "camera") orient?.update();
    if (frame && hitTestSource && xrRefSpace) {
      const hits = frame.getHitTestResults(hitTestSource);
      if (hits.length) {
        const pose = hits[0].getPose(xrRefSpace);
        if (pose) {
          reticle.visible = true;
          reticle.matrix.fromArray(pose.transform.matrix);
        }
      } else {
        reticle.visible = false;
      }
    }
    labels.render(scene, camera);
    renderer.render(scene, camera);
  });

  resize();
  window.addEventListener("resize", resize);
  const observer = new ResizeObserver(resize);
  observer.observe(viewport);

  return {
    resize,
    onPick(fn) {
      listeners.pick.add(fn);
      return () => listeners.pick.delete(fn);
    },
    onSelect(fn) {
      listeners.select.add(fn);
      return () => listeners.select.delete(fn);
    },
    setPickMode(mode) {
      pickMode = mode;
      canvas.style.cursor = mode === "inspect" ? "default" : "crosshair";
    },
    setMarkers({ modelA, modelB, worldA, worldB }) {
      setPair(localMarkers, "modelA", modelA, 0xffd23f, "A plan");
      setPair(localMarkers, "modelB", modelB, 0xffd23f, "B plan");
      setPair(worldMarkers, "worldA", worldA, 0x3ddcff, "A réel");
      setPair(worldMarkers, "worldB", worldB, 0x3ddcff, "B réel");
    },
    setAlignment(transform) {
      applyTransform(transform);
    },
    setCategoryVisible(id, visible) {
      visibility[id] = visible;
      applyLook();
    },
    setOpacity({ gros, elec }) {
      if (typeof gros === "number") grosOpacity = gros;
      if (typeof elec === "number") elecOpacity = elec;
      applyLook();
    },
    setUseFileColors(value) {
      useFileColors = value;
      applyLook();
    },
    applyPreset(preset) {
      for (const id of Object.keys(visibility)) {
        if (preset === "elec") visibility[id] = ELECTRICAL.has(id) || id === "limite";
        else if (preset === "gros") visibility[id] = !ELECTRICAL.has(id);
        else visibility[id] = true;
      }
      if (preset === "elec") {
        grosOpacity = 0.12;
        elecOpacity = 1;
      } else if (preset === "gros") {
        grosOpacity = 0.45;
      } else {
        grosOpacity = 0.28;
        elecOpacity = 1;
      }
      applyLook();
      return { ...visibility, grosOpacity, elecOpacity };
    },
    getAppearance() {
      return { visibility: { ...visibility }, grosOpacity, elecOpacity };
    },
    counts() {
      const counts = Object.fromEntries(Object.keys(SWATCH).map((id) => [id, 0]));
      const seen = new Set();
      content.traverse((object) => {
        const owner = elementOwner(object);
        if (!owner || seen.has(owner)) return;
        seen.add(owner);
        const category = owner.userData.category || "autre";
        counts[category] = (counts[category] || 0) + 1;
      });
      return counts;
    },
    listElements() {
      const seen = new Set();
      const items = [];
      content.traverse((object) => {
        const owner = elementOwner(object);
        if (!owner || seen.has(owner)) return;
        seen.add(owner);
        if (storeShown(owner.userData) && (!roomSet || roomSet.has(owner))) items.push(owner);
      });
      return items;
    },
    /**
     * Axis height from the model alone: centre of the element minus its storey's elevation (0 if no storey).
     * Independent of the calage, so it stays true after the plan is moved.
     */
    axisHeight(object) {
      const owner = elementOwner(object) || object;
      const box = new THREE.Box3().setFromObject(owner);
      if (box.isEmpty()) return null;
      const centre = modelRoot.worldToLocal(box.getCenter(new THREE.Vector3()));
      const storey = owner.userData.storey;
      const storeys = content.children.find((child) => child.userData?.storeys)?.userData.storeys || [];
      const elevation = storeys.find((s) => s.name === storey)?.elevation ?? 0;
      return centre.y - elevation;
    },
    /** Name of the IfcSpace whose box holds the element's centre. Null if none. */
    roomNameOf(object) {
      const owner = elementOwner(object) || object;
      const box = new THREE.Box3().setFromObject(owner);
      if (box.isEmpty()) return null;
      const centre = box.getCenter(new THREE.Vector3());
      let found = null;
      const seen = new Set();
      content.traverse((mesh) => {
        const space = elementOwner(mesh);
        if (!space || seen.has(space) || !space.userData.isSpace) return;
        seen.add(space);
        if (found) return;
        const room = new THREE.Box3().setFromObject(space).expandByScalar(0.05);
        if (room.containsPoint(centre)) found = space.userData.name || null;
      });
      return found;
    },
    listSpaces() {
      const spaces = [];
      const seen = new Set();
      content.traverse((object) => {
        const owner = elementOwner(object);
        if (!owner || seen.has(owner) || !owner.userData.isSpace || !owner.userData.globalId) return;
        seen.add(owner);
        spaces.push({ globalId: owner.userData.globalId, name: owner.userData.name, storey: owner.userData.storey });
      });
      return spaces;
    },
    /** Opens one room: its storey, its elements (centre inside the room box), and frames it outside camera mode. */
    focusRoom(globalId) {
      let space = null;
      const seen = new Set();
      content.traverse((object) => {
        const owner = elementOwner(object);
        if (!owner || seen.has(owner)) return;
        seen.add(owner);
        if (!space && owner.userData.isSpace && owner.userData.globalId === globalId) space = owner;
      });
      if (!space) return null;
      const room = new THREE.Box3().setFromObject(space);
      const grown = room.clone().expandByScalar(0.3);
      roomSet = new Set();
      for (const owner of seen) {
        if (owner === space || owner.userData.isSpace) continue;
        const box = new THREE.Box3().setFromObject(owner);
        if (!box.isEmpty() && grown.containsPoint(box.getCenter(new THREE.Vector3()))) roomSet.add(owner);
      }
      storeyFilter = space.userData.storey || null;
      applyLook();
      if (presentation === "atelier") frameBox(room);
      selectObject(space);
      return { name: space.userData.name, storey: storeyFilter, count: roomSet.size };
    },
    clearRoom() {
      roomSet = null;
      applyLook();
    },
    storeys() {
      return content.children.find((child) => child.userData?.storeys)?.userData.storeys || [];
    },
    setStorey(id) {
      storeyFilter = id;
      applyLook();
    },
    setShowSpaces(value) {
      showSpaces = Boolean(value);
      applyLook();
    },
    select(object) {
      selectObject(object);
    },
    selected() {
      return selected;
    },
    getDatum: readDatum,
    getFarCorner() {
      const datum = readDatum();
      const box = localBox();
      if (box.isEmpty()) return { x: datum.x + 1, y: datum.y, z: datum.z };
      return { x: box.max.x, y: datum.y, z: box.max.z };
    },
    frame,
    rememberView() {
      savedView.position.copy(camera.position);
      savedView.target.copy(orbit.target);
    },
    async loadBuffer(buffer, filename) {
      clearContent();
      storeyFilter = null;
      const lower = filename.toLowerCase();
      if (lower.endsWith(".ifc")) {
        const { extractInWorker } = await import("./ifc-client.js");
        const { buildIfcGroup } = await import("./ifc-scene.js");
        const data = await extractInWorker(buffer, (index, total) => {
          const label = document.getElementById("busy-text");
          if (label && total) label.textContent = `Lecture du IFC… ${index + 1} / ${total}`;
        });
        const label = document.getElementById("busy-text");
        if (label) label.textContent = "Construction du plan…";
        content.add(buildIfcGroup(data));
      } else {
        const gltf = await new Promise((resolve, reject) => {
          gltfLoader.parse(buffer, "", resolve, reject);
        });
        content.add(gltf.scene);
      }
      tagLoaded(content);
      applyLook();
      placeMeter();
      frame();
    },
    async loadUrl(url) {
      const response = await fetch(url);
      if (!response.ok) throw new Error("Modèle exemple introuvable");
      const buffer = await response.arrayBuffer();
      await this.loadBuffer(buffer, url);
      return buffer;
    },
    setEyeHeight(value) {
      eyeHeight = value;
      if (presentation === "camera") camera.position.y = eyeHeight;
    },
    async startCamera() {
      this.rememberView();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      const video = document.getElementById("cam");
      video.srcObject = stream;
      video.playsInline = true;
      video.muted = true;
      await video.play();
      setPresentation("camera");
      camera.position.set(0, eyeHeight, 0);
      camera.lookAt(0, eyeHeight - 0.35, -2);
      let live = false;
      orient?.stop();
      orient = trackOrientation(camera, () => {
        live = true;
        document.body.classList.add("orient-live");
      });
      setTimeout(() => {
        if (!live) document.body.classList.remove("orient-live");
      }, 1200);
      return () => live;
    },
    stopCamera() {
      orient?.stop();
      orient = null;
      const video = document.getElementById("cam");
      for (const track of video.srcObject?.getTracks?.() || []) track.stop();
      video.srcObject = null;
      document.body.classList.remove("orient-live");
      setPresentation("atelier");
    },
    async startXR() {
      if (!navigator.xr) throw new Error("no-xr");
      const supported = await navigator.xr.isSessionSupported("immersive-ar");
      if (!supported) throw new Error("no-ar");
      this.rememberView();
      document.body.classList.add("mode-xr");
      const overlay = document.getElementById("xr-overlay");
      try {
        xrSession = await navigator.xr.requestSession("immersive-ar", {
        requiredFeatures: ["hit-test"],
        optionalFeatures: ["local-floor", "dom-overlay"],
          domOverlay: { root: overlay },
        });
      } catch (error) {
        document.body.classList.remove("mode-xr");
        throw error;
      }
      setPresentation("xr");
      await renderer.xr.setSession(xrSession);
      try {
        xrRefSpace = await xrSession.requestReferenceSpace("local-floor");
      } catch {
        xrRefSpace = await xrSession.requestReferenceSpace("local");
      }
      const viewerSpace = await xrSession.requestReferenceSpace("viewer");
      hitTestSource = await xrSession.requestHitTestSource({ space: viewerSpace });
      xrSession.addEventListener("end", () => {
        hitTestSource = null;
        xrRefSpace = null;
        xrSession = null;
        reticle.visible = false;
        setPresentation("atelier");
      });
    },
    async stopXR() {
      await xrSession?.end();
    },
    presentation() {
      return presentation;
    },
    /**
     * USDZ in plan coordinates (the calage transform is not baked: Quick Look places the file itself).
     * Optional poles mark the two plan corners: A is 2 m high, B is 1.2 m high.
     * They let you line the model up by hand in Quick Look. Scale stays 1.
     */
    async exportUSDZ({ cornerA = null, cornerB = null } = {}) {
      const hidden = [];
      modelRoot.traverse((object) => {
        if (object.userData.helper && object.visible) {
          hidden.push(object);
          object.visible = false;
        }
      });
      const poles = [];
      const poleMaterial = new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: 0.5 });
      for (const [corner, height] of [[cornerA, 2], [cornerB, 1.2]]) {
        if (!corner) continue;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, height, 12), poleMaterial);
        pole.position.set(corner.x, corner.y + height / 2, corner.z);
        pole.name = height === 2 ? "Piquet_A" : "Piquet_B";
        content.add(pole);
        poles.push(pole);
      }
      // USDZExporter only writes MeshStandardMaterial. The viewer uses MeshBasicMaterial, so swap for the export.
      const swapped = [];
      const standard = new Map();
      content.traverse((mesh) => {
        if (!mesh.isMesh || mesh.material?.isMeshStandardMaterial) return;
        const source = mesh.material;
        if (!standard.has(source)) {
          standard.set(source, new THREE.MeshStandardMaterial({
            color: source.color ? source.color.clone() : new THREE.Color(0xcccccc),
            transparent: source.transparent,
            opacity: source.opacity,
            roughness: 0.8,
            metalness: 0,
            side: THREE.DoubleSide,
          }));
        }
        swapped.push([mesh, source]);
        mesh.material = standard.get(source);
      });
      const saved = { position: modelRoot.position.clone(), rotation: modelRoot.rotation.clone() };
      modelRoot.position.set(0, 0, 0);
      modelRoot.rotation.set(0, 0, 0);
      modelRoot.updateMatrixWorld(true);
      try {
        const exporter = new USDZExporter();
        return await exporter.parseAsync(modelRoot, { quickLookCompatible: true });
      } finally {
        for (const object of hidden) object.visible = true;
        for (const [mesh, source] of swapped) mesh.material = source;
        for (const material of standard.values()) material.dispose();
        for (const pole of poles) {
          content.remove(pole);
          pole.geometry.dispose();
        }
        poleMaterial.dispose();
        modelRoot.position.copy(saved.position);
        modelRoot.rotation.copy(saved.rotation);
        modelRoot.updateMatrixWorld(true);
      }
    },
    videoElement() {
      return document.getElementById("cam");
    },
    floorPointFromVideo(px, py) {
      const video = document.getElementById("cam");
      const rect = viewport.getBoundingClientRect();
      const vw = video.videoWidth || 1;
      const vh = video.videoHeight || 1;
      const scale = Math.max(rect.width / vw, rect.height / vh);
      const drawnW = vw * scale;
      const drawnH = vh * scale;
      const x = rect.left + (rect.width - drawnW) / 2 + px * scale;
      const y = rect.top + (rect.height - drawnH) / 2 + py * scale;
      return floorPoint({ clientX: x, clientY: y });
    },
  };
}
