import {
  Curve3,
  Mesh,
  MeshBuilder,
  Vector3,
  VertexData,
  type Scene,
} from "@babylonjs/core";
import {
  distanceToTrackCenterline,
  type GeneratedTrack,
  type TrackSample,
} from "@rumble-rush/game-logic";

export interface VisualTrackSample {
  x: number;
  z: number;
  rx: number;
  rz: number;
  distance: number;
}

export interface ProfilePoint {
  offset: number;
  y: number;
  u: number;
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

function smoothstep(x: number, min: number, max: number): number {
  if (x <= min) return 0;
  if (x >= max) return 1;
  const t = (x - min) / (max - min);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Helper building a smooth-shaded Babylon Mesh from outward-CCW custom vertex buffers.
 * Babylon.js uses CW front-face winding even when `scene.useRightHandedSystem = true`,
 * so triangles are flipped `(i0, i1, i2) -> (i0, i2, i1)` and paired with default
 * `VertexData.ComputeNormals` to yield exact outward front-facing normals on every mesh.
 */
export function createSmoothMesh(
  name: string,
  positions: Float32Array | number[],
  indices: number[] | Uint32Array,
  uvs: Float32Array | number[],
  scene: Scene,
): Mesh {
  const cwIndices = new Uint32Array(indices.length);
  for (let i = 0; i < indices.length; i += 3) {
    cwIndices[i] = indices[i]!;
    cwIndices[i + 1] = indices[i + 2]!;
    cwIndices[i + 2] = indices[i + 1]!;
  }
  const normals = new Float32Array(positions.length);
  VertexData.ComputeNormals(positions, cwIndices, normals);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = cwIndices;
  vd.normals = normals;
  vd.uvs = uvs;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh, false);
  mesh.isPickable = false;
  return mesh;
}

/**
 * Subdivides the deterministic 180-station physics track via closed Catmull-Rom
 * into a denser visual spline (default 2x = 360 stations) so road curves, curbs,
 * concrete barriers, and neon rails render buttery-smooth without altering physics.
 */
export function buildSmoothVisualSamples(
  samples: readonly TrackSample[],
  totalLength: number,
  subdivisions = 2,
): VisualTrackSample[] {
  const n = samples.length;
  const count = n * subdivisions;
  const pts: Array<[number, number]> = new Array(count);

  for (let i = 0; i < n; i++) {
    const p0 = samples[(i - 1 + n) % n]!.position;
    const p1 = samples[i]!.position;
    const p2 = samples[(i + 1) % n]!.position;
    const p3 = samples[(i + 2) % n]!.position;
    for (let k = 0; k < subdivisions; k++) {
      const u = k / subdivisions;
      pts[i * subdivisions + k] = [
        catmull(p0[0], p1[0], p2[0], p3[0], u),
        catmull(p0[2], p1[2], p2[2], p3[2], u),
      ];
    }
  }

  const out: VisualTrackSample[] = new Array(count);
  let accumDist = 0;
  for (let i = 0; i < count; i++) {
    const prev = pts[(i - 1 + count) % count]!;
    const curr = pts[i]!;
    const next = pts[(i + 1) % count]!;
    if (i > 0) {
      accumDist += Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);
    }
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    out[i] = {
      x: curr[0],
      z: curr[1],
      rx: -tz,
      rz: tx,
      distance: accumDist,
    };
  }
  const lastStep = Math.hypot(pts[0]![0] - pts[count - 1]![0], pts[0]![1] - pts[count - 1]![1]);
  const full = accumDist + lastStep || totalLength;
  const scale = totalLength / full;
  for (let i = 0; i < count; i++) {
    out[i]!.distance *= scale;
  }
  return out;
}

/**
 * Sweeps an arbitrary smooth 2D cross-section profile around the closed visual track loop
 * with outward CCW right-handed winding and continuous vertex normals.
 */
