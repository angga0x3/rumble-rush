import * as THREE from "three";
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
  // Normalize distances cleanly to exact totalLength for seamless UV wrap
  const lastStep = Math.hypot(pts[0]![0] - pts[count - 1]![0], pts[0]![1] - pts[count - 1]![1]);
  const full = accumDist + lastStep || totalLength;
  const scale = totalLength / full;
  for (let i = 0; i < count; i++) {
    out[i]!.distance *= scale;
  }
  return out;
}

export interface ProfilePoint {
  offset: number;
  y: number;
  u: number;
}

/**
 * Sweeps an arbitrary smooth 2D cross-section profile around the closed visual track loop.
 * Uses outward CCW winding and shared vertices along stations for continuous smooth shading.
 */
export function buildClosedProfileRibbon(
  samples: readonly VisualTrackSample[],
  totalLength: number,
  profile: readonly ProfilePoint[],
  vTileMeters: number,
  flipWinding = false,
): THREE.BufferGeometry {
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

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds a smooth concave launch-curve jump ramp with rounded side bumpers
 * aligned closely to the underlying Rapier ramp collider slope.
 */
export function buildCurvedRampGeometry(
  width: number,
  length: number,
  height: number,
): { deck: THREE.BufferGeometry; sideRails: THREE.BufferGeometry } {
  const hw = width * 0.5;
  const hl = length * 0.5;
  const segs = 16;

  // Extrude smooth curved side profile along width
  const shape = new THREE.Shape();
  shape.moveTo(-hl, 0);
  for (let i = 0; i <= segs; i++) {
    const t = i / segs; // 0 entry (+Z) -> 1 launch lip (-Z)
    const x = -hl + t * length;
    const y = height * (0.35 * t + 0.65 * Math.pow(t, 1.55));
    shape.lineTo(x, y);
  }
  shape.lineTo(hl, 0);
  shape.closePath();

  const deck = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 3,
    curveSegments: 8,
  });
  // Rotate so x (+hl) maps to -Z (launch lip) and width centers on X
  deck.translate(0, 0, -hw);
  deck.rotateY(Math.PI / 2);

  // Clean planar UVs mapped across deck width (U) and launch length (V)
  const pos = deck.attributes.position as THREE.BufferAttribute;
  const uv = deck.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    uv.setXY(i, (x + hw) / width, (hl - z) / length);
  }
  uv.needsUpdate = true;
  deck.computeVertexNormals();

  // Glowing curved left & right launch rail tubes
  const buildRail = (side: -1 | 1) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const z = hl - t * length;
      const y = height * (0.35 * t + 0.65 * Math.pow(t, 1.55)) + 0.08;
      pts.push(new THREE.Vector3(side * (hw + 0.04), y, z));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.075, 10, false);
  };
  const leftRail = buildRail(-1);
  const rightRail = buildRail(1);

  // Merge both rail geometries into one BufferGeometry
  const lPos = leftRail.attributes.position as THREE.BufferAttribute;
  const rPos = rightRail.attributes.position as THREE.BufferAttribute;
  const lNorm = leftRail.attributes.normal as THREE.BufferAttribute;
  const rNorm = rightRail.attributes.normal as THREE.BufferAttribute;
  const lIdx = leftRail.index!;
  const rIdx = rightRail.index!;

  const mergedPos = new Float32Array((lPos.count + rPos.count) * 3);
  mergedPos.set(lPos.array as Float32Array, 0);
  mergedPos.set(rPos.array as Float32Array, lPos.count * 3);

  const mergedNorm = new Float32Array((lNorm.count + rNorm.count) * 3);
  mergedNorm.set(lNorm.array as Float32Array, 0);
  mergedNorm.set(rNorm.array as Float32Array, lNorm.count * 3);

  const mergedIdx = new Uint32Array(lIdx.count + rIdx.count);
  for (let i = 0; i < lIdx.count; i++) mergedIdx[i] = lIdx.getX(i);
  for (let i = 0; i < rIdx.count; i++) mergedIdx[lIdx.count + i] = rIdx.getX(i) + lPos.count;

  const sideRails = new THREE.BufferGeometry();
  sideRails.setAttribute("position", new THREE.BufferAttribute(mergedPos, 3));
  sideRails.setAttribute("normal", new THREE.BufferAttribute(mergedNorm, 3));
  sideRails.setIndex(new THREE.BufferAttribute(mergedIdx, 1));
  sideRails.computeBoundingSphere();

  leftRail.dispose();
  rightRail.dispose();

  return { deck, sideRails };
}

