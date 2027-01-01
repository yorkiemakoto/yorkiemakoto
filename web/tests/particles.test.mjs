// Freeze the camera, expression, sound and pointer. These assertions describe
// actual particle travel, independent of a change in lighting or head pose.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { preparePortrait, sampleParticle, advanceAssembly, newField, newPose, drawFallback } from '../dist/echo.mjs';
const stride = 20;
const bytes = fs.readFileSync(new URL('../dist/portrait.bin', import.meta.url));
const points = preparePortrait(new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2));

function sample(i, t, thought = 0, wave = 0) {
  const result = {};
  sampleParticle(points, i, t, thought, wave, result);
  return result;
}
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test('idle motion covers the face, silhouette and shoulders at every sampled time', () => {
  const areas = { features: [], cheek: [], silhouette: [], shoulders: [] };
  for (let i = 0; i < points.length; i += stride) {
    if (points[i + 6] < 0.25) continue;
    const x = Math.abs(points[i]),
      y = points[i + 1];
    if (points[i + 13] > 0.9 || points[i + 11] > 0.9) areas.features.push(i);
    else if (y < -1.5) areas.shoulders.push(i);
    else if (x > 1.34 || y > 2.5) areas.silhouette.push(i);
    else if (y > 0.85 && y < 1.35 && x > 0.5 && x < 0.92) areas.cheek.push(i);
  }
  for (const time of [0, 0.33, 1.74, 5, 32.7]) {
    const median = {};
    for (const [area, ids] of Object.entries(areas)) {
      const travel = ids
        .map((i) => distance(sample(i, time), sample(i, time + 0.1)))
        .sort((a, b) => a - b);
      assert.ok(travel.length > 100);
      median[area] = travel[travel.length >> 1];
    }
    assert.ok(median.cheek > 0.005);
    assert.ok(median.features > 0 && median.features < median.cheek * 0.5);
    assert.ok(median.silhouette > median.cheek && median.shoulders > median.cheek);
  }
});

test('landings are continuous and the next flight has a different trajectory', () => {
  for (let i = 0; i < points.length; i += stride * 109) {
    const period = 1 / points[i + 17],
      landing = (1 - points[i + 16]) * period;
    const left = sample(i, landing - 0.00001),
      right = sample(i, landing + 0.00001);
    assert.ok(distance(left, right) < 0.0001);
    assert.ok(left.glimmer < 0.00001 && right.glimmer < 0.00001);
    const first = sample(i, landing + 0.31 * period),
      second = sample(i, landing + 1.31 * period);
    assert.ok(Math.abs(first.glimmer - second.glimmer) > 0.15);
    assert.ok(distance(first, second) > 0.00001);
  }
});

test('a thought or spoken beat increases lift without changing the simulation clock', () => {
  const i = Array.from({ length: points.length / stride }, (_, n) => n * stride).find(
    (i) => points[i + 19] > 0.95 && points[i + 6] > 0.5 && points[i + 1] > 2,
  );
  const time = (1.31 - points[i + 16]) / points[i + 17];
  const idle = sample(i, time);
  assert.ok(distance(idle, sample(i, time, 1, 0)) > 0.001);
  assert.ok(distance(idle, sample(i, time, 0, 1)) > 0.001);
  sample(i, time + 4);
  assert.deepEqual(sample(i, time), idle);
});

test('the scan has distinct upper and lower lip paths and no internal shell in the mouth', () => {
  let upper = 0,
    lower = 0;
  for (let i = 0; i < points.length; i += stride) {
    const x = points[i],
      y = points[i + 1],
      z = points[i + 2];
    if (Math.abs(x) > 0.18 || Math.abs(y - 0.44) > 0.06) continue;
    assert.ok(z > 1.9);
    const travel = points[i + 8];
    if (travel > 0.02) upper++;
    if (travel < -0.12) lower++;
  }
  assert.ok(upper > 4 && lower > 4);
});

test('assembly uses visible frame time, accelerates for dialogue and stays settled', () => {
  let t = 0;
  for (let frame = 0; frame < 60; frame++) t = advanceAssembly(t, 1 / 60, false, 'idle');
  assert.ok(Math.abs(t - 0.30) < 0.00001);
  assert.ok(advanceAssembly(t, 4, false, 'idle') < 0.34);
  assert.ok(advanceAssembly(t, 0.1, false, 'thinking') > 0.4);
  for (let frame = 0; frame < 16; frame++) t = advanceAssembly(t, 1 / 60, false, 'speaking');
  assert.equal(t, 1);
  assert.equal(advanceAssembly(t, 0.1, false, 'idle'), 1);
  assert.equal(advanceAssembly(0, 0, true, 'idle'), 1);
});

test('the opening cloud moves into place without a cut on the last frame', () => {
  const scene = {
    ...newPose(), field: newField(), motion: { level: 0, open: 0, round: 0, air: 0 },
    w: 1000, h: 450, r: 58, center: -0.171, time: 1.3,
  };
  function frame(assembly) {
    const pixels = [];
    drawFallback(points, { ...scene, assembly }, (x, y, size, shade) => {
      assert.ok(Number.isFinite(x + y + size + shade));
      if (shade > 0) pixels.push([x, y, size, shade]);
    });
    return pixels;
  }
  const early = frame(0.25), middle = frame(0.6), final = frame(1);
  assert.equal(frame(0).length, 0);
  assert.ok(early.length > 10000 && final.length > 10000);
  const far = pixels => pixels.filter(([x]) => Math.abs(x - 500) > 235).length;
  assert.ok(far(early) > far(middle) + 1000);
  assert.deepEqual(frame(0.99999), final);
});
