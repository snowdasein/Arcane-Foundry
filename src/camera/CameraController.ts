import * as THREE from 'three';
import { DEFAULT_ENGINE_CONFIG } from '../core/config';
import type { GameState } from '../core/state';
import { checkSphereVsWorld, intersectRayCollider } from '../magic/CollisionDetection';
import type { TargetEntity, Vec3Mutable } from '../magic/types';
import {
  applyFirstPersonLookDelta,
  DEFAULT_CAMERA_SENSITIVITY,
  FP_DEFAULT_PITCH,
  FP_DEFAULT_YAW,
  FP_EYE_HEIGHT,
  FP_MAX_PITCH,
  FP_MIN_PITCH,
} from '../player/input';
import { ARENA_COLLIDERS, type ArenaCollider } from '../world/colliders';
import { clamp, computeAdaptiveFov, damp } from '../utils/math';

export interface FirstPersonPoseInput {
  playerPos: Vec3Mutable;
  yaw: number;
  pitch: number;
  grounded: boolean;
  isSprinting: boolean;
  horizontalSpeed: number;
  stridePhase: number;
  landingDip: number;
  recoilPitchOffset: number;
  eyeHeight?: number;
}

export interface FirstPersonPoseResult {
  position: Vec3Mutable;
  yaw: number;
  pitch: number;
  forward: Vec3Mutable;
  horizForwardX: number;
  horizForwardZ: number;
  bobOffsetX: number;
  bobOffsetY: number;
}

/**
 * Pure engine-independent first-person camera pose solver (eye-level position,
 * subtle walk/sprint head bob, landing dip, recoil kick, and unit forward vector).
 * Looking vertically never moves the player horizontally or vertically.
 */
export function computeFirstPersonCameraPose(
  input: FirstPersonPoseInput,
  outPosition?: Vec3Mutable,
  outForward?: Vec3Mutable,
): FirstPersonPoseResult {
  const eyeHeight = input.eyeHeight ?? FP_EYE_HEIGHT;
  const clampedPitch = clamp(input.pitch, FP_MIN_PITCH, FP_MAX_PITCH);
  const effectivePitch = clamp(clampedPitch + input.recoilPitchOffset, FP_MIN_PITCH, FP_MAX_PITCH);

  const sinYaw = Math.sin(input.yaw);
  const cosYaw = Math.cos(input.yaw);
  const cosPitch = Math.cos(effectivePitch);
  const sinPitch = Math.sin(effectivePitch);

  // Horizontal forward matches player/state.ts convention: (-sin(yaw), -cos(yaw))
  const hfx = -sinYaw;
  const hfz = -cosYaw;

  // Gentle, motion-sickness-safe head bob only while grounded & moving
  let bobOffsetX = 0;
  let bobOffsetY = 0;
  if (input.grounded && input.horizontalSpeed > 0.35) {
    const speedFrac = clamp(input.horizontalSpeed / 5.0, 0, 1.35);
    const amp = (input.isSprinting ? 0.048 : 0.03) * Math.min(1, speedFrac);
    bobOffsetY = Math.sin(input.stridePhase * 2) * amp;
    bobOffsetX = Math.cos(input.stridePhase) * amp * 0.45;
  }

  // Right vector is (cos(yaw), -sin(yaw))
  const rightX = cosYaw;
  const rightZ = -sinYaw;

  const position: Vec3Mutable = outPosition ?? { x: 0, y: 0, z: 0 };
  position.x = input.playerPos.x + rightX * bobOffsetX;
  position.y = Math.max(0.25, input.playerPos.y + eyeHeight + bobOffsetY - input.landingDip);
  position.z = input.playerPos.z + rightZ * bobOffsetX;

  const forward: Vec3Mutable = outForward ?? { x: 0, y: 0, z: -1 };
  forward.x = hfx * cosPitch;
  forward.y = sinPitch;
  forward.z = hfz * cosPitch;

  return {
    position,
    yaw: input.yaw,
    pitch: effectivePitch,
    forward,
    horizForwardX: hfx,
    horizForwardZ: hfz,
    bobOffsetX,
    bobOffsetY,
  };
}

export interface CameraAimOptions {
  maxAimDist?: number;
  castHeight?: number;
  targetedRange?: number;
  ownerId?: string;
  handOrigin?: Vec3Mutable;
}

export interface CameraAimResult {
  origin: Vec3Mutable;
  direction: Vec3Mutable;
  aimPoint: Vec3Mutable;
  groundTargetPoint: Vec3Mutable;
  horizForwardX: number;
  horizForwardZ: number;
  hitTargetId: string | null;
}

