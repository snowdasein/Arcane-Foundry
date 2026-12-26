import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clamp,
  clampFrameDelta,
  clampToArenaRadius,
  computeAdaptiveFov,
  computeEffectivePixelRatio,
  damp,
  groundHeightAt,
} from '../utils/math';
import { resolveInitialQualityTier } from '../core/config';
import { canTransitionState, transitionState } from '../core/state';
import { computePlayerIdleMotion, constrainPlayerTransform } from '../player/state';

test('clampFrameDelta bounds invalid and oversized frame steps', () => {
  assert.equal(clampFrameDelta(-0.2), 0);
  assert.equal(clampFrameDelta(Number.NaN), 0);
  assert.equal(clampFrameDelta(0.016), 0.016);
  assert.equal(clampFrameDelta(2.5), 0.05);
});

test('damp moves smoothly toward target without overshooting', () => {
  const start = 0;
  const target = 10;
  const step = damp(start, target, 5, 0.1);
  assert.ok(step > start && step < target);
  assert.equal(damp(5, 5, 8, 0.016), 5);
  assert.equal(damp(0, 10, 5, 0), 0);
});

test('computeEffectivePixelRatio respects software WebGL and mobile caps', () => {
  assert.equal(computeEffectivePixelRatio(3, 2, 1, true), 1);
  assert.equal(computeEffectivePixelRatio(3, 1.5, 1, false), 1.5);
  assert.equal(computeEffectivePixelRatio(2, 2, 0.85, false), 1.7);
  assert.equal(computeEffectivePixelRatio(1, 2, 0.5, false), 0.5);
});

test('computeAdaptiveFov boosts vertical FOV on narrow portrait mobile screens', () => {
  const desktopFov = computeAdaptiveFov(50, 16 / 9);
  const portraitFov = computeAdaptiveFov(50, 390 / 844);
  assert.equal(desktopFov, 50);
  assert.ok(portraitFov > desktopFov, `Expected portrait FOV (${portraitFov}) > desktop FOV (${desktopFov})`);
  assert.ok(portraitFov <= 74);
});

test('groundHeightAt keeps inner dais flat and raises outer hills', () => {
  assert.equal(groundHeightAt(0, 0), 0);
  assert.equal(groundHeightAt(5, -5), 0);
  assert.ok(groundHeightAt(0, 13) < 0);
  assert.ok(groundHeightAt(40, 0) > 1);
});

test('clampToArenaRadius and constrainPlayerTransform enforce circular bounds', () => {
  const inside = clampToArenaRadius(3, 4, 9.8);
  assert.equal(inside.x, 3);
  assert.equal(inside.z, 4);

  const outside = constrainPlayerTransform({ x: 20, y: 0, z: 0, rotationY: 0 }, 9.8);
  assert.ok(Math.abs(Math.hypot(outside.x, outside.z) - 9.8) < 1e-6);
  assert.equal(clamp(12, 0, 10), 10);
});

test('resolveInitialQualityTier selects low on software WebGL and medium on hardware', () => {
  assert.equal(resolveInitialQualityTier(true), 'low');
  assert.equal(resolveInitialQualityTier(false), 'medium');
});

test('game state transitions allow valid paths and block illegal jumps', () => {
  assert.equal(canTransitionState('loading', 'title'), true);
  assert.equal(canTransitionState('title', 'playing'), true);
  assert.equal(canTransitionState('playing', 'paused'), true);
  assert.equal(canTransitionState('paused', 'playing'), true);
  assert.equal(canTransitionState('loading', 'paused'), false);
  assert.equal(transitionState('loading', 'paused'), 'loading');
  assert.equal(transitionState('title', 'playing'), 'playing');
});

test('computePlayerIdleMotion produces finite bounded harmonic offsets', () => {
  const m = computePlayerIdleMotion(1.25);
  assert.ok(Math.abs(m.breathingOffsetY) <= 0.0251);
  assert.ok(Math.abs(m.crystalOffsetY) <= 0.0601);
  assert.ok(Number.isFinite(m.crystalRotationY));
  assert.ok(Number.isFinite(m.staffSwayZ));
});