export function buildClosedProfileRibbon(
  name: string,
  samples: readonly VisualTrackSample[],
  totalLength: number,
  profile: readonly ProfilePoint[],
  vTileMeters: number,
  scene: Scene,
  flipWinding = false,
): Mesh {
  const n = samples.length;
  const pCount = profile.length;
  const positions = new Float32Array((n + 1) * pCount * 3);
  const uvs = new Float32Array((n + 1) * pCount * 2);
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n]!;
    const dist = i === n ? totalLength : s.distance;
    const v = dist / vTileMeters;

    for (let j = 0; j < pCount; j++) {
      const pt = profile[j]!;
      const vertIdx = i * pCount + j;
      positions[vertIdx * 3] = s.x + s.rx * pt.offset;
      positions[vertIdx * 3 + 1] = pt.y;
      positions[vertIdx * 3 + 2] = s.z + s.rz * pt.offset;

      uvs[vertIdx * 2] = pt.u;
      uvs[vertIdx * 2 + 1] = v;
    }

    if (i < n) {
      for (let j = 0; j < pCount - 1; j++) {
        const a = i * pCount + j;
        const b = a + 1;
        const c = (i + 1) * pCount + j;
        const d = c + 1;
        if (flipWinding) {
          indices.push(a, c, b, b, c, d);
        } else {
          indices.push(a, b, c, b, d, c);
        }
      }
    }
  }

  return createSmoothMesh(name, positions, indices, uvs, scene);
}

/**
 * Builds a smooth concave launch-curve jump ramp deck + glowing curved side rail tubes
 * aligned closely to the underlying Rapier ramp collider slope.
 */
export function buildCurvedRampMeshes(
  name: string,
  width: number,
  length: number,
  height: number,
  scene: Scene,
): { deck: Mesh; rails: Mesh } {
  const hw = width * 0.5;
  const hl = length * 0.5;
  const zSegs = 16;
  // Cross-section across width with beveled shoulders
  const xCols = [
    { x: -hw, dy: -0.05, u: 0 },
    { x: -hw + 0.14, dy: 0, u: 0.04 },
    { x: 0, dy: 0.02, u: 0.5 },
    { x: hw - 0.14, dy: 0, u: 0.96 },
    { x: hw, dy: -0.05, u: 1 },
  ];
  const cols = xCols.length;
  const topVerts = (zSegs + 1) * cols;

  // Top deck + side skirts + back face
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const rampY = (t: number) => height * (0.35 * t + 0.65 * Math.pow(t, 1.55));

  // Top curved surface (t=0 at +hl entry -> t=1 at -hl launch lip)
  for (let i = 0; i <= zSegs; i++) {
    const t = i / zSegs;
    const z = hl - t * length;
    const baseY = rampY(t);
    for (let j = 0; j < cols; j++) {
      const col = xCols[j]!;
      positions.push(col.x, Math.max(0, baseY + col.dy), z);
      uvs.push(col.u, t);
    }
  }
  for (let i = 0; i < zSegs; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const c = (i + 1) * cols + j;
      const d = c + 1;
      // Right-handed +Y upward: (b - a) x (c - a) = (+X) x (-Z) = +Y
      indices.push(a, b, c, b, d, c);
    }
  }

  // Left & right solid skirts
  for (const side of [-1, 1] as const) {
    const startIdx = positions.length / 3;
    const sx = side * hw;
    for (let i = 0; i <= zSegs; i++) {
      const t = i / zSegs;
      const z = hl - t * length;
      const yTop = Math.max(0.02, rampY(t) - 0.05);
      positions.push(sx, 0, z, sx, yTop, z);
      uvs.push(t, 0, t, 1);
    }
    for (let i = 0; i < zSegs; i++) {
      const b0 = startIdx + i * 2;
      const t0 = b0 + 1;
      const b1 = b0 + 2;
      const t1 = b0 + 3;
      if (side > 0) {
        indices.push(b0, t0, b1, t0, t1, b1);
      } else {
        indices.push(b0, b1, t0, t0, b1, t1);
      }
    }
  }

  // Back wall at launch lip (-hl)
  const backStart = positions.length / 3;
  const lipY = rampY(1);
  positions.push(-hw, 0, -hl, hw, 0, -hl, -hw, lipY - 0.05, -hl, hw, lipY - 0.05, -hl);
  uvs.push(0, 0, 1, 0, 0, 1, 1, 1);
  indices.push(backStart, backStart + 2, backStart + 1, backStart + 1, backStart + 2, backStart + 3);

  void topVerts;
  const deck = createSmoothMesh(`${name}_deck`, positions, indices, uvs, scene);

  // Curved glowing left & right side launch tubes merged cleanly
  const buildRail = (side: -1 | 1) => {
    const pts: Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const z = hl - t * length;
      const y = rampY(t) + 0.08;
      pts.push(new Vector3(side * (hw + 0.04), y, z));
    }
    return MeshBuilder.CreateTube(
      `${name}_rail_${side > 0 ? "r" : "l"}`,
      { path: pts, radius: 0.075, tessellation: 10, cap: Mesh.CAP_ALL },
      scene,
    );
  };
  const leftRail = buildRail(-1);
  const rightRail = buildRail(1);
  const rails = Mesh.MergeMeshes([leftRail, rightRail], true, true) ?? leftRail;
  rails.name = `${name}_rails`;
  rails.isPickable = false;

  return { deck, rails };
}

