import assert from "node:assert/strict";
import test from "node:test";
import { alignYaw, applyYaw, composeAlignment, horizontalDistance } from "./align.js";

test("horizontal distance ignores height", () => {
  assert.equal(horizontalDistance({ x: 0, y: 4, z: 0 }, { x: 3, y: 0, z: 4 }), 5);
});

test("identity alignment leaves both points in place", () => {
  const a = { x: 1, y: 0.3, z: 2 };
  const b = { x: 1, y: 0.3, z: 5 };
  const fit = alignYaw(a, b, a, b);
  assert.equal(fit.ok, true);
  assert.ok(Math.abs(fit.yaw) < 1e-9);
  const t = composeAlignment(a, a, fit.yaw);
  const got = applyYaw(b, t);
  assert.ok(Math.abs(got.x - b.x) < 1e-9);
  assert.ok(Math.abs(got.y - b.y) < 1e-9);
  assert.ok(Math.abs(got.z - b.z) < 1e-9);
});

test("quarter turn maps +Z onto +X and keeps point A", () => {
  const modelA = { x: 2, y: 0, z: 1 };
  const modelB = { x: 2, y: 0.4, z: 4 };
  const worldA = { x: 10, y: 0, z: -3 };
  const worldB = { x: 13, y: 0, z: -3 };
  const fit = alignYaw(modelA, modelB, worldA, worldB);
  assert.equal(fit.ok, true);
  assert.ok(Math.abs(fit.yaw - Math.PI / 2) < 1e-9);
  const t = composeAlignment(modelA, worldA, fit.yaw);
  const a = applyYaw(modelA, t);
  const b = applyYaw(modelB, t);
  assert.ok(Math.abs(a.x - worldA.x) < 1e-9);
  assert.ok(Math.abs(a.z - worldA.z) < 1e-9);
  assert.ok(Math.abs(a.y - worldA.y) < 1e-9);
  assert.ok(Math.abs(b.x - worldB.x) < 1e-9);
  assert.ok(Math.abs(b.z - worldB.z) < 1e-9);
});

test("points closer than 20 cm are rejected", () => {
  const fit = alignYaw(
    { x: 0, y: 0, z: 0 },
    { x: 0.05, y: 0, z: 0 },
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
  );
  assert.equal(fit.ok, false);
  assert.equal(fit.reason, "too-close");
});

test("a nudge slides the pivot without changing yaw", () => {
  const pivot = { x: 1, y: 0, z: 1 };
  const world = { x: 4, y: 0, z: 2 };
  const t = composeAlignment(pivot, world, Math.PI / 2, { x: 0.05, y: 0.01, z: -0.02, yaw: 0 });
  const got = applyYaw(pivot, t);
  assert.ok(Math.abs(got.x - 4.05) < 1e-9);
  assert.ok(Math.abs(got.y - 0.01) < 1e-9);
  assert.ok(Math.abs(got.z - 1.98) < 1e-9);
});
