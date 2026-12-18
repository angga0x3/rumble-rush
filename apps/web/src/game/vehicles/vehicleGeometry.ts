import * as THREE from "three";
import type { VehicleId } from "@rumble-rush/shared";

interface LoftStation {
  z: number;
  halfWidth: number;
  yBot: number;
  yTop: number;
  /** Crown arch height added at x = 0 along the top deck. */
  crown: number;
  /** Tumblehome inward pull of upper shoulders [0..0.45]. */
  tumblehome: number;
  /** Corner softness exponent (lower = squarer, 1 = ellipse). */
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

/**
 * Generates a closed, watertight, smooth-shaded 3D lofted shell from longitudinal stations.
 * Uses outward CCW winding (nose toward -Z, tail toward +Z) and seamless shared vertices
 * so specular clearcoat highlights flow smoothly across fenders, hood, and canopy.
 */
function buildLoftedShell(stations: readonly LoftStation[], opts: LoftOptions = {}): THREE.BufferGeometry {
  const zSegs = opts.zSegments ?? 34;
  const radSegs = opts.radialSegments ?? 28;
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

    // Subtle front/rear wheel-arch haunch sculpting & wheel-well tuck
    const frontArch = sculptArches ? smoothBell(st.z, -1.42, 0.62) : 0;
    const rearArch = sculptArches ? smoothBell(st.z, 1.38, 0.68) : 0;
    const archPeak = Math.max(frontArch, rearArch);
    const halfH = Math.max(0.025, (st.yTop - st.yBot) * 0.5);
    const yMid = (st.yTop + st.yBot) * 0.5;

    for (let j = 0; j < ringVerts; j++) {
      const theta = (j / ringVerts) * Math.PI * 2;
      const sinT = Math.sin(theta); // 0 top -> +1 right -> 0 bot -> -1 left
      const cosT = Math.cos(theta); // +1 top -> 0 sides -> -1 bot
      const isUpper = cosT >= 0;
      const roundExp = isUpper ? st.topRound : st.botRound;

      const uX = signedPow(sinT, roundExp);
      const uY = signedPow(cosT, roundExp);

      // Tumblehome narrows upper body smoothly for sleek sports-car stance
      const upperFactor = Math.max(0, cosT);
      let hw = st.halfWidth * (1 - st.tumblehome * upperFactor * upperFactor);
      let y = yMid + uY * halfH;

      // Smooth crown dome at center top & subtle hood valley between fenders
      if (isUpper) {
        const centerWeight = Math.pow(Math.max(0, cosT), 1.4);
        y += st.crown * centerWeight;
        if (sculptArches) {
          // Muscular arched fender haunches on left & right shoulders
          const shoulderWeight = Math.sin(Math.min(Math.PI, Math.abs(sinT) * Math.PI)) * Math.pow(cosT, 0.55);
          y += archPeak * archLift * shoulderWeight;
          hw += archPeak * archFlare * Math.pow(Math.abs(sinT), 1.2);
          // Subtle aerodynamic hood scoop channel
          if (st.z < -0.55 && st.z > -2.05 && hoodSculpt > 0) {
            const hoodEnv = smoothBell(st.z, -1.32, 0.72);
            const centerChannel = Math.pow(Math.max(0, 1 - Math.abs(sinT) * 2.1), 2);
            y -= hoodEnv * hoodSculpt * centerChannel * centerWeight;
          }
        }
      } else if (sculptArches && archPeak > 0.01) {
        // Tuck lower flank smoothly around wheel wells so tires sit inside curved arches
        const wheelTuck = archPeak * Math.pow(Math.abs(sinT), 1.5);
        hw -= wheelTuck * 0.14;
        y += wheelTuck * 0.14;
      }

      const x = uX * hw;
      const idx = (i * ringVerts + j) * 3;
      positions[idx] = x;
      positions[idx + 1] = y;
      positions[idx + 2] = st.z;

      const uvIdx = (i * ringVerts + j) * 2;
      uvs[uvIdx] = j / ringVerts;
      uvs[uvIdx + 1] = tNorm;
    }
  }

