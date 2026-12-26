import * as THREE from 'three';
import type { InteractableInstance, RegionDefinition } from '../world-exploration/WorldTypes';
import type { ProceduralTextureBundle } from './textures';

export interface RegionResourceStats {
  geometriesCreated: number;
  materialsCreated: number;
  geometriesDisposed: number;
  materialsDisposed: number;
  isDisposed: boolean;
}

export interface RegionWorldHandle {
  regionId: string;
  group: THREE.Group;
  update: (elapsedSeconds: number) => void;
  getResourceStats: () => RegionResourceStats;
  dispose: () => void;
}

export interface RegionInteractablesHandle {
  regionId: string;
  group: THREE.Group;
  update: (elapsedSeconds: number, nearbyId: string | null) => void;
  getResourceStats: () => RegionResourceStats;
  dispose: () => void;
}

/**
 * Pure resource tracker that works both with real Three.js geometries/materials
 * and in headless unit tests verifying zero-leak disposal across repeated transitions.
 */
class DisposableTracker {
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private geometriesDisposed = 0;
  private materialsDisposed = 0;
  private disposed = false;

  trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  getStats(): RegionResourceStats {
    return {
      geometriesCreated: this.geometries.length,
      materialsCreated: this.materials.length,
      geometriesDisposed: this.geometriesDisposed,
      materialsDisposed: this.materialsDisposed,
      isDisposed: this.disposed,
    };
  }

  dispose(group: THREE.Group): void {
    if (this.disposed) return;
    this.disposed = true;
    for (let i = 0; i < this.geometries.length; i++) {
      this.geometries[i].dispose();
      this.geometriesDisposed += 1;
    }
    for (let i = 0; i < this.materials.length; i++) {
      this.materials[i].dispose();
      this.materialsDisposed += 1;
    }
    group.parent?.remove(group);
  }
}

function buildSkyDome(tracker: DisposableTracker, region: RegionDefinition): THREE.Mesh {
  const { lighting } = region;
  const skyGeo = tracker.trackGeo(new THREE.SphereGeometry(96, 24, 16));
  const skyMat = tracker.trackMat(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenithColor: { value: new THREE.Color(lighting.skyTopHex) },
        uMidSkyColor: { value: new THREE.Color(lighting.skyMidHex) },
        uHorizonColor: { value: new THREE.Color(lighting.skyHorizonHex) },
        uFogColor: { value: new THREE.Color(lighting.fogHex) },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(worldPos.xyz);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenithColor;
        uniform vec3 uMidSkyColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uFogColor;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          vec3 sky = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.32, h));
          sky = mix(sky, uZenithColor, smoothstep(0.24, 0.85, h));
          float mist = smoothstep(0.06, -0.05, vWorldDir.y);
          sky = mix(sky, uFogColor, mist);
          gl_FragColor = vec4(sky, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  );
  return new THREE.Mesh(skyGeo, skyMat);
}

/**
 * Builds distinct foundational 3D environments for Regions 2–5:
 * Ember Foundry, Frostspire Ridge, Sunken Observatory, and Obsidian Citadel.
 * Keeps draw calls low for Android and software WebGL while giving each region
 * an unmistakable silhouette, palette, sky gradient, and lighting accent.
 */
