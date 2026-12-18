import {
  Color3,
  Constants,
  Curve3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  StandardMaterial,
  TransformNode,
  Vector3,
  type Scene,
} from "@babylonjs/core";
import { getVehicleById, type VehicleId, type VehicleLivery } from "@rumble-rush/shared";
import { createSmoothMesh } from "@/game/tracks/trackGeometry";
import type { VfxTexturePack } from "@/game/effects/vfxTextures";
import { BabylonShieldDome } from "@/game/combat/BabylonShieldDome";

interface LoftStation {
  z: number;
  halfWidth: number;
  yBot: number;
  yTop: number;
  crown: number;
  tumblehome: number;
  topRound: number;
  botRound: number;
}

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function sampleStations(stations: readonly LoftStation[], tNorm: number): LoftStation {
  const segCount = stations.length - 1;
  const scaled = Math.max(0, Math.min(segCount - 1e-6, tNorm * segCount));
  const i = Math.floor(scaled);
  const u = scaled - i;
  const s0 = stations[Math.max(0, i - 1)]!;
  const s1 = stations[i]!;
  const s2 = stations[Math.min(segCount, i + 1)]!;
  const s3 = stations[Math.min(segCount, i + 2)]!;

  return {
    z: catmull(s0.z, s1.z, s2.z, s3.z, u),
    halfWidth: Math.max(0.03, catmull(s0.halfWidth, s1.halfWidth, s2.halfWidth, s3.halfWidth, u)),
    yBot: catmull(s0.yBot, s1.yBot, s2.yBot, s3.yBot, u),
    yTop: catmull(s0.yTop, s1.yTop, s2.yTop, s3.yTop, u),
    crown: Math.max(0, catmull(s0.crown, s1.crown, s2.crown, s3.crown, u)),
    tumblehome: Math.max(0, Math.min(0.45, catmull(s0.tumblehome, s1.tumblehome, s2.tumblehome, s3.tumblehome, u))),
    topRound: Math.max(0.35, Math.min(1.15, catmull(s0.topRound, s1.topRound, s2.topRound, s3.topRound, u))),
    botRound: Math.max(0.35, Math.min(1.15, catmull(s0.botRound, s1.botRound, s2.botRound, s3.botRound, u))),
  };
}

function signedPow(v: number, exp: number): number {
  return Math.sign(v) * Math.pow(Math.abs(v), exp);
}

function smoothBell(z: number, center: number, radius: number): number {
  const d = Math.abs(z - center) / radius;
  if (d >= 1) return 0;
  const u = 1 - d * d;
  return u * u;
}

interface LoftOptions {
  zSegments?: number;
  radialSegments?: number;
  noseCapExt?: number;
  tailCapExt?: number;
  sculptWheelArches?: boolean;
  archLift?: number;
  archFlare?: number;
  hoodSculpt?: number;
}

function buildLoftedMesh(
  name: string,
  stations: readonly LoftStation[],
  scene: Scene,
  opts: LoftOptions = {},
): Mesh {
  const zSegs = opts.zSegments ?? 24;
  const radSegs = opts.radialSegments ?? 20;
  const noseCapExt = opts.noseCapExt ?? 0.04;
  const tailCapExt = opts.tailCapExt ?? 0.03;
  const sculptArches = opts.sculptWheelArches ?? false;
  const archLift = opts.archLift ?? 0.12;
  const archFlare = opts.archFlare ?? 0.1;
  const hoodSculpt = opts.hoodSculpt ?? 0.05;

  const rings = zSegs + 1;
  const ringVerts = radSegs;
  const noseCenterIdx = rings * ringVerts;
  const tailCenterIdx = noseCenterIdx + 1;
  const totalVerts = tailCenterIdx + 1;

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  for (let i = 0; i < rings; i++) {
    const tNorm = i / zSegs;
    const st = sampleStations(stations, tNorm);
    const frontArch = sculptArches ? smoothBell(st.z, -1.42, 0.62) : 0;
    const rearArch = sculptArches ? smoothBell(st.z, 1.38, 0.68) : 0;
    const archPeak = Math.max(frontArch, rearArch);
    const halfH = Math.max(0.025, (st.yTop - st.yBot) * 0.5);
    const yMid = (st.yTop + st.yBot) * 0.5;

    for (let j = 0; j < ringVerts; j++) {
      const theta = (j / ringVerts) * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const isUpper = cosT >= 0;
      const roundExp = isUpper ? st.topRound : st.botRound;

      const uX = signedPow(sinT, roundExp);
      const uY = signedPow(cosT, roundExp);

      const upperFactor = Math.max(0, cosT);
      let hw = st.halfWidth * (1 - st.tumblehome * upperFactor * upperFactor);
      let y = yMid + uY * halfH;

      if (isUpper) {
        const centerWeight = Math.pow(Math.max(0, cosT), 1.4);
        y += st.crown * centerWeight;
        if (sculptArches) {
          const shoulderWeight = Math.sin(Math.min(Math.PI, Math.abs(sinT) * Math.PI)) * Math.pow(cosT, 0.55);
          y += archPeak * archLift * shoulderWeight;
          hw += archPeak * archFlare * Math.pow(Math.abs(sinT), 1.2);
          if (st.z < -0.55 && st.z > -2.05 && hoodSculpt > 0) {
            const hoodEnv = smoothBell(st.z, -1.32, 0.72);
            const centerChannel = Math.pow(Math.max(0, 1 - Math.abs(sinT) * 2.1), 2);
            y -= hoodEnv * hoodSculpt * centerChannel * centerWeight;
          }
        }
      } else if (sculptArches && archPeak > 0.01) {
        const wheelTuck = archPeak * Math.pow(Math.abs(sinT), 1.5);
        hw -= wheelTuck * 0.14;
        y += wheelTuck * 0.14;
      }

      const idx = (i * ringVerts + j) * 3;
      positions[idx] = uX * hw;
      positions[idx + 1] = y;
      positions[idx + 2] = st.z;

      const uvIdx = (i * ringVerts + j) * 2;
      uvs[uvIdx] = j / ringVerts;
      uvs[uvIdx + 1] = tNorm;
    }
  }

  const first = stations[0]!;
  const last = stations[stations.length - 1]!;
  positions[noseCenterIdx * 3] = 0;
  positions[noseCenterIdx * 3 + 1] = (first.yBot + first.yTop) * 0.5 + first.crown * 0.35;
  positions[noseCenterIdx * 3 + 2] = first.z - noseCapExt;
  uvs[noseCenterIdx * 2] = 0.5;
  uvs[noseCenterIdx * 2 + 1] = 0;

  positions[tailCenterIdx * 3] = 0;
  positions[tailCenterIdx * 3 + 1] = (last.yBot + last.yTop) * 0.5 + last.crown * 0.3;
  positions[tailCenterIdx * 3 + 2] = last.z + tailCapExt;
  uvs[tailCenterIdx * 2] = 0.5;
  uvs[tailCenterIdx * 2 + 1] = 1;

  const indices: number[] = [];
  for (let i = 0; i < zSegs; i++) {
    const rowA = i * ringVerts;
    const rowB = (i + 1) * ringVerts;
    for (let j = 0; j < ringVerts; j++) {
      const jNext = (j + 1) % ringVerts;
      const a = rowA + j;
      const b = rowB + j;
      const c = rowB + jNext;
      const d = rowA + jNext;
      indices.push(a, b, d, b, c, d);
    }
  }
  for (let j = 0; j < ringVerts; j++) {
    const jNext = (j + 1) % ringVerts;
    indices.push(noseCenterIdx, j, jNext);
  }
  const lastRow = zSegs * ringVerts;
  for (let j = 0; j < ringVerts; j++) {
    const jNext = (j + 1) % ringVerts;
    indices.push(tailCenterIdx, lastRow + jNext, lastRow + j);
  }

  return createSmoothMesh(name, positions, indices, uvs, scene);
}

