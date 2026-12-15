import { NEON_CANYON_META, type Vec2, type Vec3 } from "@rumble-rush/shared";

export interface TrackSample {
  /** Normalized progress along the closed loop in [0, 1). */
  t: number;
  /** Cumulative arc length in meters from spline origin. */
  distance: number;
  /** Centerline point on the XZ plane (y = 0). */
  position: Vec3;
  /** Unit forward tangent along driving direction. */
  tangent: Vec2;
  /** Unit right-hand perpendicular vector on the XZ plane. */
  right: Vec2;
  /** Heading angle (radians) matching Three.js -Z forward convention. */
  yaw: number;
  /** Signed turning curvature (positive = turning right, negative = turning left). */
  curvature: number;
}

export interface TrackCheckpoint {
  index: number;
  position: Vec3;
  yaw: number;
  width: number;
  isFinishLine: boolean;
}

export interface TrackSpawnSlot {
  slot: number;
  position: Vec3;
  yaw: number;
}

export interface TrackRamp {
  id: string;
  position: Vec3;
  yaw: number;
  width: number;
  length: number;
  height: number;
  lateralOffset: number;
}

export interface TrackBoostPad {
  id: string;
  position: Vec3;
  yaw: number;
  width: number;
  length: number;
}

export interface TrackTurnSign {
  id: string;
  position: Vec3;
  yaw: number;
  /** +1 if corner bends right (sign sits on left outer edge), -1 if corner bends left. */
  direction: -1 | 1;
}

export interface TrackArch {
  id: string;
  position: Vec3;
  yaw: number;
  span: number;
  height: number;
}

export interface TrackPickupPad {
  id: string;
  position: Vec3;
  yaw: number;
}

export interface TrackBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface TrackProjection {
  sampleIndex: number;
  distance: number;
  /** Normalized lap progress [0, 1) starting from the finish line. */
  progressRatio: number;
  /** Dot product of vehicle forward vector with track tangent (negative = facing wrong way). */
  alignment: number;
  lateralDistance: number;
  /** Signed lateral offset from centerline (positive = right, negative = left). */
  signedLateralDistance: number;
}

export interface GeneratedTrack {
  id: string;
  name: string;
  roadWidth: number;
  totalLength: number;
  finishOffsetDist: number;
  samples: TrackSample[];
  checkpoints: TrackCheckpoint[];
  startingGrid: TrackSpawnSlot[];
  ramps: TrackRamp[];
  boostPads: TrackBoostPad[];
  turnSigns: TrackTurnSign[];
  arches: TrackArch[];
  pickupPads: TrackPickupPad[];
  bounds: TrackBounds;
}

/**
 * Sweeping closed-circuit control points for Neon Canyon.
 * Starts along x = 0 heading toward -Z (clockwise when viewed from +Y).
 */
export const NEON_CANYON_CONTROL_POINTS: readonly Vec2[] = [
  [0, 60],
  [0, -40],
  [2, -135],
  [65, -205],
  [160, -210],
  [235, -145],
  [240, -45],
  [208, 45],
  [258, 125],
  [225, 210],
  [130, 240],
  [40, 195],
  [0, 130],
];

function catmullRom(p0: number, p1: number, p2: number, p3: number, u: number): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * u +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * u3)
  );
}

function evaluateClosedSpline(points: readonly Vec2[], uGlobal: number): Vec2 {
  const n = points.length;
  const wrapped = ((uGlobal % n) + n) % n;
  const i1 = Math.floor(wrapped);
  const localU = wrapped - i1;
  const p0 = points[(i1 - 1 + n) % n]!;
  const p1 = points[i1]!;
  const p2 = points[(i1 + 1) % n]!;
  const p3 = points[(i1 + 2) % n]!;
  return [
    catmullRom(p0[0], p1[0], p2[0], p3[0], localU),
    catmullRom(p0[1], p1[1], p2[1], p3[1], localU),
  ];
}

