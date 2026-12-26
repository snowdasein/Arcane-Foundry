import * as THREE from 'three';
import { getElementDefinition } from './ElementSystem';
import type { MagicCore } from './MagicCore';
import type { ElementId, Vec3Mutable } from './types';

const MAX_PROJECTILE_MESHES = 28;
const MAX_BEAM_MESHES = 8;
const MAX_AREA_MESHES = 12;
const MAX_PARTICLES = 192;

interface ParticleSlot {
  active: boolean;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  color: THREE.Color;
}

interface ProjectileVisual {
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  auraMat: THREE.MeshBasicMaterial;
}

interface BeamVisual {
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  auraMat: THREE.MeshBasicMaterial;
}

interface AreaVisual {
  group: THREE.Group;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  dome: THREE.Mesh;
  domeMat: THREE.MeshBasicMaterial;
  spikes: THREE.Group;
  spikeMat: THREE.MeshStandardMaterial;
}

export interface MagicVFXHandle {
  group: THREE.Group;
  spawnBurst(element: ElementId, position: Vec3Mutable, count: number, speed: number): void;
  update(
    dt: number,
    elapsedSeconds: number,
    magicCore: MagicCore,
    playerOrigin: Vec3Mutable,
    playerForward: Vec3Mutable,
    playerShield: number,
    playerBodyPosition?: Vec3Mutable,
  ): void;
  dispose(): void;
}

const UP_VEC = new THREE.Vector3(0, 1, 0);

/**
 * Mobile-optimized Three.js presentation layer for all Magic Core spells.
 * Uses pooled meshes and a single InstancedMesh particle buffer with zero
 * per-frame geometry/material allocations.
 */