function buildSidepodMesh(
  name: string,
  side: -1 | 1,
  xInner: number,
  xOuter: number,
  yBot: number,
  yTop: number,
  zFront: number,
  zRear: number,
  scene: Scene,
): Mesh {
  const halfW = (xOuter - xInner) * 0.5;
  const cx = side * (xInner + halfW);
  const stations: LoftStation[] = [
    { z: zFront, halfWidth: halfW * 0.36, yBot: yBot + 0.05, yTop: yTop - 0.06, crown: 0.02, tumblehome: 0.15, topRound: 0.9, botRound: 0.85 },
    { z: zFront * 0.55 + zRear * 0.45, halfWidth: halfW * 0.96, yBot, yTop: yTop + 0.04, crown: 0.04, tumblehome: 0.12, topRound: 0.85, botRound: 0.78 },
    { z: zFront * 0.2 + zRear * 0.8, halfWidth: halfW * 1.05, yBot: yBot + 0.01, yTop: yTop + 0.07, crown: 0.05, tumblehome: 0.18, topRound: 0.88, botRound: 0.8 },
    { z: zRear, halfWidth: halfW * 0.42, yBot: yBot + 0.06, yTop: yTop - 0.04, crown: 0.02, tumblehome: 0.2, topRound: 0.92, botRound: 0.9 },
  ];
  const mesh = buildLoftedMesh(name, stations, scene, {
    zSegments: 10,
    radialSegments: 12,
    noseCapExt: 0.06,
    tailCapExt: 0.06,
  });
  mesh.position.x = cx;
  return mesh;
}

function buildAirfoilWingMesh(name: string, span: number, chord: number, thickness: number, scene: Scene): Mesh {
  const spanSegs = 12;
  const profSegs = 12;
  const positions = new Float32Array((spanSegs + 1) * profSegs * 3);
  const uvs = new Float32Array((spanSegs + 1) * profSegs * 2);
  const indices: number[] = [];

  for (let i = 0; i <= spanSegs; i++) {
    const u = i / spanSegs;
    const sx = (u - 0.5) * span;
    const edgeFactor = Math.pow(Math.abs(u - 0.5) * 2, 2);
    const archY = (1 - edgeFactor) * 0.075;
    const sweepZ = edgeFactor * 0.08;
    const localChord = chord * (1 - edgeFactor * 0.12);

    for (let j = 0; j < profSegs; j++) {
      const ang = (j / profSegs) * Math.PI * 2;
      const xc = 0.5 * (1 - Math.cos(ang));
      const sinA = Math.sin(ang);
      const yt = thickness * (0.65 * Math.sqrt(Math.max(0.0001, xc)) - 0.56 * xc);
      const camber = 0.055 * Math.sin(xc * Math.PI);
      const py = archY + camber + (sinA >= 0 ? yt : -yt * 0.72);
      const pz = sweepZ + (xc - 0.42) * localChord;

      const idx = (i * profSegs + j) * 3;
      positions[idx] = sx;
      positions[idx + 1] = py;
      positions[idx + 2] = pz;

      const uvIdx = (i * profSegs + j) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = j / profSegs;
    }
  }

  for (let i = 0; i < spanSegs; i++) {
    const rA = i * profSegs;
    const rB = (i + 1) * profSegs;
    for (let j = 0; j < profSegs; j++) {
      const jN = (j + 1) % profSegs;
      const a = rA + j;
      const b = rB + j;
      const c = rB + jN;
      const d = rA + jN;
      indices.push(a, d, b, b, d, c);
    }
  }

  return createSmoothMesh(name, positions, indices, uvs, scene);
}