/**
 * Generates a smooth non-uniform 60x60 desert canyon floor mesh with uniform 13 m
 * resolution across the entire Neon Canyon footprint and flat clearance through 34 m
 * so no dune triangle can ever bridge or clip the road, curbs, barriers, or signs.
 */
export function buildDesertDuneMesh(track: GeneratedTrack, scene: Scene): Mesh {
  const outerSegs = 7;
  const innerSegs = 46;
  const totalSegs = outerSegs * 2 + innerSegs; // 60x60 -> 7,200 tris
  const vertsPerSide = totalSegs + 1;
  const innerHalf = 300;
  const outerHalf = 1200;
  const skirtSpan = outerHalf - innerHalf;

  const axisCoords = new Float32Array(vertsPerSide);
  for (let i = 0; i <= totalSegs; i++) {
    if (i < outerSegs) {
      const u = (outerSegs - i) / outerSegs;
      axisCoords[i] = -innerHalf - skirtSpan * (0.15 * u + 0.85 * u * u);
    } else if (i <= outerSegs + innerSegs) {
      const t = (i - outerSegs) / innerSegs;
      axisCoords[i] = -innerHalf + t * (innerHalf * 2);
    } else {
      const u = (i - (outerSegs + innerSegs)) / outerSegs;
      axisCoords[i] = innerHalf + skirtSpan * (0.15 * u + 0.85 * u * u);
    }
  }

  const vertCount = vertsPerSide * vertsPerSide;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  const halfRoad = track.roadWidth * 0.5;
  const centerX = 120;
  const centerZ = 10;

  for (let iz = 0; iz < vertsPerSide; iz++) {
    const lz = axisCoords[iz]!;
    const wz = lz + centerZ;
    for (let ix = 0; ix < vertsPerSide; ix++) {
      const lx = axisCoords[ix]!;
      const wx = lx + centerX;
      const clearance = distanceToTrackCenterline(track, wx, wz);
      const blend = smoothstep(clearance, halfRoad + 26, halfRoad + 92);

      let y = 0;
      if (blend > 0.001) {
        const dune =
          Math.sin(wx * 0.012 + wz * 0.008) * 1.15 +
          Math.cos(wx * 0.021 - wz * 0.016) * 0.65 +
          Math.sin(wx * 0.005 - wz * 0.006) * 1.25 +
          1.15;
        const edgeDist = Math.hypot(lx, lz);
        const rimLift = smoothstep(edgeDist, 420, 920) * 14;
        y = Math.max(0, dune * blend) + rimLift * blend;
      }

      const vIdx = iz * vertsPerSide + ix;
      positions[vIdx * 3] = lx;
      positions[vIdx * 3 + 1] = y;
      positions[vIdx * 3 + 2] = lz;

      uvs[vIdx * 2] = (lx + outerHalf) / (outerHalf * 2);
      uvs[vIdx * 2 + 1] = (lz + outerHalf) / (outerHalf * 2);
    }
  }

  for (let iz = 0; iz < totalSegs; iz++) {
    const rowA = iz * vertsPerSide;
    const rowB = (iz + 1) * vertsPerSide;
    for (let ix = 0; ix < totalSegs; ix++) {
      const a = rowA + ix;
      const b = a + 1;
      const c = rowB + ix;
      const d = c + 1;
      // Right-handed +Y upward: (c - a) x (b - a) = (+Z) x (+X) = +Y
      indices.push(a, c, b, b, c, d);
    }
  }

  return createSmoothMesh("neonCanyonDunes", positions, indices, uvs, scene);
}

