import * as THREE from 'three';
import type { NpcQuestIndicator, NpcSnapshot } from '../narrative/NarrativeTypes';

export interface NpcResourceStats {
  geometriesCreated: number;
  materialsCreated: number;
  geometriesDisposed: number;
  materialsDisposed: number;
  isDisposed: boolean;
}

export interface RegionNpcsHandle {
  regionId: string;
  group: THREE.Group;
  update: (elapsedSeconds: number, nearbyId: string | null) => void;
  getResourceStats: () => NpcResourceStats;
  dispose: () => void;
}

class NpcDisposableTracker {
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

  getStats(): NpcResourceStats {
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

function getIndicatorColor(indicator: NpcQuestIndicator): number {
  switch (indicator) {
    case 'claimable':
      return 0xf7c95c;
    case 'available':
      return 0xffd26a;
    case 'active':
      return 0x6ce5ec;
    default:
      return 0x8ea9ba;
  }
}

/**
 * Renders calm, restrained procedural 3D NPC figures distinct from scenery and enemies:
 * layered scholar robes, bronze mantle trim, hooded head, glowing lantern staff, ground
 * rune ring, and a floating quest-status diamond overhead. Strictly disposes all owned
 * geometries and materials without touching shared texture bundles.
 */
export function createRegionNpcs(
  regionId: string,
  npcs: readonly NpcSnapshot[],
  contactShadowTex: THREE.Texture | null,
): RegionNpcsHandle {
  const group = new THREE.Group();
  group.name = `region_npcs_${regionId}`;
  const tracker = new NpcDisposableTracker();

  const animated: Array<{
    id: string;
    torsoGroup: THREE.Group;
    marker: THREE.Mesh;
    orb: THREE.Mesh;
    halo: THREE.Mesh;
    indicator: NpcQuestIndicator;
    phase: number;
  }> = [];

  if (npcs.length > 0) {
    const skirtGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.26, 0.44, 0.92, 12));
    const torsoGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.24, 0.28, 0.62, 10));
    const mantleGeo = tracker.trackGeo(new THREE.TorusGeometry(0.28, 0.065, 8, 16));
    const headGeo = tracker.trackGeo(new THREE.SphereGeometry(0.17, 12, 10));
    const hoodGeo = tracker.trackGeo(new THREE.ConeGeometry(0.24, 0.4, 10));
    const staffGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.025, 0.032, 1.9, 8));
    const orbGeo = tracker.trackGeo(new THREE.OctahedronGeometry(0.11, 0));
    const markerGeo = tracker.trackGeo(new THREE.OctahedronGeometry(0.13, 0));
    const haloGeo = tracker.trackGeo(new THREE.RingGeometry(0.62, 0.72, 24));
    const shadowGeo = tracker.trackGeo(new THREE.PlaneGeometry(1.5, 1.5));
    const shadowMat = contactShadowTex
      ? tracker.trackMat(
          new THREE.MeshBasicMaterial({
            map: contactShadowTex,
            transparent: true,
            opacity: 0.48,
            depthWrite: false,
          }),
        )
      : null;

    for (let i = 0; i < npcs.length; i++) {
      const npc = npcs[i];
      const root = new THREE.Group();
      root.name = `npc_${npc.id}`;
      root.position.set(npc.position.x, npc.position.y, npc.position.z);
      root.rotation.y = npc.yaw;

      const robeMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: npc.visual.robeHex,
          roughness: 0.78,
          metalness: 0.08,
        }),
      );
      const hoodMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: npc.visual.hoodHex,
          roughness: 0.82,
          metalness: 0.06,
        }),
      );
      const trimMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: npc.visual.trimHex,
          roughness: 0.36,
          metalness: 0.72,
        }),
      );
      const staffMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: npc.visual.staffHex,
          roughness: 0.56,
          metalness: 0.25,
        }),
      );
      const accentMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: npc.visual.accentHex,
          emissive: new THREE.Color(npc.visual.accentHex),
          emissiveIntensity: 1.15,
          roughness: 0.2,
          metalness: 0.2,
        }),
      );
      const indColor = getIndicatorColor(npc.indicator);
      const markerMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: indColor,
          emissive: new THREE.Color(indColor),
          emissiveIntensity: npc.indicator === 'none' ? 0.3 : 1.5,
          roughness: 0.18,
          metalness: 0.25,
        }),
      );
      const haloMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: npc.indicator === 'claimable' || npc.indicator === 'available' ? indColor : npc.visual.accentHex,
          transparent: true,
          opacity: 0.52,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );

      if (shadowMat) {
        const shadow = new THREE.Mesh(shadowGeo, shadowMat);
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = 0.015;
        root.add(shadow);
      }

      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.03;
      root.add(halo);

      const skirt = new THREE.Mesh(skirtGeo, robeMat);
      skirt.position.y = 0.46;
      skirt.castShadow = true;
      skirt.receiveShadow = true;
      root.add(skirt);

      const torsoGroup = new THREE.Group();
      torsoGroup.position.y = 0.92;

      const torso = new THREE.Mesh(torsoGeo, robeMat);
      torso.position.y = 0.31;
      torso.castShadow = true;
      torsoGroup.add(torso);

      const mantle = new THREE.Mesh(mantleGeo, trimMat);
      mantle.rotation.x = Math.PI / 2;
      mantle.position.y = 0.58;
      torsoGroup.add(mantle);

      const head = new THREE.Mesh(headGeo, trimMat);
      head.position.set(0, 0.78, 0.02);
      torsoGroup.add(head);

      const hood = new THREE.Mesh(hoodGeo, hoodMat);
      hood.position.set(0, 0.92, -0.02);
      hood.rotation.x = -0.18;
      torsoGroup.add(hood);

      const staff = new THREE.Mesh(staffGeo, staffMat);
      staff.position.set(0.42, 0.04, 0.18);
      staff.rotation.z = -0.08;
      torsoGroup.add(staff);

      const orb = new THREE.Mesh(orbGeo, accentMat);
      orb.position.set(0.49, 1.06, 0.18);
      torsoGroup.add(orb);

      root.add(torsoGroup);

      const marker = new THREE.Mesh(markerGeo, markerMat);
      marker.position.set(0, 2.38, 0);
      marker.scale.set(0.85, 1.35, 0.85);
      marker.visible = npc.indicator !== 'none';
      root.add(marker);

      group.add(root);
      animated.push({
        id: npc.id,
        torsoGroup,
        marker,
        orb,
        halo,
        indicator: npc.indicator,
        phase: i * 1.35,
      });
    }
  }

  const update = (elapsedSeconds: number, nearbyId: string | null) => {
    for (let i = 0; i < animated.length; i++) {
      const a = animated[i];
      const active = a.id === nearbyId;
      a.torsoGroup.position.y = 0.92 + Math.sin(elapsedSeconds * 1.65 + a.phase) * 0.025;
      a.orb.rotation.y = elapsedSeconds * 1.4 + a.phase;
      a.orb.position.y = 1.06 + Math.sin(elapsedSeconds * 2.2 + a.phase) * 0.045;

      const haloScale = active ? 1.14 + Math.sin(elapsedSeconds * 4.0) * 0.04 : 1.0;
      a.halo.scale.set(haloScale, haloScale, 1);

      if (a.marker.visible) {
        const bounce = a.indicator === 'claimable' ? 0.11 : 0.06;
        const speed = a.indicator === 'claimable' ? 3.2 : 1.9;
        a.marker.position.y = 2.38 + Math.sin(elapsedSeconds * speed + a.phase) * bounce;
        a.marker.rotation.y = elapsedSeconds * (a.indicator === 'claimable' ? 2.8 : 1.4) + a.phase;
      }
    }
  };

  return {
    regionId,
    group,
    update,
    getResourceStats: () => tracker.getStats(),
    dispose: () => {
      animated.length = 0;
      tracker.dispose(group);
    },
  };
}
