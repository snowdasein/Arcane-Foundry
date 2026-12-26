import {
  ARENA_COLLIDERS,
  ARENA_PLAYABLE_RADIUS,
  resolveCircleVsCollider,
  type ArenaCollider,
} from '../world/colliders';
import { clamp, clampToArenaRadius, groundHeightAt } from '../utils/math';

export type PlayerAnimationState =
  | 'idle'
  | 'walking'
  | 'running'
  | 'jumping'
  | 'falling'
  | 'landing';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface PlayerTransform {
  x: number;
  y: number;
  z: number;
  rotationY: number;
}

export interface PlayerSimulationState {
  position: Vec3;
  velocity: Vec3;
  rotationY: number;
  moveDirection: Vec2;
  grounded: boolean;
  isJumping: boolean;
  isSprinting: boolean;
  isAirborne: boolean;
  speed: number;
  coyoteTimer: number;
  jumpBufferTimer: number;
  landingTimer: number;
  stridePhase: number;
  animationState: PlayerAnimationState;
}

export interface PlayerInputFrame {
  /** Camera-relative strafe [-1..1] (+1 right) */
  moveX: number;
  /** Camera-relative forward/back [-1..1] (+1 forward) */
  moveY: number;
  /** Hold sprint flag */
  sprint: boolean;
  /** Held jump flag (used for variable jump height cut) */
  jumpHeld: boolean;
  /** Edge-triggered jump press */
  jumpJustPressed: boolean;
}

export interface PlayerMovementConfig {
  walkSpeed: number;
  runSpeed: number;
  groundAcceleration: number;
  groundDeceleration: number;
  airAcceleration: number;
  airDeceleration: number;
  gravity: number;
  jumpVelocity: number;
  jumpCutMultiplier: number;
  coyoteTimeSeconds: number;
  jumpBufferSeconds: number;
  landingDurationSeconds: number;
  turnSpeedRadPerSec: number;
  playerRadius: number;
  arenaRadius: number;
}

export const DEFAULT_PLAYER_MOVEMENT_CONFIG: PlayerMovementConfig = {
  walkSpeed: 4.8,
  runSpeed: 8.2,
  groundAcceleration: 34.0,
  groundDeceleration: 28.0,
  airAcceleration: 14.0,
  airDeceleration: 4.0,
  gravity: 22.0,
  jumpVelocity: 8.6,
  jumpCutMultiplier: 0.5,
  coyoteTimeSeconds: 0.11,
  jumpBufferSeconds: 0.12,
  landingDurationSeconds: 0.18,
  turnSpeedRadPerSec: 12.0,
  playerRadius: 0.46,
  arenaRadius: ARENA_PLAYABLE_RADIUS,
};

export interface PlayerIdleMotion {
  breathingOffsetY: number;
  crystalOffsetY: number;
  crystalRotationY: number;
  staffSwayZ: number;
}

export const INITIAL_PLAYER_TRANSFORM: PlayerTransform = {
  x: 0,
  y: 0,
  z: 1.8,
  rotationY: Math.PI, // Facing north (-Z) toward the Sun-Gate Arcane Obelisk landmark
};

export interface SimulationStepEvents {
  jumped: boolean;
  landed: boolean;
  landingSpeed: number;
  footstep: boolean;
}

/**
 * Allocates a fresh engine-independent player simulation state anchored at spawn.
 */
export function createInitialPlayerState(): PlayerSimulationState {
  return {
    position: {
      x: INITIAL_PLAYER_TRANSFORM.x,
      y: INITIAL_PLAYER_TRANSFORM.y,
      z: INITIAL_PLAYER_TRANSFORM.z,
    },
    velocity: { x: 0, y: 0, z: 0 },
    rotationY: INITIAL_PLAYER_TRANSFORM.rotationY,
    moveDirection: { x: 0, z: 0 },
    grounded: true,
    isJumping: false,
    isSprinting: false,
    isAirborne: false,
    speed: 0,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    landingTimer: 0,
    stridePhase: 0,
    animationState: 'idle',
  };
}

/**
 * Resets an existing state object in-place without allocating.
 */
export function resetPlayerState(state: PlayerSimulationState): void {
  state.position.x = INITIAL_PLAYER_TRANSFORM.x;
  state.position.y = INITIAL_PLAYER_TRANSFORM.y;
  state.position.z = INITIAL_PLAYER_TRANSFORM.z;
  state.velocity.x = 0;
  state.velocity.y = 0;
  state.velocity.z = 0;
  state.rotationY = INITIAL_PLAYER_TRANSFORM.rotationY;
  state.moveDirection.x = 0;
  state.moveDirection.z = 0;
  state.grounded = true;
  state.isJumping = false;
  state.isSprinting = false;
  state.isAirborne = false;
  state.speed = 0;
  state.coyoteTimer = 0;
  state.jumpBufferTimer = 0;
  state.landingTimer = 0;
  state.stridePhase = 0;
  state.animationState = 'idle';
}

/**
 * Shortest signed angular difference from angle `a` to angle `b` in [-PI, PI].
 */
