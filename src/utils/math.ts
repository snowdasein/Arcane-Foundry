/**
 * Pure math and spatial helpers decoupled from Three.js for deterministic testing
 * and zero-allocation runtime use.
 */

export const MAX_FRAME_DELTA_SECONDS = 0.05;

export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function lerp(start: number, end: number, alpha: number): number {
  return start + (end - start) * alpha;
}

/**
 * Frame-rate independent exponential damping toward a target value.
 */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  const factor = 1 - Math.exp(-lambda * Math.max(0, dt));
  return lerp(current, target, factor);
}

export function degToRad(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Clamps raw frame delta time to prevent simulation tunneling after tab switches
 * or mobile frame hiccups.
 */
export function clampFrameDelta(rawDeltaSeconds: number): number {
  if (!Number.isFinite(rawDeltaSeconds) || rawDeltaSeconds <= 0) {
    return 0;
  }
  return Math.min(rawDeltaSeconds, MAX_FRAME_DELTA_SECONDS);
}

/**
 * Computes effective WebGL pixel ratio from device pixel ratio, configured cap,
 * resolution scale, and software-WebGL override.
 */
export function computeEffectivePixelRatio(
  devicePixelRatio: number,
  maxPixelRatio: number,
  resolutionScale: number,
  isSoftwareGl: boolean,
): number {
  if (isSoftwareGl) {
    return 1;
  }
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const safeCap = Math.max(0.5, maxPixelRatio);
  const safeScale = clamp(resolutionScale, 0.5, 1.25);
  return clamp(safeDpr * safeScale, 0.5, safeCap);
}

/**
 * Adapts vertical FOV smoothly for narrow portrait mobile screens so the 3D arena
 * and player silhouette retain horizontal breathing room without cropping.
 */
export function computeAdaptiveFov(
  baseVerticalFov: number,
  aspectRatio: number,
  minFov = 46,
  maxFov = 74,
): number {
  if (!Number.isFinite(aspectRatio) || aspectRatio <= 0) {
    return baseVerticalFov;
  }
  if (aspectRatio >= 1.2) {
    return clamp(baseVerticalFov, minFov, maxFov);
  }
  // Preserve comfortable horizontal framing as aspect ratio shrinks on phones
  const portraitBoost = (1.2 - aspectRatio) * 26;
  return clamp(baseVerticalFov + portraitBoost, minFov, maxFov);
}

/**
 * Height function for the Sanctum Courtyard terrain.
 * The inner arena dais (radius <= 10.5m) is flat at y = 0; outer terrain rises
 * gently into terraced perimeter hills so outdoor horizons feel grounded.
 */
export function groundHeightAt(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  if (dist <= 11.5) {
    return 0;
  }
  if (dist <= 14.5) {
    // Gentle descending lip onto the surrounding valley meadow
    const t = (dist - 11.5) / 3.0;
    return -0.35 * (t * t * (3 - 2 * t));
  }
  const outer = dist - 14.5;
  const ridge = Math.pow(clamp(outer / 34, 0, 1), 1.45) * 6.5;
  const undulation = Math.sin(x * 0.11) * Math.cos(z * 0.11) * 0.65 + Math.sin(dist * 0.22) * 0.25;
  return -0.35 + ridge + undulation * clamp(outer / 10, 0, 1);
}

/**
 * Keeps an entity within the playable circular dais radius.
 */
export function clampToArenaRadius(
  x: number,
  z: number,
  maxRadius: number,
): { x: number; z: number } {
  const dist = Math.hypot(x, z);
  if (dist <= maxRadius || dist === 0) {
    return { x, z };
  }
  const scale = maxRadius / dist;
  return { x: x * scale, z: z * scale };
}
