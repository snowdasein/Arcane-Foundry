import * as THREE from 'three';
import { getElementDefinition } from '../magic/ElementSystem';
import type { ElementId, Vec3Mutable } from '../magic/types';
import type { PlayerSimulationState } from './state';
import { damp } from '../utils/math';

export interface FirstPersonViewModelHandle {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  resize(width: number, height: number, mainFov: number): void;
  setElement(element: ElementId): void;
  triggerCastImpulse(strength?: number): void;
  triggerSpellSwitch(): void;
  getCastOriginWorld(mainCamera: THREE.PerspectiveCamera, out: Vec3Mutable): Vec3Mutable;
  update(
    dt: number,
    elapsedSeconds: number,
    simState: PlayerSimulationState,
    castPhase: 'idle' | 'charging' | 'channeling',
    chargeFraction: number,
    element: ElementId,
  ): void;
  dispose(): void;
}

/**
 * Dedicated depth-cleared first-person view model scene holding the player's
 * casting hands, forearms, bronze bracers, curved arcane staff, elemental crystal,
 * and hand aura VFX.
 *
 * Rendered in its own camera pass after clearing depth so hands and staff NEVER
 * clip into arena walls, pillars, or training constructs.
 */
export function createFirstPersonViewModel(aspectRatio: number): FirstPersonViewModelHandle {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, Math.max(0.4, aspectRatio), 0.04, 10);
  camera.position.set(0, 0, 0);

  // Soft balanced lighting rig aligned to Sanctum Courtyard daylight tones
  const hemi = new THREE.HemisphereLight(0xc2dcf6, 0x5c5344, 0.95);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffe6c2, 1.85);
  key.position.set(-1.5, 2.2, 1.8);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0x7cccd6, 0.75);
  fill.position.set(2.0, -0.4, 0.6);
  scene.add(fill);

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

  const sleeveMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x263f5b, roughness: 0.85, metalness: 0.05 }),
  );
  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b6e75, roughness: 0.78, metalness: 0.08 }),
  );
  const bronzeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xc49a52, roughness: 0.28, metalness: 0.86 }),
  );
  const gloveMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1b2838, roughness: 0.72, metalness: 0.12 }),
  );
  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4b382b, roughness: 0.76, metalness: 0.04 }),
  );

  const elementMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xff6b2b,
      emissive: 0xff6b2b,
      emissiveIntensity: 0.95,
      roughness: 0.12,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    }),
  );

  const auraMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffb347,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );

  const root = new THREE.Group();
  scene.add(root);

  // Subtle dynamic hand glow light (no shadow casting)
  const handGlow = new THREE.PointLight(0xff6b2b, 0.45, 2.2);
  handGlow.position.set(0.18, -0.05, -0.52);
  root.add(handGlow);

  // --- LEFT CASTING HAND & FOREARM (framed low-left, keeps crosshair clear) ---
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.32, -0.27, -0.44);
  leftArm.rotation.set(0.28, 0.34, -0.14);
  root.add(leftArm);

  const leftSleeve = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.058, 0.082, 0.36, 12)),
    sleeveMat,
  );
  leftSleeve.rotation.x = Math.PI / 2;
  leftSleeve.position.set(0, 0, 0.16);
  leftArm.add(leftSleeve);

  const leftBracer = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.048, 0.056, 0.095, 12)),
    bronzeMat,
  );
  leftBracer.rotation.x = Math.PI / 2;
  leftBracer.position.set(0, 0, -0.02);
  leftArm.add(leftBracer);

  const leftCuffTrim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.056, 0.01, 8, 16)),
    trimMat,
  );
  leftCuffTrim.position.set(0, 0, 0.03);
  leftArm.add(leftCuffTrim);

  // Open palm + sculpted thumb/fingers
  const leftPalm = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.072, 0.028, 0.082)),
    gloveMat,
  );
  leftPalm.position.set(0, 0.008, -0.1);
  leftArm.add(leftPalm);

  const fingerGeo = trackGeo(new THREE.BoxGeometry(0.014, 0.016, 0.052));
  for (let i = 0; i < 4; i++) {
    const finger = new THREE.Mesh(fingerGeo, gloveMat);
    finger.position.set(-0.024 + i * 0.016, 0.022, -0.155);
    finger.rotation.x = -0.45 - i * 0.04;
    leftArm.add(finger);
  }
  const leftThumb = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.016, 0.016, 0.042)),
    gloveMat,
  );
  leftThumb.position.set(0.042, 0.022, -0.098);
  leftThumb.rotation.y = -0.58;
  leftThumb.rotation.x = -0.35;
  leftArm.add(leftThumb);

  // Floating elemental rune focus above left casting palm
  const leftOrb = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.032, 0)), elementMat);
  leftOrb.position.set(0.01, 0.085, -0.13);
  leftArm.add(leftOrb);

  const leftAuraRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.068, 0.006, 8, 24)),
    auraMat,
  );
  leftAuraRing.position.set(0.01, 0.085, -0.13);
  leftAuraRing.rotation.x = Math.PI / 2;
  leftArm.add(leftAuraRing);

  // --- RIGHT STAFF-WIELDING HAND & FOREARM (framed low-right, open center) ---
  const rightArm = new THREE.Group();
  rightArm.position.set(0.32, -0.28, -0.44);
  rightArm.rotation.set(0.24, -0.22, 0.12);
  root.add(rightArm);

  const rightSleeve = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.056, 0.08, 0.36, 12)),
    sleeveMat,
  );
  rightSleeve.rotation.x = Math.PI / 2;
  rightSleeve.position.set(0, 0, 0.16);
  rightArm.add(rightSleeve);

  const rightBracer = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.047, 0.055, 0.095, 12)),
    bronzeMat,
  );
  rightBracer.rotation.x = Math.PI / 2;
  rightBracer.position.set(0, 0, -0.02);
  rightArm.add(rightBracer);

  const rightFist = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.068, 0.058, 0.072)),
    gloveMat,
  );
  rightFist.position.set(-0.01, 0.015, -0.09);
  rightArm.add(rightFist);

  // Curved Arcane Focus Staff held diagonally toward the upper-right margin
  const staffGroup = new THREE.Group();
  staffGroup.position.set(-0.012, -0.09, -0.1);
  staffGroup.rotation.set(-0.42, 0.18, 0.16);
  staffGroup.scale.setScalar(0.84);
  rightArm.add(staffGroup);

  const shaftCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.26, 0),
    new THREE.Vector3(-0.008, 0.04, 0.01),
    new THREE.Vector3(0.01, 0.28, -0.008),
    new THREE.Vector3(0.004, 0.44, 0.012),
  ]);
  const shaft = new THREE.Mesh(
    trackGeo(new THREE.TubeGeometry(shaftCurve, 14, 0.014, 8, false)),
    woodMat,
  );
  staffGroup.add(shaft);

  const staffCollar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.028, 0.02, 0.052, 10)),
    bronzeMat,
  );
  staffCollar.position.set(0.004, 0.43, 0.012);
  staffGroup.add(staffCollar);

  const staffHalo = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.068, 0.008, 8, 24)),
    bronzeMat,
  );
  staffHalo.position.set(0.004, 0.515, 0.012);
  staffHalo.rotation.y = Math.PI / 6;
  staffGroup.add(staffHalo);

  const staffCrystal = new THREE.Mesh(
    trackGeo(new THREE.OctahedronGeometry(0.042, 0)),
    elementMat,
  );
  staffCrystal.position.set(0.004, 0.515, 0.012);
  staffCrystal.scale.set(0.82, 1.25, 0.82);
  staffGroup.add(staffCrystal);

  // Additive elemental charge glow orb at staff crystal tip
  const chargeGlow = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.088, 12, 10)),
    auraMat,
  );
  chargeGlow.position.set(0.004, 0.515, 0.012);
  staffGroup.add(chargeGlow);

  // Local origin marker for spawning spells accurately from the first-person staff tip
  const tipLocalOffset = new THREE.Vector3(0.24, -0.09, -0.58);
  const worldPosScratch = new THREE.Vector3();

  let currentElement: ElementId = 'fire';
  let castImpulse = 0;
  let switchDip = 0;
  let smoothBobX = 0;
  let smoothBobY = 0;
  let smoothJumpLag = 0;
  let smoothCharge = 0;
  let smoothChannel = 0;
  let aspect = Math.max(0.4, aspectRatio);

  const applyElementTheme = (el: ElementId) => {
    currentElement = el;
    const pal = getElementDefinition(el).palette;
    elementMat.color.setHex(pal.primaryHex);
    elementMat.emissive.setHex(pal.primaryHex);
    auraMat.color.setHex(pal.secondaryHex);
    handGlow.color.setHex(pal.primaryHex);
  };
  applyElementTheme(currentElement);

  const updateResponsiveFraming = () => {
    // Narrow portrait phones tuck forearms inward & lift slightly above the spell bar
    const isNarrow = aspect < 0.85;
    leftArm.position.x = isNarrow ? -0.15 : -0.32;
    rightArm.position.x = isNarrow ? 0.15 : 0.32;
    leftArm.position.y = isNarrow ? -0.22 : -0.27;
    rightArm.position.y = isNarrow ? -0.23 : -0.28;
    tipLocalOffset.set(isNarrow ? 0.12 : 0.24, -0.09, -0.58);
  };
  updateResponsiveFraming();

  return {
    scene,
    camera,
    resize(width, height, mainFov) {
      if (width <= 0 || height <= 0) return;
      aspect = width / height;
      camera.aspect = aspect;
      // Cap viewmodel FOV slightly so hands stay well-proportioned on narrow portrait screens
      camera.fov = Math.min(68, Math.max(54, mainFov * 0.92));
      camera.updateProjectionMatrix();
      updateResponsiveFraming();
    },
    setElement(element) {
      if (element !== currentElement) {
        applyElementTheme(element);
      }
    },
    triggerCastImpulse(strength = 1) {
      castImpulse = Math.min(1.4, castImpulse + Math.max(0.4, Math.min(1.1, strength)));
    },
    triggerSpellSwitch() {
      switchDip = 1.0;
    },
    getCastOriginWorld(mainCamera, out) {
      // Transform the local staff crystal/hand offset into world space relative to the FP camera
      worldPosScratch.copy(tipLocalOffset).applyMatrix4(mainCamera.matrixWorld);
      out.x = worldPosScratch.x;
      out.y = worldPosScratch.y;
      out.z = worldPosScratch.z;
      return out;
    },
    update(dt, elapsedSeconds, simState, castPhase, chargeFraction, element) {
      if (element !== currentElement) {
        applyElementTheme(element);
      }

      const stepDt = Math.max(0.001, Math.min(dt, 0.05));
      castImpulse = damp(castImpulse, 0, 11, stepDt);
      switchDip = damp(switchDip, 0, 9.5, stepDt);

      const isMoving = simState.grounded && simState.speed > 0.35;
      const swayAmp = isMoving ? (simState.isSprinting ? 0.024 : 0.014) : 0.004;
      const swayFreq = isMoving ? simState.stridePhase : elapsedSeconds * 1.4;
      const targetBobX = isMoving ? Math.cos(swayFreq) * swayAmp : Math.sin(elapsedSeconds * 1.1) * 0.004;
      const targetBobY = isMoving ? -Math.abs(Math.sin(swayFreq)) * swayAmp * 1.2 : Math.sin(elapsedSeconds * 1.9) * 0.006;

      smoothBobX = damp(smoothBobX, targetBobX, 12, stepDt);
      smoothBobY = damp(smoothBobY, targetBobY, 12, stepDt);

      const targetJumpLag = !simState.grounded
        ? Math.max(-0.045, Math.min(0.045, -simState.velocity.y * 0.005))
        : simState.landingTimer > 0
          ? -0.026
          : 0;
      smoothJumpLag = damp(smoothJumpLag, targetJumpLag, 10, stepDt);

      const targetCharge = castPhase === 'charging' ? Math.max(0.1, chargeFraction) : 0;
      const targetChannel = castPhase === 'channeling' ? 1 : 0;
      smoothCharge = damp(smoothCharge, targetCharge, 12, stepDt);
      smoothChannel = damp(smoothChannel, targetChannel, 12, stepDt);

      const baseY = smoothBobY + smoothJumpLag - switchDip * 0.14;
      const isNarrow = aspect < 0.85;
      const baseLeftX = isNarrow ? -0.15 : -0.32;
      const baseRightX = isNarrow ? 0.15 : 0.32;
      const baseLeftY = isNarrow ? -0.22 : -0.27;
      const baseRightY = isNarrow ? -0.23 : -0.28;
      const baseZ = isNarrow ? -0.49 : -0.44;

      // Subtle charge trembling
      const tremor = (smoothCharge * 0.006 + smoothChannel * 0.004) * Math.sin(elapsedSeconds * 44);

      // Left hand animates inward & upward while casting/charging/channeling
      leftArm.position.set(
        baseLeftX + smoothBobX + (smoothCharge + smoothChannel) * 0.045 + tremor,
        baseLeftY + baseY + castImpulse * 0.04 + (smoothCharge + smoothChannel) * 0.055,
        baseZ - castImpulse * 0.11 + smoothCharge * 0.04 - smoothChannel * 0.05,
      );
      leftArm.rotation.set(
        0.28 - castImpulse * 0.24 - smoothChannel * 0.14,
        0.34 - (smoothCharge + smoothChannel) * 0.1,
        -0.14 + Math.sin(elapsedSeconds * 2.1) * 0.02,
      );

      // Right staff thrusts forward on instant cast, pulls slightly back while charging
      rightArm.position.set(
        baseRightX + smoothBobX - tremor,
        baseRightY + baseY + castImpulse * 0.03 + smoothCharge * 0.02,
        baseZ - castImpulse * 0.13 + smoothCharge * 0.065 - smoothChannel * 0.04,
      );
      rightArm.rotation.set(
        0.24 - castImpulse * 0.26 + smoothCharge * 0.12 - smoothChannel * 0.16,
        -0.22,
        0.12 - castImpulse * 0.08,
      );

      // Rotate floating crystal & halo foci
      staffCrystal.rotation.y = elapsedSeconds * (1.8 + smoothCharge * 6 + smoothChannel * 5);
      staffHalo.rotation.z = -elapsedSeconds * (0.9 + smoothCharge * 3 + smoothChannel * 4);
      leftOrb.rotation.y = -elapsedSeconds * (2.2 + smoothCharge * 7 + smoothChannel * 6);
      leftOrb.position.y = 0.085 + Math.sin(elapsedSeconds * 3.1) * 0.008;

      const glowIntensity = Math.max(castImpulse * 0.55, smoothCharge * 0.85, smoothChannel * 0.72);
      elementMat.emissiveIntensity = 0.8 + glowIntensity * 1.9;
      auraMat.opacity = glowIntensity * 0.65;
      const chargeScale = 0.7 + smoothCharge * 0.95 + smoothChannel * (0.55 + Math.sin(elapsedSeconds * 22) * 0.12);
      chargeGlow.scale.setScalar(chargeScale);
      leftAuraRing.scale.setScalar(0.85 + glowIntensity * 0.55);
      handGlow.intensity = 0.4 + glowIntensity * 2.1;
    },
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
