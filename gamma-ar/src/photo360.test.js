import assert from "node:assert/strict";
import { test } from "node:test";
import { direction, fromStrip, levelRotation, straighten, turn, uvOf } from "./photo360.js";

test("deux arêtes verticales remettent une photo penchée d'aplomb", () => {
  // Appareil penché : les vraies directions tournées de 9° autour d'un axe quelconque.
  const lean = levelRotation([[uvOf([1, 1, 0.2]), uvOf([1, -1, 0.5])], [uvOf([0.1, 1, 1]), uvOf([0.3, -1, 1])]]).m;
  const seen = (x, y, z) => uvOf(turn(lean, [x, y, z]));
  const edges = [[3, 1], [-1, 2], [0.5, -2]].map(([x, z]) => [seen(x, 1, z), seen(x, -1.5, z)]);
  const { m, tilt } = levelRotation(edges);
  assert.ok(tilt > 3);
  for (const [a, b] of edges) {
    const [p, q] = [a, b].map((uv) => turn(m, direction(uv)));
    assert.ok(Math.abs(Math.atan2(p[2], p[0]) - Math.atan2(q[2], q[0])) < 1e-9);
  }
  assert.equal(levelRotation(edges.slice(0, 1)), null);
});

test("image redressée et bande panoramique : chaque pixel va à sa place", () => {
  const image = (width, height, f) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...f(x, y), 255], (y * width + x) * 4);
    return { data, width, height };
  };
  const src = image(64, 32, (x, y) => [x * 4, y * 8, 0]);
  const same = straighten(src, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  assert.ok(same.data.every((v, i) => Math.abs(v - src.data[i]) <= 1));
  const strip = fromStrip(image(180, 40, (x) => [x, 200, 0]), { tour: 180, width: 360 });
  const at = (u, v) => strip.data[(Math.floor(v * 180) * 360 + Math.floor(u * 360)) * 4 + 1];
  assert.equal(at(0.5, 0.5), 200);
  assert.notEqual(at(0.1, 0.5), 200);
  assert.notEqual(at(0.5, 0.1), 200);
});