export function shortestAngleDelta(fromRad: number, toRad: number): number {
  let diff = (toRad - fromRad) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * Pure animation state transition resolver for procedural/skeletal controllers.
 */
export function resolveAnimationState(params: {
  grounded: boolean;
  velocityY: number;
  horizontalSpeed: number;
  isSprinting: boolean;
  landingTimer: number;
}): PlayerAnimationState {
  if (!params.grounded) {
    return params.velocityY > 0.25 ? 'jumping' : 'falling';
  }
  if (params.landingTimer > 0 && params.horizontalSpeed < 0.8) {
    return 'landing';
  }
  if (params.horizontalSpeed >= 5.2 || (params.isSprinting && params.horizontalSpeed >= 1.2)) {
    return 'running';
  }
  if (params.horizontalSpeed >= 0.35) {
    return 'walking';
  }
  return 'idle';
}

/**
 * Pure idle kinematic curves for the Phase 1/2 player placeholder.
 */
export function computePlayerIdleMotion(elapsedSeconds: number): PlayerIdleMotion {
  const t = Number.isFinite(elapsedSeconds) ? elapsedSeconds : 0;
  return {
    breathingOffsetY: Math.sin(t * 2.1) * 0.025,
    crystalOffsetY: Math.sin(t * 2.8 + 0.6) * 0.06,
    crystalRotationY: t * 1.15,
    staffSwayZ: Math.sin(t * 1.35) * 0.025,
  };
}

/**
 * Clamps player position safely inside the circular playable arena dais.
 */
export function constrainPlayerTransform(
  transform: PlayerTransform,
  arenaRadius: number,
): PlayerTransform {
  const clamped = clampToArenaRadius(transform.x, transform.z, arenaRadius);
  return {
    ...transform,
    x: clamped.x,
    z: clamped.z,
  };
}

/**
 * Computes the walkable surface height beneath the player, including low solid
 * platforms such as the central obelisk pedestal.
 */
export function sampleSupportHeightAt(
  x: number,
  z: number,
  currentY: number,
  playerRadius: number,
  colliders: readonly ArenaCollider[],
): number {
  let height = groundHeightAt(x, z);

  for (let i = 0; i < colliders.length; i++) {
    const col = colliders[i];
    if (col.kind !== 'cylinder' || col.maxY > 0.85) continue;
    const dist = Math.hypot(x - col.centerX, z - col.centerZ);
    if (dist <= col.radius + playerRadius * 0.5 && currentY >= col.maxY - 0.25) {
      height = Math.max(height, col.maxY);
    }
  }

  return height;
}

/**
 * Advances player physics by a fixed timestep `dt` in-place (zero allocations).
 * Computes camera-relative movement, acceleration/deceleration, jump buffering,
 * coyote time, gravity, obstacle collision sliding, and animation FSM state.
 */
export function stepPlayerSimulation(
  state: PlayerSimulationState,
  input: PlayerInputFrame,
  cameraYaw: number,
  dt: number,
  colliders: readonly ArenaCollider[] = ARENA_COLLIDERS,
  config: PlayerMovementConfig = DEFAULT_PLAYER_MOVEMENT_CONFIG,
  outEvents?: SimulationStepEvents,
  speedMultiplier = 1,
): SimulationStepEvents {
  const events = outEvents ?? { jumped: false, landed: false, landingSpeed: 0, footstep: false };
  events.jumped = false;
  events.landed = false;
  events.landingSpeed = 0;
  events.footstep = false;

  if (!Number.isFinite(dt) || dt <= 0) {
    return events;
  }

  const effectiveSpeedMult = Number.isFinite(speedMultiplier) ? clamp(speedMultiplier, 0, 2) : 1;
  const isImmobilized = effectiveSpeedMult <= 0.01;

  // Clamp input axes safely to unit circle
  let rawX = !isImmobilized && Number.isFinite(input.moveX) ? input.moveX : 0;
  let rawY = !isImmobilized && Number.isFinite(input.moveY) ? input.moveY : 0;
  const rawMag = Math.hypot(rawX, rawY);
  if (rawMag > 1) {
    rawX /= rawMag;
    rawY /= rawMag;
  }
  const inputMag = Math.min(rawMag, 1);

  // Camera forward lies along (-sin(yaw), -cos(yaw)); right lies along (cos(yaw), -sin(yaw))
  const sinYaw = Math.sin(cameraYaw);
  const cosYaw = Math.cos(cameraYaw);
  const wishX = rawX * cosYaw - rawY * sinYaw;
  const wishZ = -rawX * sinYaw - rawY * cosYaw;

  state.moveDirection.x = inputMag > 1e-4 ? wishX / inputMag : 0;
  state.moveDirection.z = inputMag > 1e-4 ? wishZ / inputMag : 0;
  state.isSprinting = input.sprint && inputMag > 0.15 && effectiveSpeedMult >= 0.6;

  const targetSpeed = (state.isSprinting ? config.runSpeed : config.walkSpeed) * inputMag * effectiveSpeedMult;
  const targetVx = state.moveDirection.x * targetSpeed;
  const targetVz = state.moveDirection.z * targetSpeed;

  // Accelerate when steering, decelerate smoothly when releasing
  const accelRate = state.grounded
    ? inputMag > 0.05
      ? config.groundAcceleration
      : config.groundDeceleration
    : inputMag > 0.05
      ? config.airAcceleration
      : config.airDeceleration;

  const dvx = targetVx - state.velocity.x;
  const dvz = targetVz - state.velocity.z;
  const dvLen = Math.hypot(dvx, dvz);
  const maxDv = accelRate * dt;

  if (dvLen <= maxDv || dvLen < 1e-6) {
    state.velocity.x = targetVx;
    state.velocity.z = targetVz;
  } else {
    const scale = maxDv / dvLen;
    state.velocity.x += dvx * scale;
    state.velocity.z += dvz * scale;
  }

  // Update jump buffer & coyote time timers
  if (input.jumpJustPressed && !isImmobilized) {
    state.jumpBufferTimer = config.jumpBufferSeconds;
  } else if (state.jumpBufferTimer > 0) {
    state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
  }

  if (state.grounded) {
    state.coyoteTimer = config.coyoteTimeSeconds;
  } else if (state.coyoteTimer > 0) {
    state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
  }

  if (state.landingTimer > 0) {
    state.landingTimer = Math.max(0, state.landingTimer - dt);
  }

  // Consume buffered jump if grounded or within coyote window
  if (!isImmobilized && state.jumpBufferTimer > 0 && state.coyoteTimer > 0) {
    state.velocity.y = config.jumpVelocity;
    state.grounded = false;
    state.isJumping = true;
    state.isAirborne = true;
    state.coyoteTimer = 0;
    state.jumpBufferTimer = 0;
    state.landingTimer = 0;
    events.jumped = true;
  }

  // Variable jump height cut when player releases jump early while rising
  if (!input.jumpHeld && state.isJumping && state.velocity.y > 0) {
    state.velocity.y *= config.jumpCutMultiplier;
    state.isJumping = false;
  }

  // Apply gravity when airborne or moving off an edge
  state.velocity.y -= config.gravity * dt;

  // Integrate horizontal position and resolve obstacle & arena collisions
  state.position.x += state.velocity.x * dt;
  state.position.z += state.velocity.z * dt;

  // Two relaxation passes keep corner collisions rock-solid
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < colliders.length; i++) {
      resolveCircleVsCollider(state.position, config.playerRadius, state.position.y, colliders[i]);
    }
    const radialDist = Math.hypot(state.position.x, state.position.z);
    if (radialDist > config.arenaRadius && radialDist > 1e-6) {
      const clampScale = config.arenaRadius / radialDist;
      state.position.x *= clampScale;
      state.position.z *= clampScale;
    }
  }

  // Integrate vertical position and detect ground contact
  const wasGrounded = state.grounded;
  const previousVy = state.velocity.y;
  const supportY = sampleSupportHeightAt(
    state.position.x,
    state.position.z,
    state.position.y,
    config.playerRadius,
    colliders,
  );

  state.position.y += state.velocity.y * dt;

  if (state.position.y <= supportY) {
    state.position.y = supportY;
    if (!wasGrounded && previousVy < -2.2) {
      state.landingTimer = config.landingDurationSeconds;
      events.landed = true;
      events.landingSpeed = Math.abs(previousVy);
    }
    state.velocity.y = 0;
    state.grounded = true;
    state.isJumping = false;
    state.isAirborne = false;
  } else {
    state.grounded = false;
    state.isAirborne = true;
  }

  // Horizontal speed & distance-synced gait cycle (with footstep triggers)
  const horizontalSpeed = Math.hypot(state.velocity.x, state.velocity.z);
  state.speed = horizontalSpeed;

  if (state.grounded && horizontalSpeed > 0.45) {
    const prevCycle = Math.floor(state.stridePhase / Math.PI);
    state.stridePhase += horizontalSpeed * dt * 1.65;
    const nextCycle = Math.floor(state.stridePhase / Math.PI);
    if (nextCycle > prevCycle) {
      events.footstep = true;
    }
  }

  // Smoothly rotate character toward movement direction
  if (inputMag > 0.08 && horizontalSpeed > 0.15) {
    const targetYaw = Math.atan2(state.moveDirection.x, state.moveDirection.z);
    const diff = shortestAngleDelta(state.rotationY, targetYaw);
    const factor = 1 - Math.exp(-config.turnSpeedRadPerSec * dt);
    state.rotationY += diff * factor;
  }

  // Clamp stray floating-point velocity noise
  if (Math.abs(state.velocity.x) < 1e-4 && inputMag === 0) state.velocity.x = 0;
  if (Math.abs(state.velocity.z) < 1e-4 && inputMag === 0) state.velocity.z = 0;
  state.position.y = clamp(state.position.y, -2, 24);

  // Update animation state machine
  state.animationState = resolveAnimationState({
    grounded: state.grounded,
    velocityY: state.velocity.y,
    horizontalSpeed: state.speed,
    isSprinting: state.isSprinting,
    landingTimer: state.landingTimer,
  });

  return events;
}
