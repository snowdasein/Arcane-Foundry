import { clamp } from '../utils/math';

export interface NormalizedJoystickResult {
  /** Horizontal axis [-1..1] (right positive) */
  x: number;
  /** Forward/back screen axis [-1..1] (up/forward positive) */
  y: number;
  /** Analog intensity [0..1] after applying dead zone */
  magnitude: number;
  /** Whether input exceeds the dead zone */
  active: boolean;
}

export const DEFAULT_JOYSTICK_DEAD_ZONE = 0.14;
export const DEFAULT_JOYSTICK_MAX_RADIUS = 56;
export const DEFAULT_CAMERA_SENSITIVITY = 0.0052;
export const CAMERA_MIN_PITCH = 0.12; // ~7 deg above horizon (legacy test constant)
export const CAMERA_MAX_PITCH = 1.18; // ~68 deg overhead tilt (legacy test constant)

// First-person camera physical & angular limits
export const FP_EYE_HEIGHT = 1.62;
export const FP_MIN_PITCH = -1.38; // ~-79 deg looking down
export const FP_MAX_PITCH = 1.38; // ~+79 deg looking up
export const FP_DEFAULT_YAW = 0; // Facing north (-Z) toward Sun-Gate & training targets
export const FP_DEFAULT_PITCH = -0.06; // Slight natural horizon tilt toward targets

/**
 * Normalizes raw touch/pointer offset from a virtual joystick center into
 * analog movement axes with a smooth radial dead zone and clamped outer radius.
 * Note: screen +dy is downward, so output y is inverted (+1 = move forward).
 */
export function normalizeJoystickVector(
  rawDx: number,
  rawDy: number,
  maxRadius = DEFAULT_JOYSTICK_MAX_RADIUS,
  deadZone = DEFAULT_JOYSTICK_DEAD_ZONE,
): NormalizedJoystickResult {
  if (!Number.isFinite(rawDx) || !Number.isFinite(rawDy) || maxRadius <= 0) {
    return { x: 0, y: 0, magnitude: 0, active: false };
  }

  const dist = Math.hypot(rawDx, rawDy);
  const normalizedRadius = clamp(dist / maxRadius, 0, 1);
  const safeDeadZone = clamp(deadZone, 0, 0.8);

  if (normalizedRadius <= safeDeadZone || dist < 1e-6) {
    return { x: 0, y: 0, magnitude: 0, active: false };
  }

  // Smoothly rescale [deadZone..1] -> [0..1] so movement starts gently with no jump
  const rescaled = (normalizedRadius - safeDeadZone) / (1 - safeDeadZone);
  const dirX = rawDx / dist;
  const dirY = -rawDy / dist; // Up on screen -> forward (+1)

  return {
    x: dirX * rescaled,
    y: dirY * rescaled,
    magnitude: rescaled,
    active: true,
  };
}

/**
 * Clamps vertical camera pitch within safe playable bounds.
 */
export function clampCameraPitch(
  pitch: number,
  minPitch = CAMERA_MIN_PITCH,
  maxPitch = CAMERA_MAX_PITCH,
): number {
  return clamp(pitch, minPitch, maxPitch);
}

/**
 * Applies touch or mouse drag pixel deltas to camera yaw and pitch.
 * Preserved for existing Phase 2 camera-clamp tests.
 */
export function applyCameraDragDelta(
  currentYaw: number,
  currentPitch: number,
  deltaX: number,
  deltaY: number,
  sensitivity = DEFAULT_CAMERA_SENSITIVITY,
  minPitch = CAMERA_MIN_PITCH,
  maxPitch = CAMERA_MAX_PITCH,
): { yaw: number; pitch: number } {
  const safeSens = clamp(sensitivity, 0.001, 0.02);
  const nextYaw = currentYaw - deltaX * safeSens;
  const nextPitch = clampCameraPitch(currentPitch + deltaY * safeSens, minPitch, maxPitch);
  return { yaw: nextYaw, pitch: nextPitch };
}

/**
 * Standard first-person mouse/touch look delta:
 * - Moving right (+deltaX) turns right (decreases yaw around +Y).
 * - Moving up (-deltaY) tilts view upward (increases pitch).
 * - Moving down (+deltaY) tilts view downward (decreases pitch).
 * Strictly clamped to prevent flipping past vertical poles.
 */
export function applyFirstPersonLookDelta(
  currentYaw: number,
  currentPitch: number,
  deltaX: number,
  deltaY: number,
  sensitivity = DEFAULT_CAMERA_SENSITIVITY,
  minPitch = FP_MIN_PITCH,
  maxPitch = FP_MAX_PITCH,
): { yaw: number; pitch: number } {
  if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) {
    return { yaw: currentYaw, pitch: clampCameraPitch(currentPitch, minPitch, maxPitch) };
  }
  const safeSens = clamp(sensitivity, 0.001, 0.02);
  const nextYaw = currentYaw - deltaX * safeSens;
  const nextPitch = clampCameraPitch(currentPitch - deltaY * safeSens, minPitch, maxPitch);
  return { yaw: nextYaw, pitch: nextPitch };
}

/**
 * Normalizes diagonal keyboard input (e.g. W+D) to unit length so diagonal
 * movement is never faster than straight movement.
 */
export function normalizeDigitalMove(
  left: boolean,
  right: boolean,
  forward: boolean,
  backward: boolean,
): { x: number; y: number } {
  let x = (right ? 1 : 0) - (left ? 1 : 0);
  let y = (forward ? 1 : 0) - (backward ? 1 : 0);
  const len = Math.hypot(x, y);
  if (len > 1) {
    x /= len;
    y /= len;
  }
  return { x, y };
}