function buildExhaustBell(name: string, radius: number, length: number, scene: Scene): Mesh {
  const shape = [
    new Vector3(radius * 0.78, 0, 0),
    new Vector3(radius * 0.94, length * 0.35, 0),
    new Vector3(radius * 1.04, length * 0.85, 0),
    new Vector3(radius * 0.96, length, 0),
    new Vector3(radius * 0.74, length * 0.92, 0),
    new Vector3(radius * 0.64, length * 0.15, 0),
  ];
  const m = MeshBuilder.CreateLathe(name, { shape, tessellation: 14, sideOrientation: Mesh.DOUBLESIDE }, scene);
  m.rotation.x = Math.PI / 2;
  m.isPickable = false;
  return m;
}

function buildPlasmaPlume(name: string, radius: number, length: number, scene: Scene): Mesh {
  const shape: Vector3[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const r = radius * Math.pow(1 - t, 0.72) * (0.42 + 0.58 * Math.sin(t * Math.PI * 0.8 + 0.35));
    shape.push(new Vector3(Math.max(0.002, r), t * length, 0));
  }
  const m = MeshBuilder.CreateLathe(name, { shape, tessellation: 12, sideOrientation: Mesh.DOUBLESIDE }, scene);
  m.rotation.x = Math.PI / 2;
  m.isPickable = false;
  return m;
}

function buildSmoothWheel(
  name: string,
  isFront: boolean,
  side: -1 | 1,
  rimColor: string,
  isHeavy: boolean,
  tireMat: StandardMaterial,
  alloyMat: PBRMaterial,
  rimGlowMat: StandardMaterial,
  scene: Scene,
): TransformNode {
  const spinNode = new TransformNode(`${name}_spin`, scene);
  const radius = isHeavy ? (isFront ? 0.48 : 0.52) : isFront ? 0.42 : 0.46;
  const halfW = (isHeavy ? (isFront ? 0.37 : 0.42) : isFront ? 0.31 : 0.36) * 0.5;
  const innerR = radius * 0.6;
  const shoulderR = radius * 0.965;

  // Rounded pneumatic tire via CreateLathe (revolved around Y, then rotated Z by PI/2 so axle is X)
  const tireProfile = [
    new Vector3(innerR, -halfW * 0.92, 0),
    new Vector3(radius * 0.78, -halfW, 0),
    new Vector3(shoulderR, -halfW * 0.86, 0),
    new Vector3(radius, -halfW * 0.52, 0),
    new Vector3(radius * 1.012, 0, 0),
    new Vector3(radius, halfW * 0.52, 0),
    new Vector3(shoulderR, halfW * 0.86, 0),
    new Vector3(radius * 0.78, halfW, 0),
    new Vector3(innerR, halfW * 0.92, 0),
  ];
  const tire = MeshBuilder.CreateLathe(`${name}_tire`, { shape: tireProfile, tessellation: 18 }, scene);
  tire.rotation.z = Math.PI / 2;
  tire.material = tireMat;
  tire.isPickable = false;
  tire.parent = spinNode;

  // Concave metallic alloy rim + 5 sporty sculpted spokes merged into 1 single mesh
  const rimR = radius * 0.63;
  const parts: Mesh[] = [];

  const hub = MeshBuilder.CreateCylinder(
    `${name}_hub`,
    { diameter: rimR * 1.75, height: halfW * 1.35, tessellation: 14 },
    scene,
  );
  hub.rotation.z = Math.PI / 2;
  hub.bakeCurrentTransformIntoVertices();
  parts.push(hub);

  const spokeLen = rimR * 0.86;
  const spokeX = side * (halfW * 0.58);
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    const spoke = MeshBuilder.CreateBox(
      `${name}_sp_${i}`,
      { width: 0.06, height: spokeLen, depth: rimR * 0.19 },
      scene,
    );
    spoke.position.set(spokeX, Math.cos(ang) * spokeLen * 0.44, Math.sin(ang) * spokeLen * 0.44);
    spoke.rotation.x = ang;
    spoke.bakeCurrentTransformIntoVertices();
    parts.push(spoke);
  }

  const alloy = Mesh.MergeMeshes(parts, true, true) ?? hub;
  alloy.name = `${name}_alloy`;
  alloy.material = alloyMat;
  alloy.isPickable = false;
  alloy.parent = spinNode;

  // Glowing neon rim accent ring (blooms in GlowLayer!)
  const ring = MeshBuilder.CreateTorus(
    `${name}_ring`,
    { diameter: rimR * 1.9, thickness: 0.056, tessellation: 20 },
    scene,
  );
  ring.rotation.z = Math.PI / 2;
  ring.position.x = side * (halfW * 0.82);
  ring.material = rimGlowMat;
  ring.isPickable = false;
  ring.parent = spinNode;

  void rimColor;
  return spinNode;
}

