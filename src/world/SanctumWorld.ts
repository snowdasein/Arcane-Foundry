import * as THREE from 'three';
import { DEFAULT_ENGINE_CONFIG } from '../core/config';
import { groundHeightAt } from '../utils/math';
import {
  BRAZIER_POSITIONS,
  PILLAR_ANGLES,
  PILLAR_BROKEN_HEIGHTS,
  PILLAR_RING_RADIUS,
  SUN_GATE_Z,
} from './colliders';
import type { ProceduralTextureBundle } from './textures';

export interface SanctumWorldHandle {
  group: THREE.Group;
  update: (elapsedSeconds: number) => void;
  dispose: () => void;
}

/**
 * Builds the Phase 1 Sanctum Courtyard 3D test environment:
 * - Sky gradient dome matched to horizon FogExp2
 * - Extended sculpted highland terrain fading into horizon mist
 * - Circular dressed-limestone arena dais with inlaid compass rune disc
 * - Composite hero landmark: Sun-Gate Archway & hovering Arcane Obelisk
 * - 6 composite colonnade pillars & 4 tripod flame braziers
 * - Instanced weathered boulders & stylized highland cypress trees grounded flush
 */
export function createSanctumWorld(textures: ProceduralTextureBundle): SanctumWorldHandle {
  const group = new THREE.Group();
  group.name = 'sanctum_courtyard_world';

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

  // --- Shared PBR materials (varied roughness & metalness) ---
  const stoneSlabMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff, // Never darken mapped albedo
      map: textures.stoneAlbedo,
      bumpMap: textures.stoneBump,
      bumpScale: 0.055,
      roughnessMap: textures.stoneRoughness,
      roughness: 0.9,
      metalness: 0.04,
    }),
  );

  const carvedStoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb6ad9d,
      bumpMap: textures.stoneBump,
      bumpScale: 0.04,
      roughness: 0.86,
      metalness: 0.05,
    }),
  );

  const darkBasaltMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x323b47,
      roughness: 0.78,
      metalness: 0.1,
    }),
  );

  const bronzeTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc29346,
      roughness: 0.28,
      metalness: 0.88,
    }),
  );

  const verdigrisCapMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b6d6c,
      roughness: 0.56,
      metalness: 0.42,
    }),
  );

  const obeliskCrystalMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x45d3de,
      emissive: 0x167a8a,
      emissiveIntensity: 1.05,
      roughness: 0.08,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    }),
  );

  const flameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf48c2a,
    }),
  );

  const flameInnerMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffe48c,
    }),
  );

  // --- 1. Gradient Sky Dome (horizon seamlessly matches FogExp2) ---
  const skyGeo = trackGeo(new THREE.SphereGeometry(95, 24, 16));
  const skyMat = trackMat(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenithColor: { value: new THREE.Color(0x284e7a) },
        uMidSkyColor: { value: new THREE.Color(0x638db8) },
        uHorizonColor: { value: new THREE.Color(0xd5c8b4) },
        uFogColor: { value: new THREE.Color(DEFAULT_ENGINE_CONFIG.fogColorHex) },
        uSunDirection: { value: new THREE.Vector3(-0.35, 0.34, -0.87).normalize() },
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
        uniform vec3 uSunDirection;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          vec3 sky = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.28, h));
          sky = mix(sky, uZenithColor, smoothstep(0.2, 0.78, h));
          // Blend lower skirt into fog color for seamless distant hills
          float mist = smoothstep(0.06, -0.04, vWorldDir.y);
          sky = mix(sky, uFogColor, mist);
          // Warm solar glow behind the Sun-Gate Archway
          float sunAmt = max(dot(vWorldDir, uSunDirection), 0.0);
          sky += vec3(1.0, 0.78, 0.48) * pow(sunAmt, 14.0) * 0.28;
          sky += vec3(1.0, 0.92, 0.72) * pow(sunAmt, 120.0) * 0.55;
          gl_FragColor = vec4(sky, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  );
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.name = 'sky_dome';
  group.add(skyDome);

  // --- 2. Extended Sculpted Terrain Ring (natural horizon, no floating box) ---
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(116, 116, 48, 48));
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const meadowColor = new THREE.Color(0x4b5f41);
  const dryGrassColor = new THREE.Color(0x6c7250);
  const apronStoneColor = new THREE.Color(0x8e8878);
  const ridgeSlateColor = new THREE.Color(0x52615e);
  const scratchColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = groundHeightAt(x, z);
    posAttr.setY(i, y);

    const dist = Math.hypot(x, z);
    if (dist < 12.8) {
      scratchColor.copy(apronStoneColor);
    } else if (dist < 26) {
      const t = (dist - 12.8) / 13.2;
      scratchColor.copy(dryGrassColor).lerp(meadowColor, t);
    } else {
      const t = Math.min(1, (dist - 26) / 28);
      scratchColor.copy(meadowColor).lerp(ridgeSlateColor, t * 0.72);
    }
    const noise = (Math.sin(x * 0.35) * Math.cos(z * 0.35)) * 0.035;
    scratchColor.offsetHSL(0, 0, noise);
    colors[i * 3] = scratchColor.r;
    colors[i * 3 + 1] = scratchColor.g;
    colors[i * 3 + 2] = scratchColor.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
    }),
  );
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.name = 'sanctum_terrain';
  terrain.position.y = -0.04; // Just below the dais floor to prevent Z-fighting
  terrain.receiveShadow = true;
  group.add(terrain);

  // --- 3. Circular Elevated Arena Dais ---
  const daisUpper = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(10.8, 11.4, 0.36, 40)),
    stoneSlabMat,
  );
  daisUpper.position.y = -0.18; // Top flush at y = 0.0
  daisUpper.receiveShadow = true;
  group.add(daisUpper);

  // Outer carved bronze-trimmed curb ring
  const daisCurb = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(10.82, 0.14, 8, 48)),
    bronzeTrimMat,
  );
  daisCurb.rotation.x = Math.PI / 2;
  daisCurb.position.y = 0.02;
  group.add(daisCurb);

  // Lower stepped apron
  const daisStep = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(12.0, 12.6, 0.28, 40)),
    darkBasaltMat,
  );
  daisStep.position.y = -0.4;
  daisStep.receiveShadow = true;
  group.add(daisStep);

  // Inlaid compass rune disc offset slightly above y=0 with polygonOffset
  const runeDisc = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(7.6, 48)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.daisRuneMap,
        transparent: true,
        opacity: 0.92,
        roughness: 0.52,
        metalness: 0.45,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    ),
  );
  runeDisc.rotation.x = -Math.PI / 2;
  runeDisc.position.y = 0.022;
  runeDisc.receiveShadow = true;
  group.add(runeDisc);

  // --- 4. Hero Landmark: Sun-Gate Archway & Hovering Arcane Obelisk ---
  const archGroup = new THREE.Group();
  archGroup.name = 'sun_gate_landmark';
  archGroup.position.set(0, 0, SUN_GATE_Z);
  group.add(archGroup);

  const archBasePlinthGeo = trackGeo(new THREE.BoxGeometry(2.1, 0.55, 1.8));
  const archShaftGeo = trackGeo(new THREE.CylinderGeometry(0.58, 0.72, 5.2, 8));
  const archCapitalGeo = trackGeo(new THREE.BoxGeometry(1.7, 0.45, 1.55));
  const archTrimBandGeo = trackGeo(new THREE.CylinderGeometry(0.75, 0.75, 0.16, 8));

  for (const side of [-1, 1]) {
    const xOff = side * 3.1;
    const plinth = new THREE.Mesh(archBasePlinthGeo, darkBasaltMat);
    plinth.position.set(xOff, 0.275, 0);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    archGroup.add(plinth);

    const shaft = new THREE.Mesh(archShaftGeo, carvedStoneMat);
    shaft.position.set(xOff, 3.15, 0);
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    archGroup.add(shaft);

    const lowerBand = new THREE.Mesh(archTrimBandGeo, bronzeTrimMat);
    lowerBand.position.set(xOff, 1.35, 0);
    archGroup.add(lowerBand);

    const upperBand = new THREE.Mesh(archTrimBandGeo, bronzeTrimMat);
    upperBand.position.set(xOff, 4.95, 0);
    archGroup.add(upperBand);

    const capital = new THREE.Mesh(archCapitalGeo, verdigrisCapMat);
    capital.position.set(xOff, 5.8, 0);
    capital.castShadow = true;
    archGroup.add(capital);
  }

  // Curved keystone stone arch spanning between columns
  const mainArch = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(3.1, 0.54, 10, 28, Math.PI)),
    carvedStoneMat,
  );
  mainArch.position.set(0, 5.78, 0);
  mainArch.castShadow = true;
  mainArch.receiveShadow = true;
  archGroup.add(mainArch);

  const innerBronzeArch = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(2.58, 0.08, 8, 28, Math.PI)),
    bronzeTrimMat,
  );
  innerBronzeArch.position.set(0, 5.78, 0);
  archGroup.add(innerBronzeArch);

  const keystone = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.95, 1.28, 1.18)),
    darkBasaltMat,
  );
  keystone.position.set(0, 8.92, 0);
  keystone.castShadow = true;
  archGroup.add(keystone);

  // Hovering Obelisk Shard & Astrolabe Rings centered inside the archway
  const obeliskPedestal = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.92, 1.25, 0.45, 8)),
    darkBasaltMat,
  );
  obeliskPedestal.position.set(0, 0.225, 0);
  obeliskPedestal.receiveShadow = true;
  archGroup.add(obeliskPedestal);

  const obeliskGroup = new THREE.Group();
  obeliskGroup.position.set(0, 4.2, 0);
  archGroup.add(obeliskGroup);

  const obeliskCore = new THREE.Mesh(
    trackGeo(new THREE.OctahedronGeometry(0.75, 0)),
    obeliskCrystalMat,
  );
  obeliskCore.scale.set(0.78, 2.25, 0.78);
  obeliskGroup.add(obeliskCore);

  const astrolabeOuter = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1.42, 0.055, 8, 32)),
    bronzeTrimMat,
  );
  astrolabeOuter.rotation.x = Math.PI / 6;
  obeliskGroup.add(astrolabeOuter);

  const astrolabeInner = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1.06, 0.04, 8, 28)),
    verdigrisCapMat,
  );
  astrolabeInner.rotation.y = Math.PI / 3;
  obeliskGroup.add(astrolabeInner);

  // Subtle unshadowed warm/teal beacon point light at the landmark (<= 4 active lights total)
  const archLight = new THREE.PointLight(0x5ae0e6, 2.4, 14, 1.6);
  archLight.position.set(0, 4.2, 0.6);
  archGroup.add(archLight);

  // --- 5. Perimeter Composite Colonnade Pillars (6 pillars around dais) ---
  const pillarBaseGeo = trackGeo(new THREE.BoxGeometry(1.05, 0.35, 1.05));
  const pillarShaftGeo = trackGeo(new THREE.CylinderGeometry(0.3, 0.36, 3.1, 8));
  const pillarCapGeo = trackGeo(new THREE.BoxGeometry(0.95, 0.28, 0.95));
  const pillarCollarGeo = trackGeo(new THREE.TorusGeometry(0.36, 0.045, 8, 12));

  PILLAR_ANGLES.forEach((angle, idx) => {
    const r = PILLAR_RING_RADIUS;
    const px = Math.sin(angle) * r;
    const pz = Math.cos(angle) * r;
    const heightScale = PILLAR_BROKEN_HEIGHTS[idx];

    const pillar = new THREE.Group();
    pillar.position.set(px, 0, pz);
    pillar.rotation.y = -angle;

    const base = new THREE.Mesh(pillarBaseGeo, darkBasaltMat);
    base.position.y = 0.175;
    base.castShadow = true;
    base.receiveShadow = true;
    pillar.add(base);

    const shaft = new THREE.Mesh(pillarShaftGeo, carvedStoneMat);
    shaft.scale.y = heightScale;
    shaft.position.y = 0.35 + (3.1 * heightScale) / 2;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    pillar.add(shaft);

    const collar = new THREE.Mesh(pillarCollarGeo, bronzeTrimMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.65;
    pillar.add(collar);

    if (heightScale > 0.9) {
      const cap = new THREE.Mesh(pillarCapGeo, verdigrisCapMat);
      cap.position.y = 0.35 + 3.1 * heightScale + 0.14;
      cap.castShadow = true;
      pillar.add(cap);
    }

    group.add(pillar);
  });

  // --- 6. Standing Tripod Braziers (4 flanking warm focal accents) ---
  const brazierBowlGeo = trackGeo(new THREE.LatheGeometry([
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.28, 0.04),
    new THREE.Vector2(0.46, 0.22),
    new THREE.Vector2(0.5, 0.3),
    new THREE.Vector2(0.44, 0.31),
  ], 12));
  const brazierLegGeo = trackGeo(new THREE.CylinderGeometry(0.04, 0.055, 1.05, 6));
  const flameOuterGeo = trackGeo(new THREE.ConeGeometry(0.22, 0.56, 7));
  const flameInnerGeo = trackGeo(new THREE.ConeGeometry(0.11, 0.34, 6));

  const brazierFlames: THREE.Mesh[] = [];
  BRAZIER_POSITIONS.forEach(([bx, bz]) => {
    const brazier = new THREE.Group();
    brazier.position.set(bx, 0, bz);

    // Three splayed bronze legs
    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI * 2) / 3;
      const leg = new THREE.Mesh(brazierLegGeo, darkBasaltMat);
      leg.position.set(Math.cos(a) * 0.24, 0.5, Math.sin(a) * 0.24);
      leg.rotation.z = Math.cos(a) * 0.18;
      leg.rotation.x = -Math.sin(a) * 0.18;
      leg.castShadow = true;
      brazier.add(leg);
    }

    const bowl = new THREE.Mesh(brazierBowlGeo, bronzeTrimMat);
    bowl.position.y = 0.88;
    bowl.castShadow = true;
    brazier.add(bowl);

    const flameOuter = new THREE.Mesh(flameOuterGeo, flameMat);
    flameOuter.position.y = 1.38;
    brazier.add(flameOuter);
    brazierFlames.push(flameOuter);

    const flameInner = new THREE.Mesh(flameInnerGeo, flameInnerMat);
    flameInner.position.y = 1.31;
    brazier.add(flameInner);

    group.add(brazier);
  });

  // --- 7. Instanced Perimeter Rocks (28 weathered outcrops grounded on terrain) ---
  const rockGeo = trackGeo(new THREE.DodecahedronGeometry(1.0, 0));
  const rockMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  const rockCount = 28;
  const rocksMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  rocksMesh.name = 'perimeter_rocks';
  rocksMesh.receiveShadow = true;

  // --- 8. Instanced Stylized Highland Pines (32 trunk + dual-tier canopy sets) ---
  const treeCount = 32;
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.28, 1.5, 6));
  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b3b2c,
      roughness: 0.94,
      metalness: 0.0,
    }),
  );
  const canopyLowerGeo = trackGeo(new THREE.ConeGeometry(1.38, 3.2, 7));
  const canopyUpperGeo = trackGeo(new THREE.ConeGeometry(0.95, 2.8, 7));
  const canopyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.0,
    }),
  );
  const trunksMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const canopiesLowerMesh = new THREE.InstancedMesh(canopyLowerGeo, canopyMat, treeCount);
  const canopiesUpperMesh = new THREE.InstancedMesh(canopyUpperGeo, canopyMat, treeCount);
  trunksMesh.name = 'highland_tree_trunks';
  canopiesLowerMesh.name = 'highland_tree_canopies_lower';
  canopiesUpperMesh.name = 'highland_tree_canopies_upper';

  const dummy = new THREE.Object3D();
  const tempColor = new THREE.Color();
  let seed = 8801;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < rockCount; i++) {
    const angle = (i / rockCount) * Math.PI * 2 + (rand() - 0.5) * 0.22;
    const radius = 14.5 + rand() * 14.0;
    const rx = Math.cos(angle) * radius;
    const rz = Math.sin(angle) * radius;
    const ry = groundHeightAt(rx, rz);

    const sx = 0.85 + rand() * 1.45;
    const sy = 0.55 + rand() * 0.85;
    const sz = 0.85 + rand() * 1.25;

    dummy.position.set(rx, ry + sy * 0.28, rz);
    dummy.rotation.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.35);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    rocksMesh.setMatrixAt(i, dummy.matrix);

    const shade = 0.42 + rand() * 0.14;
    tempColor.setRGB(shade * 1.03, shade * 1.0, shade * 0.92, THREE.SRGBColorSpace);
    rocksMesh.setColorAt(i, tempColor);
  }
  rocksMesh.instanceMatrix.needsUpdate = true;
  if (rocksMesh.instanceColor) rocksMesh.instanceColor.needsUpdate = true;
  rocksMesh.computeBoundingSphere();
  group.add(rocksMesh);

  for (let i = 0; i < treeCount; i++) {
    // Keep front-south sightline open around spawn camera
    const angle = (i / treeCount) * Math.PI * 2 + (rand() - 0.5) * 0.14;
    const nearSouthCamera = Math.abs(Math.sin(angle) - 1) < 0.08 && Math.abs(Math.cos(angle)) < 0.38;
    const radius = (nearSouthCamera ? 29.0 : 19.5) + rand() * 18.0;
    const tx = Math.cos(angle) * radius;
    const tz = Math.sin(angle) * radius;
    const ty = groundHeightAt(tx, tz);
    const scale = 0.86 + rand() * 0.44;
    const yaw = rand() * Math.PI * 2;
    const widthVar = 0.88 + rand() * 0.24;

    dummy.position.set(tx, ty + 0.65 * scale, tz);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(scale, scale, scale);
    dummy.updateMatrix();
    trunksMesh.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tx, ty + 2.45 * scale, tz);
    dummy.scale.set(scale * widthVar, scale, scale * widthVar);
    dummy.updateMatrix();
    canopiesLowerMesh.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tx, ty + 4.05 * scale, tz);
    dummy.rotation.set(0, yaw + 0.45, 0);
    dummy.scale.set(scale * widthVar, scale * 1.05, scale * widthVar);
    dummy.updateMatrix();
    canopiesUpperMesh.setMatrixAt(i, dummy.matrix);

    // Rich deep pine-olive green in proper sRGB space
    const gBase = 0.32 + rand() * 0.13;
    tempColor.setRGB(gBase * 0.58, gBase, gBase * 0.62, THREE.SRGBColorSpace);
    canopiesLowerMesh.setColorAt(i, tempColor);
    tempColor.setRGB(gBase * 0.66, gBase * 1.12, gBase * 0.7, THREE.SRGBColorSpace);
    canopiesUpperMesh.setColorAt(i, tempColor);
  }
  trunksMesh.instanceMatrix.needsUpdate = true;
  canopiesLowerMesh.instanceMatrix.needsUpdate = true;
  canopiesUpperMesh.instanceMatrix.needsUpdate = true;
  if (canopiesLowerMesh.instanceColor) canopiesLowerMesh.instanceColor.needsUpdate = true;
  if (canopiesUpperMesh.instanceColor) canopiesUpperMesh.instanceColor.needsUpdate = true;
  trunksMesh.computeBoundingSphere();
  canopiesLowerMesh.computeBoundingSphere();
  canopiesUpperMesh.computeBoundingSphere();
  group.add(trunksMesh, canopiesLowerMesh, canopiesUpperMesh);

  const update = (elapsedSeconds: number) => {
    // Hovering Arcane Obelisk & dual astrolabe rings
    obeliskGroup.position.y = 4.2 + Math.sin(elapsedSeconds * 1.15) * 0.22;
    obeliskCore.rotation.y = elapsedSeconds * 0.55;
    astrolabeOuter.rotation.z = elapsedSeconds * 0.38;
    astrolabeOuter.rotation.y = elapsedSeconds * 0.2;
    astrolabeInner.rotation.x = -elapsedSeconds * 0.52;
    astrolabeInner.rotation.z = elapsedSeconds * 0.31;

    // Gentle living flame flicker on tripod braziers
    for (let i = 0; i < brazierFlames.length; i++) {
      const f = brazierFlames[i];
      const wobble = 0.92 + Math.sin(elapsedSeconds * 6.5 + i * 1.9) * 0.08 + Math.cos(elapsedSeconds * 11.2 + i) * 0.05;
      f.scale.set(0.95 + (1 - wobble) * 0.5, wobble, 0.95 + (1 - wobble) * 0.5);
    }
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return { group, update, dispose };
}