function wrapAngleDelta(a: number): number {
  let d = (a + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

/**
 * Builds an arc-length-parameterized closed circuit so barriers, curbs,
 * checkpoints, boost pads, turn signs, and ramps share one deterministic source of truth.
 */
export function buildTrackFromControlPoints(
  id: string,
  name: string,
  controlPoints: readonly Vec2[],
  roadWidth: number,
  sampleCount = 180,
  checkpointCount = 10,
): GeneratedTrack {
  const denseCount = sampleCount * 8;
  const densePts: Vec2[] = [];
  const cumLen: number[] = [0];

  for (let i = 0; i <= denseCount; i++) {
    const u = (i / denseCount) * controlPoints.length;
    const pt = evaluateClosedSpline(controlPoints, u);
    densePts.push(pt);
    if (i > 0) {
      const prev = densePts[i - 1]!;
      const seg = Math.hypot(pt[0] - prev[0], pt[1] - prev[1]);
      cumLen.push(cumLen[i - 1]! + seg);
    }
  }

  const totalLength = cumLen[denseCount]!;
  const rawPositions: Vec2[] = [];
  let cursor = 0;

  for (let i = 0; i < sampleCount; i++) {
    const targetDist = (i / sampleCount) * totalLength;
    while (cursor < denseCount - 1 && cumLen[cursor + 1]! < targetDist) {
      cursor++;
    }
    const d0 = cumLen[cursor]!;
    const d1 = cumLen[cursor + 1]!;
    const alpha = d1 > d0 ? (targetDist - d0) / (d1 - d0) : 0;
    const a = densePts[cursor]!;
    const b = densePts[cursor + 1]!;
    rawPositions.push([a[0] + (b[0] - a[0]) * alpha, a[1] + (b[1] - a[1]) * alpha]);
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const samples: TrackSample[] = rawPositions.map((pt, i) => {
    const prev = rawPositions[(i - 1 + sampleCount) % sampleCount]!;
    const next = rawPositions[(i + 1) % sampleCount]!;
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    const rx = -tz;
    const rz = tx;
    const yaw = Math.atan2(-tx, -tz);

    if (pt[0] < minX) minX = pt[0];
    if (pt[0] > maxX) maxX = pt[0];
    if (pt[1] < minZ) minZ = pt[1];
    if (pt[1] > maxZ) maxZ = pt[1];

    return {
      t: i / sampleCount,
      distance: (i / sampleCount) * totalLength,
      position: [pt[0], 0, pt[1]],
      tangent: [tx, tz],
      right: [rx, rz],
      yaw,
      curvature: 0,
    };
  });

  // Compute smoothed signed curvature: yaw decreases when turning right -> positive curvature
  const segLen = totalLength / sampleCount;
  for (let i = 0; i < sampleCount; i++) {
    const prev = samples[(i - 2 + sampleCount) % sampleCount]!;
    const next = samples[(i + 2) % sampleCount]!;
    const dYaw = wrapAngleDelta(next.yaw - prev.yaw);
    samples[i]!.curvature = -dYaw / (segLen * 4);
  }

  const sampleAtDistance = (dist: number): TrackSample => {
    const wrapped = ((dist % totalLength) + totalLength) % totalLength;
    const idx = Math.floor((wrapped / totalLength) * sampleCount) % sampleCount;
    return samples[idx]!;
  };

  // Place finish line cleanly on the flat main straight near z = 0
  const finishOffsetDist = 60;
  const checkpoints: TrackCheckpoint[] = [];
  for (let i = 0; i < checkpointCount; i++) {
    const s = sampleAtDistance(finishOffsetDist + (i / checkpointCount) * totalLength);
    checkpoints.push({
      index: i,
      position: s.position,
      yaw: s.yaw,
      width: roadWidth,
      isFinishLine: i === 0,
    });
  }

  // 8-car staggered 2x4 starting grid behind finish line (interpolated for exact slot spacing)
  const startingGrid: TrackSpawnSlot[] = [];
  for (let slot = 0; slot < 8; slot++) {
    const row = Math.floor(slot / 2);
    const col = slot % 2 === 0 ? -1 : 1;
    const backDist = 18 + row * 9.5 + (col > 0 ? 3 : 0);
    const wrapped = (((finishOffsetDist - backDist) % totalLength) + totalLength) % totalLength;
    const exactIdx = (wrapped / totalLength) * sampleCount;
    const i0 = Math.floor(exactIdx) % sampleCount;
    const i1 = (i0 + 1) % sampleCount;
    const alpha = exactIdx - Math.floor(exactIdx);
    const s0 = samples[i0]!;
    const s1 = samples[i1]!;
    const cx = s0.position[0] + (s1.position[0] - s0.position[0]) * alpha;
    const cz = s0.position[2] + (s1.position[2] - s0.position[2]) * alpha;
    const rx = s0.right[0] + (s1.right[0] - s0.right[0]) * alpha;
    const rz = s0.right[1] + (s1.right[1] - s0.right[1]) * alpha;
    const rLen = Math.hypot(rx, rz) || 1;
    const yaw = s0.yaw + wrapAngleDelta(s1.yaw - s0.yaw) * alpha;
    const lateral = col * 3.8;
    startingGrid.push({
      slot,
      position: [cx + (rx / rLen) * lateral, 0, cz + (rz / rLen) * lateral],
      yaw,
    });
  }

  // Two modular jump ramps placed on straight sections
  const rampSpecs: Array<{ id: string; t: number; lateral: number }> = [
    { id: "ramp-north-straight", t: 0.34, lateral: 0 },
    { id: "ramp-south-return", t: 0.82, lateral: 0 },
  ];
  const ramps: TrackRamp[] = rampSpecs.map((spec) => {
    const s = sampleAtDistance(finishOffsetDist + spec.t * totalLength);
    return {
      id: spec.id,
      position: [
        s.position[0] + s.right[0] * spec.lateral,
        0,
        s.position[2] + s.right[1] * spec.lateral,
      ],
      yaw: s.yaw,
      width: 9,
      length: 14,
      height: 2.0,
      lateralOffset: spec.lateral,
    };
  });

  // Four active turbo boost pads rewarding smart racing lines
  const boostSpecs: Array<{ id: string; t: number; lateral: number }> = [
    { id: "boost-launch", t: 0.06, lateral: 0 },
    { id: "boost-apex-north", t: 0.23, lateral: -4.2 },
    { id: "boost-chicane-exit", t: 0.56, lateral: 3.8 },
    { id: "boost-final-sprint", t: 0.94, lateral: 0 },
  ];
  const boostPads: TrackBoostPad[] = boostSpecs.map((spec) => {
    const s = sampleAtDistance(finishOffsetDist + spec.t * totalLength);
    return {
      id: spec.id,
      position: [
        s.position[0] + s.right[0] * spec.lateral,
        0,
        s.position[2] + s.right[1] * spec.lateral,
      ],
      yaw: s.yaw,
      width: 4.4,
      length: 9.5,
    };
  });

  // Automatically place chevron warning signs on the outside of sharp bends
  const turnSigns: TrackTurnSign[] = [];
  const halfRoad = roadWidth * 0.5;
  for (let i = 0; i < sampleCount; i += 3) {
    const s = samples[i]!;
    if (Math.abs(s.curvature) < 0.0085) continue;
    const direction: -1 | 1 = s.curvature > 0 ? 1 : -1;
    // Outer wall is opposite the turning side
    const outerSide = -direction;
    const offset = halfRoad + 2.75;
    turnSigns.push({
      id: `sign-${i}`,
      position: [s.position[0] + s.right[0] * outerSide * offset, 0, s.position[2] + s.right[1] * outerSide * offset],
      yaw: s.yaw + (direction > 0 ? -0.22 : 0.22),
      direction,
    });
  }

  // Two monumental natural sandstone canyon arches spanning the circuit
  const archSpecs = [
    { id: "arch-east-canyon", t: 0.42, height: 22 },
    { id: "arch-south-basin", t: 0.72, height: 25 },
  ];
  const arches: TrackArch[] = archSpecs.map((spec) => {
    const s = sampleAtDistance(finishOffsetDist + spec.t * totalLength);
    return {
      id: spec.id,
      position: s.position,
      yaw: s.yaw,
      span: roadWidth + 14,
      height: spec.height,
    };
  });

  // Six pickup zone pad locations (visual placeholders in Sprint 2, active combat in Sprint 4)
  const pickupFractions = [0.16, 0.3, 0.48, 0.63, 0.77, 0.9];
  const pickupPads: TrackPickupPad[] = [];
  pickupFractions.forEach((frac, zoneIdx) => {
    const s = sampleAtDistance(finishOffsetDist + frac * totalLength);
    [-4.5, 0, 4.5].forEach((lat, padIdx) => {
      pickupPads.push({
        id: `pickup-${zoneIdx}-${padIdx}`,
        position: [s.position[0] + s.right[0] * lat, 0, s.position[2] + s.right[1] * lat],
        yaw: s.yaw,
      });
    });
  });

  const pad = roadWidth;
  return {
    id,
    name,
    roadWidth,
    totalLength,
    finishOffsetDist,
    samples,
    checkpoints,
    startingGrid,
    ramps,
    boostPads,
    turnSigns,
    arches,
    pickupPads,
    bounds: {
      minX: minX - pad,
      maxX: maxX + pad,
      minZ: minZ - pad,
      maxZ: maxZ + pad,
    },
  };
}

let cachedNeonCanyon: GeneratedTrack | null = null;

export function getNeonCanyonTrack(): GeneratedTrack {
  if (!cachedNeonCanyon) {
    cachedNeonCanyon = buildTrackFromControlPoints(
      NEON_CANYON_META.id,
      NEON_CANYON_META.name,
      NEON_CANYON_CONTROL_POINTS,
      NEON_CANYON_META.roadWidth,
      180,
      NEON_CANYON_META.checkpointCount,
    );
  }
  return cachedNeonCanyon;
}

export function distanceToTrackCenterline(track: GeneratedTrack, x: number, z: number): number {
  let bestSq = Infinity;
  for (let i = 0; i < track.samples.length; i++) {
    const p = track.samples[i]!.position;
    const dx = x - p[0];
    const dz = z - p[2];
    const sq = dx * dx + dz * dz;
    if (sq < bestSq) bestSq = sq;
  }
  return Math.sqrt(bestSq);
}

/**
 * Projects a vehicle pose onto the nearest centerline sample for progress tracking
 * and wrong-way detection (shared between client HUD and Sprint 5 server validation).
 */
export function projectOntoTrack(
  track: GeneratedTrack,
  x: number,
  z: number,
  yaw: number,
): TrackProjection {
  let bestIdx = 0;
  let bestSq = Infinity;
  for (let i = 0; i < track.samples.length; i++) {
    const p = track.samples[i]!.position;
    const dx = x - p[0];
    const dz = z - p[2];
    const sq = dx * dx + dz * dz;
    if (sq < bestSq) {
      bestSq = sq;
      bestIdx = i;
    }
  }

  const s = track.samples[bestIdx]!;
  const forwardX = -Math.sin(yaw);
  const forwardZ = -Math.cos(yaw);
  const alignment = forwardX * s.tangent[0] + forwardZ * s.tangent[1];
  const dxFromCenter = x - s.position[0];
  const dzFromCenter = z - s.position[2];
  const along = dxFromCenter * s.tangent[0] + dzFromCenter * s.tangent[1];
  const fromFinish =
    (((s.distance + along - track.finishOffsetDist) % track.totalLength) + track.totalLength) %
    track.totalLength;
  const signedLateralDistance = dxFromCenter * s.right[0] + dzFromCenter * s.right[1];

  return {
    sampleIndex: bestIdx,
    distance: fromFinish,
    progressRatio: fromFinish / track.totalLength,
    alignment,
    lateralDistance: Math.sqrt(bestSq),
    signedLateralDistance,
  };
}