function intersectRayTargetCylinder(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  tStart: number,
  tMax: number,
  target: TargetEntity,
  padding = 0.08,
): number | null {
  const fx = ox - target.position.x;
  const fz = oz - target.position.z;
  const r = target.radius + padding;
  const a = dx * dx + dz * dz;
  if (a < 1e-6) return null;
  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sqrtDisc = Math.sqrt(disc);
  const t1 = (-b - sqrtDisc) / (2 * a);
  const t2 = (-b + sqrtDisc) / (2 * a);
  const candidate = t1 >= tStart ? t1 : t2 >= tStart ? t2 : -1;
  if (candidate < tStart || candidate > tMax) return null;
  const hitY = oy + dy * candidate;
  if (hitY >= target.position.y && hitY <= target.position.y + target.height) {
    return candidate;
  }
  return null;
}

/**
 * Pure first-person aiming solver:
 * - Fires a central camera ray from eye position to determine exact crosshair aimPoint.
 * - Spawns spells at the actual first-person hand/staff world position (or safe fallback).
 * - Aims from hand origin toward aimPoint with a forward-dot guard so spells never
 *   spawn behind the camera or collide with the player's own body.
 */
export function computeFirstPersonAimSolution(
  camPos: Vec3Mutable,
  camDir: Vec3Mutable,
  playerPos: Vec3Mutable,
  colliders: readonly ArenaCollider[],
  targets: readonly TargetEntity[],
  options?: CameraAimOptions,
  out?: {
    origin?: Vec3Mutable;
    direction?: Vec3Mutable;
    aimPoint?: Vec3Mutable;
    groundTargetPoint?: Vec3Mutable;
  },
): CameraAimResult {
  const maxAimDist = options?.maxAimDist ?? 34;
  const targetedRange = options?.targetedRange ?? 14;
  const ownerId = options?.ownerId ?? 'player';

  const cdLen = Math.hypot(camDir.x, camDir.y, camDir.z) || 1;
  const cdx = camDir.x / cdLen;
  const cdy = camDir.y / cdLen;
  const cdz = camDir.z / cdLen;

  const hLen = Math.hypot(cdx, cdz);
  const hfx = hLen > 1e-4 ? cdx / hLen : 0;
  const hfz = hLen > 1e-4 ? cdz / hLen : -1;

  // Start ray just past camera near plane / player body radius so it never hits self
  const tStart = 0.55;
  const tMax = tStart + maxAimDist;
  let bestT = tMax;
  let hitGroundOrWorld = false;
  let hitTargetId: string | null = null;

  // 1. Alive non-player targets
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (!t.alive || t.id === ownerId || t.kind === 'player') continue;
    const hitT = intersectRayTargetCylinder(
      camPos.x,
      camPos.y,
      camPos.z,
      cdx,
      cdy,
      cdz,
      tStart,
      bestT,
      t,
      0.08,
    );
    if (hitT !== null && hitT < bestT) {
      bestT = hitT;
      hitTargetId = t.id;
      hitGroundOrWorld = true;
    }
  }

  // 2. Arena colliders
  const rayStartX = camPos.x + cdx * tStart;
  const rayStartY = camPos.y + cdy * tStart;
  const rayStartZ = camPos.z + cdz * tStart;
  const remainingDist = Math.max(0, bestT - tStart);
  for (let i = 0; i < colliders.length; i++) {
    const localT = intersectRayCollider(
      rayStartX,
      rayStartY,
      rayStartZ,
      cdx,
      cdy,
      cdz,
      remainingDist,
      colliders[i],
      0.04,
    );
    if (localT !== null) {
      const worldT = tStart + localT;
      if (worldT < bestT) {
        bestT = worldT;
        hitTargetId = null;
        hitGroundOrWorld = true;
      }
    }
  }

  // 3. Courtyard ground plane (y = 0)
  if (cdy < -1e-4) {
    const groundT = -camPos.y / cdy;
    if (groundT >= tStart && groundT < bestT) {
      bestT = groundT;
      hitTargetId = null;
      hitGroundOrWorld = true;
    }
  }

  const aimPoint: Vec3Mutable = out?.aimPoint ?? { x: 0, y: 0, z: 0 };
  aimPoint.x = camPos.x + cdx * bestT;
  aimPoint.y = Math.max(0.05, camPos.y + cdy * bestT);
  aimPoint.z = camPos.z + cdz * bestT;

  // Casting origin from first-person staff/hand position (pulled safely back if hugging a wall)
  const origin: Vec3Mutable = out?.origin ?? { x: 0, y: 0, z: 0 };
  if (options?.handOrigin) {
    const safeHand = !checkSphereVsWorld(options.handOrigin, 0.14, colliders).hit;
    if (safeHand) {
      origin.x = options.handOrigin.x;
      origin.y = Math.max(0.25, options.handOrigin.y);
      origin.z = options.handOrigin.z;
    } else {
      origin.x = camPos.x + cdx * 0.25;
      origin.y = Math.max(0.25, camPos.y + cdy * 0.25 - 0.12);
      origin.z = camPos.z + cdz * 0.25;
    }
  } else {
    // Fallback slightly forward & right of eye along camera plane
    const rightX = -hfz;
    const rightZ = hfx;
    const cx = camPos.x + cdx * 0.52 + rightX * 0.22;
    const cy = Math.max(0.25, camPos.y + cdy * 0.52 - 0.18);
    const cz = camPos.z + cdz * 0.52 + rightZ * 0.22;
    if (!checkSphereVsWorld({ x: cx, y: cy, z: cz }, 0.14, colliders).hit) {
      origin.x = cx;
      origin.y = cy;
      origin.z = cz;
    } else {
      origin.x = camPos.x;
      origin.y = Math.max(0.25, camPos.y - 0.12);
      origin.z = camPos.z;
    }
  }

  // Direction strictly aims from casting origin toward central crosshair aimPoint
  const toAimX = aimPoint.x - origin.x;
  const toAimY = aimPoint.y - origin.y;
  const toAimZ = aimPoint.z - origin.z;
  const distToAim = Math.hypot(toAimX, toAimY, toAimZ);
  const direction: Vec3Mutable = out?.direction ?? { x: 0, y: 0, z: -1 };
  if (distToAim >= 0.45) {
    const nx = toAimX / distToAim;
    const ny = toAimY / distToAim;
    const nz = toAimZ / distToAim;
    if (nx * cdx + ny * cdy + nz * cdz >= 0.35) {
      direction.x = nx;
      direction.y = ny;
      direction.z = nz;
    } else {
      direction.x = cdx;
      direction.y = cdy;
      direction.z = cdz;
    }
  } else {
    direction.x = cdx;
    direction.y = cdy;
    direction.z = cdz;
  }

  // Ground target point for targeted spells (Earth Spike)
  const groundTargetPoint: Vec3Mutable = out?.groundTargetPoint ?? { x: 0, y: 0.05, z: 0 };
  const minTargetDist = 1.4;
  if (hitGroundOrWorld) {
    const gx = aimPoint.x - playerPos.x;
    const gz = aimPoint.z - playerPos.z;
    const gDist = Math.hypot(gx, gz);
    if (gDist > 1e-4) {
      const clampedDist = clamp(gDist, minTargetDist, targetedRange);
      groundTargetPoint.x = playerPos.x + (gx / gDist) * clampedDist;
      groundTargetPoint.y = 0.05;
      groundTargetPoint.z = playerPos.z + (gz / gDist) * clampedDist;
    } else {
      groundTargetPoint.x = playerPos.x + hfx * minTargetDist;
      groundTargetPoint.y = 0.05;
      groundTargetPoint.z = playerPos.z + hfz * minTargetDist;
    }
  } else {
    groundTargetPoint.x = playerPos.x + hfx * targetedRange;
    groundTargetPoint.y = 0.05;
    groundTargetPoint.z = playerPos.z + hfz * targetedRange;
  }

  return {
    origin,
    direction,
    aimPoint,
    groundTargetPoint,
    horizForwardX: hfx,
    horizForwardZ: hfz,
    hitTargetId,
  };
}