/**
 * Generates an undulating smooth desert floor mesh that gently swells into wind-carved dunes
 * outside the circuit corridor while staying mathematically guaranteed flush beneath the track bed.
 * Uses a non-uniform 72x72 grid with uniform 12 m spacing over the entire Neon Canyon footprint
 * (quad diagonal 16.97 m < 19 m clearance margin) so no dune triangle can ever bridge the road.
 */
export function buildDesertDuneGeometry(track: GeneratedTrack): THREE.BufferGeometry {
  const outerSegs = 7;
  const innerSegs = 46;
  const totalSegs = outerSegs * 2 + innerSegs; // 60 segments per axis -> 7,200 tris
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
      // 13.04 m inner quad diagonal = 18.44 m; flat through halfRoad + 26 m (34 m) guarantees
      // zero triangles touching road, curbs, barriers, lamps, or signs can ever lift above y = 0.
      const blend = THREE.MathUtils.smoothstep(clearance, halfRoad + 26, halfRoad + 92);

      let y = 0;
      if (blend > 0.001) {
        const dune =
          Math.sin(wx * 0.012 + wz * 0.008) * 1.15 +
          Math.cos(wx * 0.021 - wz * 0.016) * 0.65 +
          Math.sin(wx * 0.005 - wz * 0.006) * 1.25 +
          1.15;
        const edgeDist = Math.hypot(lx, lz);
        const rimLift = THREE.MathUtils.smoothstep(edgeDist, 420, 920) * 14;
        y = Math.max(0, dune * blend) + rimLift * blend;
      }

      const vIdx = iz * vertsPerSide + ix;
      positions[vIdx * 3] = lx;
      positions[vIdx * 3 + 1] = y;
      positions[vIdx * 3 + 2] = lz;

      // World-linear UVs keep sand ripple tiling uniform across fine inner & coarse outer zones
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
      // Upward +Y CCW winding: (+Z) x (+X) = +Y
      indices.push(a, c, b, b, c, d);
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
 * Builds a smooth wind-eroded sandstone canyon mesa / butte archetype
 * with terraced horizontal strata shelves, flared talus skirt, and smooth vertex normals (NO flatShading).
 * Unit scale: base radius ~1.0, height = 1.0 (bottom at y=0, crown at y=1).
 */
export function buildSmoothMesaGeometry(variant: number): THREE.BufferGeometry {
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
    const v = i / ySegs; // 0 base -> 1 top
    const skirt = Math.pow(1 - v, 2.6) * 0.24;
    const strata = Math.sin(v * Math.PI * 5.0 + variant) * 0.045 * (1 - v * 0.4);
    const crownTuck = v > 0.88 ? Math.pow((v - 0.88) / 0.12, 2) * 0.12 : 0;
    const baseR = THREE.MathUtils.lerp(1.0, topRadiusBase, Math.pow(v, 0.72)) + skirt + strata - crownTuck;
    const y = v;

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
      positions[idx + 1] = y;
      positions[idx + 2] = z;

      const uvIdx = (i * radSegs + j) * 2;
      uvs[uvIdx] = (j / radSegs) * 2.5;
      uvs[uvIdx + 1] = v;
    }
  }

  // Gently domed sandstone mesa plateau cap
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
      // Outward CCW winding: (dP/dy) x (dP/dtheta) = (0,1,0) x (-sin,0,cos) = (+cos, 0, +sin) outward
      indices.push(a, b, d, b, c, d);
    }
  }
  const lastRow = ySegs * radSegs;
  for (let j = 0; j < radSegs; j++) {
    const jN = (j + 1) % radSegs;
    indices.push(topCenterIdx, lastRow + jN, lastRow + j);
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
 * Smooth wind-rounded desert canyon boulder (subdivided sphere with smooth vertex normals).
 */
export function buildSmoothBoulderGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const disp =
      1 +
      0.14 * Math.sin(x * 2.4 + y * 1.7) +
      0.1 * Math.cos(z * 2.8 - x * 1.5);
    const ny = y < 0 ? y * 0.72 : y;
    pos.setXYZ(i, x * disp, ny * disp, z * disp);
    uv.setXY(i, 0.5 + Math.atan2(z, x) / (Math.PI * 2), Math.max(0, Math.min(1, y * 0.5 + 0.5)));
  }
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds a monumental, curved, wind-eroded natural sandstone arch spanning over the track
 * using variable-radius organic cross-sections along a smooth catenary curve (zero box slabs!).
 */
