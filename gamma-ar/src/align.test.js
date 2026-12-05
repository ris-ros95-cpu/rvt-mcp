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

import { sheetYaw, yawFromDirection } from "./align.js";

test("sheet +X on the floor gives the yaw that applyYaw maps back onto it", () => {
  for (const deg of [-170, -60, 0, 25, 90, 179]) {
    const yaw = (deg * Math.PI) / 180;
    const dir = { x: Math.cos(yaw), z: -Math.sin(yaw) };
    const got = yawFromDirection(dir.x, dir.z);
    assert.ok(Math.abs(got - yaw) < 1e-9, `yaw ${deg}`);
    const mapped = applyYaw({ x: 1, y: 0, z: 0 }, { yaw: got, x: 0, y: 0, z: 0 });
    assert.ok(Math.abs(mapped.x - dir.x) < 1e-9 && Math.abs(mapped.z - dir.z) < 1e-9, `dir ${deg}`);
  }
});

test("sheet yaw from four floor corners, sheet turned 30°", () => {
  const yaw = Math.PI / 6;
  const u = { x: Math.cos(yaw), z: -Math.sin(yaw) };
  const v = { x: Math.sin(yaw), z: Math.cos(yaw) };
  const c = { x: 2, z: 3 };
  const at = (a, b) => ({ x: c.x + a * u.x + b * v.x, z: c.z + a * u.z + b * v.z });
  const fit = sheetYaw({ topLeft: at(-0.1, 0.1), topRight: at(0.1, 0.1), bottomLeft: at(-0.1, -0.1), bottomRight: at(0.1, -0.1) });
  assert.equal(fit.ok, true);
  assert.ok(Math.abs(fit.yaw - yaw) < 1e-9);
});

test("sheet yaw refuses a tilted or unseen sheet", () => {
  const p = (x, z) => ({ x, z });
  assert.equal(sheetYaw({ topLeft: p(0, 0), topRight: p(0.2, 0), bottomLeft: p(0, 0.2), bottomRight: null }).reason, "no-floor");
  assert.equal(sheetYaw({ topLeft: p(0, 0), topRight: p(0.02, 0), bottomLeft: p(0, 0.2), bottomRight: p(0.02, 0.2) }).reason, "too-small");
  const tilted = sheetYaw({ topLeft: p(0, 0), topRight: p(0.2, 0), bottomLeft: p(0, 0.2), bottomRight: p(0.2, 0.5) });
  assert.equal(tilted.ok, false);
  assert.equal(tilted.reason, "tilted");
});

test("one-corner recal keeps the yaw: the plan slides, it does not turn", () => {
  const modelA = { x: 1, y: 0, z: 2 };
  const modelB = { x: 4, y: 0, z: 2 };
  const fit = alignYaw(modelA, modelB, { x: 5, y: 0, z: 5 }, { x: 5, y: 0, z: 8 });
  const before = composeAlignment(modelA, { x: 5, y: 0, z: 5 }, fit.yaw);
  const after = composeAlignment(modelA, { x: 7.3, y: 0, z: 1.2 }, fit.yaw);
  const dBefore = { x: applyYaw(modelB, before).x - applyYaw(modelA, before).x, z: applyYaw(modelB, before).z - applyYaw(modelA, before).z };
  const dAfter = { x: applyYaw(modelB, after).x - applyYaw(modelA, after).x, z: applyYaw(modelB, after).z - applyYaw(modelA, after).z };
  assert.ok(Math.abs(dBefore.x - dAfter.x) < 1e-9 && Math.abs(dBefore.z - dAfter.z) < 1e-9);
  const landed = applyYaw(modelA, after);
  assert.ok(Math.abs(landed.x - 7.3) < 1e-9 && Math.abs(landed.z - 1.2) < 1e-9);
});
