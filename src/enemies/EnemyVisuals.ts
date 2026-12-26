import * as THREE from 'three';
import type { CombatDamageElement } from '../combat/DamageTypes';
import type { EnemyEntity } from './EnemyEntity';
import type { EnemyAreaTelegraph, EnemyProjectileState } from './EnemyTypes';

const ELEMENT_HEX: Record<CombatDamageElement, number> = {
  physical: 0xcbd5e1,
  fire: 0xff6b2b,
  water: 0x38bdf8,
  ice: 0x7dd3fc,
  lightning: 0xfacc15,
  wind: 0x6ee7b7,
  earth: 0xa16207,
  light: 0xfef08a,
  darkness: 0xa855f7,
  arcane: 0x6ce5ec,
};

interface EnemyRig {
  id: string;
  archetypeId: EnemyEntity['config']['id'];
  root: THREE.Group;
  bodyPivot: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  head: THREE.Group;
  orbMesh?: THREE.Mesh;
  shieldShell?: THREE.Mesh;
  shieldMat?: THREE.MeshBasicMaterial;
  haloMesh: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  bodyMat: THREE.MeshStandardMaterial;
  secondaryMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  visorMat: THREE.MeshBasicMaterial;
  baseBodyHex: number;
  baseAccentHex: number;
  baseVisorHex: number;
}

interface TelegraphMeshSlot {
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  fillMesh: THREE.Mesh;
  fillMat: THREE.MeshBasicMaterial;
}

export interface EnemyVisualsHandle {
  group: THREE.Group;
  update(
    elapsedSeconds: number,
    enemies: readonly EnemyEntity[],
    projectiles: readonly EnemyProjectileState[],
    telegraphs: readonly EnemyAreaTelegraph[],
  ): void;
  dispose(): void;
}

function buildSharedGeometries() {
  const shadow = new THREE.PlaneGeometry(1.5, 1.5);
  shadow.rotateX(-Math.PI / 2);

  const halo = new THREE.TorusGeometry(0.62, 0.036, 6, 28);
  halo.rotateX(Math.PI / 2);

  const telegraphRing = new THREE.RingGeometry(0.86, 1.0, 40);
  telegraphRing.rotateX(-Math.PI / 2);

  const telegraphFill = new THREE.CircleGeometry(0.88, 36);
  telegraphFill.rotateX(-Math.PI / 2);

  return {
    shadow,
    halo,
    telegraphRing,
    telegraphFill,
    // Shared unit primitives
    box: new THREE.BoxGeometry(1, 1, 1),
    octa: new THREE.OctahedronGeometry(1, 0),
    cone: new THREE.ConeGeometry(1, 1, 7),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 10),
    sphere: new THREE.SphereGeometry(1, 14, 10),
    blade: new THREE.ConeGeometry(0.11, 0.92, 4),
    projCore: new THREE.SphereGeometry(0.24, 10, 8),
    projShell: new THREE.SphereGeometry(0.36, 10, 8),
  };
}

type SharedGeos = ReturnType<typeof buildSharedGeometries>;

