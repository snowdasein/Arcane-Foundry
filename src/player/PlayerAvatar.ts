import * as THREE from 'three';
import { damp } from '../utils/math';
import {
  computePlayerIdleMotion,
  INITIAL_PLAYER_TRANSFORM,
  type PlayerSimulationState,
  type PlayerTransform,
} from './state';

export interface PlayerAvatarHandle {
  root: THREE.Group;
  transform: PlayerTransform;
  update: (elapsedSeconds: number, simState?: PlayerSimulationState, dt?: number) => void;
  dispose: () => void;
}

/**
 * Composite 10-part procedural 3D mage avatar placeholder grounded bottom-center at y = 0.
 * Uses procedural animation driven by the PlayerAnimationState FSM (idle, walking,
 * running, jumping, falling, landing). No external skeletal animation assets are used.
 */
export function createPlayerAvatar(contactShadowTexture: THREE.Texture): PlayerAvatarHandle {
  const root = new THREE.Group();
  root.name = 'player_mage_placeholder';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Materials with deliberate roughness/metalness contrast (>= 0.25 delta between adjacent parts)
  const robeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x263f5b,
      roughness: 0.88,
      metalness: 0.04,
    }),
  );
  const trimFabricMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b6e75,
      roughness: 0.82,
      metalness: 0.06,
    }),
  );
  const bronzeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc29852,
      roughness: 0.28,
      metalness: 0.88,
    }),
  );
  const darkWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b382b,
      roughness: 0.78,
      metalness: 0.02,
    }),
  );
  const shadowFaceMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x101722,
      roughness: 0.92,
      metalness: 0.0,
    }),
  );
  const arcaneEyeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8ef7f0,
      emissive: 0x28c9c2,
      emissiveIntensity: 1.6,
      roughness: 0.2,
      metalness: 0.1,
    }),
  );
  const crystalMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x5be0e8,
      emissive: 0x157a8a,
      emissiveIntensity: 0.85,
      roughness: 0.08,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      reflectivity: 0.9,
    }),
  );

  // Soft radial contact shadow grounded beneath actor and dynamically scaled while jumping
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowTexture,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    }),
  );
  const shadowDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.72, 24)), shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.015;
  root.add(shadowDisc);

  // Subtle player ground position ring for crisp figure-ground readability on mobile
  const auraMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x45b8bd,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const auraRing = new THREE.Mesh(trackGeo(new THREE.RingGeometry(0.58, 0.65, 32)), auraMat);
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.y = 0.028;
  root.add(auraRing);

  // Body pivot for breathing, lean, gait bob, and squash-and-stretch
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // 1. Primary Silhouette: LatheGeometry flowing mage robe (bottom-center flush at y = 0)
  const robePoints = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.46, 0.0),
    new THREE.Vector2(0.42, 0.25),
    new THREE.Vector2(0.32, 0.62),
    new THREE.Vector2(0.24, 0.92),
    new THREE.Vector2(0.31, 1.18),
    new THREE.Vector2(0.26, 1.38),
    new THREE.Vector2(0.14, 1.44),
  ];
  const robeGeo = trackGeo(new THREE.LatheGeometry(robePoints, 20));
  const robe = new THREE.Mesh(robeGeo, robeMat);
  robe.castShadow = true;
  robe.receiveShadow = true;
  bodyGroup.add(robe);

  // 2. Secondary Detail: Waist sash & front tabard
  const sash = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.255, 0.038, 10, 20)), bronzeMat);
  sash.rotation.x = Math.PI / 2;
  sash.position.y = 0.92;
  sash.castShadow = true;
  bodyGroup.add(sash);

  const tabard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.2, 0.68, 0.045)), trimFabricMat);
  tabard.position.set(0, 0.56, 0.3);
  tabard.rotation.x = -0.14;
  tabard.castShadow = true;
  bodyGroup.add(tabard);

  // 3. Secondary Detail: Armored bronze mantle & layered shoulder pauldrons
  const mantle = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.22, 0.44, 0.22, 16, 1, false)),
    trimFabricMat,
  );
  mantle.position.y = 1.33;
  mantle.castShadow = true;
  bodyGroup.add(mantle);

  const pauldronGeo = trackGeo(
    new THREE.SphereGeometry(0.16, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
  );
  const leftPauldron = new THREE.Mesh(pauldronGeo, bronzeMat);
  leftPauldron.position.set(-0.34, 1.34, 0);
  leftPauldron.rotation.z = 0.42;
  leftPauldron.castShadow = true;
  bodyGroup.add(leftPauldron);

  const rightPauldron = new THREE.Mesh(pauldronGeo, bronzeMat);
  rightPauldron.position.set(0.34, 1.34, 0);
  rightPauldron.rotation.z = -0.42;
  rightPauldron.castShadow = true;
  bodyGroup.add(rightPauldron);

  // 4. Accent Detail: Chest arcane medallion
  const medallion = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.065, 0)), crystalMat);
  medallion.position.set(0, 1.24, 0.32);
  medallion.scale.set(0.85, 1.15, 0.5);
  bodyGroup.add(medallion);

  // 5. Secondary Detail: Hooded cowl + collar trim
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.46, 0);
  bodyGroup.add(headGroup);

  const collarRim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.19, 0.032, 10, 18)),
    bronzeMat,
  );
  collarRim.rotation.x = Math.PI / 2;
  collarRim.position.y = -0.02;
  headGroup.add(collarRim);

  const faceRecess = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.155, 14, 12)), shadowFaceMat);
  faceRecess.position.y = 0.14;
  headGroup.add(faceRecess);

  const hoodPoints = [
    new THREE.Vector2(0.19, 0.0),
    new THREE.Vector2(0.24, 0.12),
    new THREE.Vector2(0.22, 0.25),
    new THREE.Vector2(0.14, 0.36),
    new THREE.Vector2(0.001, 0.44),
  ];
  const hood = new THREE.Mesh(trackGeo(new THREE.LatheGeometry(hoodPoints, 16)), robeMat);
  hood.position.set(0, -0.01, -0.02);
  hood.rotation.x = -0.18;
  hood.castShadow = true;
  headGroup.add(hood);

  // Glowing eyes inside cowl opening
  const eyeGeo = trackGeo(new THREE.BoxGeometry(0.045, 0.022, 0.02));
  const leftEye = new THREE.Mesh(eyeGeo, arcaneEyeMat);
  leftEye.position.set(-0.055, 0.15, 0.142);
  const rightEye = new THREE.Mesh(eyeGeo, arcaneEyeMat);
  rightEye.position.set(0.055, 0.15, 0.142);
  headGroup.add(leftEye, rightEye);

  // 6. Floating Arcane Focus Staff (right side) built with TubeGeometry curve
  const staffGroup = new THREE.Group();
  staffGroup.position.set(0.56, 0.04, 0.14);
  bodyGroup.add(staffGroup);

  const shaftCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(-0.02, 0.65, 0.02),
    new THREE.Vector3(0.03, 1.35, -0.02),
    new THREE.Vector3(0.01, 1.88, 0.04),
  ]);
  const shaft = new THREE.Mesh(
    trackGeo(new THREE.TubeGeometry(shaftCurve, 18, 0.032, 8, false)),
    darkWoodMat,
  );
  shaft.castShadow = true;
  staffGroup.add(shaft);

  const staffCollar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.055, 0.042, 0.11, 10)),
    bronzeMat,
  );
  staffCollar.position.set(0.01, 1.86, 0.04);
  staffGroup.add(staffCollar);

  const cradleHalo = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.16, 0.018, 8, 24)),
    bronzeMat,
  );
  cradleHalo.position.set(0.01, 2.08, 0.04);
  cradleHalo.rotation.y = Math.PI / 5;
  staffGroup.add(cradleHalo);

  const staffCrystal = new THREE.Mesh(
    trackGeo(new THREE.OctahedronGeometry(0.105, 0)),
    crystalMat,
  );
  staffCrystal.position.set(0.01, 2.08, 0.04);
  staffCrystal.scale.set(0.85, 1.25, 0.85);
  staffGroup.add(staffCrystal);

  // 7. Off-hand orbiting minor focus diamond
  const offhandFocus = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.06, 0)), crystalMat);
  offhandFocus.position.set(-0.56, 1.05, 0.22);
  bodyGroup.add(offhandFocus);

  const transform: PlayerTransform = { ...INITIAL_PLAYER_TRANSFORM };
  root.position.set(transform.x, transform.y, transform.z);
  root.rotation.y = transform.rotationY;

  // Damped procedural animation state
  let currentScaleY = 1;
  let currentScaleXZ = 1;
  let currentLeanX = 0;
  let currentRollZ = 0;
  let currentStaffPitch = 0;

  const update = (elapsedSeconds: number, simState?: PlayerSimulationState, dt = 0.016) => {
    const motion = computePlayerIdleMotion(elapsedSeconds);
    const stepDt = Math.max(0.001, Math.min(dt, 0.05));

    if (simState) {
      transform.x = simState.position.x;
      transform.y = simState.position.y;
      transform.z = simState.position.z;
      transform.rotationY = simState.rotationY;
      root.position.set(transform.x, transform.y, transform.z);
      root.rotation.y = transform.rotationY;

      // Ground-projected contact shadow & ring stay beneath the player even while airborne
      const heightAboveGround = Math.max(0, simState.position.y);
      const shadowScale = Math.max(0.45, 1 - heightAboveGround * 0.16);
      shadowDisc.position.y = -heightAboveGround + 0.015;
      shadowDisc.scale.set(shadowScale, shadowScale, 1);
      shadowMat.opacity = Math.max(0.16, 0.55 - heightAboveGround * 0.14);

      auraRing.position.y = -heightAboveGround + 0.028;
      auraRing.scale.set(
        simState.isSprinting ? 1.16 : 1.0,
        simState.isSprinting ? 1.16 : 1.0,
        1,
      );
      auraMat.opacity = simState.isSprinting ? 0.65 : simState.isAirborne ? 0.28 : 0.42;

      // Procedural pose targets per animation state
      let targetScaleY = 1;
      let targetScaleXZ = 1;
      let targetLeanX = 0;
      let targetRollZ = 0;
      let targetStaffPitch = 0;
      let bobY = motion.breathingOffsetY;

      switch (simState.animationState) {
        case 'walking': {
          bobY = Math.abs(Math.sin(simState.stridePhase)) * 0.09;
          targetLeanX = 0.08;
          targetRollZ = Math.sin(simState.stridePhase) * 0.05;
          targetStaffPitch = -0.14 + Math.sin(simState.stridePhase) * 0.08;
          break;
        }
        case 'running': {
          bobY = Math.abs(Math.sin(simState.stridePhase)) * 0.15;
          targetLeanX = 0.18;
          targetRollZ = Math.sin(simState.stridePhase) * 0.08;
          targetStaffPitch = -0.3 + Math.sin(simState.stridePhase) * 0.12;
          break;
        }
        case 'jumping': {
          bobY = 0;
          targetScaleY = 1.14;
          targetScaleXZ = 0.92;
          targetLeanX = 0.1;
          targetStaffPitch = -0.22;
          break;
        }
        case 'falling': {
          bobY = 0;
          targetScaleY = 1.06;
          targetScaleXZ = 0.96;
          targetLeanX = -0.05;
          targetStaffPitch = 0.18;
          break;
        }
        case 'landing': {
          bobY = 0;
          targetScaleY = 0.84;
          targetScaleXZ = 1.11;
          targetLeanX = 0.06;
          break;
        }
        default: {
          bobY = motion.breathingOffsetY;
          break;
        }
      }

      currentScaleY = damp(currentScaleY, targetScaleY, 16, stepDt);
      currentScaleXZ = damp(currentScaleXZ, targetScaleXZ, 16, stepDt);
      currentLeanX = damp(currentLeanX, targetLeanX, 12, stepDt);
      currentRollZ = damp(currentRollZ, targetRollZ, 12, stepDt);
      currentStaffPitch = damp(currentStaffPitch, targetStaffPitch, 10, stepDt);

      bodyGroup.position.y = bobY;
      bodyGroup.scale.set(currentScaleXZ, currentScaleY, currentScaleXZ);
      bodyGroup.rotation.x = currentLeanX;
      bodyGroup.rotation.z = currentRollZ;
      staffGroup.rotation.x = currentStaffPitch;
      staffGroup.rotation.z = motion.staffSwayZ;
      tabard.rotation.x = -0.14 - Math.min(0.45, simState.speed * 0.045);
    } else {
      bodyGroup.position.y = motion.breathingOffsetY;
      staffGroup.rotation.z = motion.staffSwayZ;
    }

    staffCrystal.position.y = 2.08 + motion.crystalOffsetY * 0.55;
    staffCrystal.rotation.y = motion.crystalRotationY;
    cradleHalo.rotation.z = -motion.crystalRotationY * 0.4;
    offhandFocus.position.y = 1.05 + motion.crystalOffsetY;
    offhandFocus.rotation.y = -motion.crystalRotationY * 1.2;
    offhandFocus.rotation.x = Math.sin(elapsedSeconds * 1.7) * 0.25;
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return { root, transform, update, dispose };
}
