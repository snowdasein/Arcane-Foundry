import * as THREE from 'three';
import type { CombatDamageElement } from '../combat/DamageTypes';
import type { BossEntity } from './BossEntity';
import { BOSS_PROJECTILE_POOL_SIZE } from './BossEncounterManager';
import { MAX_ACTIVE_BOSS_TELEGRAPHS } from './BossTelegraphSystem';
import type { BossId, BossProjectileState, BossTelegraphState } from './BossTypes';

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

interface BossRig {
  bossId: BossId;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  head: THREE.Group;
  coreMesh: THREE.Mesh;
  coreMat: THREE.MeshStandardMaterial;
  shieldShell?: THREE.Mesh;
  shieldMat?: THREE.MeshBasicMaterial;
  leftCoreDoor?: THREE.Group;
  rightCoreDoor?: THREE.Group;
  haloRingOuter?: THREE.Mesh;
  haloRingInner?: THREE.Mesh;
  floatingCrystals?: THREE.Mesh[];
  auraRing: THREE.Mesh;
  auraMat: THREE.MeshBasicMaterial;
  bodyMat: THREE.MeshStandardMaterial;
  secondaryMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  visorMat: THREE.MeshBasicMaterial;
  baseBodyHex: number;
  baseAccentHex: number;
  baseCoreHex: number;
  basePivotY: number;
}

interface BossProjectileSlot {
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  shellMat: THREE.MeshBasicMaterial;
}

interface BossTelegraphSlot {
  zoneGroup: THREE.Group;
  zoneRingMat: THREE.MeshBasicMaterial;
  zoneFillMat: THREE.MeshBasicMaterial;
  waveGroup: THREE.Group;
  waveRingMesh: THREE.Mesh;
  waveRingMat: THREE.MeshBasicMaterial;
  beamGroup: THREE.Group;
  beamCoreMesh: THREE.Mesh;
  beamCoreMat: THREE.MeshBasicMaterial;
  beamOuterMesh: THREE.Mesh;
  beamOuterMat: THREE.MeshBasicMaterial;
}

export interface BossVisualsHandle {
  group: THREE.Group;
  update(
    elapsedSeconds: number,
    boss: BossEntity | null,
    projectiles: readonly BossProjectileState[],
    telegraphs: readonly BossTelegraphState[],
  ): void;
  dispose(): void;
}

function buildSharedGeometries() {
  const shadow = new THREE.PlaneGeometry(3.8, 3.8);
  shadow.rotateX(-Math.PI / 2);

  const aura = new THREE.TorusGeometry(2.05, 0.08, 8, 40);
  aura.rotateX(Math.PI / 2);

  const zoneRing = new THREE.RingGeometry(0.86, 1.0, 44);
  zoneRing.rotateX(-Math.PI / 2);

  const zoneFill = new THREE.CircleGeometry(0.88, 40);
  zoneFill.rotateX(-Math.PI / 2);

  const waveRing = new THREE.TorusGeometry(1.0, 0.16, 8, 48);
  waveRing.rotateX(Math.PI / 2);

  const beamCyl = new THREE.CylinderGeometry(1.0, 1.0, 1.0, 12, 1, true);
  beamCyl.rotateX(Math.PI / 2);
  beamCyl.translate(0, 0, 0.5);

  return {
    shadow,
    aura,
    zoneRing,
    zoneFill,
    waveRing,
    beamCyl,
    box: new THREE.BoxGeometry(1, 1, 1),
    octa: new THREE.OctahedronGeometry(1, 0),
    dodeca: new THREE.DodecahedronGeometry(1, 0),
    cone: new THREE.ConeGeometry(1, 1, 7),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 10),
    sphere: new THREE.SphereGeometry(1, 16, 12),
    ring: new THREE.TorusGeometry(1, 0.055, 8, 36),
    projCore: new THREE.SphereGeometry(0.28, 10, 8),
    projShell: new THREE.SphereGeometry(0.42, 10, 8),
  };
}

type SharedGeos = ReturnType<typeof buildSharedGeometries>;

function createBaseMaterials(boss: BossEntity) {
  const cfg = boss.config;
  const bodyMat = new THREE.MeshStandardMaterial({
    color: cfg.bodyHex,
    roughness: 0.44,
    metalness: 0.52,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: cfg.secondaryHex,
    roughness: 0.36,
    metalness: 0.62,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: cfg.accentHex,
    emissive: new THREE.Color(cfg.accentHex),
    emissiveIntensity: 1.15,
    roughness: 0.22,
    metalness: 0.32,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: cfg.coreHex,
    emissive: new THREE.Color(cfg.coreHex),
    emissiveIntensity: 1.6,
    roughness: 0.14,
    metalness: 0.25,
  });
  const visorMat = new THREE.MeshBasicMaterial({ color: cfg.coreHex });
  const auraMat = new THREE.MeshBasicMaterial({
    color: cfg.accentHex,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
  });
  return { bodyMat, secondaryMat, accentMat, coreMat, visorMat, auraMat };
}

