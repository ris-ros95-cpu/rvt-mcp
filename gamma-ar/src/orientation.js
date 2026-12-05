import * as THREE from "three";
import { createMoveDetector } from "./tracking.js";

const zee = new THREE.Vector3(0, 0, 1);
const euler = new THREE.Euler();
const q0 = new THREE.Quaternion();
const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));

function setObjectQuaternion(quaternion, alpha, beta, gamma, orient) {
  euler.set(beta, alpha, -gamma, "YXZ");
  quaternion.setFromEuler(euler);
  quaternion.multiply(q1);
  quaternion.multiply(q0.setFromAxisAngle(zee, -orient));
}

export function probeOrientation(timeout = 1000) {
  return new Promise((resolve) => {
    let settled = false;
    function finish(value) {
      if (settled) return;
      settled = true;
      window.removeEventListener("deviceorientation", onEvent);
      resolve(value);
    }
    function onEvent(event) {
      if (event.alpha == null && event.beta == null) return;
      finish(true);
    }
    window.addEventListener("deviceorientation", onEvent);
    setTimeout(() => finish(false), timeout);
  });
}

/**
 * iOS asks once per gesture. Orientation and motion are requested together, in the same tap.
 * Motion is optional: without it we cannot warn that the user walked away, but the overlay still works.
 */
export function requestOrientationPermission() {
  const asks = [];
  const Orientation = window.DeviceOrientationEvent;
  const Motion = window.DeviceMotionEvent;
  if (Orientation && typeof Orientation.requestPermission === "function") {
    asks.push(
      Orientation.requestPermission().then((result) => {
        if (result !== "granted") throw new Error("orientation-denied");
      }),
    );
  }
  if (Motion && typeof Motion.requestPermission === "function") {
    asks.push(Motion.requestPermission().catch(() => "denied"));
  }
  return Promise.all(asks);
}

/** Calls `onMoved` once when the device looks like it is being carried while walking. Returns a stop function. */
export function watchMotion(onMoved) {
  const detector = createMoveDetector();
  let fired = false;
  function onMotion(event) {
    const a = event.acceleration;
    if (!a || fired) return;
    if (detector.push(performance.now(), a.x, a.y, a.z)) {
      fired = true;
      onMoved();
    }
  }
  window.addEventListener("devicemotion", onMotion);
  return {
    rearm() {
      fired = false;
      detector.reset();
    },
    stop() {
      window.removeEventListener("devicemotion", onMotion);
    },
  };
}

/** Returns a stop function. Calls `onFirst` the first time the device reports a real angle. */
export function trackOrientation(camera, onFirst) {
  let announced = false;
  const state = { alpha: null, beta: null, gamma: null, orient: 0 };

  function onOrient(event) {
    if (event.alpha == null && event.beta == null) return;
    let alpha = event.alpha;
    if (typeof event.webkitCompassHeading === "number") {
      alpha = 360 - event.webkitCompassHeading;
    }
    state.alpha = alpha;
    state.beta = event.beta;
    state.gamma = event.gamma;
    if (!announced) {
      announced = true;
      onFirst?.();
    }
  }

  function onScreen() {
    const angle = screen.orientation?.angle;
    state.orient = typeof angle === "number" ? angle : Number(window.orientation) || 0;
  }

  window.addEventListener("deviceorientation", onOrient);
  window.addEventListener("orientationchange", onScreen);
  onScreen();

  let running = true;
  function update() {
    if (!running || state.alpha == null) return;
    setObjectQuaternion(
      camera.quaternion,
      THREE.MathUtils.degToRad(state.alpha),
      THREE.MathUtils.degToRad(state.beta || 0),
      THREE.MathUtils.degToRad(state.gamma || 0),
      THREE.MathUtils.degToRad(state.orient || 0),
    );
  }

  return {
    update,
    stop() {
      running = false;
      window.removeEventListener("deviceorientation", onOrient);
      window.removeEventListener("orientationchange", onScreen);
    },
  };
}