/**
 * Pure first-person gameplay camera controller:
 * - Mounted directly at the player's eye level (no third-person follow distance or presets).
 * - Smooth yet crisp yaw/pitch response supporting desktop Pointer Lock, mouse drag, and mobile touch look.
 * - Subtle head bob, landing dip, and cast recoil feedback.
 * - Preserves the scenic exterior courtyard orbit strictly on the Title screen.
 */
export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  private sensitivity = DEFAULT_CAMERA_SENSITIVITY;

  private targetYaw = FP_DEFAULT_YAW;
  private targetPitch = FP_DEFAULT_PITCH;
  private currentYaw = FP_DEFAULT_YAW;
  private currentPitch = FP_DEFAULT_PITCH;

  private landingDip = 0;
  private recoilPitch = 0;
  private damagePitch = 0;
  private damageRoll = 0;
  private deadState = false;
  private deadBlend = 0;
  private impactFeedbackScale = 1;
  private aspect = 16 / 9;
  private activeColliders: readonly ArenaCollider[] = ARENA_COLLIDERS;

  private readonly titlePos = new THREE.Vector3(5.2, 3.8, 13.2);
  private readonly titleLookAt = new THREE.Vector3(0, 4.2, -3.2);
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLookAt = new THREE.Vector3();
  private readonly posePosScratch: Vec3Mutable = { x: 0, y: FP_EYE_HEIGHT, z: 0 };
  private readonly poseForwardScratch: Vec3Mutable = { x: 0, y: 0, z: -1 };
  private readonly aimDirScratch = new THREE.Vector3();
  private readonly aimCamPosScratch: Vec3Mutable = { x: 0, y: FP_EYE_HEIGHT, z: 0 };
  private readonly aimCamDirScratch: Vec3Mutable = { x: 0, y: 0, z: -1 };

  constructor(aspectRatio: number) {
    this.aspect = Math.max(0.4, aspectRatio);
    const fov = computeAdaptiveFov(DEFAULT_ENGINE_CONFIG.baseFov, this.aspect);
    // Tight near plane (0.08) avoids clipping nearby world walls during first-person play
    this.camera = new THREE.PerspectiveCamera(fov, this.aspect, 0.08, DEFAULT_ENGINE_CONFIG.farPlane);
    this.camera.rotation.order = 'YXZ';

    this.camera.position.copy(this.titlePos);
    this.camera.lookAt(this.titleLookAt);
  }

  getYaw(): number {
    return this.currentYaw;
  }

  getPitch(): number {
    return this.currentPitch;
  }

  getSensitivity(): number {
    return this.sensitivity;
  }

  setSensitivity(value: number): void {
    this.sensitivity = clamp(value, 0.002, 0.014);
  }

  applyLookDelta(deltaX: number, deltaY: number): void {
    const next = applyFirstPersonLookDelta(
      this.targetYaw,
      this.targetPitch,
      deltaX,
      deltaY,
      this.sensitivity,
      FP_MIN_PITCH,
      FP_MAX_PITCH,
    );
    this.targetYaw = next.yaw;
    this.targetPitch = next.pitch;
  }

  triggerLandingImpact(landingSpeed: number): void {
    this.landingDip = Math.max(this.landingDip, clamp(landingSpeed * 0.016, 0.04, 0.17));
  }

  triggerCastRecoil(strength = 1): void {
    this.recoilPitch = Math.min(0.065, this.recoilPitch + clamp(0.016 * strength, 0.01, 0.045));
  }

  setImpactFeedbackScale(scale: number): void {
    if (!Number.isFinite(scale)) return;
    this.impactFeedbackScale = clamp(scale, 0, 1.5);
  }

  /**
   * Subtle capped hit flinch preserving crisp aiming on desktop and Android mobile.
   */
  triggerDamageImpact(intensity = 0.5, lateralSign = 1): void {
    const s = clamp(intensity, 0.15, 1) * this.impactFeedbackScale;
    if (s <= 0) return;
    const sign = lateralSign >= 0 ? 1 : -1;
    this.damagePitch = clamp(this.damagePitch - 0.028 * s, -0.045, 0.045);
    this.damageRoll = clamp(this.damageRoll + 0.026 * s * sign, -0.042, 0.042);
    this.landingDip = Math.max(this.landingDip, 0.03 * s);
  }

  setDeadState(isDead: boolean): void {
    this.deadState = isDead;
  }

  setColliders(colliders: readonly ArenaCollider[]): void {
    this.activeColliders = colliders;
  }

  snapToPlayer(playerPos: Vec3Mutable, yawOverride?: number): void {
    const yaw = typeof yawOverride === 'number' && Number.isFinite(yawOverride)
      ? yawOverride
      : FP_DEFAULT_YAW;
    this.targetYaw = yaw;
    this.targetPitch = FP_DEFAULT_PITCH;
    this.currentYaw = yaw;
    this.currentPitch = FP_DEFAULT_PITCH;
    this.landingDip = 0;
    this.recoilPitch = 0;
    this.damagePitch = 0;
    this.damageRoll = 0;
    this.deadState = false;
    this.deadBlend = 0;

    this.camera.position.set(playerPos.x, playerPos.y + FP_EYE_HEIGHT, playerPos.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.currentPitch, this.currentYaw, 0);
    this.camera.updateMatrixWorld();
  }

  resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.aspect = width / height;
    this.camera.aspect = this.aspect;
    this.camera.fov = computeAdaptiveFov(DEFAULT_ENGINE_CONFIG.baseFov, this.aspect);
    this.camera.updateProjectionMatrix();
  }

  computeAim(
    playerPos: Vec3Mutable,
    targets: readonly TargetEntity[],
    outOrigin: Vec3Mutable,
    outDir: Vec3Mutable,
    outTargetPoint: Vec3Mutable,
    targetedRange = 14,
    handOrigin?: Vec3Mutable,
  ): CameraAimResult {
    this.camera.updateMatrixWorld();
    this.camera.getWorldDirection(this.aimDirScratch);
    this.aimCamPosScratch.x = this.camera.position.x;
    this.aimCamPosScratch.y = this.camera.position.y;
    this.aimCamPosScratch.z = this.camera.position.z;
    this.aimCamDirScratch.x = this.aimDirScratch.x;
    this.aimCamDirScratch.y = this.aimDirScratch.y;
    this.aimCamDirScratch.z = this.aimDirScratch.z;

    return computeFirstPersonAimSolution(
      this.aimCamPosScratch,
      this.aimCamDirScratch,
      playerPos,
      this.activeColliders,
      targets,
      { targetedRange, handOrigin },
      {
        origin: outOrigin,
        direction: outDir,
        groundTargetPoint: outTargetPoint,
      },
    );
  }

  update(
    dt: number,
    elapsedSeconds: number,
    state: GameState,
    playerPos: Vec3Mutable,
    motion?: {
      grounded: boolean;
      isSprinting: boolean;
      horizontalSpeed: number;
      stridePhase: number;
    },
  ): void {
    if (state === 'title') {
      // Preserve scenic exterior courtyard framing on the Title screen only
      const orbitAngle = Math.sin(elapsedSeconds * 0.16) * 0.36;
      const radius = this.aspect < 0.9 ? 15.2 : 13.4;
      this.desiredPos.set(
        Math.sin(orbitAngle) * radius,
        this.aspect < 0.9 ? 4.4 : 3.7,
        Math.cos(orbitAngle) * radius + 0.5,
      );
      this.desiredLookAt.set(0, this.aspect < 0.9 ? 4.0 : 4.2, -3.2);

      const lambda = 2.4;
      this.titlePos.set(
        damp(this.titlePos.x, this.desiredPos.x, lambda, dt),
        damp(this.titlePos.y, this.desiredPos.y, lambda, dt),
        damp(this.titlePos.z, this.desiredPos.z, lambda, dt),
      );
      this.titleLookAt.set(
        damp(this.titleLookAt.x, this.desiredLookAt.x, lambda, dt),
        damp(this.titleLookAt.y, this.desiredLookAt.y, lambda, dt),
        damp(this.titleLookAt.z, this.desiredLookAt.z, lambda, dt),
      );
      this.camera.position.copy(this.titlePos);
      this.camera.lookAt(this.titleLookAt);
      return;
    }

    // Crisp first-person rotation damping
    const rotLambda = 28.0;
    this.currentYaw = damp(this.currentYaw, this.targetYaw, rotLambda, dt);
    this.currentPitch = damp(this.currentPitch, this.targetPitch, rotLambda, dt);
    this.landingDip = damp(this.landingDip, 0, 12.0, dt);
    this.recoilPitch = damp(this.recoilPitch, 0, 14.0, dt);
    this.damagePitch = damp(this.damagePitch, 0, 13.0, dt);
    this.damageRoll = damp(this.damageRoll, 0, 12.0, dt);
    this.deadBlend = damp(this.deadBlend, this.deadState ? 1 : 0, 4.5, dt);

    const pose = computeFirstPersonCameraPose(
      {
        playerPos,
        yaw: this.currentYaw,
        pitch: this.currentPitch,
        grounded: motion?.grounded ?? true,
        isSprinting: motion?.isSprinting ?? false,
        horizontalSpeed: motion?.horizontalSpeed ?? 0,
        stridePhase: motion?.stridePhase ?? 0,
        landingDip: this.landingDip + this.deadBlend * 0.78,
        recoilPitchOffset: this.recoilPitch + this.damagePitch - this.deadBlend * 0.24,
      },
      this.posePosScratch,
      this.poseForwardScratch,
    );

    this.camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(pose.pitch, pose.yaw, this.damageRoll + this.deadBlend * 0.28);
    this.camera.updateMatrixWorld();
  }
}