function createNameplateMesh(
  name: string,
  label: string,
  accent: string,
  yHeight: number,
  scene: Scene,
): Mesh {
  const tex = new DynamicTexture(`${name}_tex`, { width: 288, height: 64 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 288, 64);
  ctx.fillStyle = "rgba(12, 20, 29, 0.86)";
  ctx.beginPath();
  ctx.roundRect(12, 10, 264, 44, 12);
  ctx.fill();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(12, 10, 12, 44, [12, 0, 0, 12]);
  ctx.fill();

  ctx.fillStyle = "#f8fafc";
  ctx.font = "italic 800 26px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 148, 33);
  tex.update(true);
  tex.hasAlpha = true;

  const mat = new StandardMaterial(`${name}_mat`, scene);
  mat.diffuseTexture = tex;
  mat.emissiveTexture = tex;
  mat.emissiveColor = Color3.White();
  mat.useAlphaFromDiffuseTexture = true;
  mat.disableLighting = true;
  mat.backFaceCulling = false;

  const plane = MeshBuilder.CreatePlane(name, { width: 3.6, height: 0.82 }, scene);
  plane.position.y = yHeight;
  plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
  plane.material = mat;
  plane.isPickable = false;
  plane.isVisible = false;
  return plane;
}

const WHEEL_LAYOUT: ReadonlyArray<{
  id: string;
  pos: [number, number, number];
  isFront: boolean;
  side: -1 | 1;
}> = [
  { id: "fl", pos: [-1.04, 0.42, -1.42], isFront: true, side: -1 },
  { id: "fr", pos: [1.04, 0.42, -1.42], isFront: true, side: 1 },
  { id: "rl", pos: [-1.08, 0.45, 1.38], isFront: false, side: -1 },
  { id: "rr", pos: [1.08, 0.45, 1.38], isFront: false, side: 1 },
];

export interface BabylonVehicleRig {
  root: TransformNode;
  chassisPivot: TransformNode;
  frontLeftSteer: TransformNode;
  frontRightSteer: TransformNode;
  wheelSpinNodes: TransformNode[];
  flameLeft: TransformNode;
  flameRight: TransformNode;
  flameOuterMat: StandardMaterial;
  brakeMat: StandardMaterial;
  trimMat: StandardMaterial;
  shield: BabylonShieldDome | null;
  nameplate: Mesh | null;
  shadowCasters: Mesh[];
  setVisible: (visible: boolean) => void;
  setChassisVisible: (visible: boolean) => void;
  dispose: () => void;
}

/**
 * Constructs a complete smooth 3D PBR clearcoat arcade combat vehicle in Babylon.js
 * with distinct sculpted silhouettes for Striker, Viper, and Titan.
 */
export function createBabylonVehicle(
  name: string,
  vehicleId: VehicleId,
  scene: Scene,
  vfxTextures: VfxTexturePack,
  opts: {
    liveryOverride?: VehicleLivery;
    withShield?: boolean;
    nameplateText?: string;
    nameplateAccent?: string;
  } = {},
): BabylonVehicleRig {
  const vehicle = getVehicleById(vehicleId);
  const livery = opts.liveryOverride ?? vehicle.livery;
  const isViper = vehicleId === "rs-04-viper";
  const isTitan = vehicleId === "mk-07-titan";

  const root = new TransformNode(`${name}_root`, scene);
  const chassisPivot = new TransformNode(`${name}_chassis`, scene);
  chassisPivot.parent = root;

  // Glossy automotive clearcoat PBR paint
  const paintMat = new PBRMaterial(`${name}_paint`, scene);
  paintMat.albedoColor = Color3.FromHexString(livery.primary);
  paintMat.metallic = 0.45;
  paintMat.roughness = 0.24;
  paintMat.clearCoat.isEnabled = true;
  paintMat.clearCoat.intensity = 0.85;
  paintMat.clearCoat.roughness = 0.08;

  // Tinted teardrop cockpit glass
  const glassMat = new PBRMaterial(`${name}_glass`, scene);
  glassMat.albedoColor = Color3.FromHexString(isTitan ? "#151f2d" : isViper ? "#08121f" : "#0b1929");
  glassMat.metallic = 0.92;
  glassMat.roughness = 0.06;
  glassMat.clearCoat.isEnabled = true;
  glassMat.clearCoat.intensity = 1.0;
  glassMat.clearCoat.roughness = 0.04;

  // Accent bodywork
  const accentMat = new PBRMaterial(`${name}_accent`, scene);
  accentMat.albedoColor = Color3.FromHexString(livery.accent);
  accentMat.metallic = 0.35;
  accentMat.roughness = 0.28;

  // Dark carbon / alloy hardware
  const secondaryMat = new PBRMaterial(`${name}_secondary`, scene);
  secondaryMat.albedoColor = Color3.FromHexString(livery.secondary);
  secondaryMat.metallic = 0.72;
  secondaryMat.roughness = 0.34;

  const metalMat = new PBRMaterial(`${name}_metal`, scene);
  metalMat.albedoColor = Color3.FromHexString("#334155");
  metalMat.metallic = 0.88;
  metalMat.roughness = 0.24;

  // Emissive glowing neon trims & lights (blooms automatically in GlowLayer!)
  const trimMat = new StandardMaterial(`${name}_trim`, scene);
  trimMat.diffuseColor = Color3.FromHexString(livery.emissive);
  trimMat.emissiveColor = Color3.FromHexString(livery.emissive);
  trimMat.disableLighting = true;

  const headlightMat = new StandardMaterial(`${name}_headlight`, scene);
  headlightMat.emissiveColor = Color3.Lerp(Color3.White(), Color3.FromHexString(livery.emissive), 0.35);
  headlightMat.disableLighting = true;

  const brakeMat = new StandardMaterial(`${name}_brake`, scene);
  brakeMat.emissiveColor = Color3.FromHexString("#ff1e42");
  brakeMat.disableLighting = true;

  const shadowCasters: Mesh[] = [];

  // 1. Main superellipse lofted sculpted fuselage
  const hullStations: LoftStation[] = isViper
    ? [
        { z: -2.46, halfWidth: 0.32, yBot: 0.21, yTop: 0.34, crown: 0.02, tumblehome: 0.22, topRound: 0.85, botRound: 0.72 },
        { z: -2.1, halfWidth: 0.82, yBot: 0.2, yTop: 0.5, crown: 0.05, tumblehome: 0.2, topRound: 0.82, botRound: 0.65 },
        { z: -1.42, halfWidth: 1.0, yBot: 0.22, yTop: 0.67, crown: 0.05, tumblehome: 0.16, topRound: 0.74, botRound: 0.62 },
        { z: -0.55, halfWidth: 0.9, yBot: 0.21, yTop: 0.68, crown: 0.07, tumblehome: 0.24, topRound: 0.76, botRound: 0.62 },
        { z: 0.45, halfWidth: 0.98, yBot: 0.22, yTop: 0.76, crown: 0.07, tumblehome: 0.22, topRound: 0.72, botRound: 0.64 },
        { z: 1.42, halfWidth: 1.12, yBot: 0.24, yTop: 0.84, crown: 0.05, tumblehome: 0.18, topRound: 0.68, botRound: 0.64 },
        { z: 2.18, halfWidth: 0.96, yBot: 0.3, yTop: 0.79, crown: 0.03, tumblehome: 0.16, topRound: 0.66, botRound: 0.7 },
        { z: 2.4, halfWidth: 0.78, yBot: 0.36, yTop: 0.72, crown: 0.02, tumblehome: 0.14, topRound: 0.72, botRound: 0.78 },
      ]
    : isTitan
      ? [
          { z: -2.38, halfWidth: 0.68, yBot: 0.32, yTop: 0.62, crown: 0.04, tumblehome: 0.12, topRound: 0.62, botRound: 0.58 },
          { z: -1.98, halfWidth: 1.02, yBot: 0.29, yTop: 0.82, crown: 0.05, tumblehome: 0.12, topRound: 0.58, botRound: 0.55 },
          { z: -1.35, halfWidth: 1.18, yBot: 0.28, yTop: 0.96, crown: 0.06, tumblehome: 0.1, topRound: 0.56, botRound: 0.55 },
          { z: -0.4, halfWidth: 1.12, yBot: 0.28, yTop: 0.98, crown: 0.07, tumblehome: 0.14, topRound: 0.58, botRound: 0.56 },
          { z: 0.6, halfWidth: 1.16, yBot: 0.3, yTop: 1.06, crown: 0.07, tumblehome: 0.12, topRound: 0.56, botRound: 0.56 },
          { z: 1.45, halfWidth: 1.24, yBot: 0.32, yTop: 1.1, crown: 0.06, tumblehome: 0.1, topRound: 0.56, botRound: 0.58 },
          { z: 2.18, halfWidth: 1.08, yBot: 0.36, yTop: 1.02, crown: 0.04, tumblehome: 0.1, topRound: 0.58, botRound: 0.62 },
          { z: 2.38, halfWidth: 0.92, yBot: 0.42, yTop: 0.94, crown: 0.02, tumblehome: 0.1, topRound: 0.64, botRound: 0.68 },
        ]
      : [
          { z: -2.38, halfWidth: 0.44, yBot: 0.24, yTop: 0.42, crown: 0.03, tumblehome: 0.2, topRound: 0.82, botRound: 0.7 },
          { z: -1.98, halfWidth: 0.9, yBot: 0.22, yTop: 0.62, crown: 0.05, tumblehome: 0.16, topRound: 0.78, botRound: 0.64 },
          { z: -1.38, halfWidth: 1.04, yBot: 0.24, yTop: 0.78, crown: 0.05, tumblehome: 0.15, topRound: 0.72, botRound: 0.62 },
          { z: -0.45, halfWidth: 0.94, yBot: 0.23, yTop: 0.8, crown: 0.07, tumblehome: 0.22, topRound: 0.74, botRound: 0.62 },
          { z: 0.5, halfWidth: 1.02, yBot: 0.24, yTop: 0.88, crown: 0.07, tumblehome: 0.2, topRound: 0.7, botRound: 0.62 },
          { z: 1.42, halfWidth: 1.12, yBot: 0.26, yTop: 0.94, crown: 0.05, tumblehome: 0.16, topRound: 0.68, botRound: 0.64 },
          { z: 2.15, halfWidth: 0.98, yBot: 0.32, yTop: 0.88, crown: 0.03, tumblehome: 0.14, topRound: 0.66, botRound: 0.68 },
          { z: 2.34, halfWidth: 0.82, yBot: 0.38, yTop: 0.8, crown: 0.02, tumblehome: 0.12, topRound: 0.72, botRound: 0.74 },
        ];

  const hull = buildLoftedMesh(`${name}_hull`, hullStations, scene, {
    zSegments: 24,
    radialSegments: 20,
    sculptWheelArches: true,
    archLift: isTitan ? 0.15 : 0.12,
    archFlare: isTitan ? 0.13 : 0.095,
    hoodSculpt: isTitan ? 0.035 : 0.06,
  });
  hull.material = paintMat;
  hull.parent = chassisPivot;
  shadowCasters.push(hull);

  // 2. Smooth wrap-around teardrop canopy
  const canopyStations: LoftStation[] = isViper
    ? [
        { z: -1.12, halfWidth: 0.34, yBot: 0.58, yTop: 0.64, crown: 0.04, tumblehome: 0.32, topRound: 0.95, botRound: 0.8 },
        { z: -0.45, halfWidth: 0.68, yBot: 0.62, yTop: 0.98, crown: 0.11, tumblehome: 0.34, topRound: 0.96, botRound: 0.78 },
        { z: 0.35, halfWidth: 0.66, yBot: 0.66, yTop: 1.08, crown: 0.1, tumblehome: 0.32, topRound: 0.94, botRound: 0.78 },
        { z: 1.15, halfWidth: 0.52, yBot: 0.72, yTop: 0.96, crown: 0.06, tumblehome: 0.34, topRound: 0.95, botRound: 0.82 },
        { z: 1.72, halfWidth: 0.24, yBot: 0.74, yTop: 0.8, crown: 0.02, tumblehome: 0.35, topRound: 0.96, botRound: 0.85 },
      ]
    : isTitan
      ? [
          { z: -0.92, halfWidth: 0.56, yBot: 0.86, yTop: 0.98, crown: 0.04, tumblehome: 0.18, topRound: 0.72, botRound: 0.7 },
          { z: -0.3, halfWidth: 0.82, yBot: 0.88, yTop: 1.38, crown: 0.08, tumblehome: 0.2, topRound: 0.7, botRound: 0.7 },
          { z: 0.55, halfWidth: 0.82, yBot: 0.92, yTop: 1.44, crown: 0.07, tumblehome: 0.18, topRound: 0.68, botRound: 0.7 },
          { z: 1.32, halfWidth: 0.74, yBot: 0.96, yTop: 1.34, crown: 0.05, tumblehome: 0.18, topRound: 0.72, botRound: 0.72 },
          { z: 1.78, halfWidth: 0.5, yBot: 0.96, yTop: 1.1, crown: 0.03, tumblehome: 0.2, topRound: 0.78, botRound: 0.76 },
        ]
      : [
          { z: -1.06, halfWidth: 0.42, yBot: 0.68, yTop: 0.76, crown: 0.04, tumblehome: 0.28, topRound: 0.92, botRound: 0.78 },
          { z: -0.4, halfWidth: 0.74, yBot: 0.72, yTop: 1.14, crown: 0.11, tumblehome: 0.3, topRound: 0.94, botRound: 0.76 },
          { z: 0.42, halfWidth: 0.72, yBot: 0.76, yTop: 1.24, crown: 0.1, tumblehome: 0.28, topRound: 0.92, botRound: 0.76 },
          { z: 1.18, halfWidth: 0.58, yBot: 0.8, yTop: 1.08, crown: 0.06, tumblehome: 0.3, topRound: 0.92, botRound: 0.8 },
          { z: 1.72, halfWidth: 0.28, yBot: 0.82, yTop: 0.89, crown: 0.02, tumblehome: 0.32, topRound: 0.95, botRound: 0.84 },
        ];

  const canopy = buildLoftedMesh(`${name}_canopy`, canopyStations, scene, {
    zSegments: 16,
    radialSegments: 16,
    noseCapExt: 0.08,
    tailCapExt: 0.08,
  });
  canopy.material = glassMat;
  canopy.parent = chassisPivot;
  shadowCasters.push(canopy);

  // 3. Curved aero sidepods + glowing neon trim tubes
  const podInner = isTitan ? 0.96 : 0.78;
  const podOuter = isTitan ? 1.24 : 1.07;
  const podYBot = isTitan ? 0.34 : 0.26;
  const podYTop = isTitan ? 0.78 : isViper ? 0.58 : 0.66;

  for (const side of [-1, 1] as const) {
    const pod = buildSidepodMesh(
      `${name}_pod_${side > 0 ? "r" : "l"}`,
      side,
      podInner,
      podOuter,
      podYBot,
      podYTop,
      -0.82,
      1.05,
      scene,
    );
    pod.material = accentMat;
    pod.parent = chassisPivot;

    const trimPts = Curve3.CreateCatmullRomSpline(
      [
        new Vector3(side * (podOuter - 0.05), podYBot + 0.15, -0.78),
        new Vector3(side * (podOuter + 0.01), podYBot + 0.17, 0.08),
        new Vector3(side * (podOuter - 0.03), podYBot + 0.2, 0.96),
      ],
      5,
      false,
    ).getPoints();
    const trim = MeshBuilder.CreateTube(
      `${name}_trim_${side > 0 ? "r" : "l"}`,
      { path: trimPts, radius: 0.036, tessellation: 8, cap: Mesh.CAP_ALL },
      scene,
    );
    trim.material = trimMat;
    trim.isPickable = false;
    trim.parent = chassisPivot;
  }

  // 4. Curved front aerodynamic splitter
  const splitterPts = Curve3.CreateCatmullRomSpline(
    [
      new Vector3(-(isTitan ? 1.12 : 1.02), isTitan ? 0.32 : 0.23, -2.02),
      new Vector3(-(isTitan ? 0.68 : 0.62), isTitan ? 0.3 : 0.21, -2.38),
      new Vector3(0, isTitan ? 0.3 : 0.21, -2.5),
      new Vector3(isTitan ? 0.68 : 0.62, isTitan ? 0.3 : 0.21, -2.38),
      new Vector3(isTitan ? 1.12 : 1.02, isTitan ? 0.32 : 0.23, -2.02),
    ],
    6,
    false,
  ).getPoints();
  const splitter = MeshBuilder.CreateTube(
    `${name}_splitter`,
    { path: splitterPts, radius: 0.068, tessellation: 8, cap: Mesh.CAP_ALL },
    scene,
  );
  splitter.scaling.y = 0.45;
  splitter.material = secondaryMat;
  splitter.isPickable = false;
  splitter.parent = chassisPivot;

  // 5. Cambered airfoil GT rear wing + curved swan-neck pylons + sleek endplates
  const wingSpan = isViper ? 2.18 : isTitan ? 1.98 : 2.08;
  const wingY = isViper ? 1.06 : isTitan ? 1.32 : 1.22;
  const wingZ = isViper ? 2.12 : isTitan ? 2.0 : 2.06;
  const wingHolder = new TransformNode(`${name}_wing`, scene);
  wingHolder.position.set(0, wingY, wingZ);
  wingHolder.parent = chassisPivot;

  const wingBlade = buildAirfoilWingMesh(
    `${name}_wingBlade`,
    wingSpan,
    isViper ? 0.48 : 0.42,
    0.072,
    scene,
  );
  wingBlade.rotation.x = 0.14;
  wingBlade.material = secondaryMat;
  wingBlade.parent = wingHolder;
  shadowCasters.push(wingBlade);

  const pylonX = wingSpan * 0.26;
  for (const side of [-1, 1] as const) {
    const pPts = Curve3.CreateCatmullRomSpline(
      [
        new Vector3(side * pylonX, -0.34, -0.18),
        new Vector3(side * pylonX, -0.1, -0.06),
        new Vector3(side * pylonX, 0.05, 0.03),
      ],
      4,
      false,
    ).getPoints();
    const pylon = MeshBuilder.CreateTube(
      `${name}_pylon_${side > 0 ? "r" : "l"}`,
      { path: pPts, radius: 0.042, tessellation: 8, cap: Mesh.CAP_ALL },
      scene,
    );
    pylon.material = secondaryMat;
    pylon.isPickable = false;
    pylon.parent = wingHolder;

    const endplate = MeshBuilder.CreateCapsule(
      `${name}_endplate_${side > 0 ? "r" : "l"}`,
      { radius: 0.16, height: 0.62, tessellation: 10 },
      scene,
    );
    endplate.rotation.x = Math.PI / 2;
    endplate.scaling.set(0.24, 1, 1.05);
    endplate.position.set(side * (wingSpan * 0.5), 0.04, 0.05);
    endplate.material = accentMat;
    endplate.isPickable = false;
    endplate.parent = wingHolder;
  }

  // 6. Swept LED headlights & full-width crimson LED taillight arc
  const hlY = isTitan ? 0.72 : isViper ? 0.46 : 0.56;
  for (const side of [-1, 1] as const) {
    const hlPts = Curve3.CreateCatmullRomSpline(
      [
        new Vector3(side * 0.36, hlY - 0.04, -2.3),
        new Vector3(side * 0.66, hlY + 0.01, -2.18),
        new Vector3(side * 0.9, hlY + 0.07, -1.96),
      ],
      4,
      false,
    ).getPoints();
    const hl = MeshBuilder.CreateTube(
      `${name}_hl_${side > 0 ? "r" : "l"}`,
      { path: hlPts, radius: 0.042, tessellation: 8, cap: Mesh.CAP_ALL },
      scene,
    );
    hl.material = headlightMat;
    hl.isPickable = false;
    hl.parent = chassisPivot;
  }

  const tailY = isTitan ? 0.79 : isViper ? 0.6 : 0.68;
  const tlPts = Curve3.CreateCatmullRomSpline(
    [
      new Vector3(-0.78, tailY + 0.03, 2.26),
      new Vector3(-0.38, tailY, 2.38),
      new Vector3(0, tailY - 0.01, 2.41),
      new Vector3(0.38, tailY, 2.38),
      new Vector3(0.78, tailY + 0.03, 2.26),
    ],
    6,
    false,
  ).getPoints();
  const taillight = MeshBuilder.CreateTube(
    `${name}_taillight`,
    { path: tlPts, radius: 0.045, tessellation: 8, cap: Mesh.CAP_ALL },
    scene,
  );
  taillight.material = brakeMat;
  taillight.isPickable = false;
  taillight.parent = chassisPivot;

  // 7. Smooth sculpted roof combat turret fairing & twin/triple cannon barrels
  const roofPodHolder = new TransformNode(`${name}_roofPod`, scene);
  roofPodHolder.position.set(0, isTitan ? 1.44 : isViper ? 1.07 : 1.24, isTitan ? 0.42 : 0.52);
  roofPodHolder.parent = chassisPivot;

  const roofPod = MeshBuilder.CreateCapsule(
    `${name}_roofFairing`,
    { radius: isTitan ? 0.34 : 0.24, height: isTitan ? 0.98 : 0.86, tessellation: 12 },
    scene,
  );
  roofPod.rotation.x = Math.PI / 2;
  roofPod.scaling.set(1.18, 1, 0.56);
  roofPod.material = metalMat;
  roofPod.isPickable = false;
  roofPod.parent = roofPodHolder;

  const barrels = isTitan ? [-0.26, 0, 0.26] : [-0.15, 0.15];
  for (let i = 0; i < barrels.length; i++) {
    const barrel = MeshBuilder.CreateCylinder(
      `${name}_barrel_${i}`,
      { diameterTop: isTitan ? 0.15 : 0.095, diameterBottom: isTitan ? 0.17 : 0.11, height: 0.46, tessellation: 10 },
      scene,
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(barrels[i]!, 0.04, -0.36);
    barrel.material = metalMat;
    barrel.isPickable = false;
    barrel.parent = roofPodHolder;
  }

  // 8. Twin Lathe exhaust nozzle bells + dual-layer additive plasma thruster plumes
  const nozzleX = isTitan ? 0.52 : 0.42;
  const nozzleY = isTitan ? 0.54 : isViper ? 0.44 : 0.48;
  const nozzleZ = 2.3;

  const flameOuterMat = new StandardMaterial(`${name}_flameOuter`, scene);
  flameOuterMat.diffuseTexture = vfxTextures.plasmaFlame;
  flameOuterMat.emissiveTexture = vfxTextures.plasmaFlame;
  flameOuterMat.emissiveColor = Color3.FromHexString(livery.emissive);
  flameOuterMat.useAlphaFromDiffuseTexture = true;
  flameOuterMat.alphaMode = Constants.ALPHA_ADD;
  flameOuterMat.disableLighting = true;
  flameOuterMat.disableDepthWrite = true;
  flameOuterMat.backFaceCulling = false;

  const flameCoreMat = new StandardMaterial(`${name}_flameCore`, scene);
  flameCoreMat.diffuseTexture = vfxTextures.plasmaFlame;
  flameCoreMat.emissiveTexture = vfxTextures.plasmaFlame;
  flameCoreMat.emissiveColor = Color3.White();
  flameCoreMat.useAlphaFromDiffuseTexture = true;
  flameCoreMat.alphaMode = Constants.ALPHA_ADD;
  flameCoreMat.disableLighting = true;
  flameCoreMat.disableDepthWrite = true;
  flameCoreMat.backFaceCulling = false;

  const createExhaust = (side: -1 | 1): TransformNode => {
    const g = new TransformNode(`${name}_exh_${side > 0 ? "r" : "l"}`, scene);
    g.position.set(side * nozzleX, nozzleY, nozzleZ);
    g.parent = chassisPivot;

    const bell = buildExhaustBell(`${name}_bell_${side > 0 ? "r" : "l"}`, isTitan ? 0.2 : 0.16, 0.26, scene);
    bell.material = metalMat;
    bell.parent = g;

    const flamePivot = new TransformNode(`${name}_flame_${side > 0 ? "r" : "l"}`, scene);
    flamePivot.position.set(0, 0, 0.08);
    flamePivot.parent = g;

    const outer = buildPlasmaPlume(`${name}_plumeO_${side > 0 ? "r" : "l"}`, isTitan ? 0.2 : 0.165, 1.35, scene);
    outer.material = flameOuterMat;
    outer.parent = flamePivot;

    const core = buildPlasmaPlume(`${name}_plumeC_${side > 0 ? "r" : "l"}`, isTitan ? 0.1 : 0.082, 0.96, scene);
    core.material = flameCoreMat;
    core.parent = flamePivot;

    flamePivot.setEnabled(false);
    return flamePivot;
  };
  const flameLeft = createExhaust(-1);
  const flameRight = createExhaust(1);

  // 9. Soft ambient contact shadow & soft radial neon underglow
  const shadowMat = new StandardMaterial(`${name}_contactShadow`, scene);
  shadowMat.diffuseTexture = vfxTextures.contactShadow;
  shadowMat.useAlphaFromDiffuseTexture = true;
  shadowMat.disableLighting = true;
  shadowMat.disableDepthWrite = true;
  shadowMat.zOffset = -1;
  const shadowPlane = MeshBuilder.CreateGround(`${name}_shadowPlane`, { width: 2.95, height: 5.5 }, scene);
  shadowPlane.position.set(0, 0.04, 0.02);
  shadowPlane.material = shadowMat;
  shadowPlane.isPickable = false;
  shadowPlane.parent = chassisPivot;

  const glowMat = new StandardMaterial(`${name}_underglow`, scene);
  glowMat.diffuseTexture = vfxTextures.softUnderglow;
  glowMat.emissiveTexture = vfxTextures.softUnderglow;
  glowMat.emissiveColor = Color3.FromHexString(livery.emissive);
  glowMat.useAlphaFromDiffuseTexture = true;
  glowMat.alpha = 0.28;
  glowMat.alphaMode = Constants.ALPHA_ADD;
  glowMat.disableLighting = true;
  glowMat.disableDepthWrite = true;
  const glowPlane = MeshBuilder.CreateGround(`${name}_glowPlane`, { width: 2.6, height: 4.9 }, scene);
  glowPlane.position.set(0, 0.055, 0.04);
  glowPlane.material = glowMat;
  glowPlane.isPickable = false;
  glowPlane.parent = chassisPivot;

  // 10. Optional Fresnel Aegis Shield dome
  let shield: BabylonShieldDome | null = null;
  if (opts.withShield) {
    const sScale: [number, number, number] = isTitan ? [2.0, 1.48, 3.25] : [1.85, 1.35, 3.1];
    shield = new BabylonShieldDome(`${name}_shield`, chassisPivot, sScale, scene);
    shield.setBaseScale(sScale);
  }

  // 11. Four smooth Lathe pneumatic tires + merged 5-spoke concave alloy rims
  const tireMat = new StandardMaterial(`${name}_tireMat`, scene);
  tireMat.diffuseColor = Color3.FromHexString("#161a20");
  tireMat.bumpTexture = vfxTextures.tireTread;
  tireMat.bumpTexture.level = 0.25;
  tireMat.specularColor = new Color3(0.12, 0.12, 0.14);
  tireMat.specularPower = 18;

  const alloyMat = new PBRMaterial(`${name}_alloyMat`, scene);
  alloyMat.albedoColor = Color3.FromHexString("#2b3646");
  alloyMat.metallic = 0.9;
  alloyMat.roughness = 0.22;

  const frontLeftSteer = new TransformNode(`${name}_steerFL`, scene);
  const frontRightSteer = new TransformNode(`${name}_steerFR`, scene);
  const wheelSpinNodes: TransformNode[] = [];

  for (const w of WHEEL_LAYOUT) {
    const mount = w.id === "fl" ? frontLeftSteer : w.id === "fr" ? frontRightSteer : new TransformNode(`${name}_mount_${w.id}`, scene);
    mount.position.set(w.pos[0], w.pos[1], w.pos[2]);
    mount.parent = root;
    const spinNode = buildSmoothWheel(
      `${name}_wh_${w.id}`,
      w.isFront,
      w.side,
      livery.emissive,
      isTitan,
      tireMat,
      alloyMat,
      trimMat,
      scene,
    );
    spinNode.parent = mount;
    wheelSpinNodes.push(spinNode);
  }

  // 12. Optional crisp billboard nameplate (AI & remote online racers)
  const nameplate = opts.nameplateText
    ? createNameplateMesh(
        `${name}_plate`,
        opts.nameplateText,
        opts.nameplateAccent ?? livery.accent,
        isTitan ? 2.55 : 2.32,
        scene,
      )
    : null;
  if (nameplate) {
    nameplate.parent = root;
  }

  return {
    root,
    chassisPivot,
    frontLeftSteer,
    frontRightSteer,
    wheelSpinNodes,
    flameLeft,
    flameRight,
    flameOuterMat,
    brakeMat,
    trimMat,
    shield,
    nameplate,
    shadowCasters,
    setVisible: (visible: boolean) => {
      root.setEnabled(visible);
    },
    setChassisVisible: (visible: boolean) => {
      chassisPivot.setEnabled(visible);
    },
    dispose: () => {
      shield?.dispose();
      root.dispose(false, true);
    },
  };
}