/**
 * Smooth wind-eroded stratified sandstone mesa archetype (14x6 smooth normals, NO flat shading).
 * Unit scale: base radius ~1.0, height = 1.0 (bottom at y=0, plateau crown at y=1).
 */
export function buildSmoothMesaMesh(name: string, variant: number, scene: Scene): Mesh {
  const radSegs = 14;
  const ySegs = 6;
  const rings = ySegs + 1;
  const topCenterIdx = rings * radSegs;
  const positions = new Float32Array((topCenterIdx + 1) * 3);
  const uvs = new Float32Array((topCenterIdx + 1) * 2);
  const indices: number[] = [];

  const phaseA = variant * 2.13 + 0.4;
  const phaseB = variant * 1.47 + 1.2;
  const phaseC = variant * 3.05 + 2.3;
  const topRadiusBase = variant === 0 ? 0.56 : variant === 1 ? 0.68 : 0.48;

  for (let i = 0; i < rings; i++) {
    const v = i / ySegs;
    const skirt = Math.pow(1 - v, 2.6) * 0.24;
    const strata = Math.sin(v * Math.PI * 5.0 + variant) * 0.045 * (1 - v * 0.4);
    const crownTuck = v > 0.88 ? Math.pow((v - 0.88) / 0.12, 2) * 0.12 : 0;
    const baseR = lerp(1.0, topRadiusBase, Math.pow(v, 0.72)) + skirt + strata - crownTuck;

    for (let j = 0; j < radSegs; j++) {
      const theta = (j / radSegs) * Math.PI * 2;
      const rockWave =
        1 +
        0.13 * Math.sin(theta * 2 + phaseA + v * 0.7) +
        0.09 * Math.cos(theta * 3 + phaseB - v * 1.1) +
        0.05 * Math.sin(theta * 5 + phaseC + v * 1.6);
      const r = Math.max(0.12, baseR * rockWave);
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;

      const idx = (i * radSegs + j) * 3;
      positions[idx] = x;
      positions[idx + 1] = v;
      positions[idx + 2] = z;

      const uvIdx = (i * radSegs + j) * 2;
      uvs[uvIdx] = (j / radSegs) * 2.5;
      uvs[uvIdx + 1] = v;
    }
  }

  positions[topCenterIdx * 3] = 0;
  positions[topCenterIdx * 3 + 1] = 1.035;
  positions[topCenterIdx * 3 + 2] = 0;
  uvs[topCenterIdx * 2] = 0.5;
  uvs[topCenterIdx * 2 + 1] = 1;

  for (let i = 0; i < ySegs; i++) {
    const rA = i * radSegs;
    const rB = (i + 1) * radSegs;
    for (let j = 0; j < radSegs; j++) {
      const jN = (j + 1) % radSegs;
      const a = rA + j;
      const b = rB + j;
      const c = rB + jN;
      const d = rA + jN;
      // Right-handed outward CCW: (dP/dy) x (dP/dtheta) points outward
      indices.push(a, b, d, b, c, d);
    }
  }
  const lastRow = ySegs * radSegs;
  for (let j = 0; j < radSegs; j++) {
    const jN = (j + 1) % radSegs;
    indices.push(topCenterIdx, lastRow + jN, lastRow + j);
  }

  return createSmoothMesh(name, positions, indices, uvs, scene);
}

/**
 * Smooth wind-rounded desert canyon boulder archetype ready for ThinInstance batching.
 */
