import * as THREE from 'three';
import { createTreeMaterials, type TreeMaterialSet } from './treeMaterials';

export interface BarkPlatePart {
  mesh: THREE.Mesh;
  dirX: number;
  dirZ: number;
  liftY: number;
  restRotY: number;
}

export interface BranchPart {
  group: THREE.Group;
  dirX: number;
  dirZ: number;
  liftY: number;
  tiltAngle: number;
}

export interface LeafInstanceData {
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
  scale: number;
  driftDir: THREE.Vector3;
  phase: number;
  spinAxis: number;
}

export interface EcoTreeRig {
  root: THREE.Group;
  soilGroup: THREE.Group;
  rootsGroup: THREE.Group;
  barkPlates: BarkPlatePart[];
  heartwoodGroup: THREE.Group;
  xylemRings: THREE.Mesh[];
  primaryBranches: BranchPart[];
  secondaryBranches: BranchPart[];
  leafTiers: Array<{
    mesh: THREE.InstancedMesh;
    items: LeafInstanceData[];
    liftY: number;
    spreadMult: number;
  }>;
  sporesMesh: THREE.InstancedMesh;
  sporesData: LeafInstanceData[];
  materials: TreeMaterialSet;
  dispose: () => void;
}

function seededRand(seedInit: number): () => number {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/**
 * Build a gently arched ovate botanical leaf blade with crisp midrib curve.
 */
function createLeafGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(0.11, 0.08, 0.14, 0.24, 0.06, 0.36);
  shape.lineTo(0, 0.44);
  shape.lineTo(-0.06, 0.36);
  shape.bezierCurveTo(-0.14, 0.24, -0.11, 0.08, 0, 0);
  shape.closePath();

  const geo = new THREE.ShapeGeometry(shape, 7);
  // Gently fold & arch the leaf along length + width for lifelike light play
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const archZ = -Math.pow(y * 1.4, 2) * 0.12 + Math.abs(x) * 0.28;
    pos.setZ(i, archZ);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Build a smoothly tapered curved branch or root segment along a CatmullRomCurve3.
 */
function createTaperedTube(
  points: THREE.Vector3[],
  rStart: number,
  rEnd: number,
  tubularSegments = 16,
  radialSegments = 8,
): THREE.TubeGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, tubularSegments, 1, radialSegments, false);
  const pos = geo.attributes.position;
  const center = new THREE.Vector3();
  const vertex = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const u = i / tubularSegments;
    curve.getPointAt(u, center);
    const radius = THREE.MathUtils.lerp(rStart, rEnd, Math.pow(u, 0.85));
    for (let j = 0; j <= radialSegments; j++) {
      const idx = i * (radialSegments + 1) + j;
      vertex.fromBufferAttribute(pos, idx);
      vertex.sub(center).multiplyScalar(radius).add(center);
      pos.setXYZ(idx, vertex.x, vertex.y, vertex.z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

// Module-scope reusable scratch objects (zero GC in render loop)
const _dummy = new THREE.Object3D();

export function buildEcoTree(maxAnisotropy: number, isSoftwareGl: boolean): EcoTreeRig {
  const rand = seededRand(202612);
  const materials = createTreeMaterials(maxAnisotropy);
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  // -------------------------------------------------------------------------
  // 01. Soil Contour Strata Discs & Topographic Horizon
  // -------------------------------------------------------------------------
  const soilGroup = new THREE.Group();
  soilGroup.position.y = -1.62;
  const outerDisc = new THREE.Mesh(
    track(new THREE.CircleGeometry(2.38, 72)).rotateX(-Math.PI / 2),
    materials.soilRing,
  );
  const rimTorus = new THREE.Mesh(
    track(new THREE.TorusGeometry(2.38, 0.018, 12, 72)).rotateX(Math.PI / 2),
    materials.xylemRing,
  );
  const innerRim = new THREE.Mesh(
    track(new THREE.TorusGeometry(1.18, 0.012, 10, 56)).rotateX(Math.PI / 2),
    materials.xylemRing,
  );
  innerRim.position.y = -0.04;
  soilGroup.add(outerDisc, rimTorus, innerRim);
  root.add(soilGroup);

  // -------------------------------------------------------------------------
  // 02. Deep Taproot & Sweeping Lateral Root System
  // -------------------------------------------------------------------------
  const rootsGroup = new THREE.Group();
  // Central taproot descending gracefully beneath soil
  const taproot = new THREE.Mesh(
    track(
      createTaperedTube(
        [
          new THREE.Vector3(0, -1.05, 0),
          new THREE.Vector3(0.08, -1.55, -0.05),
          new THREE.Vector3(-0.06, -2.18, 0.04),
          new THREE.Vector3(0.02, -2.72, -0.02),
        ],
        0.24,
        0.025,
        14,
        8,
      ),
    ),
    materials.rootWood,
  );
  rootsGroup.add(taproot);

  const rootCount = 8;
  for (let i = 0; i < rootCount; i++) {
    const a = (i / rootCount) * Math.PI * 2 + (rand() - 0.5) * 0.25;
    const reach = 1.45 + rand() * 0.65;
    const depth = -1.78 - rand() * 0.45;
    const pts = [
      new THREE.Vector3(Math.cos(a) * 0.14, -1.12, Math.sin(a) * 0.14),
      new THREE.Vector3(Math.cos(a) * reach * 0.36, -1.45, Math.sin(a) * reach * 0.36),
      new THREE.Vector3(
        Math.cos(a + 0.18) * reach * 0.72,
        -1.66 - rand() * 0.16,
        Math.sin(a + 0.18) * reach * 0.72,
      ),
      new THREE.Vector3(Math.cos(a - 0.08) * reach, depth, Math.sin(a - 0.08) * reach),
    ];
    const rMesh = new THREE.Mesh(track(createTaperedTube(pts, 0.16, 0.02, 16, 7)), materials.rootWood);
    rootsGroup.add(rMesh);

    // Forked secondary rootlet
    const mid = pts[1];
    const subA = a + (i % 2 === 0 ? 0.48 : -0.48);
    const subMesh = new THREE.Mesh(
      track(
        createTaperedTube(
          [
            mid.clone(),
            new THREE.Vector3(
              mid.x + Math.cos(subA) * 0.55,
              mid.y - 0.24,
              mid.z + Math.sin(subA) * 0.55,
            ),
            new THREE.Vector3(
              mid.x + Math.cos(subA) * 0.92,
              mid.y - 0.54,
              mid.z + Math.sin(subA) * 0.92,
            ),
          ],
          0.075,
          0.012,
          10,
          6,
        ),
      ),
      materials.rootWood,
    );
    rootsGroup.add(subMesh);
  }
  root.add(rootsGroup);

  // -------------------------------------------------------------------------
  // 03. Heartwood Core & Glowing Annual Growth Rings (Central Axis)
  // -------------------------------------------------------------------------
  const heartwoodGroup = new THREE.Group();
  const coreGeo = track(new THREE.CylinderGeometry(0.16, 0.28, 2.35, 24));
  const coreMesh = new THREE.Mesh(coreGeo, materials.heartwood);
  coreMesh.position.y = 0.0;
  heartwoodGroup.add(coreMesh);

  // Annual growth cross-section rings that drift apart along Y on scroll
  const xylemRings: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const r = 0.34 - i * 0.022;
    const ringGeo = track(new THREE.TorusGeometry(r, 0.014, 10, 40)).rotateX(Math.PI / 2);
    const ringMesh = new THREE.Mesh(ringGeo, materials.xylemRing);
    ringMesh.position.y = -0.88 + i * 0.35;
    ringMesh.userData.restY = ringMesh.position.y;
    ringMesh.userData.spreadY = (i - 2.5) * 0.26;
    heartwoodGroup.add(ringMesh);
    xylemRings.push(ringMesh);
  }
  root.add(heartwoodGroup);

  // -------------------------------------------------------------------------
  // 04. Outer Sculpted Bark Plates (Peel radially outward when scrolling!)
  // -------------------------------------------------------------------------
  const barkPlates: BarkPlatePart[] = [];
  const plateCount = 6;
  const arcLen = (Math.PI * 2) / plateCount - 0.08;
  for (let i = 0; i < plateCount; i++) {
    const thetaStart = (i / plateCount) * Math.PI * 2;
    const midAngle = thetaStart + arcLen / 2;
    const plateGeo = track(
      new THREE.CylinderGeometry(0.24, 0.41, 2.45, 10, 8, true, thetaStart, arcLen),
    );
    const plateMesh = new THREE.Mesh(plateGeo, materials.barkOuter);
    plateMesh.position.y = -0.05;
    root.add(plateMesh);

    barkPlates.push({
      mesh: plateMesh,
      dirX: Math.sin(midAngle),
      dirZ: Math.cos(midAngle),
      liftY: (i % 2 === 0 ? 0.14 : -0.1),
      restRotY: 0,
    });
  }

  // -------------------------------------------------------------------------
  // 05 & 06. Primary Boughs & Forked Secondary Branch Network
  // -------------------------------------------------------------------------
  const primaryBranches: BranchPart[] = [];
  const secondaryBranches: BranchPart[] = [];
  const branchTips: Array<{ tip: THREE.Vector3; dir: THREE.Vector3 }> = [];

  const boughCount = 7;
  for (let i = 0; i < boughCount; i++) {
    const a = (i / boughCount) * Math.PI * 2 + (rand() - 0.5) * 0.2;
    const startY = 0.72 + (i % 3) * 0.24;
    const reach = 1.25 + rand() * 0.48;
    const rise = 1.05 + rand() * 0.55;

    const p0 = new THREE.Vector3(Math.cos(a) * 0.08, startY, Math.sin(a) * 0.08);
    const p1 = new THREE.Vector3(Math.cos(a) * reach * 0.42, startY + rise * 0.42, Math.sin(a) * reach * 0.42);
    const p2 = new THREE.Vector3(
      Math.cos(a + 0.14) * reach * 0.78,
      startY + rise * 0.78,
      Math.sin(a + 0.14) * reach * 0.78,
    );
    const p3 = new THREE.Vector3(
      Math.cos(a + 0.08) * reach,
      startY + rise,
      Math.sin(a + 0.08) * reach,
    );

    const pGroup = new THREE.Group();
    const pMesh = new THREE.Mesh(
      track(createTaperedTube([p0, p1, p2, p3], 0.125, 0.032, 16, 8)),
      materials.branchWood,
    );
    pGroup.add(pMesh);
    root.add(pGroup);

    primaryBranches.push({
      group: pGroup,
      dirX: Math.cos(a),
      dirZ: Math.sin(a),
      liftY: 0.45 + (i % 3) * 0.18,
      tiltAngle: 0.16,
    });

    // Save main tip
    branchTips.push({
      tip: p3.clone(),
      dir: new THREE.Vector3(Math.cos(a), 0.7, Math.sin(a)).normalize(),
    });

    // 3 secondary sub-branches for each primary bough
    for (let s = 0; s < 3; s++) {
      const origin = s === 0 ? p1 : s === 1 ? p2 : p2.clone().lerp(p3, 0.5);
      const subAngle = a + (s === 0 ? 0.55 : s === 1 ? -0.58 : 0.1);
      const sReach = 0.58 + rand() * 0.45;
      const sRise = 0.52 + rand() * 0.48;
      const sEnd = new THREE.Vector3(
        origin.x + Math.cos(subAngle) * sReach,
        origin.y + sRise,
        origin.z + Math.sin(subAngle) * sReach,
      );
      const sMid = origin
        .clone()
        .lerp(sEnd, 0.5)
        .add(new THREE.Vector3((rand() - 0.5) * 0.18, 0.18, (rand() - 0.5) * 0.18));

      const sGroup = new THREE.Group();
      const sMesh = new THREE.Mesh(
        track(createTaperedTube([origin.clone(), sMid, sEnd], 0.052, 0.012, 10, 6)),
        materials.branchWood,
      );
      sGroup.add(sMesh);
      root.add(sGroup);

      secondaryBranches.push({
        group: sGroup,
        dirX: Math.cos(subAngle),
        dirZ: Math.sin(subAngle),
        liftY: 0.92 + rand() * 0.45,
        tiltAngle: 0.22,
      });

      branchTips.push({
        tip: sEnd.clone(),
        dir: new THREE.Vector3(Math.cos(subAngle), 0.85, Math.sin(subAngle)).normalize(),
      });
    }
  }

  // Central leader crown branch
  const leaderGroup = new THREE.Group();
  const leaderMesh = new THREE.Mesh(
    track(
      createTaperedTube(
        [
          new THREE.Vector3(0, 0.95, 0),
          new THREE.Vector3(0.06, 1.85, -0.05),
          new THREE.Vector3(-0.04, 2.55, 0.04),
          new THREE.Vector3(0.02, 3.02, -0.02),
        ],
        0.13,
        0.02,
        14,
        7,
      ),
    ),
    materials.branchWood,
  );
  leaderGroup.add(leaderMesh);
  root.add(leaderGroup);
  primaryBranches.push({ group: leaderGroup, dirX: 0, dirZ: 0, liftY: 0.72, tiltAngle: 0 });
  branchTips.push({ tip: new THREE.Vector3(0, 2.9, 0), dir: new THREE.Vector3(0, 1, 0) });

  // -------------------------------------------------------------------------
  // 07–09. Layered Instanced Leaf Crown (Real curved ovate leaves!)
  // -------------------------------------------------------------------------
  const leafGeo = track(createLeafGeometry());
  const tierConfigs = [
    { name: 'inner', count: 190, mat: materials.leafDark, spread: 0.62, liftY: 0.72, spreadMult: 1.24, scaleBase: 0.68 },
    { name: 'mid', count: 290, mat: materials.leafMid, spread: 0.88, liftY: 1.16, spreadMult: 1.42, scaleBase: 0.82 },
    { name: 'outer', count: 360, mat: materials.leafLight, spread: 1.08, liftY: 1.62, spreadMult: 1.6, scaleBase: 0.88 },
  ];

  const leafTiers: EcoTreeRig['leafTiers'] = [];

  for (const cfg of tierConfigs) {
    const inst = new THREE.InstancedMesh(leafGeo, cfg.mat, cfg.count);
    const items: LeafInstanceData[] = [];

    for (let i = 0; i < cfg.count; i++) {
      const anchor = branchTips[i % branchTips.length];
      // Organic spherical cluster around each branch tip
      const phi = Math.acos(1 - 2 * rand());
      const theta = rand() * Math.PI * 2;
      const dist = Math.pow(rand(), 0.55) * cfg.spread;

      const ox = Math.sin(phi) * Math.cos(theta) * dist;
      const oy = Math.cos(phi) * dist * 0.68;
      const oz = Math.sin(phi) * Math.sin(theta) * dist;

      const basePos = new THREE.Vector3(
        anchor.tip.x + ox,
        Math.max(1.25, anchor.tip.y + oy),
        anchor.tip.z + oz,
      );

      const baseRot = new THREE.Euler(
        (rand() - 0.5) * 1.6,
        rand() * Math.PI * 2,
        (rand() - 0.5) * 1.4,
      );
      const scale = cfg.scaleBase * (0.65 + rand() * 0.65);

      const driftDir = basePos.clone().sub(new THREE.Vector3(0, 1.5, 0)).normalize();
      driftDir.y = Math.max(0.25, driftDir.y + 0.35);

      items.push({
        basePos,
        baseRot,
        scale,
        driftDir,
        phase: rand() * Math.PI * 2,
        spinAxis: (rand() - 0.5) * 1.4,
      });

      _dummy.position.copy(basePos);
      _dummy.rotation.copy(baseRot);
      _dummy.scale.setScalar(scale);
      _dummy.updateMatrix();
      inst.setMatrixAt(i, _dummy.matrix);
    }

    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = !isSoftwareGl;
    inst.receiveShadow = !isSoftwareGl;
    root.add(inst);

    leafTiers.push({
      mesh: inst,
      items,
      liftY: cfg.liftY,
      spreadMult: cfg.spreadMult,
    });
  }

  // -------------------------------------------------------------------------
  // 10. Airborne Carbon / Oxygen Exchange Spores & Seeds
  // -------------------------------------------------------------------------
  const sporeCount = 110;
  const sporeGeo = track(new THREE.OctahedronGeometry(0.036, 0));
  const sporesMesh = new THREE.InstancedMesh(sporeGeo, materials.spore, sporeCount);
  const sporesData: LeafInstanceData[] = [];

  for (let i = 0; i < sporeCount; i++) {
    const angle = rand() * Math.PI * 2;
    const rad = 0.8 + rand() * 2.1;
    const basePos = new THREE.Vector3(
      Math.cos(angle) * rad,
      0.9 + rand() * 2.5,
      Math.sin(angle) * rad,
    );
    sporesData.push({
      basePos,
      baseRot: new THREE.Euler(rand() * 3, rand() * 3, rand() * 3),
      scale: 0.45 + rand() * 0.95,
      driftDir: new THREE.Vector3(Math.cos(angle) * 0.85, 0.75 + rand() * 0.8, Math.sin(angle) * 0.85),
      phase: rand() * Math.PI * 2,
      spinAxis: (rand() - 0.5) * 2.0,
    });

    _dummy.position.copy(basePos);
    _dummy.rotation.copy(sporesData[i].baseRot);
    _dummy.scale.setScalar(sporesData[i].scale);
    _dummy.updateMatrix();
    sporesMesh.setMatrixAt(i, _dummy.matrix);
  }
  sporesMesh.instanceMatrix.needsUpdate = true;
  root.add(sporesMesh);

  root.traverse((child) => {
    if (
      child instanceof THREE.Mesh &&
      !(child instanceof THREE.InstancedMesh) &&
      child.material !== materials.soilRing
    ) {
      child.castShadow = !isSoftwareGl;
      child.receiveShadow = !isSoftwareGl;
    }
  });

  // Natural slight downward framing tilt so full crown & soil strata read crisply
  root.position.set(1.3, -0.45, 0);

  return {
    root,
    soilGroup,
    rootsGroup,
    barkPlates,
    heartwoodGroup,
    xylemRings,
    primaryBranches,
    secondaryBranches,
    leafTiers,
    sporesMesh,
    sporesData,
    materials,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.dispose();
    },
  };
}

