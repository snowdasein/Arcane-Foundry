import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCameraDragDelta,
  CAMERA_MAX_PITCH,
  CAMERA_MIN_PITCH,
  clampCameraPitch,
  normalizeDigitalMove,
  normalizeJoystickVector,
} from '../player/input';
import {
  createInitialPlayerState,
  DEFAULT_PLAYER_MOVEMENT_CONFIG,
  resolveAnimationState,
  stepPlayerSimulation,
  type PlayerInputFrame,
} from '../player/state';
import {
  ARENA_COLLIDERS,
  computeCameraObstructionFraction,
  resolveCircleVsCollider,
  SUN_GATE_Z,
} from '../world/colliders';

const NO_INPUT: PlayerInputFrame = {
  moveX: 0,
  moveY: 0,
  sprint: false,
  jumpHeld: false,
  jumpJustPressed: false,
};

test('normalizeJoystickVector enforces radial dead zone and clamps outer radius', () => {
  const dead = normalizeJoystickVector(3, -4, 56, 0.15);
  assert.equal(dead.active, false);
  assert.equal(dead.magnitude, 0);
  assert.equal(dead.x, 0);
  assert.equal(dead.y, 0);

  // Straight up (-dy) maps to forward (+y)
  const forward = normalizeJoystickVector(0, -56, 56, 0.14);
  assert.equal(forward.active, true);
  assert.ok(Math.abs(forward.x) < 1e-6);
  assert.ok(Math.abs(forward.y - 1) < 1e-6);

  // Far beyond radius clamps to unit length
  const clamped = normalizeJoystickVector(200, 200, 56, 0.14);
  assert.ok(Math.abs(clamped.magnitude - 1) < 1e-6);
  assert.ok(Math.hypot(clamped.x, clamped.y) <= 1.0001);
});

test('normalizeDigitalMove keeps diagonal keyboard input unit-length', () => {
  const diag = normalizeDigitalMove(false, true, true, false);
  assert.ok(Math.abs(Math.hypot(diag.x, diag.y) - 1) < 1e-6);
  const cancel = normalizeDigitalMove(true, true, false, false);
  assert.equal(cancel.x, 0);
  assert.equal(cancel.y, 0);
});

test('camera drag delta updates yaw and clamps vertical pitch', () => {
  const res = applyCameraDragDelta(0, 0.5, 100, 5000, 0.005);
  assert.ok(res.yaw < 0);
  assert.equal(res.pitch, CAMERA_MAX_PITCH);
  assert.equal(clampCameraPitch(-2), CAMERA_MIN_PITCH);
});

test('player accelerates when moving and decelerates smoothly on release', () => {
  const state = createInitialPlayerState();
  const moveForward: PlayerInputFrame = { ...NO_INPUT, moveY: 1 };

  for (let i = 0; i < 30; i++) {
    stepPlayerSimulation(state, moveForward, 0, 1 / 60, []);
  }
  assert.ok(state.speed > 4.2, `Expected walk speed near 4.8, got ${state.speed}`);
  assert.ok(state.position.z < 1.8, 'Expected player to advance north (-Z)');
  assert.equal(state.animationState, 'walking');

  const speedBeforeStop = state.speed;
  stepPlayerSimulation(state, NO_INPUT, 0, 1 / 60, []);
  assert.ok(state.speed < speedBeforeStop);

  for (let i = 0; i < 40; i++) {
    stepPlayerSimulation(state, NO_INPUT, 0, 1 / 60, []);
  }
  assert.equal(state.speed, 0);
  assert.equal(state.animationState, 'idle');
});

test('sprint raises target speed and enters running animation state', () => {
  const state = createInitialPlayerState();
  const sprintInput: PlayerInputFrame = { ...NO_INPUT, moveY: 1, sprint: true };

  for (let i = 0; i < 45; i++) {
    stepPlayerSimulation(state, sprintInput, 0, 1 / 60, []);
  }
  assert.ok(state.speed > DEFAULT_PLAYER_MOVEMENT_CONFIG.walkSpeed + 1.5);
  assert.equal(state.isSprinting, true);
  assert.equal(state.animationState, 'running');
});