export function buildSmoothBoulderMesh(name: string, scene: Scene): Mesh {
  const mesh = MeshBuilder.CreateSphere(name, { diameter: 2, segments: 8 }, scene);
  const pos = mesh.getVerticesData("position");
  const idx = mesh.getIndices();
  if (pos && idx) {
    const nextPos = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i]!;
      const y = pos[i + 1]!;
      const z = pos[i + 2]!;
      const disp = 1 + 0.14 * Math.sin(x * 2.4 + y * 1.7) + 0.1 * Math.cos(z * 2.8 - x * 1.5);
      const ny = y < 0 ? y * 0.72 : y;
      nextPos[i] = x * disp;
      nextPos[i + 1] = ny * disp;
      nextPos[i + 2] = z * disp;
    }
    const normals = new Float32Array(nextPos.length);
    VertexData.ComputeNormals(nextPos, idx, normals);
    mesh.updateVerticesData("position", nextPos);
    mesh.updateVerticesData("normal", normals);
  }
  mesh.isPickable = false;
  return mesh;
}

/**
 * Monumental curved catenary natural sandstone arch spanning over the track.
 */
export function buildNaturalArchMesh(name: string, span: number, height: number, scene: Scene): Mesh {
  const halfSpan = span * 0.54;
  const ctrl = [
    new Vector3(-halfSpan - 5.2, -1.2, 0.8),
    new Vector3(-halfSpan - 2.2, height * 0.42, 0.4),
    new Vector3(-halfSpan * 0.58, height * 0.88, -0.2),
    new Vector3(0, height * 1.04, 0),
    new Vector3(halfSpan * 0.58, height * 0.88, 0.25),
    new Vector3(halfSpan + 2.2, height * 0.42, -0.35),
    new Vector3(halfSpan + 5.2, -1.2, -0.7),
  ];
  const curve = Curve3.CreateCatmullRomSpline(ctrl, 6, false);
  const pts = curve.getPoints();
  const tubSegs = pts.length - 1;
  const radSegs = 14;
  const positions = new Float32Array((tubSegs + 1) * radSegs * 3);
  const uvs = new Float32Array((tubSegs + 1) * radSegs * 2);
  const indices: number[] = [];

  const upRef = new Vector3(0, 0, 1);

  for (let i = 0; i <= tubSegs; i++) {
    const t = i / tubSegs;
    const curr = pts[i]!;
    const prev = pts[Math.max(0, i - 1)]!;
    const next = pts[Math.min(tubSegs, i + 1)]!;
    const T = next.subtract(prev).normalize();
    const N = Vector3.Cross(upRef, T).normalize();
    const B = Vector3.Cross(T, N).normalize();

    const endWeight = Math.abs(t - 0.5) * 2;
    const rxBase = 3.0 + endWeight * endWeight * 4.4;
    const rzBase = 3.8 + endWeight * endWeight * 3.8;

    for (let j = 0; j < radSegs; j++) {
      const ang = (j / radSegs) * Math.PI * 2;
      const organic =
        1 +
        0.12 * Math.sin(ang * 3 + t * 9.0) +
        0.07 * Math.cos(ang * 2 - t * 6.0) +
        0.05 * Math.sin(ang * 5 + t * 14.0);
      const cx = Math.cos(ang) * rxBase * organic;
      const cz = Math.sin(ang) * rzBase * organic;

      const vx = curr.x + N.x * cx + B.x * cz;
      const vy = curr.y + N.y * cx + B.y * cz;
      const vz = curr.z + N.z * cx + B.z * cz;

      const idx = (i * radSegs + j) * 3;
      positions[idx] = vx;
      positions[idx + 1] = vy;
      positions[idx + 2] = vz;

      const uvIdx = (i * radSegs + j) * 2;
      uvs[uvIdx] = t * 4.0;
      uvs[uvIdx + 1] = Math.max(0, Math.min(1, vy / (height + 5)));
    }
  }

  for (let i = 0; i < tubSegs; i++) {
    const rA = i * radSegs;
    const rB = (i + 1) * radSegs;
    for (let j = 0; j < radSegs; j++) {
      const jN = (j + 1) % radSegs;
      const a = rA + j;
      const b = rB + j;
      const c = rB + jN;
      const d = rA + jN;
      // Right-handed outward CCW: (dP/dt) x (dP/dang) = T x (-sin*N + cos*B) -> outward when ordered (a, d, b)
      indices.push(a, d, b, b, d, c);
    }
  }

  return createSmoothMesh(name, positions, indices, uvs, scene);
}