function createEmberTyrantRig(
  boss: BossEntity,
  geos: SharedGeos,
  shadowMat: THREE.MeshBasicMaterial,
): BossRig {
  const cfg = boss.config;
  const mats = createBaseMaterials(boss);
  const root = new THREE.Group();
  root.name = 'boss_ember_tyrant';

  const shadow = new THREE.Mesh(geos.shadow, shadowMat);
  shadow.position.y = 0.03;
  shadow.scale.set(1.12, 1, 1.12);
  root.add(shadow);

  const auraRing = new THREE.Mesh(geos.aura, mats.auraMat);
  auraRing.position.y = 0.06;
  root.add(auraRing);

  const bodyPivot = new THREE.Group();
  const basePivotY = 1.65;
  bodyPivot.position.y = basePivotY;
  root.add(bodyPivot);

  // Hulking volcanic chest & furnace waist
  const waist = new THREE.Mesh(geos.cyl, mats.secondaryMat);
  waist.scale.set(0.72, 0.72, 0.56);
  waist.position.y = 0.02;
  waist.castShadow = true;
  bodyPivot.add(waist);

  const torso = new THREE.Mesh(geos.box, mats.bodyMat);
  torso.scale.set(1.92, 1.38, 1.18);
  torso.position.y = 0.92;
  torso.castShadow = true;
  bodyPivot.add(torso);

  // Glowing molten furnace core inside chest ribs
  const coreMesh = new THREE.Mesh(geos.octa, mats.coreMat);
  coreMesh.scale.set(0.46, 0.52, 0.38);
  coreMesh.position.set(0, 0.96, 0.58);
  bodyPivot.add(coreMesh);

  // Shoulder lava vents / spiked pauldrons
  for (const side of [-1, 1]) {
    const pauldron = new THREE.Mesh(geos.dodeca, mats.secondaryMat);
    pauldron.scale.set(0.56, 0.52, 0.62);
    pauldron.position.set(side * 1.18, 1.48, 0.0);
    pauldron.castShadow = true;
    bodyPivot.add(pauldron);

    const vent = new THREE.Mesh(geos.cone, mats.accentMat);
    vent.scale.set(0.18, 0.72, 0.18);
    vent.position.set(side * 1.18, 1.98, -0.05);
    vent.rotation.z = -side * 0.28;
    bodyPivot.add(vent);
  }

  // Horned molten crown head
  const head = new THREE.Group();
  head.position.set(0, 1.88, 0.24);
  const skull = new THREE.Mesh(geos.box, mats.bodyMat);
  skull.scale.set(0.76, 0.64, 0.78);
  skull.castShadow = true;
  head.add(skull);

  const visor = new THREE.Mesh(geos.box, mats.visorMat);
  visor.scale.set(0.58, 0.12, 0.08);
  visor.position.set(0, 0.05, 0.39);
  head.add(visor);

  for (const side of [-1, 1]) {
    const horn = new THREE.Mesh(geos.cone, mats.accentMat);
    horn.scale.set(0.14, 0.88, 0.14);
    horn.position.set(side * 0.42, 0.46, -0.06);
    horn.rotation.z = -side * 0.42;
    horn.rotation.x = -0.22;
    head.add(horn);
  }
  const crest = new THREE.Mesh(geos.cone, mats.coreMat);
  crest.scale.set(0.14, 0.55, 0.14);
  crest.position.set(0, 0.55, 0.04);
  head.add(crest);
  bodyPivot.add(head);

  // Massive lava-gauntlet arms facing +Z
  const buildArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 1.32, 1.24, 0.1);
    const upper = new THREE.Mesh(geos.box, mats.bodyMat);
    upper.scale.set(0.46, 0.98, 0.48);
    upper.position.set(0, -0.42, 0.06);
    upper.castShadow = true;
    arm.add(upper);

    const gauntlet = new THREE.Mesh(geos.box, mats.secondaryMat);
    gauntlet.scale.set(0.58, 0.82, 0.68);
    gauntlet.position.set(0, -1.06, 0.24);
    gauntlet.castShadow = true;
    arm.add(gauntlet);

    const blade = new THREE.Mesh(geos.cone, mats.accentMat);
    blade.scale.set(0.22, 0.95, 0.22);
    blade.rotation.x = Math.PI * 0.46;
    blade.position.set(0, -1.16, 0.86);
    arm.add(blade);
    return arm;
  };
  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);
  bodyPivot.add(leftArm, rightArm);

  // Heavy obsidian legs
  const buildLeg = (side: -1 | 1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.52, -0.22, 0);
    const thigh = new THREE.Mesh(geos.box, mats.bodyMat);
    thigh.scale.set(0.46, 0.82, 0.52);
    thigh.position.y = -0.35;
    thigh.castShadow = true;
    leg.add(thigh);
    const boot = new THREE.Mesh(geos.box, mats.secondaryMat);
    boot.scale.set(0.56, 0.66, 0.68);
    boot.position.set(0, -1.05, 0.08);
    boot.castShadow = true;
    leg.add(boot);
    return leg;
  };
  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);
  bodyPivot.add(leftLeg, rightLeg);

  return {
    bossId: cfg.id,
    root,
    bodyPivot,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    head,
    coreMesh,
    auraRing,
    ...mats,
    baseBodyHex: cfg.bodyHex,
    baseAccentHex: cfg.accentHex,
    baseCoreHex: cfg.coreHex,
    basePivotY,
  };
}

