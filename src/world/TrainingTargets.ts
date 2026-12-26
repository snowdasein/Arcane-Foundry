import * as THREE from 'three';
import { getElementDefinition } from '../magic/ElementSystem';
import type { TargetEntity } from '../magic/types';

export interface TrainingTargetDef {
  id: string;
  name: string;
  x: number;
  z: number;
  maxHealth: number;
}

export const TRAINING_TARGET_DEFS: readonly TrainingTargetDef[] = [
  { id: 'dummy_center', name: 'Construct A', x: 0, z: -4.4, maxHealth: 160 },
  { id: 'dummy_west', name: 'Construct B', x: -3.7, z: -2.4, maxHealth: 120 },
  { id: 'dummy_east', name: 'Construct C', x: 3.7, z: -2.4, maxHealth: 120 },
];

export function createPlayerCombatTarget(maxHealth = 100): TargetEntity {
  return {
    id: 'player',
    name: 'Mage',
    kind: 'player',
    position: { x: 0, y: 0, z: 0 },
    homePosition: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    radius: 0.45,
    height: 1.85,
    maxHealth,
    health: maxHealth,
    shield: 0,
    alive: true,
    statusEffects: [],
    hitFlashTimer: 0,
    lastDamageText: '',
    lastDamageIsHeal: false,
    lastDamageTimer: 0,
  };
}

export function createInitialTrainingTargets(): TargetEntity[] {
  return TRAINING_TARGET_DEFS.map((def) => ({
    id: def.id,
    name: def.name,
    kind: 'dummy',
    position: { x: def.x, y: 0, z: def.z },
    homePosition: { x: def.x, y: 0, z: def.z },
    velocity: { x: 0, y: 0, z: 0 },
    radius: 0.56,
    height: 2.05,
    maxHealth: def.maxHealth,
    health: def.maxHealth,
    shield: 0,
    alive: true,
    statusEffects: [],
    hitFlashTimer: 0,
    lastDamageText: '',
    lastDamageIsHeal: false,
    lastDamageTimer: 0,
  }));
}

interface DummyVisualSlot {
  id: string;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  coreMat: THREE.MeshStandardMaterial;
  armorMat: THREE.MeshStandardMaterial;
  eyeMat: THREE.MeshBasicMaterial;
  statusRing: THREE.Mesh;
  statusRingMat: THREE.MeshBasicMaterial;
  wobblePhase: number;
  baseArmorHex: number;
  baseCoreHex: number;
}

export interface TrainingTargetsHandle {
  group: THREE.Group;
  update(elapsedSeconds: number, targets: readonly TargetEntity[]): void;
  dispose(): void;
}

/**
 * Multi-part grounded Arcane Construct training dummies placed in the Sanctum Courtyard.
 * Reuses shared geometries and displays hit flashes, knockback lean, elemental status
 * halos, and defeated slumping states.
 */