function createStalkerRig(
  enemy: EnemyEntity,
  geos: SharedGeos,
  shadowMat: THREE.MeshBasicMaterial,
): EnemyRig {
  const cfg = enemy.config;
  const root = new THREE.Group();
  root.name = `enemy_${enemy.id}`;

  const bodyMat = new THREE.MeshStandardMaterial({
    color: cfg.bodyHex,
    roughness: 0.42,
    metalness: 0.48,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: cfg.secondaryHex,
    roughness: 0.5,
    metalness: 0.35,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: cfg.accentHex,
    emissive: new THREE.Color(cfg.accentHex),
    emissiveIntensity: 1.05,
    roughness: 0.2,
    metalness: 0.3,
  });
  const visorMat = new THREE.MeshBasicMaterial({ color: cfg.accentHex });
  const haloMat = new THREE.MeshBasicMaterial({
    color: cfg.accentHex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });

  const shadow = new THREE.Mesh(geos.shadow, shadowMat);
  shadow.position.y = 0.025;
  shadow.scale.set(0.95, 1, 0.95);
  root.add(shadow);

  const haloMesh = new THREE.Mesh(geos.halo, haloMat);
  haloMesh.position.y = 0.06;
  root.add(haloMesh);

  const bodyPivot = new THREE.Group();
  bodyPivot.position.y = 0.85;
  root.add(bodyPivot);

  // Hunched slender torso
  const torso = new THREE.Mesh(geos.box, bodyMat);
  torso.scale.set(0.56, 0.68, 0.38);
  torso.position.set(0, 0.22, 0.04);
  torso.rotation.x = 0.24;
  torso.castShadow = true;
  bodyPivot.add(torso);

  // Dorsal spine fins
  const fin = new THREE.Mesh(geos.cone, secondaryMat);
  fin.scale.set(0.14, 0.42, 0.22);
  fin.position.set(0, 0.48, -0.22);
  fin.rotation.x = -0.62;
  bodyPivot.add(fin);

  // Glowing chest shard
  const shard = new THREE.Mesh(geos.octa, accentMat);
  shard.scale.set(0.11, 0.16, 0.11);
  shard.position.set(0, 0.24, 0.26);
  bodyPivot.add(shard);

  // Head
  const head = new THREE.Group();
  head.position.set(0, 0.64, 0.18);
  const skull = new THREE.Mesh(geos.octa, bodyMat);
  skull.scale.set(0.24, 0.22, 0.3);
  skull.castShadow = true;
  head.add(skull);

  const visor = new THREE.Mesh(geos.box, visorMat);
  visor.scale.set(0.3, 0.06, 0.06);
  visor.position.set(0, 0.02, 0.22);
  head.add(visor);
  bodyPivot.add(head);

  // Twin blade arms facing +Z
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.38, 0.42, 0.06);
  const lUpper = new THREE.Mesh(geos.box, secondaryMat);
  lUpper.scale.set(0.14, 0.44, 0.14);
  lUpper.position.set(0, -0.18, 0.12);
  lUpper.rotation.x = -0.4;
  leftArm.add(lUpper);
  const lBlade = new THREE.Mesh(geos.blade, accentMat);
  lBlade.rotation.x = Math.PI * 0.46;
  lBlade.position.set(0, -0.32, 0.56);
  leftArm.add(lBlade);
  bodyPivot.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.38, 0.42, 0.06);
  const rUpper = new THREE.Mesh(geos.box, secondaryMat);
  rUpper.scale.set(0.14, 0.44, 0.14);
  rUpper.position.set(0, -0.18, 0.12);
  rUpper.rotation.x = -0.4;
  rightArm.add(rUpper);
  const rBlade = new THREE.Mesh(geos.blade, accentMat);
  rBlade.rotation.x = Math.PI * 0.46;
  rBlade.position.set(0, -0.32, 0.56);
  rightArm.add(rBlade);
  bodyPivot.add(rightArm);

  // Legs
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.18, 0.0, 0);
  const lLegMesh = new THREE.Mesh(geos.box, bodyMat);
  lLegMesh.scale.set(0.16, 0.72, 0.18);
  lLegMesh.position.y = -0.38;
  lLegMesh.castShadow = true;
  leftLeg.add(lLegMesh);
  bodyPivot.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.18, 0.0, 0);
  const rLegMesh = new THREE.Mesh(geos.box, bodyMat);
  rLegMesh.scale.set(0.16, 0.72, 0.18);
  rLegMesh.position.y = -0.38;
  rLegMesh.castShadow = true;
  rightLeg.add(rLegMesh);
  bodyPivot.add(rightLeg);

  return {
    id: enemy.id,
    archetypeId: cfg.id,
    root,
    bodyPivot,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    head,
    haloMesh,
    haloMat,
    bodyMat,
    secondaryMat,
    accentMat,
    visorMat,
    baseBodyHex: cfg.bodyHex,
    baseAccentHex: cfg.accentHex,
    baseVisorHex: cfg.accentHex,
  };
}