export function createRegionWorld(
  textures: ProceduralTextureBundle,
  region: RegionDefinition,
): RegionWorldHandle {
  const group = new THREE.Group();
  group.name = `region_world_${region.id}`;
  const tracker = new DisposableTracker();
  const { palette, lighting } = region;

  group.add(buildSkyDome(tracker, region));

  const floorMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: palette.floorHex,
      map: textures.stoneAlbedo,
      bumpMap: textures.stoneBump,
      bumpScale: 0.06,
      roughnessMap: textures.stoneRoughness,
      roughness: region.landmarkStyle === 'frostspire' ? 0.42 : 0.86,
      metalness: region.landmarkStyle === 'citadel' ? 0.32 : 0.14,
    }),
  );
  const trimMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: palette.trimHex,
      roughness: 0.34,
      metalness: 0.72,
    }),
  );
  const pillarMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: palette.pillarHex,
      bumpMap: textures.stoneBump,
      bumpScale: 0.05,
      roughness: region.landmarkStyle === 'frostspire' ? 0.28 : 0.74,
      metalness: region.landmarkStyle === 'frostspire' ? 0.18 : 0.26,
    }),
  );
  const accentMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: palette.accentHex,
      emissive: new THREE.Color(palette.accentHex),
      emissiveIntensity: 1.45,
      roughness: 0.2,
      metalness: 0.25,
    }),
  );
  const secondaryMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: palette.secondaryAccentHex,
      emissive: new THREE.Color(palette.secondaryAccentHex),
      emissiveIntensity: 0.85,
      roughness: 0.26,
      metalness: 0.55,
    }),
  );

  // Main playable dais floor (top flush at y = 0)
  const floorRadius = region.arenaRadius + 1.05;
  const dais = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(floorRadius, floorRadius + 1.25, 0.65, 48)),
    floorMat,
  );
  dais.position.y = -0.325;
  dais.receiveShadow = true;
  group.add(dais);

  // Lower foundation cliff skirt fading into horizon fog
  const skirt = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(floorRadius + 2.4, floorRadius + 5.2, 2.8, 32)),
    tracker.trackMat(
      new THREE.MeshStandardMaterial({
        color: lighting.skyTopHex,
        roughness: 0.92,
        metalness: 0.08,
      }),
    ),
  );
  skirt.position.y = -2.0;
  group.add(skirt);

  // Outer carved trim curb + glowing rune ring
  const curb = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(region.arenaRadius + 0.42, 0.26, 8, 56)),
    trimMat,
  );
  curb.rotation.x = Math.PI / 2;
  curb.position.y = 0.12;
  group.add(curb);

  const glowRing = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(region.arenaRadius - 0.1, 0.075, 8, 56)),
    accentMat,
  );
  glowRing.rotation.x = Math.PI / 2;
  glowRing.position.y = 0.04;
  group.add(glowRing);

  // Inlaid dais compass decal (polygonOffset prevents Z-fighting)
  const runeDisc = new THREE.Mesh(
    tracker.trackGeo(new THREE.CircleGeometry(8.8, 48)),
    tracker.trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.daisRuneMap,
        color: palette.runeHex,
        transparent: true,
        opacity: 0.56,
        roughness: 0.44,
        metalness: 0.46,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    ),
  );
  runeDisc.rotation.x = -Math.PI / 2;
  runeDisc.position.y = 0.025;
  group.add(runeDisc);

  // Perimeter structural pillars strictly matching physics colliders
  const animRotators: { obj: THREE.Object3D; speedY: number; speedX: number; baseY?: number; phase?: number; amp?: number }[] = [];
  const capGeo = tracker.trackGeo(new THREE.BoxGeometry(1, 0.34, 1));
  const crystalGeo = tracker.trackGeo(new THREE.OctahedronGeometry(0.32, 0));

  for (let i = 0; i < region.colliders.length; i++) {
    const col = region.colliders[i];
    if (col.kind !== 'cylinder') continue;
    // Skip central centerpiece plinths (rendered specially per style below)
    if (col.id.includes('crucible_base') || col.id.includes('orrery_plinth')) continue;

    const pGroup = new THREE.Group();
    pGroup.position.set(col.centerX, 0, col.centerZ);
    const h = col.maxY;
    const r = col.radius;

    if (region.landmarkStyle === 'frostspire') {
      const base = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(r * 1.15, r * 1.35, 0.5, 6)),
        floorMat,
      );
      base.position.y = 0.25;
      pGroup.add(base);

      const spire = new THREE.Mesh(
        tracker.trackGeo(new THREE.ConeGeometry(r * 0.92, h + 1.1, 6)),
        pillarMat,
      );
      spire.position.y = 0.5 + (h + 1.1) / 2;
      spire.castShadow = true;
      pGroup.add(spire);

      const shard = new THREE.Mesh(crystalGeo, accentMat);
      shard.scale.set(0.7, 1.8, 0.7);
      shard.position.set(r * 0.55, 1.4, 0);
      shard.rotation.z = -0.3;
      pGroup.add(shard);
    } else if (region.landmarkStyle === 'citadel') {
      const base = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(r * 1.05, r * 1.25, 0.55, 4)),
        trimMat,
      );
      base.position.y = 0.275;
      pGroup.add(base);

      const monolith = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(r * 1.35, h, r * 1.1)),
        pillarMat,
      );
      monolith.position.y = 0.5 + h / 2;
      monolith.rotation.y = i * 0.55;
      monolith.castShadow = true;
      pGroup.add(monolith);

      const vein = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.14, h * 0.85, r * 1.16)),
        accentMat,
      );
      vein.position.y = 0.5 + h / 2;
      vein.rotation.y = i * 0.55;
      pGroup.add(vein);
    } else {
      const base = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(r * 1.15, r * 1.26, 0.48, 8)),
        trimMat,
      );
      base.position.y = 0.24;
      base.receiveShadow = true;
      pGroup.add(base);

      const shaft = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(r * 0.82, r * 0.96, Math.max(1.2, h - 0.78), 8)),
        pillarMat,
      );
      shaft.position.y = 0.48 + Math.max(1.2, h - 0.78) / 2;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      pGroup.add(shaft);

      const cap = new THREE.Mesh(capGeo, trimMat);
      cap.scale.set(r * 2.05, 1, r * 2.05);
      cap.position.y = h - 0.14;
      pGroup.add(cap);

      const finial = new THREE.Mesh(crystalGeo, accentMat);
      const baseY = h + 0.52;
      finial.position.y = baseY;
      pGroup.add(finial);
      animRotators.push({ obj: finial, speedY: 1.1, speedX: 0, baseY, phase: i * 1.2, amp: 0.14 });
    }
    group.add(pGroup);
  }

  // Distinct signature centerpiece + horizon silhouette landmarks per region
  if (region.landmarkStyle === 'foundry') {
    const basin = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(1.15, 0.95, 1.1, 10)),
      trimMat,
    );
    basin.position.set(0, 0.55, -2.0);
    group.add(basin);

    const molten = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(0.88, 0.88, 0.16, 12)),
      accentMat,
    );
    molten.position.set(0, 1.06, -2.0);
    group.add(molten);

    const arch = new THREE.Mesh(
      tracker.trackGeo(new THREE.TorusGeometry(4.4, 0.42, 8, 28, Math.PI)),
      pillarMat,
    );
    arch.position.set(0, 0.2, -3.5);
    group.add(arch);

    const slagGeo = tracker.trackGeo(new THREE.CylinderGeometry(1.8, 3.2, 12, 8));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.25;
      const vent = new THREE.Mesh(slagGeo, pillarMat);
      vent.position.set(Math.cos(a) * 18.5, 2.5, Math.sin(a) * 18.5);
      group.add(vent);
    }
  } else if (region.landmarkStyle === 'frostspire') {
    const tallPrism = new THREE.Mesh(
      tracker.trackGeo(new THREE.OctahedronGeometry(1.15, 0)),
      accentMat,
    );
    tallPrism.scale.set(0.85, 2.4, 0.85);
    tallPrism.position.set(0, 3.6, -2.2);
    group.add(tallPrism);
    animRotators.push({ obj: tallPrism, speedY: 0.45, speedX: 0, baseY: 3.6, phase: 0, amp: 0.22 });

    const ring = new THREE.Mesh(
      tracker.trackGeo(new THREE.TorusGeometry(2.1, 0.1, 8, 32)),
      secondaryMat,
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 1.15, -2.2);
    group.add(ring);

    const peakGeo = tracker.trackGeo(new THREE.ConeGeometry(4.8, 16, 6));
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const peak = new THREE.Mesh(peakGeo, pillarMat);
      peak.position.set(Math.cos(a) * 21, 5.2 + (i % 2) * 2.5, Math.sin(a) * 21);
      peak.rotation.y = a;
      group.add(peak);
    }
  } else if (region.landmarkStyle === 'observatory') {
    const plinth = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(1.05, 1.25, 0.95, 12)),
      trimMat,
    );
    plinth.position.set(0, 0.475, -2.0);
    group.add(plinth);

    const core = new THREE.Mesh(
      tracker.trackGeo(new THREE.IcosahedronGeometry(0.55, 1)),
      accentMat,
    );
    core.position.set(0, 3.2, -2.0);
    group.add(core);
    animRotators.push({ obj: core, speedY: 0.65, speedX: 0.25, baseY: 3.2, phase: 0, amp: 0.15 });

    const ring1 = new THREE.Mesh(
      tracker.trackGeo(new THREE.TorusGeometry(1.9, 0.08, 8, 40)),
      trimMat,
    );
    ring1.position.set(0, 3.2, -2.0);
    group.add(ring1);
    animRotators.push({ obj: ring1, speedY: 0.35, speedX: 0.18 });

    const ring2 = new THREE.Mesh(
      tracker.trackGeo(new THREE.TorusGeometry(2.55, 0.06, 8, 40)),
      secondaryMat,
    );
    ring2.position.set(0, 3.2, -2.0);
    ring2.rotation.x = Math.PI / 3;
    group.add(ring2);
    animRotators.push({ obj: ring2, speedY: -0.25, speedX: 0.14 });
  } else if (region.landmarkStyle === 'citadel') {
    const crown = new THREE.Mesh(
      tracker.trackGeo(new THREE.TorusGeometry(3.8, 0.22, 6, 6)),
      trimMat,
    );
    crown.rotation.x = Math.PI / 2;
    crown.position.set(0, 6.2, -2.4);
    group.add(crown);
    animRotators.push({ obj: crown, speedY: 0.22, speedX: 0, baseY: 6.2, phase: 1.0, amp: 0.28 });

    const shardGeo = tracker.trackGeo(new THREE.OctahedronGeometry(1.4, 0));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.15;
      const dist = 16.5 + (i % 2) * 3.5;
      const shard = new THREE.Mesh(shardGeo, i % 2 === 0 ? pillarMat : trimMat);
      const baseY = 3.2 + (i % 3) * 1.4;
      shard.scale.set(1.1, 4.4 + (i % 2) * 1.8, 1.0);
      shard.position.set(Math.cos(a) * dist, baseY, Math.sin(a) * dist);
      group.add(shard);
      animRotators.push({ obj: shard, speedY: 0.08, speedX: 0, baseY, phase: i * 0.9, amp: 0.35 });
    }
  }

  // Single lightweight accent point light for Android performance
  const accentLight = new THREE.PointLight(lighting.accentPointHex, lighting.accentPointIntensity, 28, 1.3);
  accentLight.position.set(0, 4.8, -2.8);
  group.add(accentLight);

  const update = (elapsedSeconds: number) => {
    for (let i = 0; i < animRotators.length; i++) {
      const r = animRotators[i];
      r.obj.rotation.y = elapsedSeconds * r.speedY;
      if (r.speedX !== 0) r.obj.rotation.x = elapsedSeconds * r.speedX;
      if (r.baseY !== undefined && r.amp !== undefined) {
        r.obj.position.y = r.baseY + Math.sin(elapsedSeconds * 1.6 + (r.phase ?? 0)) * r.amp;
      }
    }
  };

  return {
    regionId: region.id,
    group,
    update,
    getResourceStats: () => tracker.getStats(),
    dispose: () => {
      accentLight.dispose?.();
      animRotators.length = 0;
      tracker.dispose(group);
    },
  };
}

