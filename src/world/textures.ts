import * as THREE from 'three';

export interface ProceduralTextureBundle {
  stoneAlbedo: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  stoneRoughness: THREE.CanvasTexture;
  daisRuneMap: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates deterministic, zero-404 procedural PBR textures using HTML5 2D Canvas.
 * Color/albedo textures use SRGBColorSpace; bump and roughness stay in linear space.
 */
export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureBundle {
  const anisotropy = Math.max(1, Math.min(maxAnisotropy, 8));

  // --- 1. Dressed warm limestone masonry albedo + bump + roughness ---
  const size = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  // Base mortar
  aCtx.fillStyle = '#6f6a5f';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#2d2d2d';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#f0f0f0';
  rCtx.fillRect(0, 0, size, size);

  const rows = 8;
  const rowH = size / rows;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let row = 0; row < rows; row++) {
    const cols = 4;
    const colW = size / cols;
    const offset = row % 2 === 0 ? 0 : colW * 0.5;
    for (let col = -1; col <= cols; col++) {
      const bx = col * colW + offset;
      const by = row * rowH;
      const pad = 4;
      const tone = 148 + Math.floor((rand() - 0.5) * 28);
      const warm = Math.floor((rand() - 0.5) * 10);
      aCtx.fillStyle = `rgb(${tone + 10 + warm}, ${tone + 4 + warm}, ${tone - 10})`;
      aCtx.fillRect(bx + pad, by + pad, colW - pad * 2, rowH - pad * 2);

      // Subtle bevel edge highlight
      aCtx.fillStyle = `rgba(255, 246, 224, ${0.12 + rand() * 0.08})`;
      aCtx.fillRect(bx + pad, by + pad, colW - pad * 2, 4);

      const bumpVal = 178 + Math.floor((rand() - 0.5) * 40);
      bCtx.fillStyle = `rgb(${bumpVal},${bumpVal},${bumpVal})`;
      bCtx.fillRect(bx + pad, by + pad, colW - pad * 2, rowH - pad * 2);

      const roughVal = 200 + Math.floor((rand() - 0.5) * 36);
      rCtx.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
      rCtx.fillRect(bx + pad, by + pad, colW - pad * 2, rowH - pad * 2);
    }
  }