export function createMagicVFX(): MagicVFXHandle {
  const group = new THREE.Group();
  group.name = 'magic_vfx_group';

  // Shared geometries
  const projCoreGeo = new THREE.SphereGeometry(0.22, 12, 10);
  const projAuraGeo = new THREE.IcosahedronGeometry(0.36, 1);
  const beamCoreGeo = new THREE.CylinderGeometry(0.08, 0.08, 1, 8, 1, true);
  const beamAuraGeo = new THREE.CylinderGeometry(0.22, 0.22, 1, 8, 1, true);
  const ringGeo = new THREE.RingGeometry(0.76, 1.0, 32);
  ringGeo.rotateX(-Math.PI / 2);
  const domeGeo = new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const spikeGeo = new THREE.ConeGeometry(0.24, 1.8, 6);
  const particleGeo = new THREE.OctahedronGeometry(0.09, 0);
  const shieldGeo = new THREE.SphereGeometry(1.05, 18, 14);
  const chargeGeo = new THREE.OctahedronGeometry(0.24, 1);

  // Reusable math scratch objects (zero GC in loop)
  const dummy = new THREE.Object3D();
  const vStart = new THREE.Vector3();
  const vEnd = new THREE.Vector3();
  const vDir = new THREE.Vector3();
  const vMid = new THREE.Vector3();
  const tmpColor = new THREE.Color();

  // Projectile pool
  const projPool: ProjectileVisual[] = [];
  for (let i = 0; i < MAX_PROJECTILE_MESHES; i++) {
    const g = new THREE.Group();
    g.visible = false;
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const auraMat = new THREE.MeshBasicMaterial({
      color: 0xff7b3b,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    g.add(new THREE.Mesh(projCoreGeo, coreMat));
    g.add(new THREE.Mesh(projAuraGeo, auraMat));
    group.add(g);
    projPool.push({ group: g, coreMat, auraMat });
  }

  // Beam pool
  const beamPool: BeamVisual[] = [];
  for (let i = 0; i < MAX_BEAM_MESHES; i++) {
    const g = new THREE.Group();
    g.visible = false;
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const auraMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    g.add(new THREE.Mesh(beamCoreGeo, coreMat));
    g.add(new THREE.Mesh(beamAuraGeo, auraMat));
    group.add(g);
    beamPool.push({ group: g, coreMat, auraMat });
  }

  // Area / burst / Earth Spike pool
  const areaPool: AreaVisual[] = [];
  for (let i = 0; i < MAX_AREA_MESHES; i++) {
    const g = new THREE.Group();
    g.visible = false;
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff7b3b,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.08;
    g.add(ring);

    const domeMat = new THREE.MeshBasicMaterial({
      color: 0xff9a4a,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    g.add(dome);

    const spikes = new THREE.Group();
    const spikeMat = new THREE.MeshStandardMaterial({
      color: 0x8f6b47,
      roughness: 0.88,
      metalness: 0.06,
    });
    for (let s = 0; s < 6; s++) {
      const ang = (s / 6) * Math.PI * 2;
      const dist = s === 0 ? 0 : 0.72 + (s % 2) * 0.42;
      const mesh = new THREE.Mesh(spikeGeo, spikeMat);
      mesh.position.set(Math.cos(ang) * dist, 0.75, Math.sin(ang) * dist);
      mesh.rotation.z = Math.cos(ang) * 0.24;
      mesh.rotation.x = Math.sin(ang) * 0.24;
      const sc = s === 0 ? 1.25 : 0.78 + (s % 3) * 0.14;
      mesh.scale.set(sc, sc, sc);
      spikes.add(mesh);
    }
    spikes.visible = false;
    g.add(spikes);

    group.add(g);
    areaPool.push({ group: g, ring, ringMat, dome, domeMat, spikes, spikeMat });
  }

  // InstancedMesh particle pool
  const particleMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const particleMesh = new THREE.InstancedMesh(particleGeo, particleMat, MAX_PARTICLES);
  particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  particleMesh.frustumCulled = false;

  const particles: ParticleSlot[] = [];
  for (let i = 0; i < MAX_PARTICLES; i++) {
    particles.push({
      active: false,
      age: 0,
      life: 0.5,
      x: 0,
      y: -99,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      scale: 0,
      color: new THREE.Color(0xffffff),
    });
    dummy.position.set(0, -99, 0);
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    particleMesh.setMatrixAt(i, dummy.matrix);
    particleMesh.setColorAt(i, tmpColor);
  }
  group.add(particleMesh);

  // Player Shield aura shell
  const shieldMat = new THREE.MeshBasicMaterial({
    color: 0xf4cf73,
    transparent: true,
    opacity: 0.24,
    wireframe: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
  shieldMesh.visible = false;
  group.add(shieldMesh);

  // Charging orb preview in front of player
  const chargeMat = new THREE.MeshBasicMaterial({
    color: 0x45d3de,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const chargeMesh = new THREE.Mesh(chargeGeo, chargeMat);
  chargeMesh.visible = false;
  group.add(chargeMesh);

  let particleCursor = 0;
  function emitOne(element: ElementId, x: number, y: number, z: number, speed: number, scaleBase: number): void {
    const slot = particles[particleCursor];
    particleCursor = (particleCursor + 1) % MAX_PARTICLES;

    const palette = getElementDefinition(element).palette;
    const pick = Math.random();
    slot.color.setHex(pick < 0.45 ? palette.primaryHex : pick < 0.8 ? palette.secondaryHex : palette.coreHex);
    slot.active = true;
    slot.age = 0;
    slot.life = 0.28 + Math.random() * 0.34;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    const theta = Math.random() * Math.PI * 2;
    const up = (Math.random() - 0.15) * 1.4;
    const mag = speed * (0.35 + Math.random() * 0.65);
    slot.vx = Math.cos(theta) * mag;
    slot.vy = up * speed * 0.55;
    slot.vz = Math.sin(theta) * mag;
    slot.scale = scaleBase * (0.7 + Math.random() * 0.8);
  }

  let trailAcc = 0;

  return {
    group,
    spawnBurst(element, position, count, speed) {
      const clamped = Math.min(28, count);
      for (let i = 0; i < clamped; i++) {
        emitOne(element, position.x, position.y, position.z, speed, 1.35);
      }
    },
    update(dt, elapsedSeconds, magicCore, playerOrigin, playerForward, playerShield, playerBodyPosition) {
      const body = playerBodyPosition ?? playerOrigin;
      trailAcc += dt;
      const emitTrail = trailAcc >= 0.04;
      if (emitTrail) trailAcc = 0;

      // 1. Projectiles
      let pIdx = 0;
      magicCore.projectiles.forEachActive((st) => {
        if (pIdx >= MAX_PROJECTILE_MESHES) return;
        const vis = projPool[pIdx++];
        const pal = getElementDefinition(st.element).palette;
        const secPal = st.secondaryElement ? getElementDefinition(st.secondaryElement).palette : null;
        vis.group.visible = true;
        vis.group.position.set(st.position.x, st.position.y, st.position.z);
        const pulse = 1 + Math.sin(elapsedSeconds * 20 + st.id) * 0.14;
        const sizeScale = Math.max(0.7, st.radius / 0.28) * (1 + (st.powerMultiplier - 1) * 0.4);
        vis.group.scale.setScalar(sizeScale * pulse);
        vis.group.rotation.y = elapsedSeconds * 4.2 + st.id;
        vis.group.rotation.x = elapsedSeconds * 2.1;
        vis.coreMat.color.setHex(pal.coreHex);
        vis.auraMat.color.setHex(secPal ? secPal.primaryHex : pal.primaryHex);
        if (emitTrail) {
          emitOne(st.element, st.position.x, st.position.y, st.position.z, 1.1, 0.9);
          if (st.secondaryElement) {
            emitOne(st.secondaryElement, st.position.x, st.position.y, st.position.z, 1.25, 0.85);
          }
        }
      });
      for (let i = pIdx; i < MAX_PROJECTILE_MESHES; i++) {
        projPool[i].group.visible = false;
      }

      // 2. Beams (Lightning Bolt, Channeled Magic Beam, Chain Arcs & Impact Beams)
      let bIdx = 0;
      magicCore.runtime.forEachBeam((st) => {
        if (bIdx >= MAX_BEAM_MESHES) return;
        const vis = beamPool[bIdx++];
        const pal = getElementDefinition(st.element).palette;
        const secPal = st.secondaryElement ? getElementDefinition(st.secondaryElement).palette : null;
        vStart.set(st.origin.x, st.origin.y, st.origin.z);
        vEnd.set(st.endPoint.x, st.endPoint.y, st.endPoint.z);
        vDir.subVectors(vEnd, vStart);
        const len = Math.max(0.1, vDir.length());
        vMid.addVectors(vStart, vEnd).multiplyScalar(0.5);

        vis.group.visible = true;
        vis.group.position.copy(vMid);
        vis.group.quaternion.setFromUnitVectors(UP_VEC, vDir.normalize());
        const flicker = 0.85 + Math.sin(elapsedSeconds * 55 + st.id) * 0.25;
        const widthScale = Math.max(0.6, st.width / 0.36) * flicker;
        vis.group.scale.set(widthScale, len, widthScale);

        const fade = st.durationSeconds <= 0.45 ? Math.max(0.12, 1 - st.ageSeconds / st.durationSeconds) : 0.92;
        vis.coreMat.color.setHex(pal.coreHex);
        vis.coreMat.opacity = fade;
        vis.auraMat.color.setHex(secPal ? secPal.primaryHex : pal.primaryHex);
        vis.auraMat.opacity = fade * (secPal ? 0.54 : 0.45);
      });
      for (let i = bIdx; i < MAX_BEAM_MESHES; i++) {
        beamPool[i].group.visible = false;
      }

      // 3. Areas, Explosions, Secondary Zones, Heal Pulse & Earth Spikes
      let aIdx = 0;
      magicCore.runtime.forEachArea((st) => {
        if (aIdx >= MAX_AREA_MESHES) return;
        const vis = areaPool[aIdx++];
        const pal = getElementDefinition(st.element).palette;
        const secPal = st.secondaryElement ? getElementDefinition(st.secondaryElement).palette : null;
        const progress = Math.min(1, st.ageSeconds / Math.max(0.1, st.durationSeconds));

        vis.group.visible = true;
        vis.group.position.set(st.center.x, 0, st.center.z);

        const ringScale = st.isSecondaryZone
          ? st.radius * (0.86 + Math.sin(elapsedSeconds * 5 + st.id) * 0.08)
          : st.radius * (0.2 + 0.88 * (1 - (1 - progress) * (1 - progress)));
        vis.ring.scale.set(ringScale, ringScale, ringScale);
        vis.ringMat.color.setHex(pal.primaryHex);
        vis.ringMat.opacity = st.isSecondaryZone
          ? (1 - progress * 0.72) * 0.76
          : (1 - progress) * (st.isHeal ? 0.9 : 0.82);

        if (st.isTargetedSpike) {
          vis.dome.visible = false;
          vis.spikes.visible = true;
          const rise = progress < 0.22 ? progress / 0.22 : Math.max(0, 1 - (progress - 0.55) / 0.45);
          vis.spikes.scale.set(1, Math.max(0.01, rise * 1.15), 1);
          vis.spikeMat.color.setHex(pal.primaryHex);
        } else {
          vis.spikes.visible = false;
          vis.dome.visible = !st.isHeal;
          const domeScale = st.isSecondaryZone
            ? st.radius * (0.52 + Math.sin(elapsedSeconds * 3.5 + st.id) * 0.08)
            : st.radius * (0.18 + progress * 0.85);
          vis.dome.scale.setScalar(domeScale);
          vis.domeMat.color.setHex(secPal ? secPal.primaryHex : pal.secondaryHex);
          vis.domeMat.opacity = st.isSecondaryZone
            ? (1 - progress * 0.65) * 0.28
            : (1 - progress) * 0.36;
        }
      });
      for (let i = aIdx; i < MAX_AREA_MESHES; i++) {
        areaPool[i].group.visible = false;
      }

      // 4. Particles (InstancedMesh)
      let anyParticleDirty = false;
      for (let i = 0; i < MAX_PARTICLES; i++) {
        const p = particles[i];
        if (!p.active) continue;
        anyParticleDirty = true;
        p.age += dt;
        if (p.age >= p.life) {
          p.active = false;
          dummy.position.set(0, -99, 0);
          dummy.scale.setScalar(0);
          dummy.updateMatrix();
          particleMesh.setMatrixAt(i, dummy.matrix);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vy -= 1.8 * dt;
        const lifeFrac = 1 - p.age / p.life;
        dummy.position.set(p.x, Math.max(0.04, p.y), p.z);
        dummy.rotation.set(p.age * 4, p.age * 5, 0);
        dummy.scale.setScalar(p.scale * lifeFrac);
        dummy.updateMatrix();
        particleMesh.setMatrixAt(i, dummy.matrix);
        particleMesh.setColorAt(i, p.color);
      }
      if (anyParticleDirty) {
        particleMesh.instanceMatrix.needsUpdate = true;
        if (particleMesh.instanceColor) {
          particleMesh.instanceColor.needsUpdate = true;
        }
      }

      // 5. Player Shield Aura (centered on actual mage body, never offset forward)
      if (playerShield > 0) {
        shieldMesh.visible = true;
        shieldMesh.position.set(body.x, playerBodyPosition ? body.y + 0.92 : body.y - 0.5, body.z);
        shieldMesh.rotation.y = elapsedSeconds * 0.65;
        shieldMat.opacity = 0.12 + Math.sin(elapsedSeconds * 4) * 0.04;
      } else {
        shieldMesh.visible = false;
      }

      // 6. Active Charge Preview Orb (positioned at outstretched casting hand ahead of mage)
      const castState = magicCore.casting.getState();
      if (castState.phase === 'charging' && castState.spell) {
        const pal = getElementDefinition(castState.spell.element).palette;
        chargeMesh.visible = true;
        chargeMesh.position.set(
          playerOrigin.x + playerForward.x * 0.28,
          playerOrigin.y + playerForward.y * 0.24,
          playerOrigin.z + playerForward.z * 0.28,
        );
        const cScale = 0.45 + castState.chargeFraction * 1.15;
        chargeMesh.scale.setScalar(cScale);
        chargeMesh.rotation.y = elapsedSeconds * 6;
        chargeMesh.rotation.x = elapsedSeconds * 3.5;
        chargeMat.color.setHex(pal.primaryHex);
      } else {
        chargeMesh.visible = false;
      }
    },
    dispose() {
      projCoreGeo.dispose();
      projAuraGeo.dispose();
      beamCoreGeo.dispose();
      beamAuraGeo.dispose();
      ringGeo.dispose();
      domeGeo.dispose();
      spikeGeo.dispose();
      particleGeo.dispose();
      shieldGeo.dispose();
      chargeGeo.dispose();
      particleMat.dispose();
      shieldMat.dispose();
      chargeMat.dispose();
      for (const p of projPool) {
        p.coreMat.dispose();
        p.auraMat.dispose();
      }
      for (const b of beamPool) {
        b.coreMat.dispose();
        b.auraMat.dispose();
      }
      for (const a of areaPool) {
        a.ringMat.dispose();
        a.domeMat.dispose();
        a.spikeMat.dispose();
      }
    },
  };
}