/**
 * Renders interactive portal arches (`region_entrance`) and discovery beacons (`exploration_point`)
 * for the active region. Strictly decoupled from discovery data so disposing never resets progress.
 */
export function createRegionInteractables(
  region: RegionDefinition,
  interactables: readonly InteractableInstance[],
  accentByRegionId: Readonly<Record<string, number>>,
): RegionInteractablesHandle {
  const group = new THREE.Group();
  group.name = `region_interactables_${region.id}`;
  const tracker = new DisposableTracker();

  const stoneMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: region.palette.trimHex,
      roughness: 0.42,
      metalness: 0.68,
    }),
  );
  const lockedMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6e5534,
      emissive: new THREE.Color(0xc47b27),
      emissiveIntensity: 0.5,
      roughness: 0.45,
      metalness: 0.35,
    }),
  );
  const discoveredMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c8b8e,
      emissive: new THREE.Color(0x2d6e73),
      emissiveIntensity: 0.45,
      roughness: 0.38,
      metalness: 0.35,
    }),
  );
  const undiscoveredMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: region.palette.secondaryAccentHex,
      emissive: new THREE.Color(region.palette.secondaryAccentHex),
      emissiveIntensity: 1.5,
      roughness: 0.18,
      metalness: 0.2,
    }),
  );

  const plinthGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.46, 0.58, 0.28, 8));
  const beaconGeo = tracker.trackGeo(new THREE.OctahedronGeometry(0.28, 0));
  const haloGeo = tracker.trackGeo(new THREE.TorusGeometry(0.68, 0.045, 8, 28));
  const portalArchGeo = tracker.trackGeo(new THREE.TorusGeometry(1.18, 0.13, 8, 28, Math.PI));
  const portalFieldGeo = tracker.trackGeo(new THREE.CircleGeometry(1.05, 24, 0, Math.PI));
  const pillarSideGeo = tracker.trackGeo(new THREE.BoxGeometry(0.24, 1.35, 0.24));

  const animatedItems: {
    id: string;
    root: THREE.Group;
    spinner: THREE.Object3D;
    baseY: number;
    phase: number;
  }[] = [];

  for (let i = 0; i < interactables.length; i++) {
    const item = interactables[i];
    const itemGroup = new THREE.Group();
    itemGroup.position.set(item.position.x, item.position.y, item.position.z);

    if (item.kind === 'region_entrance') {
      const conn = region.connections.find((c) => c.id === item.id);
      if (conn) itemGroup.rotation.y = conn.entranceYaw;

      const targetAccent =
        (item.targetRegionId && accentByRegionId[item.targetRegionId]) || region.palette.accentHex;
      const fieldMat = item.locked
        ? lockedMat
        : tracker.trackMat(
            new THREE.MeshStandardMaterial({
              color: targetAccent,
              emissive: new THREE.Color(targetAccent),
              emissiveIntensity: 1.2,
              transparent: true,
              opacity: 0.36,
              side: THREE.DoubleSide,
              depthWrite: false,
            }),
          );
      const archRingMat = item.locked
        ? lockedMat
        : tracker.trackMat(
            new THREE.MeshStandardMaterial({
              color: targetAccent,
              emissive: new THREE.Color(targetAccent),
              emissiveIntensity: 1.0,
              roughness: 0.25,
              metalness: 0.5,
            }),
          );

      const leftP = new THREE.Mesh(pillarSideGeo, stoneMat);
      leftP.position.set(-1.18, 0.675, 0);
      itemGroup.add(leftP);

      const rightP = new THREE.Mesh(pillarSideGeo, stoneMat);
      rightP.position.set(1.18, 0.675, 0);
      itemGroup.add(rightP);

      const arch = new THREE.Mesh(portalArchGeo, stoneMat);
      arch.position.set(0, 1.35, 0);
      itemGroup.add(arch);

      const glowArch = new THREE.Mesh(portalArchGeo, archRingMat);
      glowArch.scale.set(0.92, 0.92, 0.92);
      glowArch.position.set(0, 1.35, 0);
      itemGroup.add(glowArch);

      const field = new THREE.Mesh(portalFieldGeo, fieldMat);
      field.position.set(0, 1.35, 0);
      itemGroup.add(field);

      const orb = new THREE.Mesh(beaconGeo, archRingMat);
      orb.position.set(0, 2.75, 0);
      itemGroup.add(orb);

      const pad = new THREE.Mesh(haloGeo, archRingMat);
      pad.rotation.x = Math.PI / 2;
      pad.scale.set(1.9, 1.9, 1);
      pad.position.y = 0.04;
      itemGroup.add(pad);

      animatedItems.push({ id: item.id, root: itemGroup, spinner: orb, baseY: 2.75, phase: i * 1.1 });
    } else if (item.kind === 'exploration_point') {
      const mat = item.discovered ? discoveredMat : undiscoveredMat;
      const plinth = new THREE.Mesh(plinthGeo, stoneMat);
      plinth.position.y = 0.14;
      itemGroup.add(plinth);

      const halo = new THREE.Mesh(haloGeo, mat);
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 0.05;
      itemGroup.add(halo);

      const crystal = new THREE.Mesh(beaconGeo, mat);
      crystal.scale.set(0.9, 1.45, 0.9);
      crystal.position.y = item.discovered ? 0.95 : 1.25;
      itemGroup.add(crystal);

      animatedItems.push({
        id: item.id,
        root: itemGroup,
        spinner: crystal,
        baseY: item.discovered ? 0.95 : 1.25,
        phase: i * 1.7,
      });
    }

    group.add(itemGroup);
  }

  const update = (elapsedSeconds: number, nearbyId: string | null) => {
    for (let i = 0; i < animatedItems.length; i++) {
      const entry = animatedItems[i];
      const active = entry.id === nearbyId;
      entry.spinner.rotation.y = elapsedSeconds * (active ? 2.4 : 1.1) + entry.phase;
      entry.spinner.position.y = entry.baseY + Math.sin(elapsedSeconds * 2.2 + entry.phase) * 0.12;
      const targetScale = active ? 1.06 : 1.0;
      entry.root.scale.x += (targetScale - entry.root.scale.x) * 0.15;
      entry.root.scale.y += (targetScale - entry.root.scale.y) * 0.15;
      entry.root.scale.z += (targetScale - entry.root.scale.z) * 0.15;
    }
  };

  return {
    regionId: region.id,
    group,
    update,
    getResourceStats: () => tracker.getStats(),
    dispose: () => {
      animatedItems.length = 0;
      tracker.dispose(group);
    },
  };
}