  // Fine mineral grain speckles
  for (let i = 0; i < 4200; i++) {
    const gx = Math.floor(rand() * size);
    const gy = Math.floor(rand() * size);
    const gs = 1 + Math.floor(rand() * 2);
    const light = rand() > 0.5;
    aCtx.fillStyle = light ? 'rgba(255,252,244,0.08)' : 'rgba(60,55,48,0.08)';
    aCtx.fillRect(gx, gy, gs, gs);
    bCtx.fillStyle = light ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.14)';
    bCtx.fillRect(gx, gy, gs, gs);
  }

  const stoneAlbedo = new THREE.CanvasTexture(albedoCanvas);
  stoneAlbedo.colorSpace = THREE.SRGBColorSpace;
  stoneAlbedo.wrapS = stoneAlbedo.wrapT = THREE.RepeatWrapping;
  stoneAlbedo.repeat.set(4, 4);
  stoneAlbedo.anisotropy = anisotropy;

  const stoneBump = new THREE.CanvasTexture(bumpCanvas);
  stoneBump.wrapS = stoneBump.wrapT = THREE.RepeatWrapping;
  stoneBump.repeat.set(4, 4);
  stoneBump.anisotropy = anisotropy;

  const stoneRoughness = new THREE.CanvasTexture(roughCanvas);
  stoneRoughness.wrapS = stoneRoughness.wrapT = THREE.RepeatWrapping;
  stoneRoughness.repeat.set(4, 4);
  stoneRoughness.anisotropy = anisotropy;

  // --- 2. Sanctum inlaid compass & geometric arcane dais ring ---
  const rSize = 512;
  const runeCanvas = document.createElement('canvas');
  runeCanvas.width = rSize;
  runeCanvas.height = rSize;
  const dCtx = runeCanvas.getContext('2d')!;
  const cx = rSize / 2;
  const cy = rSize / 2;

  dCtx.clearRect(0, 0, rSize, rSize);

  const ringStroke = (radius: number, width: number, color: string) => {
    dCtx.beginPath();
    dCtx.arc(cx, cy, radius, 0, Math.PI * 2);
    dCtx.lineWidth = width;
    dCtx.strokeStyle = color;
    dCtx.stroke();
  };

  // Concentric bronze and verdigris inlaid bands
  ringStroke(236, 10, 'rgba(176, 138, 76, 0.85)');
  ringStroke(218, 2.5, 'rgba(47, 118, 122, 0.85)');
  ringStroke(174, 6, 'rgba(176, 138, 76, 0.72)');
  ringStroke(112, 3, 'rgba(54, 132, 136, 0.78)');
  ringStroke(62, 4, 'rgba(176, 138, 76, 0.82)');

  // Geometric 12-point compass lines
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI) / 6;
    const isMajor = i % 3 === 0;
    const inner = isMajor ? 62 : 112;
    const outer = isMajor ? 236 : 174;
    dCtx.beginPath();
    dCtx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
    dCtx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
    dCtx.lineWidth = isMajor ? 4 : 2;
    dCtx.strokeStyle = isMajor ? 'rgba(176, 138, 76, 0.88)' : 'rgba(54, 132, 136, 0.65)';
    dCtx.stroke();
  }

  // Stylized geometric rune notches around the outer band (non-text shapes)
  for (let i = 0; i < 36; i++) {
    const angle = (i * Math.PI * 2) / 36;
    const r0 = 186;
    const r1 = i % 3 === 0 ? 210 : 200;
    dCtx.beginPath();
    dCtx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0);
    dCtx.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
    dCtx.lineWidth = i % 3 === 0 ? 3.5 : 2;
    dCtx.strokeStyle = i % 3 === 0 ? 'rgba(52, 148, 152, 0.82)' : 'rgba(165, 128, 70, 0.65)';
    dCtx.stroke();
  }

  // Octagram star inside inner sanctuary circle
  dCtx.save();
  dCtx.strokeStyle = 'rgba(182, 144, 80, 0.72)';
  dCtx.lineWidth = 2.5;
  for (let offset = 0; offset < 2; offset++) {
    dCtx.beginPath();
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + (offset * Math.PI) / 4;
      const px = cx + Math.cos(a) * 108;
      const py = cy + Math.sin(a) * 108;
      if (k === 0) dCtx.moveTo(px, py);
      else dCtx.lineTo(px, py);
    }
    dCtx.closePath();
    dCtx.stroke();
  }
  dCtx.restore();

  const daisRuneMap = new THREE.CanvasTexture(runeCanvas);
  daisRuneMap.colorSpace = THREE.SRGBColorSpace;
  daisRuneMap.anisotropy = anisotropy;

  // --- 3. Soft radial contact shadow texture ---
  const sSize = 128;
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = sSize;
  shadowCanvas.height = sSize;
  const sCtx = shadowCanvas.getContext('2d')!;
  const grad = sCtx.createRadialGradient(
    sSize / 2,
    sSize / 2,
    sSize * 0.08,
    sSize / 2,
    sSize / 2,
    sSize * 0.48,
  );
  grad.addColorStop(0, 'rgba(18, 22, 30, 0.78)');
  grad.addColorStop(0.55, 'rgba(18, 22, 30, 0.34)');
  grad.addColorStop(1, 'rgba(18, 22, 30, 0.0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, sSize, sSize);

  const contactShadow = new THREE.CanvasTexture(shadowCanvas);

  return {
    stoneAlbedo,
    stoneBump,
    stoneRoughness,
    daisRuneMap,
    contactShadow,
    dispose: () => {
      stoneAlbedo.dispose();
      stoneBump.dispose();
      stoneRoughness.dispose();
      daisRuneMap.dispose();
      contactShadow.dispose();
    },
  };
}