function createArcanistRig(
  enemy: EnemyEntity,
  geos: SharedGeos,
  shadowMat: THREE.MeshBasicMaterial,
): EnemyRig {
  const cfg = enemy.config;
  const root = new THREE.Group();
  root.name = `enemy_${enemy.id}`;

  const bodyMat = new THREE.MeshStandardMaterial({
    color: cfg.bodyHex,
    roughness: 0.58,
    metalness: 0.22,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: cfg.secondaryHex,
    roughness: 0.35,
    metalness: 0.62,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: cfg.accentHex,
    emissive: new THREE.Color(cfg.accentHex),
    emissiveIntensity: 1.35,
    roughness: 0.18,
    metalness: 0.15,
  });
  const visorMat = new THREE.MeshBasicMaterial({ color: cfg.accentHex });
  const haloMat = new THREE.MeshBasicMaterial({
    color: cfg.accentHex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });

  const shadow = new THREE.Mesh(geos.shadow, shadowMat);
  shadow.position.y = 0.025;
  shadow.scale.set(0.95, 1, 0.95);
  root.add(shadow);

  const haloMesh = new THREE.Mesh(geos.halo, haloMat);
  haloMesh.position.y = 0.06;
  root.add(haloMesh);

  const bodyPivot = new THREE.Group();
  bodyPivot.position.y = 0.95;
  root.add(bodyPivot);

  // Flowing tapered lower robe
  const robe = new THREE.Mesh(geos.cone, bodyMat);
  robe.scale.set(0.46, 1.0, 0.44);
  robe.position.y = -0.25;
  robe.castShadow = true;
  bodyPivot.add(robe);

  // Chest mantle + brass collar
  const chest = new THREE.Mesh(geos.box, bodyMat);
  chest.scale.set(0.54, 0.52, 0.34);
  chest.position.y = 0.28;
  chest.castShadow = true;
  bodyPivot.add(chest);

  const collar = new THREE.Mesh(geos.cyl, secondaryMat);
  collar.scale.set(0.36, 0.1, 0.32);
  collar.position.y = 0.55;
  bodyPivot.add(collar);

  // Hooded head + floating crown crest
  const head = new THREE.Group();
  head.position.set(0, 0.78, 0.03);
  const hood = new THREE.Mesh(geos.cone, bodyMat);
  hood.scale.set(0.28, 0.48, 0.3);
  hood.position.y = 0.06;
  head.add(hood);
  const eyes = new THREE.Mesh(geos.box, visorMat);
  eyes.scale.set(0.22, 0.05, 0.05);
  eyes.position.set(0, 0.0, 0.18);
  head.add(eyes);
  bodyPivot.add(head);

  // Left arm (arcane focus gesture)
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.38, 0.42, 0.04);
  const lSleeve = new THREE.Mesh(geos.cone, secondaryMat);
  lSleeve.scale.set(0.16, 0.48, 0.16);
  lSleeve.rotation.x = Math.PI * 0.65;
  lSleeve.position.set(0, -0.05, 0.2);
  leftArm.add(lSleeve);
  bodyPivot.add(leftArm);

  // Right arm holding glowing staff + orb
  const rightArm = new THREE.Group();
  rightArm.position.set(0.4, 0.42, 0.06);
  const staff = new THREE.Mesh(geos.cyl, secondaryMat);
  staff.scale.set(0.035, 1.38, 0.035);
  staff.position.set(0, 0.1, 0.34);
  staff.rotation.x = 0.2;
  rightArm.add(staff);

  const orbMesh = new THREE.Mesh(geos.octa, accentMat);
  orbMesh.scale.setScalar(0.16);
  orbMesh.position.set(0, 0.86, 0.48);
  rightArm.add(orbMesh);
  bodyPivot.add(rightArm);

  // Dummy leg pivots for clean uniform rig interface
  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  bodyPivot.add(leftLeg, rightLeg);

  return {
    id: enemy.id,
    archetypeId: cfg.id,
    root,
    bodyPivot,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    head,
    orbMesh,
    haloMesh,
    haloMat,
    bodyMat,
    secondaryMat,
    accentMat,
    visorMat,
    baseBodyHex: cfg.bodyHex,
    baseAccentHex: cfg.accentHex,
    baseVisorHex: cfg.accentHex,
  };
}