  // Nose & tail center vertices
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
      // Verified outward CCW winding: (dP/dz) x (dP/dtheta) points outward
      indices.push(a, b, d, b, c, d);
    }
  }

  // Nose cap (normal -Z)
  for (let j = 0; j < ringVerts; j++) {
    const jNext = (j + 1) % ringVerts;
    indices.push(noseCenterIdx, j, jNext);
  }
  // Tail cap (normal +Z)
  const lastRow = zSegs * ringVerts;
  for (let j = 0; j < ringVerts; j++) {
    const jNext = (j + 1) % ringVerts;
    indices.push(tailCenterIdx, lastRow + jNext, lastRow + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds a cambered smooth airfoil rear wing spanning along X with slight upward gull-wing tips.
 */
function buildAirfoilWingGeometry(span: number, chord: number, thickness: number): THREE.BufferGeometry {
  const xSegs = 12;
  const pSegs = 12;
  const rows = xSegs + 1;
  const positions = new Float32Array(rows * pSegs * 3);
  const uvs = new Float32Array(rows * pSegs * 2);
  const indices: number[] = [];

  for (let i = 0; i < rows; i++) {
    const u = i / xSegs; // 0..1 across span
    const sx = (u - 0.5) * span;
    const tipRatio = Math.abs(u - 0.5) * 2; // 0 center -> 1 tip
    const localChord = chord * (1 - tipRatio * tipRatio * 0.14);
    const archY = tipRatio * tipRatio * 0.065; // gentle swept lift at tips
    const sweepZ = tipRatio * tipRatio * 0.12;

    for (let j = 0; j < pSegs; j++) {
      const ang = (j / pSegs) * Math.PI * 2;
      // Parametric NACA-like cambered airfoil (leading edge -Z, trailing edge +Z)
      const cPos = 0.5 - 0.5 * Math.cos(ang); // 0 leading -> 1 trailing
      const zLocal = (cPos - 0.45) * localChord + sweepZ;
      const camber = Math.sin(cPos * Math.PI) * thickness * 0.55;
      const halfThick =
        thickness *
        0.5 *
        Math.sin(Math.pow(cPos, 0.65) * Math.PI) *
        (1 - 0.25 * cPos);
      const yLocal = camber + (Math.sin(ang) >= 0 ? halfThick : -halfThick * 0.65) + archY;

      const idx = (i * pSegs + j) * 3;
      positions[idx] = sx;
      positions[idx + 1] = yLocal;
      positions[idx + 2] = zLocal;

      const uvIdx = (i * pSegs + j) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = j / pSegs;
    }
  }

  for (let i = 0; i < xSegs; i++) {
    const rA = i * pSegs;
    const rB = (i + 1) * pSegs;
    for (let j = 0; j < pSegs; j++) {
      const jN = (j + 1) % pSegs;
      const a = rA + j;
      const b = rB + j;
      const c = rB + jN;
      const d = rA + jN;
      indices.push(a, d, b, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Rounded aerodynamic wing endplate (extruded cubic-bezier silhouette).
 */
function buildWingEndplateGeometry(height: number, length: number): THREE.BufferGeometry {
  const hh = height * 0.5;
  const hl = length * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hl, -hh * 0.6);
  shape.quadraticCurveTo(-hl * 0.85, hh, 0, hh * 0.95);
  shape.quadraticCurveTo(hl * 0.9, hh * 0.88, hl, 0.02);
  shape.quadraticCurveTo(hl * 0.92, -hh, -hl * 0.2, -hh * 0.9);
  shape.quadraticCurveTo(-hl, -hh * 0.85, -hl, -hh * 0.6);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.014,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.translate(0, 0, -0.02);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Curved aerodynamic front splitter lip matching the tapered nose contour.
 */
function buildFrontSplitterGeometry(width: number, depth: number, thickness: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.quadraticCurveTo(-hw * 0.92, depth * 0.82, 0, depth);
  shape.quadraticCurveTo(hw * 0.92, depth * 0.82, hw, 0);
  shape.quadraticCurveTo(0, depth * 0.22, -hw, 0);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.35,
    bevelSize: 0.035,
    bevelSegments: 2,
    curveSegments: 12,
  });
  // Lay flat on XZ plane with curved tip pointing toward -Z
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Smooth LatheGeometry exhaust nozzle bell (open rear throat).
 */
function buildExhaustNozzleGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.11, -0.14),
    new THREE.Vector2(0.19, -0.1),
    new THREE.Vector2(0.18, 0.08),
    new THREE.Vector2(0.155, 0.14),
    new THREE.Vector2(0.125, 0.13),
    new THREE.Vector2(0.13, -0.04),
  ];
  const geo = new THREE.LatheGeometry(pts, 14);
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Smooth paraboloid teardrop LatheGeometry for volumetric additive plasma thruster flames.
 * Origin sits at the nozzle exit; extends smoothly along +Z from 0 to length.
 */
function buildPlasmaPlumeGeometry(radius: number, length: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps; // 0 at nozzle -> 1 at tip
    const r = radius * Math.pow(Math.sin(Math.pow(1 - t, 0.82) * Math.PI * 0.85 + 0.15 * Math.PI), 0.72) * (1 - t * 0.98);
    pts.push(new THREE.Vector2(Math.max(0.002, r), t * length));
  }
  const geo = new THREE.LatheGeometry(pts, 12);
  // Rotate so lathe +Y axis points along +Z (backward out of exhaust nozzle)
  geo.rotateX(Math.PI / 2);
  // Remap V so V=1 sits at nozzle throat (z=0) and V=0 at feathered tip (z=length)
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    uv.setY(i, 1 - Math.max(0, Math.min(1, z / length)));
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function buildCurvedTube(points: ReadonlyArray<[number, number, number]>, radius: number, radialSegs = 10, tubularSegs = 20): THREE.TubeGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const geo = new THREE.TubeGeometry(curve, tubularSegs, radius, radialSegs, false);
  geo.computeVertexNormals();
  return geo;
}

export interface SmoothVehicleGeometrySet {
  hull: THREE.BufferGeometry;
  canopy: THREE.BufferGeometry;
  sidepodLeft: THREE.BufferGeometry;
  sidepodRight: THREE.BufferGeometry;
  sideTrimLeft: THREE.BufferGeometry;
  sideTrimRight: THREE.BufferGeometry;
  splitter: THREE.BufferGeometry;
  wingBlade: THREE.BufferGeometry;
  wingEndplate: THREE.BufferGeometry;
  wingPylonLeft: THREE.BufferGeometry;
  wingPylonRight: THREE.BufferGeometry;
  headlightLeft: THREE.BufferGeometry;
  headlightRight: THREE.BufferGeometry;
  taillightBar: THREE.BufferGeometry;
  roofPod: THREE.BufferGeometry;
  nozzle: THREE.BufferGeometry;
  plumeOuter: THREE.BufferGeometry;
  plumeCore: THREE.BufferGeometry;
  canopyColor: string;
  wingPos: [number, number, number];
  wingSpan: number;
  roofPodPos: [number, number, number];
  nozzleX: number;
  nozzleY: number;
  nozzleZ: number;
  splitterY: number;
  splitterZ: number;
  underglowScale: [number, number];
}

function createSidepodStations(isTitan: boolean, isViper: boolean): LoftStation[] {
  const hScale = isTitan ? 1.15 : isViper ? 0.82 : 0.96;
  return [
    { z: -1.12, halfWidth: 0.04, yBot: 0.28, yTop: 0.42 * hScale + 0.14, crown: 0.02, tumblehome: 0.1, topRound: 0.85, botRound: 0.85 },
    { z: -0.78, halfWidth: isTitan ? 0.24 : 0.18, yBot: 0.24, yTop: 0.56 * hScale + 0.14, crown: 0.04, tumblehome: 0.15, topRound: 0.72, botRound: 0.68 },
    { z: 0.05, halfWidth: isTitan ? 0.27 : 0.21, yBot: 0.23, yTop: 0.6 * hScale + 0.14, crown: 0.04, tumblehome: 0.18, topRound: 0.7, botRound: 0.65 },
    { z: 0.88, halfWidth: isTitan ? 0.23 : 0.19, yBot: 0.25, yTop: 0.64 * hScale + 0.14, crown: 0.04, tumblehome: 0.16, topRound: 0.75, botRound: 0.7 },
    { z: 1.24, halfWidth: 0.04, yBot: 0.32, yTop: 0.52 * hScale + 0.14, crown: 0.02, tumblehome: 0.1, topRound: 0.85, botRound: 0.85 },
  ];
}

function buildGeometrySetForVehicle(vehicleId: VehicleId): SmoothVehicleGeometrySet {
  const isViper = vehicleId === "rs-04-viper";
  const isTitan = vehicleId === "mk-07-titan";

  let hullStations: LoftStation[];
  let canopyStations: LoftStation[];
  let canopyColor: string;

  if (isViper) {
    // Ultra-sleek, low-slung aerodynamic hypercar dart
    hullStations = [
      { z: -2.46, halfWidth: 0.22, yBot: 0.24, yTop: 0.34, crown: 0.03, tumblehome: 0.12, topRound: 0.88, botRound: 0.85 },
      { z: -2.02, halfWidth: 0.88, yBot: 0.22, yTop: 0.48, crown: 0.08, tumblehome: 0.14, topRound: 0.76, botRound: 0.62 },
      { z: -1.42, halfWidth: 1.0, yBot: 0.23, yTop: 0.62, crown: 0.08, tumblehome: 0.14, topRound: 0.72, botRound: 0.58 },
      { z: -0.62, halfWidth: 0.9, yBot: 0.22, yTop: 0.66, crown: 0.07, tumblehome: 0.18, topRound: 0.74, botRound: 0.58 },
      { z: 0.36, halfWidth: 0.96, yBot: 0.22, yTop: 0.68, crown: 0.08, tumblehome: 0.16, topRound: 0.72, botRound: 0.58 },
      { z: 1.38, halfWidth: 1.06, yBot: 0.25, yTop: 0.74, crown: 0.09, tumblehome: 0.14, topRound: 0.7, botRound: 0.6 },
      { z: 2.08, halfWidth: 0.96, yBot: 0.3, yTop: 0.72, crown: 0.06, tumblehome: 0.12, topRound: 0.74, botRound: 0.66 },
      { z: 2.34, halfWidth: 0.78, yBot: 0.36, yTop: 0.64, crown: 0.04, tumblehome: 0.12, topRound: 0.82, botRound: 0.76 },
    ];
    canopyStations = [
      { z: -1.16, halfWidth: 0.18, yBot: 0.56, yTop: 0.66, crown: 0.04, tumblehome: 0.2, topRound: 0.9, botRound: 0.8 },
      { z: -0.58, halfWidth: 0.62, yBot: 0.58, yTop: 0.92, crown: 0.09, tumblehome: 0.22, topRound: 0.88, botRound: 0.7 },
      { z: 0.05, halfWidth: 0.64, yBot: 0.6, yTop: 1.01, crown: 0.09, tumblehome: 0.24, topRound: 0.88, botRound: 0.7 },
      { z: 0.78, halfWidth: 0.52, yBot: 0.62, yTop: 0.92, crown: 0.07, tumblehome: 0.24, topRound: 0.88, botRound: 0.72 },
      { z: 1.44, halfWidth: 0.22, yBot: 0.66, yTop: 0.76, crown: 0.03, tumblehome: 0.2, topRound: 0.9, botRound: 0.8 },
    ];
    canopyColor = "#081c28";
  } else if (isTitan) {
    // Broad, muscular curved desert rally-brawler / armored off-road interceptor
    hullStations = [
      { z: -2.32, halfWidth: 0.54, yBot: 0.32, yTop: 0.58, crown: 0.06, tumblehome: 0.1, topRound: 0.72, botRound: 0.68 },
      { z: -1.94, halfWidth: 1.0, yBot: 0.3, yTop: 0.76, crown: 0.09, tumblehome: 0.11, topRound: 0.68, botRound: 0.58 },
      { z: -1.4, halfWidth: 1.08, yBot: 0.3, yTop: 0.84, crown: 0.09, tumblehome: 0.11, topRound: 0.66, botRound: 0.56 },
      { z: -0.55, halfWidth: 1.0, yBot: 0.28, yTop: 0.86, crown: 0.08, tumblehome: 0.13, topRound: 0.68, botRound: 0.56 },
      { z: 0.42, halfWidth: 1.04, yBot: 0.28, yTop: 0.88, crown: 0.08, tumblehome: 0.12, topRound: 0.68, botRound: 0.56 },
      { z: 1.38, halfWidth: 1.12, yBot: 0.32, yTop: 0.92, crown: 0.09, tumblehome: 0.11, topRound: 0.66, botRound: 0.58 },
      { z: 2.06, halfWidth: 1.0, yBot: 0.36, yTop: 0.88, crown: 0.06, tumblehome: 0.1, topRound: 0.7, botRound: 0.64 },
      { z: 2.3, halfWidth: 0.84, yBot: 0.42, yTop: 0.78, crown: 0.04, tumblehome: 0.1, topRound: 0.76, botRound: 0.72 },
    ];
    canopyStations = [
      { z: -1.04, halfWidth: 0.36, yBot: 0.76, yTop: 0.9, crown: 0.05, tumblehome: 0.16, topRound: 0.82, botRound: 0.72 },
      { z: -0.45, halfWidth: 0.74, yBot: 0.78, yTop: 1.24, crown: 0.1, tumblehome: 0.18, topRound: 0.8, botRound: 0.68 },
      { z: 0.28, halfWidth: 0.74, yBot: 0.8, yTop: 1.28, crown: 0.09, tumblehome: 0.18, topRound: 0.8, botRound: 0.68 },
      { z: 0.96, halfWidth: 0.64, yBot: 0.82, yTop: 1.16, crown: 0.07, tumblehome: 0.18, topRound: 0.82, botRound: 0.7 },
      { z: 1.46, halfWidth: 0.34, yBot: 0.84, yTop: 0.94, crown: 0.03, tumblehome: 0.15, topRound: 0.85, botRound: 0.78 },
    ];
    canopyColor = "#10202b";
  } else {
    // Striker VX-01: Balanced curved GT supercar coupe
    hullStations = [
      { z: -2.4, halfWidth: 0.34, yBot: 0.26, yTop: 0.42, crown: 0.04, tumblehome: 0.12, topRound: 0.84, botRound: 0.8 },
      { z: -1.98, halfWidth: 0.92, yBot: 0.24, yTop: 0.6, crown: 0.09, tumblehome: 0.13, topRound: 0.74, botRound: 0.6 },
      { z: -1.42, halfWidth: 1.02, yBot: 0.24, yTop: 0.72, crown: 0.09, tumblehome: 0.13, topRound: 0.7, botRound: 0.56 },
      { z: -0.58, halfWidth: 0.92, yBot: 0.23, yTop: 0.74, crown: 0.08, tumblehome: 0.16, topRound: 0.72, botRound: 0.56 },
      { z: 0.38, halfWidth: 0.98, yBot: 0.23, yTop: 0.78, crown: 0.08, tumblehome: 0.15, topRound: 0.7, botRound: 0.56 },
      { z: 1.38, halfWidth: 1.08, yBot: 0.26, yTop: 0.84, crown: 0.09, tumblehome: 0.13, topRound: 0.68, botRound: 0.58 },
      { z: 2.08, halfWidth: 0.96, yBot: 0.32, yTop: 0.8, crown: 0.06, tumblehome: 0.12, topRound: 0.72, botRound: 0.64 },
      { z: 2.32, halfWidth: 0.8, yBot: 0.38, yTop: 0.7, crown: 0.04, tumblehome: 0.12, topRound: 0.8, botRound: 0.74 },
    ];
    canopyStations = [
      { z: -1.1, halfWidth: 0.24, yBot: 0.66, yTop: 0.76, crown: 0.04, tumblehome: 0.18, topRound: 0.88, botRound: 0.78 },
      { z: -0.5, halfWidth: 0.66, yBot: 0.68, yTop: 1.08, crown: 0.1, tumblehome: 0.21, topRound: 0.86, botRound: 0.7 },
      { z: 0.12, halfWidth: 0.68, yBot: 0.7, yTop: 1.14, crown: 0.1, tumblehome: 0.22, topRound: 0.86, botRound: 0.7 },
      { z: 0.84, halfWidth: 0.56, yBot: 0.72, yTop: 1.02, crown: 0.07, tumblehome: 0.22, topRound: 0.86, botRound: 0.72 },
      { z: 1.46, halfWidth: 0.26, yBot: 0.74, yTop: 0.84, crown: 0.03, tumblehome: 0.18, topRound: 0.88, botRound: 0.78 },
    ];
    canopyColor = "#0a1e2c";
  }

  const hull = buildLoftedShell(hullStations, {
    zSegments: 24,
    radialSegments: 20,
    sculptWheelArches: true,
    archLift: isTitan ? 0.14 : 0.11,
    archFlare: isTitan ? 0.1 : 0.085,
    hoodSculpt: isTitan ? 0.035 : 0.055,
  });

  const canopy = buildLoftedShell(canopyStations, {
    zSegments: 16,
    radialSegments: 16,
    noseCapExt: 0.02,
    tailCapExt: 0.02,
  });

  // Sculpted smooth side aero pods positioned cleanly along left & right doors
  const sideOffset = isTitan ? 1.02 : 0.94;
  const sidepodBase = buildLoftedShell(createSidepodStations(isTitan, isViper), {
    zSegments: 12,
    radialSegments: 12,
  });
  const sidepodLeft = sidepodBase.clone();
  sidepodLeft.translate(-sideOffset, 0, 0);
  const sidepodRight = sidepodBase;
  sidepodRight.translate(sideOffset, 0, 0);

  // Curved glowing neon side-trim tubes hugging each sidepod silhouette
  const trimY = isTitan ? 0.58 : isViper ? 0.46 : 0.52;
  const trimX = sideOffset + (isTitan ? 0.22 : 0.17);
  const sideTrimLeft = buildCurvedTube(
    [
      [-trimX + 0.08, trimY - 0.05, -0.92],
      [-trimX - 0.03, trimY, -0.35],
      [-trimX - 0.04, trimY + 0.02, 0.35],
      [-trimX + 0.06, trimY + 0.06, 0.96],
    ],
    0.032,
    6,
    12,
  );
  const sideTrimRight = buildCurvedTube(
    [
      [trimX - 0.08, trimY - 0.05, -0.92],
      [trimX + 0.03, trimY, -0.35],
      [trimX + 0.04, trimY + 0.02, 0.35],
      [trimX - 0.06, trimY + 0.06, 0.96],
    ],
    0.032,
    6,
    12,
  );

  // Curved aero front splitter
  const splitter = buildFrontSplitterGeometry(
    isTitan ? 2.26 : 2.12,
    isTitan ? 0.48 : 0.54,
    isTitan ? 0.14 : 0.08,
  );

  // Cambered smooth airfoil rear wing + curved swan-neck pylons + beveled endplates
  const wingSpan = isViper ? 2.28 : isTitan ? 2.18 : 2.14;
  const wingPos: [number, number, number] = [
    0,
    isViper ? 1.0 : isTitan ? 1.24 : 1.14,
    isViper ? 2.12 : 2.06,
  ];
  const wingBlade = buildAirfoilWingGeometry(wingSpan, isViper ? 0.42 : 0.48, 0.09);
  const wingEndplate = buildWingEndplateGeometry(isViper ? 0.36 : 0.3, 0.58);

  const pylonBaseY = isViper ? -0.32 : isTitan ? -0.38 : -0.36;
  const wingPylonLeft = buildCurvedTube(
    [
      [-0.58, pylonBaseY, -0.26],
      [-0.6, pylonBaseY * 0.45, -0.02],
      [-0.62, 0.04, -0.08],
      [-0.62, 0.01, 0.04],
    ],
    0.042,
    6,
    10,
  );
  const wingPylonRight = buildCurvedTube(
    [
      [0.58, pylonBaseY, -0.26],
      [0.6, pylonBaseY * 0.45, -0.02],
      [0.62, 0.04, -0.08],
      [0.62, 0.01, 0.04],
    ],
    0.042,
    6,
    10,
  );

  // Swept curved LED headlight tubes following front fender curvature
  const hlY = isTitan ? 0.68 : isViper ? 0.48 : 0.56;
  const hlZ = isViper ? -2.24 : isTitan ? -2.18 : -2.22;
  const headlightLeft = buildCurvedTube(
    [
      [-0.36, hlY - 0.03, hlZ - 0.08],
      [-0.64, hlY + 0.01, hlZ + 0.02],
      [-0.86, hlY + 0.05, hlZ + 0.2],
    ],
    0.042,
    6,
    8,
  );
  const headlightRight = buildCurvedTube(
    [
      [0.36, hlY - 0.03, hlZ - 0.08],
      [0.64, hlY + 0.01, hlZ + 0.02],
      [0.86, hlY + 0.05, hlZ + 0.2],
    ],
    0.042,
    6,
    8,
  );

  // Full-width curved rear taillight LED blade
  const tlY = isTitan ? 0.76 : isViper ? 0.62 : 0.7;
  const tlZ = isViper ? 2.24 : 2.22;
  const tlHalf = isTitan ? 0.88 : 0.84;
  const taillightBar = buildCurvedTube(
    [
      [-tlHalf, tlY - 0.02, tlZ - 0.14],
      [-tlHalf * 0.52, tlY + 0.02, tlZ + 0.02],
      [0, tlY + 0.03, tlZ + 0.06],
      [tlHalf * 0.52, tlY + 0.02, tlZ + 0.02],
      [tlHalf, tlY - 0.02, tlZ - 0.14],
    ],
    0.048,
    7,
    14,
  );

  // Sleek aerodynamic curved roof weapon pod fairing
  const podHalf = isTitan ? 0.44 : isViper ? 0.25 : 0.32;
  const podH = isTitan ? 0.22 : 0.16;
  const roofPod = buildLoftedShell(
    [
      { z: -0.38, halfWidth: podHalf * 0.45, yBot: -0.04, yTop: podH * 0.45, crown: 0.02, tumblehome: 0.2, topRound: 0.85, botRound: 0.8 },
      { z: -0.1, halfWidth: podHalf, yBot: -0.05, yTop: podH, crown: 0.04, tumblehome: 0.22, topRound: 0.82, botRound: 0.72 },
      { z: 0.22, halfWidth: podHalf * 0.92, yBot: -0.05, yTop: podH * 0.9, crown: 0.03, tumblehome: 0.22, topRound: 0.84, botRound: 0.75 },
      { z: 0.46, halfWidth: podHalf * 0.35, yBot: -0.03, yTop: podH * 0.32, crown: 0.01, tumblehome: 0.2, topRound: 0.88, botRound: 0.82 },
    ],
    { zSegments: 10, radialSegments: 12, noseCapExt: 0.02, tailCapExt: 0.03 },
  );

  const nozzle = buildExhaustNozzleGeometry();
  const plumeOuter = buildPlasmaPlumeGeometry(0.18, 1.48);
  const plumeCore = buildPlasmaPlumeGeometry(0.095, 1.05);

  return {
    hull,
    canopy,
    sidepodLeft,
    sidepodRight,
    sideTrimLeft,
    sideTrimRight,
    splitter,
    wingBlade,
    wingEndplate,
    wingPylonLeft,
    wingPylonRight,
    headlightLeft,
    headlightRight,
    taillightBar,
    roofPod,
    nozzle,
    plumeOuter,
    plumeCore,
    canopyColor,
    wingPos,
    wingSpan,
    roofPodPos: [0, isViper ? 1.04 : isTitan ? 1.32 : 1.18, 0.22],
    nozzleX: isTitan ? 0.5 : 0.45,
    nozzleY: isTitan ? 0.48 : 0.42,
    nozzleZ: 2.28,
    splitterY: isTitan ? 0.32 : 0.22,
    splitterZ: isViper ? -2.06 : isTitan ? -1.96 : -2.0,
    underglowScale: isTitan ? [2.85, 5.1] : [2.65, 5.05],
  };
}

const geometryCache = new Map<VehicleId, SmoothVehicleGeometrySet>();

/**
 * Returns a memoized smooth 3D geometry set shared across player, AI, and remote racers
 * so 8 vehicles on track reuse one GPU buffer per class.
 */
export function getSmoothVehicleGeometries(vehicleId: VehicleId): SmoothVehicleGeometrySet {
  let cached = geometryCache.get(vehicleId);
  if (!cached) {
    cached = buildGeometrySetForVehicle(vehicleId);
    geometryCache.set(vehicleId, cached);
  }
  return cached;
}