test('jump, gravity, falling, landing, and ground detection work reliably', () => {
  const state = createInitialPlayerState();
  const jumpEvt = stepPlayerSimulation(
    state,
    { ...NO_INPUT, jumpHeld: true, jumpJustPressed: true },
    0,
    1 / 60,
    [],
  );
  assert.equal(jumpEvt.jumped, true);
  assert.equal(state.grounded, false);
  assert.equal(state.isAirborne, true);
  assert.equal(state.animationState, 'jumping');

  let sawFalling = false;
  let sawLanding = false;
  for (let i = 0; i < 90; i++) {
    const evt = stepPlayerSimulation(state, { ...NO_INPUT, jumpHeld: true }, 0, 1 / 60, []);
    const anim: string = state.animationState;
    if (anim === 'falling') sawFalling = true;
    if (evt.landed) {
      sawLanding = true;
      break;
    }
  }
  assert.equal(sawFalling, true, 'Expected falling state after jump apex');
  assert.equal(sawLanding, true, 'Expected player to land back on ground');
  assert.equal(state.grounded, true);
  assert.equal(state.position.y, 0);
  assert.equal(state.animationState, 'landing');
});

test('solid arena obstacles block penetration and allow sliding', () => {
  const box = ARENA_COLLIDERS.find((c) => c.id === 'arch_plinth_left')!;
  assert.ok(box && box.kind === 'box');

  const pos = { x: box.centerX + 0.3, z: box.centerZ + box.halfDepth + 0.1 };
  const hit = resolveCircleVsCollider(pos, 0.46, 0, box);
  assert.equal(hit, true);
  assert.ok(
    pos.z >= box.centerZ + box.halfDepth + 0.45,
    `Expected player pushed outside plinth front edge, got z=${pos.z}`,
  );
});

test('player running directly toward obelisk pedestal is blocked horizontally', () => {
  const state = createInitialPlayerState();
  const runNorth: PlayerInputFrame = { ...NO_INPUT, moveY: 1, sprint: true };

  for (let i = 0; i < 160; i++) {
    stepPlayerSimulation(state, runNorth, 0, 1 / 60, ARENA_COLLIDERS);
  }
  const pedestalEdgeZ = SUN_GATE_Z + 1.2 + DEFAULT_PLAYER_MOVEMENT_CONFIG.playerRadius;
  assert.ok(
    state.position.z >= pedestalEdgeZ - 0.05,
    `Expected player stopped at pedestal edge >= ${pedestalEdgeZ}, got ${state.position.z}`,
  );
});

test('camera obstruction check pulls camera inward behind tall archway plinth', () => {
  const frac = computeCameraObstructionFraction(
    -3.1,
    2.0,
    -5.0,
    -3.1,
    2.0,
    -13.0,
    ARENA_COLLIDERS,
    0.35,
  );
  assert.ok(frac < 0.7 && frac >= 0.28, `Expected ray pull-in fraction < 0.7, got ${frac}`);
});

test('resolveAnimationState covers all 6 states', () => {
  assert.equal(
    resolveAnimationState({
      grounded: true,
      velocityY: 0,
      horizontalSpeed: 0,
      isSprinting: false,
      landingTimer: 0,
    }),
    'idle',
  );
  assert.equal(
    resolveAnimationState({
      grounded: true,
      velocityY: 0,
      horizontalSpeed: 3.5,
      isSprinting: false,
      landingTimer: 0,
    }),
    'walking',
  );
  assert.equal(
    resolveAnimationState({
      grounded: true,
      velocityY: 0,
      horizontalSpeed: 7.5,
      isSprinting: true,
      landingTimer: 0,
    }),
    'running',
  );
  assert.equal(
    resolveAnimationState({
      grounded: false,
      velocityY: 4,
      horizontalSpeed: 2,
      isSprinting: false,
      landingTimer: 0,
    }),
    'jumping',
  );
  assert.equal(
    resolveAnimationState({
      grounded: false,
      velocityY: -3,
      horizontalSpeed: 2,
      isSprinting: false,
      landingTimer: 0,
    }),
    'falling',
  );
  assert.equal(
    resolveAnimationState({
      grounded: true,
      velocityY: 0,
      horizontalSpeed: 0.1,
      isSprinting: false,
      landingTimer: 0.1,
    }),
    'landing',
  );
});
