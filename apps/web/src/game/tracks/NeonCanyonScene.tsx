"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  CuboidCollider,
  RigidBody,
  type IntersectionEnterPayload,
} from "@react-three/rapier";
import * as THREE from "three";
import {
  distanceToTrackCenterline,
  type GeneratedTrack,
  type TrackSample,
} from "@rumble-rush/game-logic";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import { useGameStore } from "@/stores/useGameStore";
import {
  createAsphaltTexture,
  createBoostPadTexture,
  createCheckerTexture,
  createDesertSandTexture,
  createGantryBannerTexture,
  createRampChevronTexture,
  createTurnChevronTexture,
} from "./proceduralTextures";

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface RibbonOptions {
  samples: readonly TrackSample[];
  totalLength: number;
  offsetStart: number;
  offsetEnd: number;
  yStart: number;
  yEnd: number;
  vTileMeters: number;
  alternatingColors?: [THREE.Color, THREE.Color];
}

function buildClosedRibbon(opts: RibbonOptions): THREE.BufferGeometry {
  const {
    samples,
    totalLength,
    offsetStart,
    offsetEnd,
    yStart,
    yEnd,
    vTileMeters,
    alternatingColors,
  } = opts;
  const n = samples.length;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const uvs = new Float32Array((n + 1) * 2 * 2);
  const colors = alternatingColors ? new Float32Array((n + 1) * 2 * 3) : null;
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n]!;
    const dist = i === n ? totalLength : s.distance;
    const v = dist / vTileMeters;

    const lx = s.position[0] + s.right[0] * offsetStart;
    const lz = s.position[2] + s.right[1] * offsetStart;
    const rx = s.position[0] + s.right[0] * offsetEnd;
    const rz = s.position[2] + s.right[1] * offsetEnd;

    const base = i * 6;
    positions[base] = lx;
    positions[base + 1] = yStart;
    positions[base + 2] = lz;
    positions[base + 3] = rx;
    positions[base + 4] = yEnd;
    positions[base + 5] = rz;

    const uvBase = i * 4;
    uvs[uvBase] = 0;
    uvs[uvBase + 1] = v;
    uvs[uvBase + 2] = 1;
    uvs[uvBase + 3] = v;

    if (colors && alternatingColors) {
      const col = alternatingColors[i % 2]!;
      colors[base] = col.r;
      colors[base + 1] = col.g;
      colors[base + 2] = col.b;
      colors[base + 3] = col.r;
      colors[base + 4] = col.g;
      colors[base + 5] = col.b;
    }

    if (i < n) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  if (colors) {
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function buildRampWedgeGeometry(width: number, length: number, height: number): THREE.BufferGeometry {
  const hw = width / 2;
  const hl = length / 2;
  const verts = new Float32Array([
    -hw, 0, hl, hw, 0, hl, hw, height, -hl, -hw, 0, hl, hw, height, -hl, -hw, height, -hl,
    -hw, height, -hl, hw, height, -hl, hw, 0, -hl, -hw, height, -hl, hw, 0, -hl, -hw, 0, -hl,
    -hw, 0, hl, -hw, height, -hl, -hw, 0, -hl,
    hw, 0, hl, hw, 0, -hl, hw, height, -hl,
  ]);
  const uvs = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1,
    0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0,
    0, 0, 1, 1, 1, 0,
    0, 0, 1, 0, 1, 1,
  ]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(verts, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

interface MesaSpec {
  id: string;
  x: number;
  z: number;
  radiusBottom: number;
  radiusTop: number;
  height: number;
  sides: number;
  rotY: number;
  color: string;
  hasCap: boolean;
}

interface BarrierSegment {
  id: string;
  position: [number, number, number];
  yaw: number;
  halfLength: number;
}

interface BoulderSpec {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rotY: number;
}

function generateCanyonEnvironment(track: GeneratedTrack) {
  const rand = createSeededRandom(20261215);
  const palette = ["#b64c33", "#9b3a27", "#cc623c", "#7e3024", "#d97a4a", "#a8442c"];
  const halfRoad = track.roadWidth * 0.5;

  const mesas: MesaSpec[] = [];
  let attempts = 0;
  while (mesas.length < 76 && attempts < 1400) {
    attempts++;
    const x = -190 + rand() * 680;
    const z = -430 + rand() * 880;
    const radiusBottom = 14 + rand() * 30;
    const clearance = distanceToTrackCenterline(track, x, z);
    if (clearance < halfRoad + radiusBottom + 24) continue;

    let overlaps = false;
    for (const m of mesas) {
      if (Math.hypot(m.x - x, m.z - z) < (m.radiusBottom + radiusBottom) * 0.72) {
        overlaps = true;
        break;
      }
    }
    if (overlaps) continue;

    const height = 14 + rand() * 34;
    mesas.push({
      id: `mesa-${mesas.length}`,
      x,
      z,
      radiusBottom,
      radiusTop: radiusBottom * (0.48 + rand() * 0.34),
      height,
      sides: 6 + Math.floor(rand() * 3),
      rotY: rand() * Math.PI * 2,
      color: palette[Math.floor(rand() * palette.length)]!,
      hasCap: rand() > 0.35,
    });
  }

  const rimMesas: MesaSpec[] = [];
  const rimCount = 34;
  for (let i = 0; i < rimCount; i++) {
    const angle = (i / rimCount) * Math.PI * 2 + (rand() - 0.5) * 0.1;
    const dist = 540 + rand() * 140;
    const radiusBottom = 70 + rand() * 65;
    rimMesas.push({
      id: `rim-${i}`,
      x: 120 + Math.cos(angle) * dist,
      z: 10 + Math.sin(angle) * dist,
      radiusBottom,
      radiusTop: radiusBottom * (0.62 + rand() * 0.22),
      height: 65 + rand() * 75,
      sides: 7,
      rotY: rand() * Math.PI,
      color: palette[i % 3]!,
      hasCap: false,
    });
  }

  const boulders: BoulderSpec[] = [];
  attempts = 0;
  while (boulders.length < 130 && attempts < 1800) {
    attempts++;
    const x = -140 + rand() * 580;
    const z = -340 + rand() * 720;
    const scale = 1.1 + rand() * 3.2;
    const clearance = distanceToTrackCenterline(track, x, z);
    if (clearance < halfRoad + scale + 7) continue;
    boulders.push({
      x,
      y: scale * 0.32,
      z,
      sx: scale * (0.9 + rand() * 0.6),
      sy: scale * (0.55 + rand() * 0.5),
      sz: scale * (0.85 + rand() * 0.6),
      rotY: rand() * Math.PI * 2,
    });
  }

  const barriers: BarrierSegment[] = [];
  const step = 2;
  const n = track.samples.length;
  const wallOffset = halfRoad + 2.05;
  for (let i = 0; i < n; i += step) {
    const s0 = track.samples[i]!;
    const s1 = track.samples[(i + step) % n]!;
    for (const side of [-1, 1] as const) {
      const x0 = s0.position[0] + s0.right[0] * wallOffset * side;
      const z0 = s0.position[2] + s0.right[1] * wallOffset * side;
      const x1 = s1.position[0] + s1.right[0] * wallOffset * side;
      const z1 = s1.position[2] + s1.right[1] * wallOffset * side;
      const dx = x1 - x0;
      const dz = z1 - z0;
      const segLen = Math.hypot(dx, dz);
      const yaw = Math.atan2(-dx, -dz);
      barriers.push({
        id: `bar-${side > 0 ? "r" : "l"}-${i}`,
        position: [(x0 + x1) * 0.5, 1.3, (z0 + z1) * 0.5],
        yaw,
        halfLength: segLen * 0.5 + 0.45,
      });
    }
  }

  return { mesas, rimMesas, boulders, barriers };
}

function DesertDuskSky() {
  const skyMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uZenith: { value: new THREE.Color("#0c2436") },
          uMid: { value: new THREE.Color("#225268") },
          uHorizon: { value: new THREE.Color("#ee844a") },
          uGlow: { value: new THREE.Color("#ffd491") },
        },
        vertexShader: `
          varying vec3 vWorldPos;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform vec3 uZenith;
          uniform vec3 uMid;
          uniform vec3 uHorizon;
          uniform vec3 uGlow;
          varying vec3 vWorldPos;
          void main() {
            vec3 dir = normalize(vWorldPos);
            float h = clamp(dir.y, 0.0, 1.0);
            vec3 col = mix(uHorizon, uMid, smoothstep(0.02, 0.34, h));
            col = mix(col, uZenith, smoothstep(0.28, 0.88, h));
            vec3 sunDir = normalize(vec3(0.22, 0.21, -0.95));
            float sunDot = max(dot(dir, sunDir), 0.0);
            col += uGlow * pow(sunDot, 12.0) * 0.42;
            col += vec3(1.0, 0.96, 0.85) * smoothstep(0.9965, 0.999, sunDot) * 1.15;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    [],
  );

  useEffect(() => () => skyMaterial.dispose(), [skyMaterial]);

  return (
    <mesh position={[120, 0, 0]} material={skyMaterial}>
      <sphereGeometry args={[1100, 32, 20]} />
    </mesh>
  );
}

function BoulderInstances({ boulders }: { boulders: readonly BoulderSpec[] }) {
  const meshRef = useRef<THREE.InstancedMesh | null>(null);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    boulders.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0.15 * (i % 3), b.rotY, 0.1 * (i % 2));
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [boulders]);

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, boulders.length]} receiveShadow>
      <dodecahedronGeometry args={[1, 0]} />
      <meshStandardMaterial color="#8f3825" roughness={0.92} flatShading />
    </instancedMesh>
  );
}

function FollowSunLight() {
  const lightRef = useRef<THREE.DirectionalLight | null>(null);
  const targetRef = useRef<THREE.Object3D | null>(null);
  const quality = useGameStore((s) => s.quality);
  const shadowSize = quality === "high" ? 2048 : 1024;

  useEffect(() => {
    if (lightRef.current && targetRef.current) {
      lightRef.current.target = targetRef.current;
    }
  }, []);

  useFrame(() => {
    const light = lightRef.current;
    const target = targetRef.current;
    if (!light || !target) return;
    const [vx, , vz] = simulationRuntime.vehicle.position;
    target.position.set(vx, 0, vz);
    light.position.set(vx + 36, 52, vz - 90);
    target.updateMatrixWorld();
  });

  return (
    <>
      <object3D ref={targetRef} />
      <directionalLight
        ref={lightRef}
        intensity={2.45}
        color="#ffd2a1"
        castShadow={quality !== "low"}
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-camera-left={-55}
        shadow-camera-right={55}
        shadow-camera-top={55}
        shadow-camera-bottom={-55}
        shadow-camera-near={10}
        shadow-camera-far={240}
        shadow-bias={-0.0005}
      />
    </>
  );
}

function StartGantryLights() {
  const phase = useGameStore((s) => s.phase);
  const countdown = useGameStore((s) => s.telemetry.countdownValue);
  const positions = [-3.2, -1.6, 0, 1.6, 3.2];

  return (
    <>
      {positions.map((lx, idx) => {
        let color = "#22c55e";
        let intensity = 2.4;

        if (phase === "countdown") {
          const litCount = countdown >= 3 ? 2 : countdown === 2 ? 4 : 5;
          if (idx < litCount) {
            color = "#ef4444";
            intensity = 3.6;
          } else {
            color = "#1f2937";
            intensity = 0.1;
          }
        } else if (phase === "menu") {
          color = idx % 2 === 0 ? "#00e5ff" : "#ff9f1c";
          intensity = 1.6;
        } else {
          color = "#22c55e";
          intensity = 2.9;
        }

        return (
          <mesh key={lx} position={[lx, 9.95, 0]}>
            <boxGeometry args={[0.88, 0.38, 1.75]} />
            <meshStandardMaterial
              color={color}
              emissive={color}
              emissiveIntensity={intensity}
              toneMapped={false}
            />
          </mesh>
        );
      })}
    </>
  );
}

function isPlayerPayload(payload: IntersectionEnterPayload): boolean {
  return payload.other.rigidBodyObject?.name === "player-vehicle";
}

/**
 * Stylized Neon Canyon modular circuit (Sprint 2 racing engine benchmark).
 * Features solid capped barriers, Rapier sensor checkpoints & turbo boost pads,
 * curvature-placed chevron signs, sandstone canyon arches, and live countdown gantry lights.
 */
export function NeonCanyonScene() {
  const track = simulationRuntime.track;
  const activeCheckpoint = useGameStore((s) => s.telemetry.checkpointIndex);
  const nextCheckpoint = (activeCheckpoint + 1) % track.checkpoints.length;

  const textures = useMemo(() => {
    const asphalt = createAsphaltTexture();
    const sand = createDesertSandTexture();
    const checker = createCheckerTexture();
    const ramp = createRampChevronTexture();
    const gantryBanner = createGantryBannerTexture();
    const boostPad = createBoostPadTexture();
    const chevronRight = createTurnChevronTexture(1);
    const chevronLeft = createTurnChevronTexture(-1);
    return { asphalt, sand, checker, ramp, gantryBanner, boostPad, chevronRight, chevronLeft };
  }, []);

  const geometries = useMemo(() => {
    const hw = track.roadWidth * 0.5;
    const curbColorA = new THREE.Color("#f1f5f9");
    const curbColorB = new THREE.Color("#f05a36");

    const road = buildClosedRibbon({
      samples: track.samples,
      totalLength: track.totalLength,
      offsetStart: -hw,
      offsetEnd: hw,
      yStart: 0.02,
      yEnd: 0.02,
      vTileMeters: 16,
    });
    const leftCurb = buildClosedRibbon({
      samples: track.samples,
      totalLength: track.totalLength,
      offsetStart: -hw - 1.5,
      offsetEnd: -hw,
      yStart: 0.06,
      yEnd: 0.03,
      vTileMeters: 8,
      alternatingColors: [curbColorA, curbColorB],
    });
    const rightCurb = buildClosedRibbon({
      samples: track.samples,
      totalLength: track.totalLength,
      offsetStart: hw,
      offsetEnd: hw + 1.5,
      yStart: 0.03,
      yEnd: 0.06,
      vTileMeters: 8,
      alternatingColors: [curbColorB, curbColorA],
    });
    // Solid inner face + flat top cap + outer slope for concrete barriers
    const leftWallInner = buildClosedRibbon({
      samples: track.samples,
      totalLength: track.totalLength,
      offsetStart: -hw - 1.55,
      offsetEnd: -hw - 1.72,
      yStart: -0.2,
      yEnd: 1.2,
      vTileMeters: 16,
    });
    const leftWallCap = buildClosedRibbon({
      samples: track.samples,
      totalLength: track.totalLength,
      offsetStart: -hw - 2.35,
      offsetEnd: -hw - 1.72,
      yStart: 1.2,
      yEnd: 1.2,
      vTileMeters: 16,
    });
    const leftWallOuter = buildClosedRibbon({
      samples: track.samples,
      totalLength: track.totalLength,
      offsetStart: -hw - 2.6,
      offsetEnd: -hw - 2.35,
      yStart: -0.25,
      yEnd: 1.2,
      vTileMeters: 16,
    });
    const rightWallInner = buildClosedRibbon({
      samples: track.samples,
      totalLength: track.totalLength,
      offsetStart: hw + 1.55,
      offsetEnd: hw + 1.72,
      yStart: -0.2,
      yEnd: 1.2,
      vTileMeters: 16,
    });
    const rightWallCap = buildClosedRibbon({
      samples: track.samples,
      totalLength: track.totalLength,
      offsetStart: hw + 1.72,
      offsetEnd: hw + 2.35,
      yStart: 1.2,
      yEnd: 1.2,
      vTileMeters: 16,
    });
    const rightWallOuter = buildClosedRibbon({
      samples: track.samples,
      totalLength: track.totalLength,
      offsetStart: hw + 2.35,
      offsetEnd: hw + 2.6,
      yStart: 1.2,
      yEnd: -0.25,
      vTileMeters: 16,
    });
    const leftNeonRail = buildClosedRibbon({
      samples: track.samples,
      totalLength: track.totalLength,
      offsetStart: -hw - 1.5,
      offsetEnd: -hw - 1.62,
      yStart: 0.88,
      yEnd: 1.1,
      vTileMeters: 16,
    });
    const rightNeonRail = buildClosedRibbon({
      samples: track.samples,
      totalLength: track.totalLength,
      offsetStart: hw + 1.5,
      offsetEnd: hw + 1.62,
      yStart: 0.88,
      yEnd: 1.1,
      vTileMeters: 16,
    });
    const rampGeo = buildRampWedgeGeometry(9, 14, 2.0);

    return {
      road,
      leftCurb,
      rightCurb,
      leftWallInner,
      leftWallCap,
      leftWallOuter,
      rightWallInner,
      rightWallCap,
      rightWallOuter,
      leftNeonRail,
      rightNeonRail,
      rampGeo,
    };
  }, [track]);

  const env = useMemo(() => generateCanyonEnvironment(track), [track]);
  const boostPadTexRef = useRef<THREE.CanvasTexture | null>(null);

  useEffect(() => {
    boostPadTexRef.current = textures.boostPad;
    return () => {
      boostPadTexRef.current = null;
      Object.values(textures).forEach((t) => t.dispose());
      Object.values(geometries).forEach((g) => g.dispose());
    };
  }, [textures, geometries]);

  // Animate scrolling chevrons on the 4 turbo boost pads
  useFrame((_, delta) => {
    const tex = boostPadTexRef.current;
    if (tex) {
      tex.offset.y = (tex.offset.y - Math.min(delta, 0.05) * 2.2) % 1;
    }
  });

  const finishCp = track.checkpoints[0]!;
  const pylonSamples = useMemo(
    () => track.samples.filter((_, idx) => idx % 6 === 0),
    [track.samples],
  );

  return (
    <group>
      <DesertDuskSky />
      <fog attach="fog" args={["#d97e4a", 240, 880]} />

      <hemisphereLight args={["#7ab8d1", "#a34b2f", 1.45]} />
      <ambientLight intensity={0.34} color="#ffe0c2" />
      <directionalLight position={[-65, 42, 95]} intensity={1.05} color="#a8d8ea" />
      <FollowSunLight />

      {/* Vast textured desert floor (recessed beneath track bed to prevent z-fighting) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[120, -0.2, 10]} receiveShadow>
        <planeGeometry args={[2400, 2400]} />
        <meshStandardMaterial map={textures.sand} roughness={0.95} metalness={0.02} />
      </mesh>

      {/* Solid Rapier ground & jump ramps */}
      <RigidBody name="track-ground" type="fixed" colliders={false} friction={0} restitution={0}>
        <CuboidCollider args={[1200, 1, 1200]} position={[120, -1, 10]} friction={0} />
        {track.ramps.map((ramp) => {
          const slopeAngle = Math.atan2(ramp.height, ramp.length);
          const slopeLen = Math.hypot(ramp.length, ramp.height);
          return (
            <group key={ramp.id} position={ramp.position} rotation={[0, ramp.yaw, 0]}>
              <CuboidCollider
                args={[ramp.width * 0.5, 0.22, slopeLen * 0.5]}
                position={[0, ramp.height * 0.5 - 0.16, 0]}
                rotation={[slopeAngle, 0, 0]}
                friction={0}
                restitution={0}
              />
            </group>
          );
        })}
      </RigidBody>

      {/* Separate barrier RigidBody so TestVehicle distinguishes wall scrapes from ground */}
      <RigidBody name="track-barriers" type="fixed" colliders={false} friction={0} restitution={0.22}>
        {env.barriers.map((bar) => (
          <CuboidCollider
            key={bar.id}
            args={[0.5, 1.5, bar.halfLength]}
            position={bar.position}
            rotation={[0, bar.yaw, 0]}
            friction={0}
            restitution={0.22}
          />
        ))}
      </RigidBody>

      {/* Rapier physical sensor gates for checkpoints and turbo boost pads */}
      <RigidBody name="track-sensors" type="fixed" colliders={false}>
        {track.checkpoints.map((cp) => (
          <CuboidCollider
            key={`sensor-cp-${cp.index}`}
            sensor
            args={[cp.width * 0.56, 4.2, 1.6]}
            position={[cp.position[0], 3.2, cp.position[2]]}
            rotation={[0, cp.yaw, 0]}
            onIntersectionEnter={(payload) => {
              if (isPlayerPayload(payload)) {
                simulationRuntime.onCheckpointSensor(cp.index);
              }
            }}
          />
        ))}
        {track.boostPads.map((pad) => (
          <CuboidCollider
            key={`sensor-pad-${pad.id}`}
            sensor
            args={[pad.width * 0.54, 1.4, pad.length * 0.52]}
            position={[pad.position[0], 0.9, pad.position[2]]}
            rotation={[0, pad.yaw, 0]}
            onIntersectionEnter={(payload) => {
              if (isPlayerPayload(payload)) {
                simulationRuntime.onBoostPadSensor(pad.id);
              }
            }}
          />
        ))}
      </RigidBody>

      {/* Asphalt road ribbon */}
      <mesh geometry={geometries.road} frustumCulled={false} receiveShadow>
        <meshStandardMaterial
          map={textures.asphalt}
          roughness={0.78}
          metalness={0.08}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>

      {/* Alternating rumble curbs */}
      <mesh geometry={geometries.leftCurb} frustumCulled={false} receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.7} />
      </mesh>
      <mesh geometry={geometries.rightCurb} frustumCulled={false} receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.7} />
      </mesh>

      {/* Solid capped concrete barriers */}
      <mesh geometry={geometries.leftWallInner} frustumCulled={false} receiveShadow>
        <meshStandardMaterial color="#1f2733" roughness={0.62} metalness={0.35} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={geometries.leftWallCap} frustumCulled={false} receiveShadow>
        <meshStandardMaterial color="#2c3645" roughness={0.55} metalness={0.42} />
      </mesh>
      <mesh geometry={geometries.leftWallOuter} frustumCulled={false} receiveShadow>
        <meshStandardMaterial color="#1a212c" roughness={0.72} metalness={0.28} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={geometries.rightWallInner} frustumCulled={false} receiveShadow>
        <meshStandardMaterial color="#1f2733" roughness={0.62} metalness={0.35} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={geometries.rightWallCap} frustumCulled={false} receiveShadow>
        <meshStandardMaterial color="#2c3645" roughness={0.55} metalness={0.42} />
      </mesh>
      <mesh geometry={geometries.rightWallOuter} frustumCulled={false} receiveShadow>
        <meshStandardMaterial color="#1a212c" roughness={0.72} metalness={0.28} side={THREE.DoubleSide} />
      </mesh>

      {/* Glowing directional neon guardrails: cyan outer, solar amber inner */}
      <mesh geometry={geometries.leftNeonRail} frustumCulled={false}>
        <meshStandardMaterial
          color="#00e5ff"
          emissive="#00e5ff"
          emissiveIntensity={2.0}
          toneMapped={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh geometry={geometries.rightNeonRail} frustumCulled={false}>
        <meshStandardMaterial
          color="#ff9f1c"
          emissive="#ff9f1c"
          emissiveIntensity={1.9}
          toneMapped={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Animated turbo boost pads */}
      {track.boostPads.map((pad) => (
        <mesh
          key={pad.id}
          position={[pad.position[0], 0.055, pad.position[2]]}
          rotation={[-Math.PI / 2, 0, pad.yaw]}
        >
          <planeGeometry args={[pad.width, pad.length]} />
          <meshStandardMaterial
            map={textures.boostPad}
            emissive="#00e5ff"
            emissiveMap={textures.boostPad}
            emissiveIntensity={1.65}
            roughness={0.25}
            toneMapped={false}
            polygonOffset
            polygonOffsetFactor={-2}
          />
        </mesh>
      ))}

      {/* Modular jump ramps */}
      {track.ramps.map((ramp) => (
        <mesh
          key={ramp.id}
          geometry={geometries.rampGeo}
          position={[ramp.position[0], 0.04, ramp.position[2]]}
          rotation={[0, ramp.yaw, 0]}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial map={textures.ramp} roughness={0.35} metalness={0.35} />
        </mesh>
      ))}

      {/* Starting grid boxes (8 slots) */}
      {track.startingGrid.map((slot) => (
        <group
          key={slot.slot}
          position={[slot.position[0], 0.045, slot.position[2]]}
          rotation={[-Math.PI / 2, 0, slot.yaw]}
        >
          <mesh>
            <ringGeometry args={[1.45, 1.62, 4]} />
            <meshBasicMaterial color="#f8fafc" transparent opacity={0.42} />
          </mesh>
        </group>
      ))}

      {/* Start / Finish Gantry with double-sided banner and live countdown lights */}
      <group position={finishCp.position} rotation={[0, finishCp.yaw, 0]}>
        <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[track.roadWidth - 0.8, 3.8]} />
          <meshStandardMaterial map={textures.checker} roughness={0.6} polygonOffset polygonOffsetFactor={-2} />
        </mesh>
        <mesh position={[-track.roadWidth * 0.5 - 2.4, 6.2, 0]} castShadow>
          <boxGeometry args={[2.1, 12.6, 2.4]} />
          <meshStandardMaterial color="#1a222d" roughness={0.45} metalness={0.72} />
        </mesh>
        <mesh position={[track.roadWidth * 0.5 + 2.4, 6.2, 0]} castShadow>
          <boxGeometry args={[2.1, 12.6, 2.4]} />
          <meshStandardMaterial color="#1a222d" roughness={0.45} metalness={0.72} />
        </mesh>
        <mesh position={[-track.roadWidth * 0.5 - 1.32, 6.2, 0]}>
          <boxGeometry args={[0.18, 10.6, 0.4]} />
          <meshStandardMaterial color="#00e5ff" emissive="#00e5ff" emissiveIntensity={2.4} toneMapped={false} />
        </mesh>
        <mesh position={[track.roadWidth * 0.5 + 1.32, 6.2, 0]}>
          <boxGeometry args={[0.18, 10.6, 0.4]} />
          <meshStandardMaterial color="#ff9f1c" emissive="#ff9f1c" emissiveIntensity={2.2} toneMapped={false} />
        </mesh>
        <mesh position={[0, 11.4, 0]} castShadow>
          <boxGeometry args={[track.roadWidth + 7.2, 2.3, 2.6]} />
          <meshStandardMaterial color="#141a22" roughness={0.38} metalness={0.78} />
        </mesh>
        <mesh position={[0, 12.62, 0]}>
          <boxGeometry args={[track.roadWidth + 6.4, 0.22, 0.45]} />
          <meshStandardMaterial color="#00e5ff" emissive="#00e5ff" emissiveIntensity={2.4} toneMapped={false} />
        </mesh>
        {/* Front & rear banner faces */}
        <mesh position={[0, 11.4, 1.32]}>
          <planeGeometry args={[21, 2.05]} />
          <meshStandardMaterial
            map={textures.gantryBanner}
            emissive="#ffffff"
            emissiveMap={textures.gantryBanner}
            emissiveIntensity={0.75}
            roughness={0.35}
          />
        </mesh>
        <mesh position={[0, 11.4, -1.32]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[21, 2.05]} />
          <meshStandardMaterial
            map={textures.gantryBanner}
            emissive="#ffffff"
            emissiveMap={textures.gantryBanner}
            emissiveIntensity={0.65}
            roughness={0.35}
          />
        </mesh>
        <StartGantryLights />
      </group>

      {/* Neon checkpoint gates (1..9), highlighting next target */}
      {track.checkpoints.slice(1).map((cp) => {
        const isNext = cp.index === nextCheckpoint;
        const accent = isNext ? "#00e5ff" : "#ff9f1c";
        const intensity = isNext ? 2.9 : 0.85;
        return (
          <group key={cp.index} position={cp.position} rotation={[0, cp.yaw, 0]}>
            <mesh position={[-cp.width * 0.5 - 2.1, 4.2, 0]}>
              <boxGeometry args={[0.55, 8.6, 0.55]} />
              <meshStandardMaterial color="#1e2733" roughness={0.5} metalness={0.7} />
            </mesh>
            <mesh position={[cp.width * 0.5 + 2.1, 4.2, 0]}>
              <boxGeometry args={[0.55, 8.6, 0.55]} />
              <meshStandardMaterial color="#1e2733" roughness={0.5} metalness={0.7} />
            </mesh>
            <mesh position={[0, 8.2, 0]}>
              <boxGeometry args={[cp.width + 4.4, isNext ? 0.38 : 0.2, 0.24]} />
              <meshStandardMaterial
                color={accent}
                emissive={accent}
                emissiveIntensity={intensity}
                toneMapped={false}
              />
            </mesh>
          </group>
        );
      })}

      {/* Automatic chevron corner warning signs on sharp outer bends */}
      {track.turnSigns.map((sign) => (
        <group key={sign.id} position={sign.position} rotation={[0, sign.yaw, 0]}>
          <mesh position={[0, 1.35, 0]}>
            <boxGeometry args={[0.22, 2.7, 0.22]} />
            <meshStandardMaterial color="#252f3d" roughness={0.55} metalness={0.7} />
          </mesh>
          <mesh position={[0, 2.35, 0.14]}>
            <planeGeometry args={[3.2, 1.55]} />
            <meshStandardMaterial
              map={sign.direction > 0 ? textures.chevronRight : textures.chevronLeft}
              emissive="#ff9f1c"
              emissiveMap={sign.direction > 0 ? textures.chevronRight : textures.chevronLeft}
              emissiveIntensity={0.85}
              side={THREE.DoubleSide}
            />
          </mesh>
        </group>
      ))}

      {/* Monumental natural sandstone canyon arches spanning the circuit */}
      {track.arches.map((arch) => {
        const legX = arch.span * 0.5;
        return (
          <group key={arch.id} position={[arch.position[0], -0.4, arch.position[2]]} rotation={[0, arch.yaw, 0]}>
            <mesh position={[-legX, arch.height * 0.45, 0]} rotation={[0, 0, -0.14]} receiveShadow>
              <cylinderGeometry args={[4.4, 7.6, arch.height, 7]} />
              <meshStandardMaterial color="#a6422b" roughness={0.92} flatShading />
            </mesh>
            <mesh position={[legX, arch.height * 0.45, 0]} rotation={[0, 0, 0.14]} receiveShadow>
              <cylinderGeometry args={[4.4, 7.6, arch.height, 7]} />
              <meshStandardMaterial color="#963926" roughness={0.92} flatShading />
            </mesh>
            <mesh position={[0, arch.height - 0.8, 0]} rotation={[0.04, 0.06, 0]} castShadow receiveShadow>
              <boxGeometry args={[arch.span + 5, 5.2, 8.8]} />
              <meshStandardMaterial color="#b84e34" roughness={0.92} flatShading />
            </mesh>
            <mesh position={[0, arch.height + 2.3, 0]}>
              <boxGeometry args={[arch.span + 2, 1.9, 7.6]} />
              <meshStandardMaterial color="#d97d48" roughness={0.9} flatShading />
            </mesh>
          </group>
        );
      })}

      {/* Visual placeholder pickup zone pads (active combat power-ups in Sprint 4) */}
      {track.pickupPads.map((pad) => (
        <mesh
          key={pad.id}
          position={[pad.position[0], 0.055, pad.position[2]]}
          rotation={[-Math.PI / 2, 0, pad.yaw + Math.PI / 4]}
        >
          <ringGeometry args={[0.75, 1.05, 4]} />
          <meshBasicMaterial color="#00e5ff" transparent opacity={0.5} />
        </mesh>
      ))}

      {/* Trackside beacon light pylons */}
      {pylonSamples.map((s, idx) => {
        const px = s.position[0] - s.right[0] * (track.roadWidth * 0.5 + 3.0);
        const pz = s.position[2] - s.right[1] * (track.roadWidth * 0.5 + 3.0);
        return (
          <group key={`pylon-${idx}`} position={[px, -0.25, pz]} rotation={[0, s.yaw, 0]}>
            <mesh position={[0, 4.8, 0]}>
              <cylinderGeometry args={[0.14, 0.22, 9.6, 6]} />
              <meshStandardMaterial color="#202833" roughness={0.5} metalness={0.7} />
            </mesh>
            <mesh position={[0.9, 9.2, 0]}>
              <boxGeometry args={[1.9, 0.22, 0.45]} />
              <meshStandardMaterial
                color="#ffd7a0"
                emissive="#ffae42"
                emissiveIntensity={1.8}
                toneMapped={false}
              />
            </mesh>
          </group>
        );
      })}

      {/* Stylized faceted canyon mesas & buttes */}
      {env.mesas.map((m) => (
        <group key={m.id} position={[m.x, -0.3, m.z]} rotation={[0, m.rotY, 0]}>
          <mesh position={[0, m.height * 0.5, 0]} receiveShadow>
            <cylinderGeometry args={[m.radiusTop, m.radiusBottom, m.height, m.sides]} />
            <meshStandardMaterial color={m.color} roughness={0.92} flatShading />
          </mesh>
          {m.hasCap && (
            <mesh position={[0, m.height + 2.2, 0]}>
              <cylinderGeometry args={[m.radiusTop * 0.88, m.radiusTop * 1.03, 4.4, m.sides]} />
              <meshStandardMaterial color="#e08955" roughness={0.9} flatShading />
            </mesh>
          )}
        </group>
      ))}

      {/* Monumental distant canyon rim ring */}
      {env.rimMesas.map((m) => (
        <mesh key={m.id} position={[m.x, m.height * 0.5 - 0.5, m.z]} rotation={[0, m.rotY, 0]}>
          <cylinderGeometry args={[m.radiusTop, m.radiusBottom, m.height, m.sides]} />
          <meshStandardMaterial color={m.color} roughness={0.96} flatShading />
        </mesh>
      ))}

      <group position={[0, -0.25, 0]}>
        <BoulderInstances boulders={env.boulders} />
      </group>
    </group>
  );
}