export function createTrainingTargetsVisuals(
  contactShadowTex: THREE.Texture,
  initialTargets: readonly TargetEntity[],
): TrainingTargetsHandle {
  const group = new THREE.Group();
  group.name = 'training_targets_group';

  const shadowGeo = new THREE.PlaneGeometry(1.7, 1.7);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });

  const baseGeo = new THREE.CylinderGeometry(0.48, 0.58, 0.16, 12);
  const postGeo = new THREE.CylinderGeometry(0.11, 0.14, 1.15, 8);
  const torsoGeo = new THREE.BoxGeometry(0.68, 0.72, 0.42);
  const shoulderGeo = new THREE.BoxGeometry(0.24, 0.28, 0.48);
  const chestCoreGeo = new THREE.OctahedronGeometry(0.14, 0);
  const headGeo = new THREE.CylinderGeometry(0.2, 0.23, 0.34, 8);
  const visorGeo = new THREE.BoxGeometry(0.24, 0.06, 0.05);
  const ringGeo = new THREE.TorusGeometry(0.68, 0.032, 6, 28);
  ringGeo.rotateX(Math.PI / 2);

  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x80796c,
    roughness: 0.88,
    metalness: 0.04,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x5d4633,
    roughness: 0.86,
    metalness: 0.02,
  });

  const slots: DummyVisualSlot[] = [];

  for (const target of initialTargets) {
    if (target.kind !== 'dummy') continue;

    const root = new THREE.Group();
    root.name = target.id;
    root.position.set(target.position.x, 0, target.position.z);

    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.02;
    root.add(shadow);

    const base = new THREE.Mesh(baseGeo, stoneMat);
    base.position.y = 0.08;
    base.receiveShadow = true;
    root.add(base);

    const bodyPivot = new THREE.Group();
    bodyPivot.position.y = 0.14;
    root.add(bodyPivot);

    const post = new THREE.Mesh(postGeo, woodMat);
    post.position.y = 0.56;
    post.castShadow = true;
    bodyPivot.add(post);

    const baseArmorHex = 0x8d8272;
    const baseCoreHex = 0x3ec6d4;
    const armorMat = new THREE.MeshStandardMaterial({
      color: baseArmorHex,
      roughness: 0.42,
      metalness: 0.52,
    });
    const coreMat = new THREE.MeshStandardMaterial({
      color: baseCoreHex,
      emissive: baseCoreHex,
      emissiveIntensity: 0.55,
      roughness: 0.25,
      metalness: 0.2,
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x62f0ff });

    const torso = new THREE.Mesh(torsoGeo, armorMat);
    torso.position.y = 1.05;
    torso.castShadow = true;
    bodyPivot.add(torso);

    const leftShoulder = new THREE.Mesh(shoulderGeo, armorMat);
    leftShoulder.position.set(-0.46, 1.24, 0);
    leftShoulder.castShadow = true;
    bodyPivot.add(leftShoulder);

    const rightShoulder = new THREE.Mesh(shoulderGeo, armorMat);
    rightShoulder.position.set(0.46, 1.24, 0);
    rightShoulder.castShadow = true;
    bodyPivot.add(rightShoulder);

    const chestCore = new THREE.Mesh(chestCoreGeo, coreMat);
    chestCore.position.set(0, 1.06, 0.22);
    bodyPivot.add(chestCore);

    const head = new THREE.Mesh(headGeo, armorMat);
    head.position.y = 1.63;
    head.castShadow = true;
    bodyPivot.add(head);

    const visor = new THREE.Mesh(visorGeo, eyeMat);
    visor.position.set(0, 1.65, 0.2);
    bodyPivot.add(visor);

    const statusRingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const statusRing = new THREE.Mesh(ringGeo, statusRingMat);
    statusRing.position.y = 0.06;
    root.add(statusRing);

    group.add(root);
    slots.push({
      id: target.id,
      root,
      bodyPivot,
      coreMat,
      armorMat,
      eyeMat,
      statusRing,
      statusRingMat,
      wobblePhase: Math.random() * Math.PI * 2,
      baseArmorHex,
      baseCoreHex,
    });
  }

  return {
    group,
    update(elapsedSeconds, targets) {
      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        const target = targets.find((t) => t.id === slot.id);
        if (!target) continue;

        slot.root.position.set(target.position.x, target.position.y, target.position.z);
        // Face slightly toward courtyard center (+Z)
        slot.root.rotation.y = Math.atan2(-target.position.x, 4.2 - target.position.z);

        const speed = Math.hypot(target.velocity.x, target.velocity.z);
        const flashFrac = Math.min(1, target.hitFlashTimer / 0.22);
        const wobble = flashFrac * Math.sin(elapsedSeconds * 36 + slot.wobblePhase) * 0.22;

        if (!target.alive) {
          slot.bodyPivot.rotation.x = THREE.MathUtils.lerp(slot.bodyPivot.rotation.x, 0.58, 0.14);
          slot.bodyPivot.rotation.z = THREE.MathUtils.lerp(slot.bodyPivot.rotation.z, 0.2, 0.14);
          slot.armorMat.color.setHex(0x4a453e);
          slot.coreMat.emissiveIntensity = 0.04;
          slot.eyeMat.color.setHex(0x3a3630);
          slot.statusRingMat.opacity = 0;
          continue;
        }

        // Subtle knockback lean + hit spring wobble
        const targetLean = Math.min(0.32, speed * 0.045);
        slot.bodyPivot.rotation.x = THREE.MathUtils.lerp(slot.bodyPivot.rotation.x, -targetLean, 0.2) + wobble;
        slot.bodyPivot.rotation.z = THREE.MathUtils.lerp(slot.bodyPivot.rotation.z, wobble * 0.5, 0.25);

        // Determine strongest status tint
        let statusHex: number | null = null;
        if (target.statusEffects.length > 0) {
          const topFx = target.statusEffects[target.statusEffects.length - 1];
          statusHex = getElementDefinition(topFx.element).palette.primaryHex;
        }

        if (flashFrac > 0.05) {
          slot.armorMat.color.setHex(0xffffff).lerp(new THREE.Color(slot.baseArmorHex), 1 - flashFrac * 0.72);
          slot.coreMat.emissiveIntensity = 1.65;
        } else if (statusHex !== null) {
          slot.armorMat.color.setHex(slot.baseArmorHex).lerp(new THREE.Color(statusHex), 0.28);
          slot.coreMat.emissive.setHex(statusHex);
          slot.coreMat.emissiveIntensity = 0.85 + Math.sin(elapsedSeconds * 7) * 0.25;
          slot.eyeMat.color.setHex(statusHex);
        } else {
          slot.armorMat.color.setHex(slot.baseArmorHex);
          slot.coreMat.emissive.setHex(slot.baseCoreHex);
          slot.coreMat.emissiveIntensity = 0.55 + Math.sin(elapsedSeconds * 2.4 + slot.wobblePhase) * 0.14;
          slot.eyeMat.color.setHex(0x62f0ff);
        }

        if (statusHex !== null) {
          slot.statusRingMat.color.setHex(statusHex);
          slot.statusRingMat.opacity = 0.5 + Math.sin(elapsedSeconds * 6) * 0.18;
          slot.statusRing.scale.setScalar(1 + Math.sin(elapsedSeconds * 4) * 0.06);
        } else {
          slot.statusRingMat.opacity = 0;
        }
      }
    },
    dispose() {
      shadowGeo.dispose();
      shadowMat.dispose();
      baseGeo.dispose();
      postGeo.dispose();
      torsoGeo.dispose();
      shoulderGeo.dispose();
      chestCoreGeo.dispose();
      headGeo.dispose();
      visorGeo.dispose();
      ringGeo.dispose();
      stoneMat.dispose();
      woodMat.dispose();
      for (const s of slots) {
        s.coreMat.dispose();
        s.armorMat.dispose();
        s.eyeMat.dispose();
        s.statusRingMat.dispose();
      }
    },
  };
}