function createAbyssalArchonRig(
  boss: BossEntity,
  geos: SharedGeos,
  shadowMat: THREE.MeshBasicMaterial,
): BossRig {
  const cfg = boss.config;
  const mats = createBaseMaterials(boss);
  const root = new THREE.Group();
  root.name = 'boss_abyssal_archon';

  const shadow = new THREE.Mesh(geos.shadow, shadowMat);
  shadow.position.y = 0.03;
  shadow.scale.set(0.95, 1, 0.95);
  root.add(shadow);

  const auraRing = new THREE.Mesh(geos.aura, mats.auraMat);
  auraRing.position.y = 0.06;
  auraRing.scale.setScalar(0.92);
  root.add(auraRing);

  const bodyPivot = new THREE.Group();
  const basePivotY = 1.9;
  bodyPivot.position.y = basePivotY;
  root.add(bodyPivot);

  // Flowing levitating obsidian mantle / lower robe
  const robe = new THREE.Mesh(geos.cone, mats.bodyMat);
  robe.scale.set(1.05, 2.05, 0.95);
  robe.position.y = -0.35;
  robe.castShadow = true;
  bodyPivot.add(robe);

  const chest = new THREE.Mesh(geos.box, mats.bodyMat);
  chest.scale.set(1.16, 1.12, 0.68);
  chest.position.y = 0.78;
  chest.castShadow = true;
  bodyPivot.add(chest);

  const collar = new THREE.Mesh(geos.cyl, mats.secondaryMat);
  collar.scale.set(0.86, 0.24, 0.72);
  collar.position.y = 1.38;
  bodyPivot.add(collar);

  const coreMesh = new THREE.Mesh(geos.octa, mats.coreMat);
  coreMesh.scale.set(0.36, 0.56, 0.26);
  coreMesh.position.set(0, 0.85, 0.42);
  bodyPivot.add(coreMesh);

  // Counter-rotating arcane astrolabe halos behind shoulders
  const haloRingOuter = new THREE.Mesh(geos.ring, mats.accentMat);
  haloRingOuter.scale.setScalar(1.65);
  haloRingOuter.position.set(0, 1.08, -0.36);
  bodyPivot.add(haloRingOuter);

  const haloRingInner = new THREE.Mesh(geos.ring, mats.secondaryMat);
  haloRingInner.scale.setScalar(1.18);
  haloRingInner.position.set(0, 1.08, -0.36);
  bodyPivot.add(haloRingInner);

  // Three levitating elemental crystals orbiting torso
  const floatingCrystals: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(geos.octa, mats.accentMat);
    c.scale.set(0.2, 0.38, 0.2);
    bodyPivot.add(c);
    floatingCrystals.push(c);
  }

  // Horned astral crown head
  const head = new THREE.Group();
  head.position.set(0, 1.78, 0.08);
  const helm = new THREE.Mesh(geos.octa, mats.bodyMat);
  helm.scale.set(0.46, 0.56, 0.44);
  helm.castShadow = true;
  head.add(helm);

  const visor = new THREE.Mesh(geos.box, mats.visorMat);
  visor.scale.set(0.48, 0.09, 0.08);
  visor.position.set(0, 0.02, 0.34);
  head.add(visor);

  for (let i = -1; i <= 1; i++) {
    const spire = new THREE.Mesh(geos.cone, mats.coreMat);
    spire.scale.set(0.08, i === 0 ? 0.68 : 0.48, 0.08);
    spire.position.set(i * 0.28, 0.52, -0.05);
    spire.rotation.z = -i * 0.24;
    head.add(spire);
  }
  bodyPivot.add(head);

  // Articulated casting arms
  const buildCastArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.88, 1.12, 0.08);
    const sleeve = new THREE.Mesh(geos.cone, mats.secondaryMat);
    sleeve.scale.set(0.32, 1.05, 0.32);
    sleeve.rotation.x = Math.PI * 0.55;
    sleeve.position.set(0, -0.18, 0.42);
    sleeve.castShadow = true;
    arm.add(sleeve);

    const orb = new THREE.Mesh(geos.octa, mats.coreMat);
    orb.scale.setScalar(0.2);
    orb.position.set(0, -0.22, 0.96);
    arm.add(orb);
    return arm;
  };
  const leftArm = buildCastArm(-1);
  const rightArm = buildCastArm(1);
  bodyPivot.add(leftArm, rightArm);

  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  bodyPivot.add(leftLeg, rightLeg);

  // Translucent spherical Astral Barrier shield shell
  const shieldMat = new THREE.MeshBasicMaterial({
    color: 0x5ae6ff,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const shieldShell = new THREE.Mesh(geos.sphere, shieldMat);
  shieldShell.scale.set(2.15, 2.55, 2.15);
  shieldShell.position.y = 0.72;
  shieldShell.visible = false;
  bodyPivot.add(shieldShell);

  return {
    bossId: cfg.id,
    root,
    bodyPivot,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    head,
    coreMesh,
    shieldShell,
    shieldMat,
    haloRingOuter,
    haloRingInner,
    floatingCrystals,
    auraRing,
    ...mats,
    baseBodyHex: cfg.bodyHex,
    baseAccentHex: cfg.accentHex,
    baseCoreHex: cfg.coreHex,
    basePivotY,
  };
}

function createVoidColossusRig(
  boss: BossEntity,
  geos: SharedGeos,
  shadowMat: THREE.MeshBasicMaterial,
): BossRig {
  const cfg = boss.config;
  const mats = createBaseMaterials(boss);
  const root = new THREE.Group();
  root.name = 'boss_void_colossus';

  const shadow = new THREE.Mesh(geos.shadow, shadowMat);
  shadow.position.y = 0.03;
  shadow.scale.set(1.26, 1, 1.26);
  root.add(shadow);

  const auraRing = new THREE.Mesh(geos.aura, mats.auraMat);
  auraRing.position.y = 0.06;
  auraRing.scale.setScalar(1.16);
  root.add(auraRing);

  const bodyPivot = new THREE.Group();
  const basePivotY = 1.85;
  bodyPivot.position.y = basePivotY;
  root.add(bodyPivot);

  // Massive armored titan chassis
  const pelvis = new THREE.Mesh(geos.box, mats.secondaryMat);
  pelvis.scale.set(1.36, 0.56, 0.96);
  pelvis.position.y = -0.05;
  pelvis.castShadow = true;
  bodyPivot.add(pelvis);

  const torso = new THREE.Mesh(geos.box, mats.bodyMat);
  torso.scale.set(2.15, 1.56, 1.32);
  torso.position.y = 0.98;
  torso.castShadow = true;
  bodyPivot.add(torso);

  // Inner bright Void Core revealed when armor doors swing open!
  const coreMesh = new THREE.Mesh(geos.octa, mats.coreMat);
  coreMesh.scale.set(0.48, 0.62, 0.36);
  coreMesh.position.set(0, 0.98, 0.64);
  bodyPivot.add(coreMesh);

  // Articulated chest armor doors (hinged at outer sides, swing open on coreExposed)
  const leftCoreDoor = new THREE.Group();
  leftCoreDoor.position.set(-0.62, 0.98, 0.69);
  const lDoorMesh = new THREE.Mesh(geos.box, mats.secondaryMat);
  lDoorMesh.scale.set(0.62, 0.98, 0.22);
  lDoorMesh.position.set(0.3, 0, 0);
  lDoorMesh.castShadow = true;
  leftCoreDoor.add(lDoorMesh);
  bodyPivot.add(leftCoreDoor);

  const rightCoreDoor = new THREE.Group();
  rightCoreDoor.position.set(0.62, 0.98, 0.69);
  const rDoorMesh = new THREE.Mesh(geos.box, mats.secondaryMat);
  rDoorMesh.scale.set(0.62, 0.98, 0.22);
  rDoorMesh.position.set(-0.3, 0, 0);
  rDoorMesh.castShadow = true;
  rightCoreDoor.add(rDoorMesh);
  bodyPivot.add(rightCoreDoor);

  // Floating bastion shoulder pauldrons
  for (const side of [-1, 1]) {
    const p = new THREE.Mesh(geos.box, mats.secondaryMat);
    p.scale.set(0.84, 0.66, 1.16);
    p.position.set(side * 1.44, 1.62, 0);
    p.rotation.z = -side * 0.24;
    p.castShadow = true;
    bodyPivot.add(p);

    const trim = new THREE.Mesh(geos.box, mats.accentMat);
    trim.scale.set(0.18, 0.14, 1.2);
    trim.position.set(side * 1.44, 1.98, 0);
    bodyPivot.add(trim);
  }

  // Helmeted citadel head
  const head = new THREE.Group();
  head.position.set(0, 2.02, 0.16);
  const helm = new THREE.Mesh(geos.box, mats.bodyMat);
  helm.scale.set(0.78, 0.68, 0.8);
  helm.castShadow = true;
  head.add(helm);
  const visor = new THREE.Mesh(geos.box, mats.visorMat);
  visor.scale.set(0.56, 0.12, 0.08);
  visor.position.set(0, 0.02, 0.41);
  head.add(visor);
  for (const side of [-1, 1]) {
    const horn = new THREE.Mesh(geos.cone, mats.accentMat);
    horn.scale.set(0.12, 0.66, 0.12);
    horn.position.set(side * 0.36, 0.56, 0);
    horn.rotation.z = -side * 0.22;
    head.add(horn);
  }
  bodyPivot.add(head);

  // Left arm: Bastion Shield Bracer
  const leftArm = new THREE.Group();
  leftArm.position.set(-1.45, 1.26, 0.08);
  const lUpper = new THREE.Mesh(geos.box, mats.bodyMat);
  lUpper.scale.set(0.54, 1.12, 0.56);
  lUpper.position.set(0, -0.52, 0.12);
  lUpper.castShadow = true;
  leftArm.add(lUpper);
  const bracer = new THREE.Mesh(geos.box, mats.secondaryMat);
  bracer.scale.set(0.28, 1.38, 1.12);
  bracer.position.set(-0.34, -0.78, 0.48);
  bracer.castShadow = true;
  leftArm.add(bracer);
  bodyPivot.add(leftArm);

  // Right arm: Giant Void Maul
  const rightArm = new THREE.Group();
  rightArm.position.set(1.45, 1.26, 0.08);
  const rUpper = new THREE.Mesh(geos.box, mats.bodyMat);
  rUpper.scale.set(0.54, 1.12, 0.56);
  rUpper.position.set(0, -0.52, 0.12);
  rUpper.castShadow = true;
  rightArm.add(rUpper);
  const shaft = new THREE.Mesh(geos.cyl, mats.secondaryMat);
  shaft.scale.set(0.09, 2.25, 0.09);
  shaft.rotation.x = Math.PI * 0.46;
  shaft.position.set(0, -1.04, 0.92);
  rightArm.add(shaft);
  const hammerHead = new THREE.Mesh(geos.box, mats.accentMat);
  hammerHead.scale.set(0.76, 0.68, 0.94);
  hammerHead.position.set(0, -1.12, 1.98);
  hammerHead.castShadow = true;
  rightArm.add(hammerHead);
  bodyPivot.add(rightArm);

  // Heavy greaves
  const buildLeg = (side: -1 | 1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.56, -0.28, 0);
    const greave = new THREE.Mesh(geos.box, mats.bodyMat);
    greave.scale.set(0.58, 1.48, 0.68);
    greave.position.y = -0.72;
    greave.castShadow = true;
    leg.add(greave);
    const knee = new THREE.Mesh(geos.box, mats.accentMat);
    knee.scale.set(0.42, 0.24, 0.16);
    knee.position.set(0, -0.45, 0.34);
    leg.add(knee);
    return leg;
  };
  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);
  bodyPivot.add(leftLeg, rightLeg);

  // Translucent Bastion Ward shield shell
  const shieldMat = new THREE.MeshBasicMaterial({
    color: 0xb774ff,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const shieldShell = new THREE.Mesh(geos.sphere, shieldMat);
  shieldShell.scale.set(2.45, 2.68, 2.45);
  shieldShell.position.y = 0.78;
  shieldShell.visible = false;
  bodyPivot.add(shieldShell);

  return {
    bossId: cfg.id,
    root,
    bodyPivot,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    head,
    coreMesh,
    shieldShell,
    shieldMat,
    leftCoreDoor,
    rightCoreDoor,
    auraRing,
    ...mats,
    baseBodyHex: cfg.bodyHex,
    baseAccentHex: cfg.accentHex,
    baseCoreHex: cfg.coreHex,
    basePivotY,
  };
}

function disposeRig(rig: BossRig): void {
  rig.bodyMat.dispose();
  rig.secondaryMat.dispose();
  rig.accentMat.dispose();
  rig.coreMat.dispose();
  rig.visorMat.dispose();
  rig.auraMat.dispose();
  rig.shieldMat?.dispose();
  rig.root.parent?.remove(rig.root);
}

/**
 * Procedural articulated 3D renderer for all three Phase 8 bosses,
 * pooled boss projectiles, ground zones/hazards, expanding shockwave rings, and aimed beams.
 */
export function createBossVisuals(contactShadowTex: THREE.Texture): BossVisualsHandle {
  const group = new THREE.Group();
  group.name = 'boss_visuals_group';

  const geos = buildSharedGeometries();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });

  let activeRig: BossRig | null = null;

  // Pooled projectile meshes
  const projGroup = new THREE.Group();
  projGroup.name = 'boss_projectiles_pool';
  group.add(projGroup);
  const projSlots: BossProjectileSlot[] = [];
  for (let i = 0; i < BOSS_PROJECTILE_POOL_SIZE; i++) {
    const pg = new THREE.Group();
    pg.visible = false;
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const shellMat = new THREE.MeshBasicMaterial({
      color: 0xff6b2b,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const core = new THREE.Mesh(geos.projCore, coreMat);
    const shell = new THREE.Mesh(geos.projShell, shellMat);
    pg.add(core, shell);
    projGroup.add(pg);
    projSlots.push({ group: pg, coreMat, shellMat });
  }

  // Pooled telegraph/hazard/wave/beam slots
  const telegraphGroup = new THREE.Group();
  telegraphGroup.name = 'boss_telegraphs_pool';
  group.add(telegraphGroup);
  const telegraphSlots: BossTelegraphSlot[] = [];
  for (let i = 0; i < MAX_ACTIVE_BOSS_TELEGRAPHS; i++) {
    // Zone / hazard disc
    const zoneGroup = new THREE.Group();
    zoneGroup.visible = false;
    const zoneRingMat = new THREE.MeshBasicMaterial({
      color: 0xff6b2b,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const zoneFillMat = new THREE.MeshBasicMaterial({
      color: 0xff6b2b,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
    });
    const zoneRingMesh = new THREE.Mesh(geos.zoneRing, zoneRingMat);
    const zoneFillMesh = new THREE.Mesh(geos.zoneFill, zoneFillMat);
    zoneRingMesh.position.y = 0.05;
    zoneFillMesh.position.y = 0.04;
    zoneGroup.add(zoneFillMesh, zoneRingMesh);

    // Expanding shockwave torus ring
    const waveGroup = new THREE.Group();
    waveGroup.visible = false;
    const waveRingMat = new THREE.MeshBasicMaterial({
      color: 0xff6b2b,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const waveRingMesh = new THREE.Mesh(geos.waveRing, waveRingMat);
    waveRingMesh.position.y = 0.28;
    waveGroup.add(waveRingMesh);

    // Aimed beam telegraph / laser cylinder
    const beamGroup = new THREE.Group();
    beamGroup.visible = false;
    const beamCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beamOuterMat = new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beamCoreMesh = new THREE.Mesh(geos.beamCyl, beamCoreMat);
    const beamOuterMesh = new THREE.Mesh(geos.beamCyl, beamOuterMat);
    beamGroup.add(beamOuterMesh, beamCoreMesh);

    telegraphGroup.add(zoneGroup, waveGroup, beamGroup);
    telegraphSlots.push({
      zoneGroup,
      zoneRingMat,
      zoneFillMat,
      waveGroup,
      waveRingMesh,
      waveRingMat,
      beamGroup,
      beamCoreMesh,
      beamCoreMat,
      beamOuterMesh,
      beamOuterMat,
    });
  }

  const update = (
    elapsedSeconds: number,
    boss: BossEntity | null,
    projectiles: readonly BossProjectileState[],
    telegraphs: readonly BossTelegraphState[],
  ): void => {
    // 1) Sync Boss Rig
    if (!boss) {
      if (activeRig) {
        disposeRig(activeRig);
        activeRig = null;
      }
    } else {
      if (!activeRig || activeRig.bossId !== boss.config.id) {
        if (activeRig) disposeRig(activeRig);
        if (boss.config.id === 'ember_tyrant') {
          activeRig = createEmberTyrantRig(boss, geos, shadowMat);
        } else if (boss.config.id === 'abyssal_archon') {
          activeRig = createAbyssalArchonRig(boss, geos, shadowMat);
        } else {
          activeRig = createVoidColossusRig(boss, geos, shadowMat);
        }
        group.add(activeRig.root);
      }

      const rig = activeRig;
      rig.root.position.set(boss.position.x, boss.position.y, boss.position.z);
      rig.root.rotation.y = boss.yaw;

      const state = boss.fsm.getState();
      const atkPhase = boss.attacks.getPhase();
      const anim = boss.animPhase;
      const moveWeight = Math.min(1, boss.speed / 2.2);
      const isEnraged = boss.phases.isEnraged();
      const isTransitioning = boss.transition.isActive();
      const coreOpen = boss.abilities.isCoreExposed();
      const shieldVal = boss.shields.getTotal();

      // Death sequence: collapse & sink
      if (!boss.isAlive() || state === 'defeated' || state === 'dead') {
        const deathT = Math.min(1, boss.deathElapsedSeconds / 1.15);
        const sinkT = Math.min(1, Math.max(0, (boss.deathElapsedSeconds - 0.9) / 1.1));
        rig.bodyPivot.rotation.x = -deathT * 1.12;
        rig.bodyPivot.position.y = rig.basePivotY * (1 - deathT * 0.65) - sinkT * 0.8;
        rig.root.scale.setScalar(Math.max(0.08, 1 - sinkT * 0.65));
        rig.auraMat.opacity = 0;
        if (rig.shieldShell) rig.shieldShell.visible = false;
        rig.accentMat.emissiveIntensity = 0.2 * (1 - deathT);
        rig.coreMat.emissiveIntensity = 0.2 * (1 - deathT);
      } else {
        rig.root.scale.setScalar(1);

        // Idle hover / stride
        if (rig.bossId === 'abyssal_archon') {
          rig.bodyPivot.position.y = rig.basePivotY + Math.sin(elapsedSeconds * 2.4) * 0.18;
          if (rig.haloRingOuter && rig.haloRingInner) {
            rig.haloRingOuter.rotation.z = elapsedSeconds * (isEnraged ? 1.8 : 0.75);
            rig.haloRingOuter.rotation.y = elapsedSeconds * 0.35;
            rig.haloRingInner.rotation.z = -elapsedSeconds * (isEnraged ? 2.4 : 1.05);
            rig.haloRingInner.rotation.x = elapsedSeconds * 0.45;
          }
          if (rig.floatingCrystals) {
            for (let i = 0; i < rig.floatingCrystals.length; i++) {
              const a = elapsedSeconds * 1.6 + (i * Math.PI * 2) / rig.floatingCrystals.length;
              rig.floatingCrystals[i].position.set(
                Math.cos(a) * 1.55,
                0.75 + Math.sin(elapsedSeconds * 3.1 + i * 2) * 0.22,
                Math.sin(a) * 1.55,
              );
              rig.floatingCrystals[i].rotation.y = a;
            }
          }
        } else {
          rig.bodyPivot.position.y =
            rig.basePivotY + Math.abs(Math.sin(anim)) * 0.08 * moveWeight + Math.sin(elapsedSeconds * 2.2) * 0.03;
          const stride = rig.bossId === 'void_colossus' ? 0.34 : 0.45;
          rig.leftLeg.rotation.x = Math.sin(anim) * stride * moveWeight;
          rig.rightLeg.rotation.x = -Math.sin(anim) * stride * moveWeight;
        }

        // Core doors swing open physically on Void Colossus when coreExposed
        if (rig.leftCoreDoor && rig.rightCoreDoor) {
          const targetAngle = coreOpen ? -1.18 : 0;
          rig.leftCoreDoor.rotation.y += (targetAngle - rig.leftCoreDoor.rotation.y) * 0.18;
          rig.rightCoreDoor.rotation.y += (-targetAngle - rig.rightCoreDoor.rotation.y) * 0.18;
        }

        // Core pulse
        const coreScaleBase = coreOpen ? 1.25 : 1.0;
        const corePulse = coreScaleBase * (0.94 + Math.sin(elapsedSeconds * (coreOpen ? 12 : 4)) * 0.1);
        rig.coreMesh.scale.set(
          (rig.bossId === 'ember_tyrant' ? 0.46 : rig.bossId === 'void_colossus' ? 0.48 : 0.36) * corePulse,
          (rig.bossId === 'ember_tyrant' ? 0.52 : rig.bossId === 'void_colossus' ? 0.62 : 0.56) * corePulse,
          0.36 * corePulse,
        );

        // Pose choreography by FSM / Attack Phase
        let targetPitch = 0;
        let targetRoll = 0;
        let lArmPitch = -Math.sin(anim) * 0.22 * moveWeight;
        let rArmPitch = Math.sin(anim) * 0.22 * moveWeight;
        let emissiveBoost = isEnraged ? 2.1 : 1.15;

        if (state === 'intro') {
          targetPitch = -0.22;
          lArmPitch = -1.25;
          rArmPitch = -1.25;
          emissiveBoost = 2.4;
          rig.bodyPivot.position.y += 0.22 * Math.sin(elapsedSeconds * 5);
        } else if (isTransitioning) {
          rig.bodyPivot.position.y += 0.55;
          targetPitch = -0.3;
          lArmPitch = -1.55;
          rArmPitch = -1.55;
          emissiveBoost = 3.2 + Math.sin(elapsedSeconds * 20) * 1.1;
        } else if (state === 'staggered') {
          targetPitch = 0.32;
          targetRoll = Math.sin(elapsedSeconds * 11) * 0.08;
          lArmPitch = 0.28;
          rArmPitch = 0.34;
          emissiveBoost = 0.6;
        } else if (atkPhase === 'preparation') {
          targetPitch = -0.18;
          lArmPitch = -1.05;
          rArmPitch = -1.25;
          emissiveBoost = 2.0;
        } else if (atkPhase === 'telegraph') {
          const pulse = 0.5 + 0.5 * Math.sin(elapsedSeconds * 24);
          targetPitch = -0.28;
          lArmPitch = -1.35;
          rArmPitch = -1.75;
          emissiveBoost = 2.8 + pulse * 1.6;
        } else if (atkPhase === 'active') {
          targetPitch = 0.36;
          lArmPitch = 0.55;
          rArmPitch = 0.95;
          emissiveBoost = 3.5;
        } else if (atkPhase === 'recovery') {
          targetPitch = 0.14;
          lArmPitch = 0.18;
          rArmPitch = 0.25;
          emissiveBoost = 0.95;
        }

        rig.bodyPivot.rotation.x = targetPitch;
        rig.bodyPivot.rotation.z = targetRoll;
        rig.leftArm.rotation.x = lArmPitch;
        rig.rightArm.rotation.x = rArmPitch;

        // Shield shell visibility
        if (rig.shieldShell && rig.shieldMat) {
          if (shieldVal > 0.5) {
            rig.shieldShell.visible = true;
            rig.shieldMat.opacity = 0.18 + Math.sin(elapsedSeconds * 5) * 0.07;
            rig.shieldShell.rotation.y = elapsedSeconds * 0.55;
          } else {
            rig.shieldShell.visible = false;
          }
        }

        // Material tints & flash
        if (boss.target.hitFlashTimer > 0) {
          rig.bodyMat.color.setHex(0xffe6d0);
          rig.accentMat.emissiveIntensity = 3.4;
        } else if (isTransitioning) {
          rig.bodyMat.color.setHex(rig.baseBodyHex);
          rig.accentMat.emissive.setHex(0xffffff);
          rig.accentMat.emissiveIntensity = emissiveBoost;
        } else if (coreOpen) {
          rig.bodyMat.color.setHex(rig.baseBodyHex);
          rig.coreMat.emissive.setHex(0xffe873);
          rig.coreMat.emissiveIntensity = 3.4;
          rig.accentMat.emissive.setHex(rig.baseAccentHex);
          rig.accentMat.emissiveIntensity = emissiveBoost;
        } else if (isEnraged) {
          rig.bodyMat.color.setHex(rig.baseBodyHex);
          rig.accentMat.emissive.setHex(rig.bossId === 'ember_tyrant' ? 0xff2a1f : 0xd946ef);
          rig.accentMat.emissiveIntensity = emissiveBoost;
        } else {
          rig.bodyMat.color.setHex(rig.baseBodyHex);
          rig.accentMat.emissive.setHex(atkPhase === 'telegraph' ? 0xffdf7a : rig.baseAccentHex);
          rig.accentMat.emissiveIntensity = emissiveBoost;
          rig.coreMat.emissive.setHex(rig.baseCoreHex);
          rig.coreMat.emissiveIntensity = 1.65;
        }

        // Ground aura ring
        rig.auraRing.rotation.y = elapsedSeconds * (isEnraged ? 1.4 : 0.45);
        if (isTransitioning) {
          rig.auraMat.color.setHex(0xffffff);
          rig.auraMat.opacity = 0.85;
        } else if (coreOpen || state === 'staggered') {
          rig.auraMat.color.setHex(0xfacc15);
          rig.auraMat.opacity = 0.78;
        } else if (isEnraged) {
          rig.auraMat.color.setHex(0xff3b30);
          rig.auraMat.opacity = 0.65;
        } else if (atkPhase === 'telegraph') {
          rig.auraMat.color.setHex(0xffd166);
          rig.auraMat.opacity = 0.72;
        } else {
          rig.auraMat.color.setHex(rig.baseAccentHex);
          rig.auraMat.opacity = 0.34;
        }
      }
    }

    // 2) Sync pooled boss projectiles
    for (let i = 0; i < projSlots.length; i++) {
      const slot = projSlots[i];
      const proj = projectiles[i];
      if (!proj || !proj.active) {
        slot.group.visible = false;
        continue;
      }
      slot.group.visible = true;
      slot.group.position.set(proj.position.x, proj.position.y, proj.position.z);
      slot.shellMat.color.setHex(ELEMENT_HEX[proj.element] ?? 0xff6b2b);
      const scale = Math.max(0.82, proj.radius / 0.36) * (0.94 + Math.sin(elapsedSeconds * 16 + i) * 0.12);
      slot.group.scale.setScalar(scale);
    }

    // 3) Sync pooled telegraphs: zones, hazards, waves, beams
    for (let i = 0; i < telegraphSlots.length; i++) {
      const slot = telegraphSlots[i];
      const tg = telegraphs[i];
      if (!tg) {
        slot.zoneGroup.visible = false;
        slot.waveGroup.visible = false;
        slot.beamGroup.visible = false;
        continue;
      }

      const hex = ELEMENT_HEX[tg.element] ?? 0xff6b2b;
      if (tg.kind === 'zone' || tg.kind === 'hazard') {
        slot.zoneGroup.visible = true;
        slot.waveGroup.visible = false;
        slot.beamGroup.visible = false;
        slot.zoneGroup.position.set(tg.origin.x, tg.origin.y, tg.origin.z);
        slot.zoneGroup.scale.setScalar(tg.kind === 'hazard' ? tg.maxRadius : Math.max(0.35, tg.currentRadius));
        slot.zoneRingMat.color.setHex(hex);
        slot.zoneFillMat.color.setHex(hex);
        if (tg.kind === 'hazard') {
          const pulse = 0.5 + 0.5 * Math.sin(elapsedSeconds * 9 + tg.id);
          slot.zoneRingMat.opacity = 0.72 + pulse * 0.2;
          slot.zoneFillMat.opacity = 0.3 + pulse * 0.14;
        } else {
          const progress = Math.min(1, tg.elapsedSeconds / Math.max(0.1, tg.telegraphSeconds));
          slot.zoneRingMat.opacity = 0.85;
          slot.zoneFillMat.opacity = 0.16 + progress * 0.34;
        }
      } else if (tg.kind === 'wave') {
        slot.zoneGroup.visible = false;
        slot.waveGroup.visible = true;
        slot.beamGroup.visible = false;
        slot.waveGroup.position.set(tg.origin.x, tg.origin.y, tg.origin.z);
        const r = Math.max(0.6, tg.currentRadius);
        slot.waveRingMesh.scale.set(r, 1.35, r);
        const fade = Math.max(0.15, 1 - r / Math.max(1, tg.maxRadius));
        slot.waveRingMat.color.setHex(hex);
        slot.waveRingMat.opacity = tg.elapsedSeconds >= tg.telegraphSeconds ? 0.9 * fade + 0.15 : 0.45;
      } else {
        slot.zoneGroup.visible = false;
        slot.waveGroup.visible = false;
        slot.beamGroup.visible = true;
        slot.beamGroup.position.set(tg.origin.x, tg.origin.y, tg.origin.z);
        slot.beamGroup.rotation.y = Math.atan2(tg.direction.x, tg.direction.z);
        const active = tg.elapsedSeconds >= tg.telegraphSeconds;
        const w = active ? tg.beamHalfWidth * 0.82 : Math.max(0.12, tg.beamHalfWidth * 0.22);
        slot.beamOuterMesh.scale.set(w * 1.45, w * 1.45, tg.beamLength);
        slot.beamCoreMesh.scale.set(w * 0.65, w * 0.65, tg.beamLength);
        slot.beamOuterMat.color.setHex(hex);
        slot.beamOuterMat.opacity = active ? 0.56 : 0.28 + Math.sin(elapsedSeconds * 24) * 0.12;
        slot.beamCoreMat.opacity = active ? 0.95 : 0.42;
      }
    }
  };

  const dispose = (): void => {
    if (activeRig) {
      disposeRig(activeRig);
      activeRig = null;
    }
    for (const slot of projSlots) {
      slot.coreMat.dispose();
      slot.shellMat.dispose();
    }
    for (const slot of telegraphSlots) {
      slot.zoneRingMat.dispose();
      slot.zoneFillMat.dispose();
      slot.waveRingMat.dispose();
      slot.beamCoreMat.dispose();
      slot.beamOuterMat.dispose();
    }
    shadowMat.dispose();
    Object.values(geos).forEach((g) => g.dispose());
    group.parent?.remove(group);
  };

  return { group, update, dispose };
}
