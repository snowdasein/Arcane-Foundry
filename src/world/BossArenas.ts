import * as THREE from 'three';
import type { BossArenaConfig } from '../bosses/BossTypes';
import type { ProceduralTextureBundle } from './textures';

export interface BossArenaWorldHandle {
  group: THREE.Group;
  update: (elapsedSeconds: number) => void;
  dispose: () => void;
}

/**
 * Builds a dedicated themed circular boss arena matching `BossArenaConfig` colliders,
 * cover pillars, sky gradient dome, parapet rim, and floating outer monolith shards.
 */
export function createBossArenaWorld(
  textures: ProceduralTextureBundle,
  arena: BossArenaConfig,
): BossArenaWorldHandle {
  const group = new THREE.Group();
  group.name = arena.id;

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

  const floorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: arena.floorHex,
      map: textures.stoneAlbedo,
      bumpMap: textures.stoneBump,
      bumpScale: 0.06,
      roughnessMap: textures.stoneRoughness,
      roughness: 0.88,
      metalness: 0.12,
    }),
  );

  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: arena.trimHex,
      roughness: 0.34,
      metalness: 0.72,
    }),
  );

  const pillarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: arena.floorHex,
      bumpMap: textures.stoneBump,
      bumpScale: 0.05,
      roughness: 0.76,
      metalness: 0.22,
    }),
  );

  const accentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: arena.accentHex,
      emissive: new THREE.Color(arena.accentHex),
      emissiveIntensity: 1.4,
      roughness: 0.2,
      metalness: 0.3,
    }),
  );

  // 1. Sky gradient dome matched seamlessly to arena fog
  const skyGeo = trackGeo(new THREE.SphereGeometry(95, 24, 16));
  const skyMat = trackMat(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenithColor: { value: new THREE.Color(arena.skyTopHex) },
        uMidSkyColor: { value: new THREE.Color(arena.skyMidHex) },
        uHorizonColor: { value: new THREE.Color(arena.skyHorizonHex) },
        uFogColor: { value: new THREE.Color(arena.fogHex) },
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
          vec3 sky = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.3, h));
          sky = mix(sky, uZenithColor, smoothstep(0.22, 0.8, h));
          float mist = smoothstep(0.06, -0.05, vWorldDir.y);
          sky = mix(sky, uFogColor, mist);
          gl_FragColor = vec4(sky, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  );
  group.add(new THREE.Mesh(skyGeo, skyMat));

  // 2. Main circular combat floor (top flush at y = 0)
  const floorRadius = arena.radius + 1.0;
  const floorMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(floorRadius, floorRadius + 1.2, 0.6, 48)),
    floorMat,
  );
  floorMesh.position.y = -0.3;
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  // Subtle lower abyss plinth
  const plinth = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(floorRadius + 2.2, floorRadius + 3.2, 1.4, 36)),
    trackMat(new THREE.MeshStandardMaterial({ color: arena.skyTopHex, roughness: 0.9, metalness: 0.1 })),
  );
  plinth.position.y = -1.3;
  group.add(plinth);

  // Outer carved rim curb + glowing rune ring
  const curb = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(arena.radius + 0.45, 0.28, 8, 56)),
    trimMat,
  );
  curb.rotation.x = Math.PI / 2;
  curb.position.y = 0.14;
  group.add(curb);

  const innerRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(arena.radius - 0.15, 0.08, 8, 56)),
    accentMat,
  );
  innerRing.rotation.x = Math.PI / 2;
  innerRing.position.y = 0.05;
  group.add(innerRing);

  const runeDisc = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(9.6, 48)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.daisRuneMap,
        color: arena.accentHex,
        transparent: true,
        opacity: 0.48,
        roughness: 0.45,
        metalness: 0.45,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    ),
  );
  runeDisc.rotation.x = -Math.PI / 2;
  runeDisc.position.y = 0.025;
  group.add(runeDisc);

  // 3. Cover pillars aligned strictly with physics colliders
  const pillarCapGeo = trackGeo(new THREE.BoxGeometry(1, 0.38, 1));
  const emberCapGeo = trackGeo(new THREE.OctahedronGeometry(0.32, 0));
  const pillarOrbs: { mesh: THREE.Mesh; baseY: number; phase: number }[] = [];

  for (const col of arena.colliders) {
    if (col.kind !== 'cylinder') continue;
    const h = col.maxY;
    const r = col.radius;
    const pGroup = new THREE.Group();
    pGroup.position.set(col.centerX, 0, col.centerZ);

    const base = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(r * 1.12, r * 1.2, 0.48, 8)),
      trimMat,
    );
    base.position.y = 0.24;
    base.castShadow = true;
    base.receiveShadow = true;
    pGroup.add(base);

    const shaft = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(r * 0.86, r * 0.96, h - 0.8, 8)),
      pillarMat,
    );
    shaft.position.y = 0.48 + (h - 0.8) / 2;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    pGroup.add(shaft);

    const cap = new THREE.Mesh(pillarCapGeo, trimMat);
    cap.scale.set(r * 2.1, 1, r * 2.1);
    cap.position.y = h - 0.16;
    cap.castShadow = true;
    pGroup.add(cap);

    const orbBaseY = h + 0.56;
    const orb = new THREE.Mesh(emberCapGeo, accentMat);
    orb.position.y = orbBaseY;
    pGroup.add(orb);
    pillarOrbs.push({ mesh: orb, baseY: orbBaseY, phase: pillarOrbs.length * 1.5 });

    group.add(pGroup);
  }

  // 4. Low-poly floating outer monolith shards for dramatic boss scale
  const monolithGeo = trackGeo(new THREE.OctahedronGeometry(1.0, 0));
  const monoliths: { mesh: THREE.Mesh; baseY: number; phase: number }[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const dist = arena.radius + 7.5 + (i % 2) * 3.5;
    const m = new THREE.Mesh(monolithGeo, i % 2 === 0 ? pillarMat : trimMat);
    const sx = 1.2 + (i % 3) * 0.45;
    const sy = 4.2 + (i % 2) * 2.4;
    m.scale.set(sx, sy, sx * 0.85);
    const baseY = 2.6 + (i % 3) * 1.4;
    m.position.set(Math.cos(a) * dist, baseY, Math.sin(a) * dist);
    m.rotation.y = a;
    group.add(m);
    monoliths.push({ mesh: m, baseY, phase: i * 0.9 });
  }

  // 5. Focused boss accent rim light (single light so Android perf stays fast)
  const accentLight = new THREE.PointLight(arena.accentHex, 2.8, 28, 1.3);
  accentLight.position.set(0, 5.2, -5.2);
  group.add(accentLight);

  const update = (elapsedSeconds: number) => {
    for (let i = 0; i < pillarOrbs.length; i++) {
      const orb = pillarOrbs[i];
      orb.mesh.rotation.y = elapsedSeconds * 1.2 + i;
      orb.mesh.position.y = orb.baseY + Math.sin(elapsedSeconds * 2.5 + orb.phase) * 0.14;
    }
    for (let i = 0; i < monoliths.length; i++) {
      const entry = monoliths[i];
      entry.mesh.position.y = entry.baseY + Math.sin(elapsedSeconds * 0.7 + entry.phase) * 0.42;
      entry.mesh.rotation.y += 0.0012;
    }
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    group.parent?.remove(group);
  };

  return { group, update, dispose };
}
