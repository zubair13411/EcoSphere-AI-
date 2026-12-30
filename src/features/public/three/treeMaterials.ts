import * as THREE from 'three';

export interface TreeMaterialSet {
  barkOuter: THREE.MeshPhysicalMaterial;
  heartwood: THREE.MeshStandardMaterial;
  xylemRing: THREE.MeshPhysicalMaterial;
  rootWood: THREE.MeshStandardMaterial;
  soilRing: THREE.MeshStandardMaterial;
  branchWood: THREE.MeshStandardMaterial;
  leafLight: THREE.MeshStandardMaterial;
  leafMid: THREE.MeshStandardMaterial;
  leafDark: THREE.MeshStandardMaterial;
  spore: THREE.MeshStandardMaterial;
  textures: THREE.Texture[];
  dispose: () => void;
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function seededRand(seedInit: number): () => number {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function createBarkMaps(maxAnisotropy: number): {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const [bCanvas, bCtx] = makeCanvas(512, 512);
  const [rCanvas, rCtx] = makeCanvas(512, 512);
  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, 512, 512);
  rCtx.fillStyle = '#b0b0b0';
  rCtx.fillRect(0, 0, 512, 512);

  const rand = seededRand(8391);
  // Deep vertical bark furrows + fine horizontal fissures
  for (let i = 0; i < 420; i++) {
    const x = rand() * 512;
    const y0 = rand() * 512;
    const len = 80 + rand() * 260;
    const w = 1.5 + rand() * 5.2;
    const dark = rand() > 0.42;

    bCtx.strokeStyle = dark ? `rgba(22,22,22,${0.32 + rand() * 0.42})` : `rgba(230,230,230,${0.25 + rand() * 0.35})`;
    bCtx.lineWidth = w;
    bCtx.beginPath();
    bCtx.moveTo(x, y0);
    bCtx.bezierCurveTo(
      x + (rand() - 0.5) * 18,
      y0 + len * 0.33,
      x + (rand() - 0.5) * 18,
      y0 + len * 0.66,
      x + (rand() - 0.5) * 10,
      y0 + len,
    );
    bCtx.stroke();

    rCtx.strokeStyle = dark ? `rgba(210,210,210,${0.35})` : `rgba(95,95,95,${0.3})`;
    rCtx.lineWidth = w;
    rCtx.beginPath();
    rCtx.moveTo(x, y0);
    rCtx.lineTo(x + (rand() - 0.5) * 10, y0 + len);
    rCtx.stroke();
  }

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2.6);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2.6);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = maxAnisotropy;

  return { bumpMap, roughnessMap };
}

function createGrowthRingTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const cx = size / 2;
  const cy = size / 2;
  const [canvas, ctx] = makeCanvas(size, size);

  const base = ctx.createRadialGradient(cx, cy, 8, cx, cy, 256);
  base.addColorStop(0, '#cfd2d7');
  base.addColorStop(0.5, '#9ea3ab');
  base.addColorStop(1, '#585c63');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  const rand = seededRand(2917);
  // Concentric annual tree growth rings
  for (let r = 14; r < 248; r += 6 + rand() * 8) {
    ctx.strokeStyle = rand() > 0.5 ? 'rgba(255,255,255,0.4)' : 'rgba(18,20,24,0.42)';
    ctx.lineWidth = 1.2 + rand() * 2.2;
    ctx.beginPath();
    for (let a = 0; a <= Math.PI * 2 + 0.1; a += 0.18) {
      const wobble = Math.sin(a * 3 + r * 0.08) * 3.5 + Math.cos(a * 5 - r * 0.05) * 2.0;
      const px = cx + Math.cos(a) * (r + wobble);
      const py = cy + Math.sin(a) * (r + wobble);
      if (a === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createSoilRingTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const cx = size / 2;
  const cy = size / 2;
  const [canvas, ctx] = makeCanvas(size, size);

  ctx.fillStyle = '#0f1013';
  ctx.fillRect(0, 0, size, size);

  // Subtle concentric topographic contour rings
  for (let r = 60; r < 500; r += 38) {
    ctx.strokeStyle = r % 76 === 0 ? 'rgba(244,244,242,0.22)' : 'rgba(244,244,242,0.08)';
    ctx.lineWidth = r % 76 === 0 ? 2.2 : 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Fine compass azimuth ticks along outer soil horizon
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const major = i % 6 === 0;
    const r0 = major ? 452 : 472;
    const r1 = 496;
    ctx.strokeStyle = major ? 'rgba(244,244,242,0.55)' : 'rgba(244,244,242,0.2)';
    ctx.lineWidth = major ? 2.5 : 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createTreeMaterials(maxAnisotropy: number): TreeMaterialSet {
  const { bumpMap, roughnessMap } = createBarkMaps(maxAnisotropy);
  const growthRingTex = createGrowthRingTexture(maxAnisotropy);
  const soilRingTex = createSoilRingTexture(maxAnisotropy);

  const barkOuter = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#2c2f34'),
    metalness: 0.42,
    roughness: 0.62,
    roughnessMap,
    bumpMap,
    bumpScale: 0.045,
    clearcoat: 0.08,
    clearcoatRoughness: 0.6,
    envMapIntensity: 1.05,
    side: THREE.DoubleSide,
  });

  const heartwood = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#cfd3d9'),
    map: growthRingTex,
    metalness: 0.22,
    roughness: 0.48,
    envMapIntensity: 1.1,
  });

  const xylemRing = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#eef1f4'),
    metalness: 0.92,
    roughness: 0.16,
    envMapIntensity: 1.65,
  });

  const rootWood = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3b3e45'),
    metalness: 0.35,
    roughness: 0.66,
    bumpMap,
    bumpScale: 0.025,
    envMapIntensity: 1.0,
  });

  const soilRing = new THREE.MeshStandardMaterial({
    map: soilRingTex,
    metalness: 0.25,
    roughness: 0.58,
    transparent: true,
    opacity: 0.88,
    envMapIntensity: 0.9,
    side: THREE.DoubleSide,
  });

  const branchWood = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#5a5f68'),
    metalness: 0.45,
    roughness: 0.5,
    bumpMap,
    bumpScale: 0.018,
    envMapIntensity: 1.2,
  });

  const leafLight = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f0f2f4'),
    metalness: 0.16,
    roughness: 0.38,
    envMapIntensity: 1.35,
    side: THREE.DoubleSide,
  });

  const leafMid = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#aeb4bc'),
    metalness: 0.22,
    roughness: 0.44,
    envMapIntensity: 1.2,
    side: THREE.DoubleSide,
  });

  const leafDark = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#525760'),
    metalness: 0.26,
    roughness: 0.52,
    envMapIntensity: 1.0,
    side: THREE.DoubleSide,
  });

  const spore = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f6f8fa'),
    emissive: new THREE.Color('#dbe1e8'),
    emissiveIntensity: 0.65,
    metalness: 0.05,
    roughness: 0.25,
  });

  const textures = [bumpMap, roughnessMap, growthRingTex, soilRingTex];
  const materials = [
    barkOuter,
    heartwood,
    xylemRing,
    rootWood,
    soilRing,
    branchWood,
    leafLight,
    leafMid,
    leafDark,
    spore,
  ];

  return {
    barkOuter,
    heartwood,
    xylemRing,
    rootWood,
    soilRing,
    branchWood,
    leafLight,
    leafMid,
    leafDark,
    spore,
    textures,
    dispose: () => {
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
