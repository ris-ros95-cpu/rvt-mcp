/** Horizontal two-point alignment. Y is up. Scale stays 1 (the model is metric). */

const MIN_SPAN = 0.2;

export function horizontalDistance(a, b) {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

export function normalizeAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Yaw that maps the horizontal direction modelA → modelB onto worldA → worldB,
 * then a translation so modelA lands on worldA. Height is taken from point A.
 */
export function alignYaw(modelA, modelB, worldA, worldB) {
  const modelDistance = horizontalDistance(modelA, modelB);
  const worldDistance = horizontalDistance(worldA, worldB);
  if (modelDistance < MIN_SPAN || worldDistance < MIN_SPAN) {
    return { ok: false, reason: "too-close", modelDistance, worldDistance };
  }
  const yaw = normalizeAngle(
    Math.atan2(worldB.x - worldA.x, worldB.z - worldA.z) -
      Math.atan2(modelB.x - modelA.x, modelB.z - modelA.z),
  );
  return {
    ok: true,
    yaw,
    modelDistance,
    worldDistance,
    delta: worldDistance - modelDistance,
  };
}

/** world = Ry(yaw + nudge.yaw) * local + translation, pivoted on pivotLocal → pivotWorld. */
export function composeAlignment(pivotLocal, pivotWorld, yaw, nudge = {}) {
  const totalYaw = yaw + (nudge.yaw || 0);
  const cos = Math.cos(totalYaw);
  const sin = Math.sin(totalYaw);
  const rx = pivotLocal.x * cos + pivotLocal.z * sin;
  const rz = -pivotLocal.x * sin + pivotLocal.z * cos;
  return {
    yaw: totalYaw,
    x: pivotWorld.x - rx + (nudge.x || 0),
    y: pivotWorld.y - pivotLocal.y + (nudge.y || 0),
    z: pivotWorld.z - rz + (nudge.z || 0),
  };
}

export function applyYaw(point, transform) {
  const cos = Math.cos(transform.yaw);
  const sin = Math.sin(transform.yaw);
  return {
    x: point.x * cos + point.z * sin + transform.x,
    y: point.y + transform.y,
    z: -point.x * sin + point.z * cos + transform.z,
  };
}

/**
 * Yaw from the sheet's +X direction, measured on the floor (world XZ).
 * Convention of applyYaw: local +X lands on (cos yaw, -sin yaw).
 */
export function yawFromDirection(dx, dz) {
  return normalizeAngle(Math.atan2(-dz, dx));
}

/**
 * Yaw of the printed sheet from its four QR corners, already projected on the floor.
 * The QR top edge (topLeft → topRight) is the sheet's +X. Top and bottom edges are both
 * used: if they disagree by more than 10°, the sheet is too tilted to trust and we refuse.
 */
export function sheetYaw({ topLeft, topRight, bottomLeft, bottomRight }) {
  const pts = [topLeft, topRight, bottomLeft, bottomRight];
  if (pts.some((p) => !p || !Number.isFinite(p.x) || !Number.isFinite(p.z))) {
    return { ok: false, reason: "no-floor" };
  }
  const top = { dx: topRight.x - topLeft.x, dz: topRight.z - topLeft.z };
  const bottom = { dx: bottomRight.x - bottomLeft.x, dz: bottomRight.z - bottomLeft.z };
  const topLen = Math.hypot(top.dx, top.dz);
  const bottomLen = Math.hypot(bottom.dx, bottom.dz);
  if (topLen < 0.1 || bottomLen < 0.1) return { ok: false, reason: "too-small" };
  const yawTop = yawFromDirection(top.dx, top.dz);
  const yawBottom = yawFromDirection(bottom.dx, bottom.dz);
  const spread = Math.abs(normalizeAngle(yawTop - yawBottom));
  if (spread > (10 * Math.PI) / 180) return { ok: false, reason: "tilted", spreadDeg: (spread * 180) / Math.PI };
  // Average the two unit vectors, so the 0/360 wrap does not bias the result.
  const sx = Math.cos(yawTop) + Math.cos(yawBottom);
  const sy = Math.sin(yawTop) + Math.sin(yawBottom);
  return { ok: true, yaw: Math.atan2(sy, sx), spreadDeg: (spread * 180) / Math.PI };
}
