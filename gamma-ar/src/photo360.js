/**
 * Préparation des photos, sans DOM : redresser une photo penchée, étaler une bande panoramique.
 * Une image est { data, width, height } en RVBA, comme ImageData.
 */
const TAU = Math.PI * 2;

export function direction([u, v]) {
  const a = (u - 0.5) * TAU;
  const e = (0.5 - v) * Math.PI;
  return [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)];
}
export function uvOf([x, y, z]) {
  const u = Math.atan2(z, x) / TAU + 0.5;
  return [u - Math.floor(u), 0.5 - Math.asin(Math.max(-1, Math.min(1, y / Math.hypot(x, y, z)))) / Math.PI];
}

/**
 * Vraie verticale d'après des arêtes verticales (angles de murs, montants de porte), chacune donnée par deux points.
 * Rend la rotation qui remet la photo d'aplomb, ou null s'il n'y a pas deux arêtes dans des directions différentes.
 */
export function levelRotation(edges) {
  let xx = 0, xz = 0, zz = 0, xy = 0, zy = 0;
  for (const [a, b] of edges) {
    const [p, q] = [direction(a), direction(b)];
    // Une arête verticale et l'objectif forment un plan qui contient la verticale.
    const n = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    xx += n[0] * n[0]; xz += n[0] * n[2]; zz += n[2] * n[2]; xy += n[0] * n[1]; zy += n[2] * n[1];
  }
  const det = xx * zz - xz * xz;
  if (det < 1e-4 * (xx + zz) ** 2) return null;
  const up = [(-xy * zz + zy * xz) / det, 1, (-zy * xx + xy * xz) / det];
  const L = Math.hypot(...up);
  const [x, c, z] = up.map((v) => v / L);
  const k = 1 / (1 + c);
  // Plus courte rotation de la verticale trouvée vers le haut de l'image.
  const m = [1 - x * x * k, -x, -x * z * k, x, c, z, -x * z * k, -z, 1 - z * z * k];
  return { m, tilt: (Math.acos(c) * 180) / Math.PI };
}
export const turn = (m, [x, y, z]) => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
const back = (m, [x, y, z]) => [m[0] * x + m[3] * y + m[6] * z, m[1] * x + m[4] * y + m[7] * z, m[2] * x + m[5] * y + m[8] * z];

/** Remplit une image 2:1 en demandant pour chaque direction où lire dans la source ([px, py], ou null). */
function resample(source, width, where) {
  const height = width / 2;
  const { data: s, width: sw, height: sh } = source;
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0, o = 0; y < height; y++) {
    const e = (0.5 - (y + 0.5) / height) * Math.PI;
    const ce = Math.cos(e);
    const se = Math.sin(e);
    for (let x = 0; x < width; x++, o += 4) {
      const a = ((x + 0.5) / width - 0.5) * TAU;
      const at = where(ce * Math.cos(a), se, ce * Math.sin(a), a, e);
      out[o + 3] = 255;
      if (!at) {
        out[o] = 22; out[o + 1] = 28; out[o + 2] = 33;
        continue;
      }
      const fx = Math.floor(at[0]);
      const fy = Math.max(0, Math.min(sh - 1, Math.floor(at[1])));
      const tx = at[0] - fx;
      const ty = Math.max(0, Math.min(1, at[1] - fy));
      const x0 = ((fx % sw) + sw) % sw;
      const x1 = (x0 + 1) % sw;
      const y1 = Math.min(sh - 1, fy + 1);
      for (let c = 0; c < 3; c++) {
        const top = s[(fy * sw + x0) * 4 + c] * (1 - tx) + s[(fy * sw + x1) * 4 + c] * tx;
        const low = s[(y1 * sw + x0) * 4 + c] * (1 - tx) + s[(y1 * sw + x1) * 4 + c] * tx;
        out[o + c] = top * (1 - ty) + low * ty;
      }
    }
  }
  return { data: out, width, height };
}

export function straighten(source, m, width = source.width) {
  return resample(source, width, (x, y, z) => {
    const [u, v] = uvOf(back(m, [x, y, z]));
    return [u * source.width - 0.5, v * source.height - 0.5];
  });
}

/**
 * Bande panoramique d'un téléphone (projection cylindrique) vers une photo 2:1.
 * tour : angle balayé en degrés. horizon : hauteur de l'horizon dans la bande, 0 en haut, 1 en bas.
 */
export function fromStrip(source, { tour = 360, horizon = 0.5, width = 4096 } = {}) {
  const span = (tour * Math.PI) / 180;
  const f = source.width / span;
  return resample(source, width, (x, y, z, a, e) => {
    if (Math.abs(a) > span / 2) return null;
    const py = horizon * source.height - f * Math.tan(e);
    if (py < 0 || py > source.height - 1) return null;
    return [(a / span + 0.5) * source.width - 0.5, py];
  });
}