/**
 * Scroll-driven exploded botanical disassembly + living breeze motion.
 */
export function applyTreePose(
  rig: EcoTreeRig,
  explodeProgress: number,
  elapsedSec: number,
  pointerX: number,
  pointerY: number,
  reducedMotion: boolean,
): void {
  const e = THREE.MathUtils.clamp(explodeProgress, 0, 1);
  const eased = e * e * (3 - 2 * e);

  // Gentle rotation & cursor parallax
  const swayY = reducedMotion ? 0 : Math.sin(elapsedSec * 0.35) * 0.04;
  rig.root.rotation.y = eased * 0.68 + pointerX * 0.24 + (reducedMotion ? 0 : elapsedSec * 0.045);
  rig.root.rotation.x = THREE.MathUtils.lerp(0.06, 0.16, eased) + pointerY * 0.1;
  rig.root.position.x = THREE.MathUtils.lerp(1.42, 1.05, eased);
  rig.root.position.y = THREE.MathUtils.lerp(-0.48, -0.68, eased) + swayY;

  // 01. Soil strata descends
  rig.soilGroup.position.y = THREE.MathUtils.lerp(-1.62, -2.55, eased);
  rig.soilGroup.rotation.y = eased * 0.4;

  // 02. Root network separates downward below soil ring
  rig.rootsGroup.position.y = THREE.MathUtils.lerp(0, -0.58, eased);
  const rootScale = THREE.MathUtils.lerp(1, 1.14, eased);
  rig.rootsGroup.scale.set(rootScale, THREE.MathUtils.lerp(1, 1.08, eased), rootScale);

  // 03. Heartwood xylem rings sit tucked inside bark at rest, blooming outward on scroll
  for (const ring of rig.xylemRings) {
    const restY = ring.userData.restY as number;
    const spreadY = ring.userData.spreadY as number;
    ring.position.y = restY + spreadY * eased;
    ring.scale.setScalar(THREE.MathUtils.lerp(0.68, 1.38, eased));
    ring.rotation.z = eased * 0.2;
  }

  // 04. Outer bark plates peel radially outward exposing the heartwood core
  for (const bp of rig.barkPlates) {
    const radialOut = eased * 0.88;
    bp.mesh.position.x = bp.dirX * radialOut;
    bp.mesh.position.z = bp.dirZ * radialOut;
    bp.mesh.position.y = -0.05 + bp.liftY * eased;
    bp.mesh.rotation.y = bp.restRotY + eased * 0.12;
  }

  // 05. Primary structural limbs lift upward and fan outward
  for (const br of rig.primaryBranches) {
    br.group.position.x = br.dirX * eased * 0.48;
    br.group.position.z = br.dirZ * eased * 0.48;
    br.group.position.y = br.liftY * eased;
  }

  // 06. Secondary branches ascend higher and expand wider
  for (const sb of rig.secondaryBranches) {
    sb.group.position.x = sb.dirX * eased * 0.86;
    sb.group.position.z = sb.dirZ * eased * 0.86;
    sb.group.position.y = sb.liftY * eased;
  }

  // 07–09. Instanced leaf crowns float upward, fan outward, and gently flutter in wind
  const windAmp = reducedMotion ? 0 : 0.045 + eased * 0.05;
  for (const tier of rig.leafTiers) {
    const m = tier.mesh;
    const mult = THREE.MathUtils.lerp(1, tier.spreadMult, eased);
    const lift = tier.liftY * eased;
    for (let i = 0; i < tier.items.length; i++) {
      const it = tier.items[i];
      const flutter = reducedMotion ? 0 : Math.sin(elapsedSec * 1.4 + it.phase) * windAmp;

      _dummy.position.set(
        it.basePos.x * mult + it.driftDir.x * eased * 0.35 + flutter,
        it.basePos.y + lift + it.driftDir.y * eased * 0.28 + flutter * 0.6,
        it.basePos.z * mult + it.driftDir.z * eased * 0.35,
      );
      _dummy.rotation.set(
        it.baseRot.x + flutter * 2.2 + eased * it.spinAxis * 0.5,
        it.baseRot.y + eased * it.spinAxis,
        it.baseRot.z + flutter * 1.6,
      );
      _dummy.scale.setScalar(it.scale * THREE.MathUtils.lerp(1, 0.96, eased));
      _dummy.updateMatrix();
      m.setMatrixAt(i, _dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  }

  // 10. Airborne carbon/oxygen spores drift gracefully around the crown
  for (let i = 0; i < rig.sporesData.length; i++) {
    const sp = rig.sporesData[i];
    const bob = reducedMotion ? 0 : Math.sin(elapsedSec * 0.9 + sp.phase) * 0.22;
    _dummy.position.set(
      sp.basePos.x + sp.driftDir.x * eased * 1.15,
      sp.basePos.y + sp.driftDir.y * eased * 1.85 + bob,
      sp.basePos.z + sp.driftDir.z * eased * 1.15,
    );
    _dummy.rotation.set(
      sp.baseRot.x + (reducedMotion ? 0 : elapsedSec * 0.4),
      sp.baseRot.y + (reducedMotion ? 0 : elapsedSec * 0.3),
      sp.baseRot.z,
    );
    _dummy.scale.setScalar(sp.scale * THREE.MathUtils.lerp(0.65, 1.28, eased));
    _dummy.updateMatrix();
    rig.sporesMesh.setMatrixAt(i, _dummy.matrix);
  }
  rig.sporesMesh.instanceMatrix.needsUpdate = true;
}