/**
 * Builds sleek curved tubular arch geometries for Checkpoint Gates, Start Gantry,
 * gooseneck lamp pylons, and rounded beveled sign housings.
 */
export function buildTracksideArchMeshes(roadWidth: number, scene: Scene) {
  const hw = roadWidth * 0.5;

  const cpFramePath = Curve3.CreateCatmullRomSpline(
    [
      new Vector3(-hw - 2.35, -0.3, 0),
      new Vector3(-hw - 2.15, 5.2, 0),
      new Vector3(-hw * 0.72, 8.2, 0),
      new Vector3(0, 9.1, 0),
      new Vector3(hw * 0.72, 8.2, 0),
      new Vector3(hw + 2.15, 5.2, 0),
      new Vector3(hw + 2.35, -0.3, 0),
    ],
    6,
    false,
  ).getPoints();

  const cpNeonPath = Curve3.CreateCatmullRomSpline(
    [
      new Vector3(-hw - 1.92, 1.4, 0),
      new Vector3(-hw - 1.82, 5.1, 0),
      new Vector3(-hw * 0.68, 7.82, 0),
      new Vector3(0, 8.68, 0),
      new Vector3(hw * 0.68, 7.82, 0),
      new Vector3(hw + 1.82, 5.1, 0),
      new Vector3(hw + 1.92, 1.4, 0),
    ],
    6,
    false,
  ).getPoints();

  const gantryPath = Curve3.CreateCatmullRomSpline(
    [
      new Vector3(-hw - 3.3, -0.4, 0),
      new Vector3(-hw - 2.6, 6.2, 0),
      new Vector3(-hw * 0.78, 11.1, 0),
      new Vector3(0, 12.1, 0),
      new Vector3(hw * 0.78, 11.1, 0),
      new Vector3(hw + 2.6, 6.2, 0),
      new Vector3(hw + 3.3, -0.4, 0),
    ],
    7,
    false,
  ).getPoints();

  const gantryTrimPath = Curve3.CreateCatmullRomSpline(
    [
      new Vector3(-hw - 2.45, 0.8, 0),
      new Vector3(-hw - 1.85, 6.1, 0),
      new Vector3(-hw * 0.74, 10.4, 0),
      new Vector3(0, 11.35, 0),
      new Vector3(hw * 0.74, 10.4, 0),
      new Vector3(hw + 1.85, 6.1, 0),
      new Vector3(hw + 2.45, 0.8, 0),
    ],
    7,
    false,
  ).getPoints();

  const lampPath = Curve3.CreateCatmullRomSpline(
    [
      new Vector3(0, 0, 0),
      new Vector3(-0.08, 4.6, 0),
      new Vector3(0.06, 7.6, 0),
      new Vector3(0.75, 9.1, 0),
      new Vector3(1.85, 9.45, 0),
    ],
    4,
    false,
  ).getPoints();

  const gantryArch = MeshBuilder.CreateTube(
    "gantryArch",
    { path: gantryPath, radius: 0.72, tessellation: 14, cap: Mesh.CAP_ALL },
    scene,
  );
  const gantryTrim = MeshBuilder.CreateTube(
    "gantryTrim",
    { path: gantryTrimPath, radius: 0.15, tessellation: 10, cap: Mesh.CAP_ALL },
    scene,
  );
  const lampPole = MeshBuilder.CreateTube(
    "lampPoleMaster",
    { path: lampPath, radius: 0.14, tessellation: 7, cap: Mesh.CAP_ALL },
    scene,
  );

  // Rounded capsule-pill banner housing for Start Gantry
  const gantryBannerShell = MeshBuilder.CreateCapsule(
    "gantryBannerShell",
    { radius: 1.25, height: 22.8, tessellation: 16, subdivisions: 2 },
    scene,
  );
  gantryBannerShell.rotation.z = Math.PI / 2;
  gantryBannerShell.scaling.set(1, 1, 0.82);

  gantryArch.isPickable = false;
  gantryTrim.isPickable = false;
  lampPole.isPickable = false;
  gantryBannerShell.isPickable = false;

  return {
    cpFramePath,
    cpNeonPath,
    gantryArch,
    gantryTrim,
    gantryBannerShell,
    lampPole,
  };
}