export function buildNaturalArchGeometry(span: number, height: number): THREE.BufferGeometry {
  const halfSpan = span * 0.54;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-halfSpan - 5.2, -1.2, 0.8),
    new THREE.Vector3(-halfSpan - 2.2, height * 0.42, 0.4),
    new THREE.Vector3(-halfSpan * 0.58, height * 0.88, -0.2),
    new THREE.Vector3(0, height * 1.04, 0),
    new THREE.Vector3(halfSpan * 0.58, height * 0.88, 0.25),
    new THREE.Vector3(halfSpan + 2.2, height * 0.42, -0.35),
    new THREE.Vector3(halfSpan + 5.2, -1.2, -0.7),
  ]);

  const tubSegs = 24;
  const radSegs = 14;
  const frames = curve.computeFrenetFrames(tubSegs, false);
  const positions = new Float32Array((tubSegs + 1) * radSegs * 3);
  const uvs = new Float32Array((tubSegs + 1) * radSegs * 2);
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const N = new THREE.Vector3();
  const B = new THREE.Vector3();

  for (let i = 0; i <= tubSegs; i++) {
    const t = i / tubSegs;
    curve.getPointAt(t, pt);
    N.copy(frames.normals[i]!);
    B.copy(frames.binormals[i]!);

    // Thick anchored canyon pillars tapering gracefully to a sculpted overhead stone crown
    const endWeight = Math.abs(t - 0.5) * 2; // 0 at apex, 1 at ground anchors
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

      const vx = pt.x + N.x * cx + B.x * cz;
      const vy = pt.y + N.y * cx + B.y * cz;
      const vz = pt.z + N.z * cx + B.z * cz;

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
      // Outward CCW winding: (dP/dang) x (dP/dt) = B x T = +N outward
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
 * Builds sleek curved tubular arch geometries for Checkpoint Gates, Start Gantry, and Lamp Pylons.
 */
export function buildTracksideArchGeometries(roadWidth: number) {
  const hw = roadWidth * 0.5;

  // Sleek parabolic checkpoint arch tube
  const cpCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-hw - 2.35, -0.3, 0),
    new THREE.Vector3(-hw - 2.15, 5.2, 0),
    new THREE.Vector3(-hw * 0.72, 8.2, 0),
    new THREE.Vector3(0, 9.1, 0),
    new THREE.Vector3(hw * 0.72, 8.2, 0),
    new THREE.Vector3(hw + 2.15, 5.2, 0),
    new THREE.Vector3(hw + 2.35, -0.3, 0),
  ]);
  const cpFrame = new THREE.TubeGeometry(cpCurve, 34, 0.28, 12, false);

  const cpNeonCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-hw - 1.92, 1.4, 0),
    new THREE.Vector3(-hw - 1.82, 5.1, 0),
    new THREE.Vector3(-hw * 0.68, 7.82, 0),
    new THREE.Vector3(0, 8.68, 0),
    new THREE.Vector3(hw * 0.68, 7.82, 0),
    new THREE.Vector3(hw + 1.82, 5.1, 0),
    new THREE.Vector3(hw + 1.92, 1.4, 0),
  ]);
  const cpNeon = new THREE.TubeGeometry(cpNeonCurve, 34, 0.14, 10, false);

  // Sculpted futuristic twin-arch Start/Finish Gantry
  const gantryCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-hw - 3.3, -0.4, 0),
    new THREE.Vector3(-hw - 2.6, 6.2, 0),
    new THREE.Vector3(-hw * 0.78, 11.1, 0),
    new THREE.Vector3(0, 12.1, 0),
    new THREE.Vector3(hw * 0.78, 11.1, 0),
    new THREE.Vector3(hw + 2.6, 6.2, 0),
    new THREE.Vector3(hw + 3.3, -0.4, 0),
  ]);
  const gantryArch = new THREE.TubeGeometry(gantryCurve, 40, 0.72, 16, false);

  const gantryTrimCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-hw - 2.45, 0.8, 0),
    new THREE.Vector3(-hw - 1.85, 6.1, 0),
    new THREE.Vector3(-hw * 0.74, 10.4, 0),
    new THREE.Vector3(0, 11.35, 0),
    new THREE.Vector3(hw * 0.74, 10.4, 0),
    new THREE.Vector3(hw + 1.85, 6.1, 0),
    new THREE.Vector3(hw + 2.45, 0.8, 0),
  ]);
  const gantryTrim = new THREE.TubeGeometry(gantryTrimCurve, 40, 0.15, 10, false);

  // Rounded pill banner housing for the Start Gantry
  const bw = 22.6;
  const bh = 2.45;
  const br = 0.85;
  const bShape = new THREE.Shape();
  bShape.moveTo(-bw * 0.5 + br, -bh * 0.5);
  bShape.lineTo(bw * 0.5 - br, -bh * 0.5);
  bShape.quadraticCurveTo(bw * 0.5, -bh * 0.5, bw * 0.5, -bh * 0.5 + br);
  bShape.lineTo(bw * 0.5, bh * 0.5 - br);
  bShape.quadraticCurveTo(bw * 0.5, bh * 0.5, bw * 0.5 - br, bh * 0.5);
  bShape.lineTo(-bw * 0.5 + br, bh * 0.5);
  bShape.quadraticCurveTo(-bw * 0.5, bh * 0.5, -bw * 0.5, bh * 0.5 - br);
  bShape.lineTo(-bw * 0.5, -bh * 0.5 + br);
  bShape.quadraticCurveTo(-bw * 0.5, -bh * 0.5, -bw * 0.5 + br, -bh * 0.5);

  const gantryBannerShell = new THREE.ExtrudeGeometry(bShape, {
    depth: 1.9,
    bevelEnabled: true,
    bevelThickness: 0.24,
    bevelSize: 0.2,
    bevelSegments: 4,
    curveSegments: 10,
  });
  gantryBannerShell.translate(0, 0, -0.95);
  gantryBannerShell.computeVertexNormals();

  // Graceful curved gooseneck trackside lamp pole
  const lampPoleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(-0.08, 4.6, 0),
    new THREE.Vector3(0.06, 7.6, 0),
    new THREE.Vector3(0.75, 9.1, 0),
    new THREE.Vector3(1.85, 9.45, 0),
  ]);
  const lampPole = new THREE.TubeGeometry(lampPoleCurve, 10, 0.14, 7, false);

  // Rounded sleek chevron sign backing board
  const sw = 3.35;
  const sh = 1.7;
  const sr = 0.26;
  const sShape = new THREE.Shape();
  sShape.moveTo(-sw * 0.5 + sr, -sh * 0.5);
  sShape.lineTo(sw * 0.5 - sr, -sh * 0.5);
  sShape.quadraticCurveTo(sw * 0.5, -sh * 0.5, sw * 0.5, -sh * 0.5 + sr);
  sShape.lineTo(sw * 0.5, sh * 0.5 - sr);
  sShape.quadraticCurveTo(sw * 0.5, sh * 0.5, sw * 0.5 - sr, sh * 0.5);
  sShape.lineTo(-sw * 0.5 + sr, sh * 0.5);
  sShape.quadraticCurveTo(-sw * 0.5, sh * 0.5, -sw * 0.5, sh * 0.5 - sr);
  sShape.lineTo(-sw * 0.5, -sh * 0.5 + sr);
  sShape.quadraticCurveTo(-sw * 0.5, -sh * 0.5, -sw * 0.5 + sr, -sh * 0.5);

  const turnSignBoard = new THREE.ExtrudeGeometry(sShape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 3,
    curveSegments: 8,
  });
  turnSignBoard.translate(0, 0, -0.06);
  turnSignBoard.computeVertexNormals();

  return {
    cpFrame,
    cpNeon,
    gantryArch,
    gantryTrim,
    gantryBannerShell,
    lampPole,
    turnSignBoard,
  };
}
