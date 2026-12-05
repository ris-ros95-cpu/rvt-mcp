/**
 * What this device can really track, and a step detector for devices that only
 * give rotation. Pure functions: no Three.js, no DOM (the browser probe is at the end).
 *
 * "suivi"    WebXR immersive-ar: the phone measures its own position. The plan stays on the corners while you walk.
 * "rotation" gyroscope only (Safari on iPad / iPhone today): the plan is right only where the calage was done.
 * "aucun"    no orientation (desktop): calage in the 3D view.
 */

export function trackingMode({ xrAR = false, orientation = false } = {}) {
  if (xrAR) return "suivi";
  if (orientation) return "rotation";
  return "aucun";
}

export const TRACKING_COPY = {
  suivi: "Cet appareil suit vos pas. Posez les deux coins en AR suivi, le plan reste collé quand vous marchez.",
  rotation: "Safari ne mesure pas vos pas sur cet appareil. Le plan reste juste à l'endroit du calage, recalez après chaque déplacement.",
  aucun: "Pas de caméra orientée ici. Préparez le calage dans la vue 3D.",
};

export const MOVED_COPY = "Vous avez bougé. Le plan ne suit pas vos pas : revenez au point de calage ou recalez.";

/**
 * Walking detector from linear acceleration (gravity removed, m/s²).
 * Holding a tablet still or turning on the spot stays under ~0.6 m/s².
 * Walking gives repeated peaks of 1.5 to 3 m/s² at ~2 steps per second.
 * We call it a move when, over `windowMs`, at least `minPeaks` separate peaks pass `threshold`.
 */
export function createMoveDetector({ threshold = 1.3, windowMs = 2000, minPeaks = 3, refractoryMs = 250 } = {}) {
  let peaks = [];
  let lastPeak = -Infinity;
  return {
    push(t, ax, ay, az) {
      if (![ax, ay, az].every(Number.isFinite)) return false;
      const magnitude = Math.hypot(ax, ay, az);
      if (magnitude >= threshold && t - lastPeak >= refractoryMs) {
        lastPeak = t;
        peaks.push(t);
      }
      peaks = peaks.filter((p) => t - p <= windowMs);
      return peaks.length >= minPeaks;
    },
    reset() {
      peaks = [];
      lastPeak = -Infinity;
    },
  };
}

/** Browser probe. Never throws. */
export async function probeImmersiveAR() {
  try {
    if (!globalThis.navigator?.xr?.isSessionSupported) return false;
    return Boolean(await navigator.xr.isSessionSupported("immersive-ar"));
  } catch {
    return false;
  }
}
