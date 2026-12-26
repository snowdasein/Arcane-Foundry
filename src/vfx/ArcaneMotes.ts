import * as THREE from 'three';

export interface ArcaneMotesHandle {
  mesh: THREE.InstancedMesh;
  update: (elapsedSeconds: number) => void;
  setActiveCount: (count: number) => void;
  dispose: () => void;
}

const _dummyPos = new THREE.Vector3();
const _dummyQuat = new THREE.Quaternion();
const _dummyScale = new THREE.Vector3();
const _dummyMat = new THREE.Matrix4();
const _euler = new THREE.Euler();

/**
 * Pooled InstancedMesh ambient arcane mote particles with zero per-frame allocations.
 * Adjusts visible instance count cleanly across Performance / Balanced / High tiers.
 */
export function createArcaneMotes(maxCount = 96): ArcaneMotesHandle {
  const geometry = new THREE.OctahedronGeometry(0.055, 0);
  const material = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });

  const mesh = new THREE.InstancedMesh(geometry, material, maxCount);
  mesh.name = 'arcane_motes_pool';
  mesh.frustumCulled = false;

  const baseAngle = new Float32Array(maxCount);
  const baseRadius = new Float32Array(maxCount);
  const baseHeight = new Float32Array(maxCount);
  const speed = new Float32Array(maxCount);
  const phase = new Float32Array(maxCount);
  const baseScale = new Float32Array(maxCount);

  const colorA = new THREE.Color(0x5ae0e6);
  const colorB = new THREE.Color(0xf0c975);
  const scratchColor = new THREE.Color();

  let seed = 4242;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < maxCount; i++) {
    baseAngle[i] = rand() * Math.PI * 2;
    baseRadius[i] = 2.2 + rand() * 11.5;
    baseHeight[i] = 0.65 + rand() * 5.2;
    speed[i] = 0.08 + rand() * 0.16;
    phase[i] = rand() * Math.PI * 2;
    baseScale[i] = 0.6 + rand() * 0.9;

    scratchColor.copy(i % 3 === 0 ? colorB : colorA);
    mesh.setColorAt(i, scratchColor);
  }
  if (mesh.instanceColor) {
    mesh.instanceColor.needsUpdate = true;
  }

  let activeCount = Math.min(64, maxCount);
  mesh.count = activeCount;

  const update = (elapsedSeconds: number) => {
    for (let i = 0; i < activeCount; i++) {
      const a = baseAngle[i] + elapsedSeconds * speed[i];
      const r = baseRadius[i] + Math.sin(elapsedSeconds * 0.6 + phase[i]) * 0.35;
      const y = baseHeight[i] + Math.sin(elapsedSeconds * 1.15 + phase[i]) * 0.38;

      _dummyPos.set(Math.cos(a) * r, y, Math.sin(a) * r);
      _euler.set(elapsedSeconds * 0.8 + phase[i], elapsedSeconds * 1.1, 0);
      _dummyQuat.setFromEuler(_euler);
      const pulse = 0.72 + 0.28 * Math.sin(elapsedSeconds * 2.2 + phase[i]);
      const s = baseScale[i] * pulse;
      _dummyScale.set(s, s, s);

      _dummyMat.compose(_dummyPos, _dummyQuat, _dummyScale);
      mesh.setMatrixAt(i, _dummyMat);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  const setActiveCount = (count: number) => {
    activeCount = Math.max(0, Math.min(maxCount, Math.round(count)));
    mesh.count = activeCount;
  };

  const dispose = () => {
    geometry.dispose();
    material.dispose();
  };

  // Populate initial transforms immediately so frame 0 renders properly
  update(0);

  return { mesh, update, setActiveCount, dispose };
}
