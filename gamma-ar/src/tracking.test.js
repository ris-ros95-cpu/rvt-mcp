import assert from "node:assert/strict";
import test from "node:test";
import { createMoveDetector, trackingMode } from "./tracking.js";

test("tracking mode: WebXR wins, gyroscope alone is rotation only", () => {
  assert.equal(trackingMode({ xrAR: true, orientation: true }), "suivi");
  assert.equal(trackingMode({ xrAR: false, orientation: true }), "rotation");
  assert.equal(trackingMode({}), "aucun");
});

function feed(detector, seconds, hz, accel) {
  let moved = false;
  for (let i = 0; i < seconds * hz; i += 1) {
    const t = (i / hz) * 1000;
    const [ax, ay, az] = accel(t / 1000);
    if (detector.push(t, ax, ay, az)) moved = true;
  }
  return moved;
}

test("hand tremor and turning on the spot are not a move", () => {
  const detector = createMoveDetector();
  const moved = feed(detector, 6, 60, (s) => [0.3 * Math.sin(s * 9), 0.25 * Math.cos(s * 13), 0.2 * Math.sin(s * 5)]);
  assert.equal(moved, false);
});

test("walking at two steps per second is a move", () => {
  const detector = createMoveDetector();
  const moved = feed(detector, 3, 60, (s) => [0.4, 2.2 * Math.max(0, Math.sin(s * Math.PI * 4)), 0.6]);
  assert.equal(moved, true);
});

test("a single bump is not a move", () => {
  const detector = createMoveDetector();
  const moved = feed(detector, 4, 60, (s) => (s > 1 && s < 1.05 ? [0, 3, 0] : [0, 0.1, 0]));
  assert.equal(moved, false);
});

test("missing samples are ignored", () => {
  const detector = createMoveDetector();
  assert.equal(detector.push(0, null, 1, 1), false);
});