function createWardenRig(
  enemy: EnemyEntity,
  geos: SharedGeos,
  shadowMat: THREE.MeshBasicMaterial,
): EnemyRig {
  const cfg = enemy.config;
  const root = new THREE.Group();
  root.name = `enemy_${enemy.id}`;

  const bodyMat = new THREE.MeshStandardMaterial({
    color: cfg.bodyHex,
    roughness: 0.38,
    metalness: 0.65,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: cfg.secondaryHex,
    roughness: 0.44,
    metalness: 0.52,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: cfg.accentHex,
    emissive: new THREE.Color(cfg.accentHex),
    emissiveIntensity: 1.2,
    roughness: 0.22,
    metalness: 0.35,
  });
  const visorMat = new THREE.MeshBasicMaterial({ color: cfg.accentHex });
  const haloMat = new THREE.MeshBasicMaterial({
    color: cfg.accentHex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const shieldMat = new THREE.MeshBasicMaterial({
    color: 0xa874ff,
    transparent: true,
    opacity: 0,
    wireframe: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const shadow = new THREE.Mesh(geos.shadow, shadowMat);
  shadow.position.y = 0.025;
  shadow.scale.set(1.32, 1, 1.32);
  root.add(shadow);

  const haloMesh = new THREE.Mesh(geos.halo, haloMat);
  haloMesh.position.y = 0.06;
  haloMesh.scale.setScalar(1.38);
  root.add(haloMesh);

  const bodyPivot = new THREE.Group();
  bodyPivot.position.y = 1.05;
  root.add(bodyPivot);

  // Broad armored chest
  const torso = new THREE.Mesh(geos.box, bodyMat);
  torso.scale.set(0.92, 0.9, 0.58);
  torso.position.y = 0.32;
  torso.castShadow = true;
  bodyPivot.add(torso);

  // Glowing chest core
  const core = new THREE.Mesh(geos.octa, accentMat);
  core.scale.set(0.22, 0.24, 0.16);
  core.position.set(0, 0.36, 0.31);
  bodyPivot.add(core);

  // Floating pauldrons
  const lPauldron = new THREE.Mesh(geos.box, secondaryMat);
  lPauldron.scale.set(0.38, 0.32, 0.54);
  lPauldron.position.set(-0.62, 0.68, 0);
  lPauldron.rotation.z = 0.22;
  lPauldron.castShadow = true;
  bodyPivot.add(lPauldron);

  const rPauldron = new THREE.Mesh(geos.box, secondaryMat);
  rPauldron.scale.set(0.38, 0.32, 0.54);
  rPauldron.position.set(0.62, 0.68, 0);
  rPauldron.rotation.z = -0.22;
  rPauldron.castShadow = true;
  bodyPivot.add(rPauldron);

  // Helmeted head + horns
  const head = new THREE.Group();
  head.position.set(0, 0.95, 0.08);
  const helm = new THREE.Mesh(geos.box, bodyMat);
  helm.scale.set(0.4, 0.38, 0.4);
  helm.castShadow = true;
  head.add(helm);
  const visor = new THREE.Mesh(geos.box, visorMat);
  visor.scale.set(0.3, 0.07, 0.05);
  visor.position.set(0, 0.02, 0.21);
  head.add(visor);
  const lHorn = new THREE.Mesh(geos.cone, accentMat);
  lHorn.scale.set(0.06, 0.32, 0.06);
  lHorn.position.set(-0.18, 0.28, 0);
  lHorn.rotation.z = 0.28;
  head.add(lHorn);
  const rHorn = new THREE.Mesh(geos.cone, accentMat);
  rHorn.scale.set(0.06, 0.32, 0.06);
  rHorn.position.set(0.18, 0.28, 0);
  rHorn.rotation.z = -0.28;
  head.add(rHorn);
  bodyPivot.add(head);

  // Left arm (ward gauntlet)
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.62, 0.5, 0.04);
  const lGauntlet = new THREE.Mesh(geos.box, secondaryMat);
  lGauntlet.scale.set(0.28, 0.72, 0.32);
  lGauntlet.position.set(0, -0.34, 0.14);
  lGauntlet.castShadow = true;
  leftArm.add(lGauntlet);
  bodyPivot.add(leftArm);

  // Right arm (heavy void hammer/maul)
  const rightArm = new THREE.Group();
  rightArm.position.set(0.62, 0.5, 0.04);
  const rGauntlet = new THREE.Mesh(geos.box, secondaryMat);
  rGauntlet.scale.set(0.28, 0.72, 0.32);
  rGauntlet.position.set(0, -0.34, 0.14);
  rGauntlet.castShadow = true;
  rightArm.add(rGauntlet);
  const maul = new THREE.Mesh(geos.box, accentMat);
  maul.scale.set(0.38, 0.34, 0.56);
  maul.position.set(0, -0.68, 0.42);
  rightArm.add(maul);
  bodyPivot.add(rightArm);

  // Heavy greaves
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.26, -0.1, 0);
  const lGreave = new THREE.Mesh(geos.box, bodyMat);
  lGreave.scale.set(0.28, 0.9, 0.3);
  lGreave.position.y = -0.45;
  lGreave.castShadow = true;
  leftLeg.add(lGreave);
  bodyPivot.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.26, -0.1, 0);
  const rGreave = new THREE.Mesh(geos.box, bodyMat);
  rGreave.scale.set(0.28, 0.9, 0.3);
  rGreave.position.y = -0.45;
  rGreave.castShadow = true;
  rightLeg.add(rGreave);
  bodyPivot.add(rightLeg);

  // Defensive Void Ward shield shell (visible when shield > 0)
  const shieldShell = new THREE.Mesh(geos.sphere, shieldMat);
  shieldShell.scale.set(1.18, 1.48, 1.18);
  shieldShell.position.y = 0.28;
  shieldShell.visible = false;
  bodyPivot.add(shieldShell);

  return {
    id: enemy.id,
    archetypeId: cfg.id,
    root,
    bodyPivot,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    head,
    shieldShell,
    shieldMat,
    haloMesh,
    haloMat,
    bodyMat,
    secondaryMat,
    accentMat,
    visorMat,
    baseBodyHex: cfg.bodyHex,
    baseAccentHex: cfg.accentHex,
    baseVisorHex: cfg.accentHex,
  };
}

function disposeRig(rig: EnemyRig): void {
  rig.bodyMat.dispose();
  rig.secondaryMat.dispose();
  rig.accentMat.dispose();
  rig.visorMat.dispose();
  rig.haloMat.dispose();
  rig.shieldMat?.dispose();
  rig.root.parent?.remove(rig.root);
}

/**
 * Procedural articulated 3D renderer for all Phase 7 enemy archetypes,
 * pooled enemy projectiles, and ground area attack telegraphs.
 */
export function createEnemyVisuals(contactShadowTex: THREE.Texture): EnemyVisualsHandle {
  const group = new THREE.Group();
  group.name = 'enemy_visuals_group';

  const geos = buildSharedGeometries();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });

  const rigs = new Map<string, EnemyRig>();
  const activeIdsScratch = new Set<string>();

  // Pooled projectile meshes (reused every frame)
  const projGroup = new THREE.Group();
  projGroup.name = 'enemy_projectiles_pool';
  group.add(projGroup);
  const projSlots: { group: THREE.Group; coreMat: THREE.MeshBasicMaterial; shellMat: THREE.MeshBasicMaterial }[] = [];
  for (let i = 0; i < 24; i++) {
    const pg = new THREE.Group();
    pg.visible = false;
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const shellMat = new THREE.MeshBasicMaterial({
      color: 0xff6b2b,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const core = new THREE.Mesh(geos.projCore, coreMat);
    const shell = new THREE.Mesh(geos.projShell, shellMat);
    pg.add(core, shell);
    projGroup.add(pg);
    projSlots.push({ group: pg, coreMat, shellMat });
  }

  // Pooled ground area telegraphs (Void Nova warning rings)
  const telegraphGroup = new THREE.Group();
  telegraphGroup.name = 'enemy_telegraphs_pool';
  group.add(telegraphGroup);
  const telegraphSlots: TelegraphMeshSlot[] = [];
  for (let i = 0; i < 8; i++) {
    const tg = new THREE.Group();
    tg.visible = false;
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xb774ff,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(geos.telegraphRing, ringMat);
    const fillMesh = new THREE.Mesh(geos.telegraphFill, fillMat);
    ringMesh.position.y = 0.04;
    fillMesh.position.y = 0.03;
    tg.add(fillMesh, ringMesh);
    telegraphGroup.add(tg);
    telegraphSlots.push({ group: tg, ringMesh, ringMat, fillMesh, fillMat });
  }

  const update = (
    elapsedSeconds: number,
    enemies: readonly EnemyEntity[],
    projectiles: readonly EnemyProjectileState[],
    telegraphs: readonly EnemyAreaTelegraph[],
  ): void => {
    activeIdsScratch.clear();

    // 1) Sync and animate live enemy rigs
    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      activeIdsScratch.add(enemy.id);

      let rig = rigs.get(enemy.id);
      if (!rig) {
        if (enemy.config.id === 'arcane_stalker') {
          rig = createStalkerRig(enemy, geos, shadowMat);
        } else if (enemy.config.id === 'elemental_arcanist') {
          rig = createArcanistRig(enemy, geos, shadowMat);
        } else {
          rig = createWardenRig(enemy, geos, shadowMat);
        }
        rigs.set(enemy.id, rig);
        group.add(rig.root);
      }

      rig.root.position.set(enemy.position.x, enemy.position.y, enemy.position.z);
      rig.root.rotation.y = enemy.getYaw();

      const state = enemy.fsm.getState();
      const phase = enemy.attacks.getPhase();
      const anim = enemy.animPhase;
      const moveWeight = Math.min(1, enemy.speed / 2.2);

      // Death sink & collapse animation
      if (!enemy.isAlive() || state === 'dead') {
        const deathT = Math.min(1, enemy.deathElapsedSeconds / 0.65);
        const fadeT = Math.min(1, Math.max(0, (enemy.deathElapsedSeconds - 0.8) / 0.6));
        rig.bodyPivot.rotation.x = -deathT * 1.15;
        rig.bodyPivot.position.y = (rig.archetypeId === 'void_warden' ? 1.05 : 0.88) * (1 - deathT * 0.62);
        rig.root.scale.setScalar(Math.max(0.05, 1 - fadeT * 0.72));
        rig.haloMat.opacity = 0;
        if (rig.shieldShell) rig.shieldShell.visible = false;
        rig.accentMat.emissiveIntensity = 0.15 * (1 - deathT);
        continue;
      }

      rig.root.scale.setScalar(1);

      // Base body bob & locomotion pose
      if (rig.archetypeId === 'elemental_arcanist') {
        rig.bodyPivot.position.y = 0.96 + Math.sin(elapsedSeconds * 3.1 + i) * 0.1;
        rig.leftLeg.rotation.x = 0;
        rig.rightLeg.rotation.x = 0;
      } else {
        const baseY = rig.archetypeId === 'void_warden' ? 1.05 : 0.85;
        const bobAmp = rig.archetypeId === 'void_warden' ? 0.045 : 0.06;
        rig.bodyPivot.position.y = baseY + Math.abs(Math.sin(anim)) * bobAmp * moveWeight;
        const strideAmp = rig.archetypeId === 'void_warden' ? 0.36 : 0.56;
        rig.leftLeg.rotation.x = Math.sin(anim) * strideAmp * moveWeight;
        rig.rightLeg.rotation.x = -Math.sin(anim) * strideAmp * moveWeight;
      }

      // Attack preparation / telegraph / active / recovery arm & torso choreography
      let targetPitch = 0;
      let lArmPitch = -Math.sin(anim) * 0.25 * moveWeight;
      let rArmPitch = Math.sin(anim) * 0.25 * moveWeight;
      let emissiveBoost = 1.05;

      if (phase === 'preparation') {
        targetPitch = rig.archetypeId === 'arcane_stalker' ? -0.18 : -0.12;
        lArmPitch = -0.95;
        rArmPitch = -1.05;
        emissiveBoost = 1.8;
      } else if (phase === 'telegraph') {
        const pulse = 0.5 + 0.5 * Math.sin(elapsedSeconds * 26);
        targetPitch = -0.26;
        lArmPitch = rig.archetypeId === 'elemental_arcanist' ? -1.1 : -1.35;
        rArmPitch = rig.archetypeId === 'elemental_arcanist' ? -1.3 : -1.55;
        emissiveBoost = 2.6 + pulse * 1.6;
      } else if (phase === 'active') {
        targetPitch = 0.34;
        lArmPitch = rig.archetypeId === 'arcane_stalker' ? 0.72 : 0.45;
        rArmPitch = 0.88;
        emissiveBoost = 3.2;
      } else if (phase === 'recovery') {
        targetPitch = 0.14;
        lArmPitch = 0.15;
        rArmPitch = 0.22;
        emissiveBoost = 0.9;
      }

      // Hit stagger tilt
      if (enemy.staggerTimer > 0) {
        targetPitch -= (enemy.staggerTimer / 0.28) * 0.32;
      }

      // Stunned sway / frozen stillness
      if (state === 'stunned') {
        rig.bodyPivot.rotation.z = Math.sin(elapsedSeconds * 16) * 0.14;
        targetPitch = -0.1;
      } else if (state === 'frozen') {
        rig.bodyPivot.rotation.z = 0;
        lArmPitch = -0.25;
        rArmPitch = -0.25;
      } else {
        rig.bodyPivot.rotation.z = 0;
      }

      rig.bodyPivot.rotation.x = targetPitch;
      rig.leftArm.rotation.x = lArmPitch;
      rig.rightArm.rotation.x = rArmPitch;

      // Rotating arcanist orb scales up while charging cast
      if (rig.orbMesh) {
        rig.orbMesh.rotation.y = elapsedSeconds * (phase === 'telegraph' ? 8 : 2.6);
        rig.orbMesh.rotation.x = elapsedSeconds * 1.8;
        const orbScale = phase === 'telegraph' ? 0.25 : phase === 'active' ? 0.28 : 0.16;
        rig.orbMesh.scale.setScalar(orbScale);
      }

      // Void Warden shield shell visibility & pulse
      const shieldVal = enemy.damage.shields.getTotal();
      if (rig.shieldShell && rig.shieldMat) {
        if (shieldVal > 0.5) {
          rig.shieldShell.visible = true;
          const shieldPulse = 0.5 + 0.5 * Math.sin(elapsedSeconds * 4.5);
          rig.shieldMat.opacity = 0.18 + shieldPulse * 0.1;
          rig.shieldShell.rotation.y = elapsedSeconds * 0.65;
        } else {
          rig.shieldShell.visible = false;
        }
      }

      // Material tint priority: hit flash -> frozen -> stunned -> burning -> telegraph -> base
      const isBurning = enemy.target.statusEffects.some(
        (fx) => fx.type === 'burn' && fx.remainingSeconds > 0,
      );
      if (enemy.target.hitFlashTimer > 0) {
        rig.bodyMat.color.setHex(0xffe6cf);
        rig.accentMat.emissiveIntensity = 3.2;
      } else if (state === 'frozen') {
        rig.bodyMat.color.setHex(0x7fd8ff);
        rig.accentMat.color.setHex(0x7dd3fc);
        rig.accentMat.emissive.setHex(0x38bdf8);
        rig.accentMat.emissiveIntensity = 1.4;
      } else if (state === 'stunned') {
        rig.bodyMat.color.setHex(rig.baseBodyHex);
        rig.accentMat.color.setHex(0xfacc15);
        rig.accentMat.emissive.setHex(0xfacc15);
        rig.accentMat.emissiveIntensity = 1.8 + Math.sin(elapsedSeconds * 24) * 0.6;
      } else if (isBurning) {
        rig.bodyMat.color.setHex(0x7a3420);
        rig.accentMat.color.setHex(0xff7a2f);
        rig.accentMat.emissive.setHex(0xff4d00);
        rig.accentMat.emissiveIntensity = 2.0 + Math.sin(elapsedSeconds * 18) * 0.5;
      } else {
        rig.bodyMat.color.setHex(rig.baseBodyHex);
        rig.accentMat.color.setHex(rig.baseAccentHex);
        rig.accentMat.emissive.setHex(phase === 'telegraph' ? 0xffdf7a : rig.baseAccentHex);
        rig.accentMat.emissiveIntensity = emissiveBoost;
      }

      // Ground halo ring highlights telegraphing or CC statuses cleanly
      if (phase === 'telegraph') {
        rig.haloMat.color.setHex(0xffd166);
        rig.haloMat.opacity = 0.72;
      } else if (state === 'frozen') {
        rig.haloMat.color.setHex(0x7dd3fc);
        rig.haloMat.opacity = 0.68;
      } else if (state === 'stunned') {
        rig.haloMat.color.setHex(0xfacc15);
        rig.haloMat.opacity = 0.68;
      } else if (isBurning) {
        rig.haloMat.color.setHex(0xff6b2b);
        rig.haloMat.opacity = 0.62;
      } else if (shieldVal > 0.5) {
        rig.haloMat.color.setHex(0xb774ff);
        rig.haloMat.opacity = 0.5;
      } else {
        rig.haloMat.opacity = 0;
      }
    }

    // Remove disposed / cleaned-up enemy rigs
    for (const [id, rig] of rigs.entries()) {
      if (!activeIdsScratch.has(id)) {
        disposeRig(rig);
        rigs.delete(id);
      }
    }

    // 2) Sync pooled enemy projectile visuals
    for (let i = 0; i < projSlots.length; i++) {
      const slot = projSlots[i];
      const proj = projectiles[i];
      if (!proj || !proj.active) {
        slot.group.visible = false;
        continue;
      }
      slot.group.visible = true;
      slot.group.position.set(proj.position.x, proj.position.y, proj.position.z);
      const col = ELEMENT_HEX[proj.element] ?? 0xff6b2b;
      slot.shellMat.color.setHex(col);
      const scale = Math.max(0.7, proj.radius / 0.34) * (0.94 + Math.sin(elapsedSeconds * 18 + i) * 0.12);
      slot.group.scale.setScalar(scale);
    }

    // 3) Sync pooled area attack telegraph ground rings
    for (let i = 0; i < telegraphSlots.length; i++) {
      const slot = telegraphSlots[i];
      const tg = telegraphs[i];
      if (!tg) {
        slot.group.visible = false;
        continue;
      }
      slot.group.visible = true;
      slot.group.position.set(tg.center.x, tg.center.y, tg.center.z);
      slot.group.scale.setScalar(tg.radius);
      const col = ELEMENT_HEX[tg.element] ?? 0xa855f7;
      slot.ringMat.color.setHex(col);
      slot.fillMat.color.setHex(col);
      const total = Math.max(0.1, tg.telegraphSeconds + tg.activeSeconds);
      const progress = Math.min(1, tg.elapsedSeconds / total);
      const burst = tg.elapsedSeconds >= tg.telegraphSeconds;
      slot.ringMat.opacity = burst ? 0.95 * (1 - progress * 0.5) : 0.78;
      slot.fillMat.opacity = burst ? 0.58 * (1 - (progress - 0.3) * 0.7) : 0.18 + progress * 0.32;
    }
  };

  const dispose = (): void => {
    for (const rig of rigs.values()) {
      disposeRig(rig);
    }
    rigs.clear();

    for (const slot of projSlots) {
      slot.coreMat.dispose();
      slot.shellMat.dispose();
    }
    for (const slot of telegraphSlots) {
      slot.ringMat.dispose();
      slot.fillMat.dispose();
    }
    shadowMat.dispose();

    Object.values(geos).forEach((g) => g.dispose());
    group.parent?.remove(group);
  };

  return { group, update, dispose };
}
