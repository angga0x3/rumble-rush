"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  CuboidCollider,
  RigidBody,
  type IntersectionEnterPayload,
} from "@react-three/rapier";
import * as THREE from "three";
import { distanceToTrackCenterline, type GeneratedTrack } from "@rumble-rush/game-logic";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import { useGameStore } from "@/stores/useGameStore";
import {
  createAsphaltTextures,
  createBarrierTexture,
  createBoostPadTexture,
  createCheckerTexture,
  createCurbTexture,
  createDesertSandTexture,
  createGantryBannerTexture,
  createRampChevronTexture,
  createSandstoneTextures,
  createTurnChevronTexture,
} from "./proceduralTextures";
import {
  buildClosedProfileRibbon,
  buildCurvedRampGeometry,
  buildDesertDuneGeometry,
  buildNaturalArchGeometry,
  buildSmoothBoulderGeometry,
  buildSmoothMesaGeometry,
  buildSmoothVisualSamples,
  buildTracksideArchGeometries,
  type ProfilePoint,
} from "./trackGeometry";

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface MesaSpec {
  x: number;
  z: number;
  radius: number;
  height: number;
  rotY: number;
  variant: 0 | 1 | 2;
  tint: string;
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
  rotX: number;
  rotY: number;
  rotZ: number;
  tint: string;
}

function generateCanyonEnvironment(track: GeneratedTrack) {
  const rand = createSeededRandom(20261215);
  const tints = ["#f8d5c2", "#e8b39a", "#ffdcc4", "#d99d84", "#f0c2a8"];
  const halfRoad = track.roadWidth * 0.5;

  const mesas: MesaSpec[] = [];
  let attempts = 0;
  while (mesas.length < 40 && attempts < 1200) {
    attempts++;
    const x = -190 + rand() * 680;
    const z = -430 + rand() * 880;
    const radius = 16 + rand() * 30;
    const clearance = distanceToTrackCenterline(track, x, z);
    if (clearance < halfRoad + radius + 24) continue;

    let overlaps = false;
    for (const m of mesas) {
      if (Math.hypot(m.x - x, m.z - z) < (m.radius + radius) * 0.74) {
        overlaps = true;
        break;
      }
    }
    if (overlaps) continue;

    mesas.push({
      x,
      z,
      radius,
      height: 16 + rand() * 36,
      rotY: rand() * Math.PI * 2,
      variant: (mesas.length % 3) as 0 | 1 | 2,
      tint: tints[Math.floor(rand() * tints.length)]!,
    });
  }

  // Distant monumental canyon rim ring
  const rimCount = 20;
  for (let i = 0; i < rimCount; i++) {
    const angle = (i / rimCount) * Math.PI * 2 + (rand() - 0.5) * 0.12;
    const dist = 540 + rand() * 140;
    const radius = 82 + rand() * 68;
    mesas.push({
      x: 120 + Math.cos(angle) * dist,
      z: 10 + Math.sin(angle) * dist,
      radius,
      height: 68 + rand() * 76,
      rotY: rand() * Math.PI * 2,
      variant: (i % 3) as 0 | 1 | 2,
      tint: tints[i % 3]!,
    });
  }

  const boulders: BoulderSpec[] = [];
  attempts = 0;
  while (boulders.length < 60 && attempts < 1400) {
    attempts++;
    const x = -140 + rand() * 580;
    const z = -340 + rand() * 720;
    const scale = 1.2 + rand() * 3.1;
    const clearance = distanceToTrackCenterline(track, x, z);
    if (clearance < halfRoad + scale + 7.5) continue;
    boulders.push({
      x,
      y: scale * 0.25,
      z,
      sx: scale * (0.9 + rand() * 0.6),
      sy: scale * (0.55 + rand() * 0.45),
      sz: scale * (0.85 + rand() * 0.6),
      rotX: (rand() - 0.5) * 0.35,
      rotY: rand() * Math.PI * 2,
      rotZ: (rand() - 0.5) * 0.35,
      tint: tints[Math.floor(rand() * tints.length)]!,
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

  return { mesas, boulders, barriers };
}

/**
 * Smooth atmospheric sunset sky dome with soft procedural desert clouds and solar corona.
 */
function DesertDuskSky() {
  const skyMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uZenith: { value: new THREE.Color("#0f2c4c") },
          uMid: { value: new THREE.Color("#2b6488") },
          uWarm: { value: new THREE.Color("#e07c58") },
          uHorizon: { value: new THREE.Color("#f7a965") },
          uGlow: { value: new THREE.Color("#ffe3ad") },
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
          uniform vec3 uWarm;
          uniform vec3 uHorizon;
          uniform vec3 uGlow;
          varying vec3 vWorldPos;

          void main() {
            vec3 dir = normalize(vWorldPos);
            float h = clamp(dir.y, 0.0, 1.0);
            vec3 col = mix(uHorizon, uWarm, smoothstep(0.01, 0.14, h));
            col = mix(col, uMid, smoothstep(0.11, 0.42, h));
            col = mix(col, uZenith, smoothstep(0.36, 0.88, h));

            vec3 sunDir = normalize(vec3(0.22, 0.21, -0.95));
            float sunDot = max(dot(dir, sunDir), 0.0);

            // Fast smooth analytic desert sunset cloud bands
            if (dir.y > 0.03) {
              vec2 uv = dir.xz / (dir.y + 0.26);
              float w1 = sin(uv.x * 1.5 + sin(uv.y * 1.15) * 0.85) * 0.5 + 0.5;
              float w2 = cos(uv.y * 2.2 - uv.x * 0.75) * 0.5 + 0.5;
              float cloudMask = smoothstep(0.50, 0.84, w1 * 0.6 + w2 * 0.4) * smoothstep(0.03, 0.16, dir.y) * smoothstep(0.78, 0.22, dir.y);
              vec3 cloudCol = mix(vec3(0.98, 0.68, 0.50), vec3(1.0, 0.93, 0.78), pow(sunDot, 2.0));
              col = mix(col, cloudCol, cloudMask * 0.48);
            }

            col += uGlow * pow(sunDot, 9.0) * 0.45;
            col += vec3(1.0, 0.97, 0.88) * smoothstep(0.9958, 0.999, sunDot) * 1.25;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    [],
  );

  useEffect(() => () => skyMaterial.dispose(), [skyMaterial]);

  return (
    <mesh position={[120, 0, 0]} material={skyMaterial}>
      <sphereGeometry args={[1120, 28, 16]} />
    </mesh>
  );
}

/**
 * Renders all smooth wind-eroded sandstone mesas & canyon rim peaks in 3 InstancedMesh draw calls.
 */
function SmoothMesaField({
  mesas,
  sandstoneMap,
}: {
  mesas: readonly MesaSpec[];
  sandstoneMap: THREE.CanvasTexture;
}) {
  const meshRefs = useRef<Array<THREE.InstancedMesh | null>>([null, null, null]);

  const grouped = useMemo(() => {
    const groups: [MesaSpec[], MesaSpec[], MesaSpec[]] = [[], [], []];
    for (const m of mesas) groups[m.variant].push(m);
    return groups;
  }, [mesas]);

  const geos = useMemo(
    () => [buildSmoothMesaGeometry(0), buildSmoothMesaGeometry(1), buildSmoothMesaGeometry(2)],
    [],
  );

  useEffect(() => () => geos.forEach((g) => g.dispose()), [geos]);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    grouped.forEach((list, variant) => {
      const mesh = meshRefs.current[variant];
      if (!mesh) return;
      list.forEach((m, i) => {
        dummy.position.set(m.x, -0.8, m.z);
        dummy.rotation.set(0, m.rotY, 0);
        dummy.scale.set(m.radius, m.height, m.radius);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        color.set(m.tint);
        mesh.setColorAt(i, color);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    });
  }, [grouped]);

  return (
    <>
      {grouped.map((list, variant) =>
        list.length > 0 ? (
          <instancedMesh
            key={`mesa-v-${variant}`}
            ref={(node) => {
              meshRefs.current[variant] = node;
            }}
            args={[geos[variant], undefined, list.length]}
            frustumCulled={false}
          >
            <meshLambertMaterial map={sandstoneMap} />
          </instancedMesh>
        ) : null,
      )}
    </>
  );
}

/**
 * Smooth wind-rounded desert canyon boulders rendered in a single InstancedMesh draw call.
 */
function BoulderInstances({
  boulders,
  sandstoneMap,
}: {
  boulders: readonly BoulderSpec[];
  sandstoneMap: THREE.CanvasTexture;
}) {
  const meshRef = useRef<THREE.InstancedMesh | null>(null);
  const boulderGeo = useMemo(() => buildSmoothBoulderGeometry(), []);

  useEffect(() => () => boulderGeo.dispose(), [boulderGeo]);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    boulders.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(b.rotX, b.rotY, b.rotZ);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.set(b.tint);
      mesh.setColorAt(i, color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [boulders]);

  return (
    <instancedMesh ref={meshRef} args={[boulderGeo, undefined, boulders.length]} frustumCulled={false}>
      <meshLambertMaterial map={sandstoneMap} />
    </instancedMesh>
  );
}

/**
 * Instanced graceful curved gooseneck trackside lamp pylons (2 draw calls total).
 */
function CurvedLampPylons({
  samples,
  roadWidth,
  poleGeo,
}: {
  samples: GeneratedTrack["samples"];
  roadWidth: number;
  poleGeo: THREE.TubeGeometry;
}) {
  const poleRef = useRef<THREE.InstancedMesh | null>(null);
  const lampRef = useRef<THREE.InstancedMesh | null>(null);
  const lampHeadGeo = useMemo(() => {
    const g = new THREE.CapsuleGeometry(0.18, 0.9, 4, 8);
    g.rotateZ(Math.PI / 2);
    g.scale(1, 0.45, 0.72);
    return g;
  }, []);

  useEffect(() => () => lampHeadGeo.dispose(), [lampHeadGeo]);

  useEffect(() => {
    const poles = poleRef.current;
    const lamps = lampRef.current;
    if (!poles || !lamps) return;
    const dummy = new THREE.Object3D();
    const localHead = new THREE.Vector3(1.88, 9.38, 0);
    const euler = new THREE.Euler(0, 0, 0);

    samples.forEach((s, i) => {
      const px = s.position[0] - s.right[0] * (roadWidth * 0.5 + 3.05);
      const pz = s.position[2] - s.right[1] * (roadWidth * 0.5 + 3.05);
      dummy.position.set(px, -0.25, pz);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      euler.set(0, s.yaw, 0);
      const worldHead = localHead.clone().applyEuler(euler);
      dummy.position.set(px + worldHead.x, -0.25 + worldHead.y, pz + worldHead.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.updateMatrix();
      lamps.setMatrixAt(i, dummy.matrix);
    });
    poles.instanceMatrix.needsUpdate = true;
    lamps.instanceMatrix.needsUpdate = true;
    poles.computeBoundingSphere();
    lamps.computeBoundingSphere();
  }, [samples, roadWidth]);

  return (
    <>
      <instancedMesh ref={poleRef} args={[poleGeo, undefined, samples.length]} frustumCulled={false}>
        <meshStandardMaterial color="#1e2734" roughness={0.4} metalness={0.78} />
      </instancedMesh>
      <instancedMesh ref={lampRef} args={[lampHeadGeo, undefined, samples.length]} frustumCulled={false}>
        <meshStandardMaterial
          color="#ffe4b8"
          emissive="#ffae42"
          emissiveIntensity={2.0}
          toneMapped={false}
        />
      </instancedMesh>
    </>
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
  const positions = [-3.4, -1.7, 0, 1.7, 3.4];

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
        } else if (phase === "menu" || phase === "lobby") {
          color = idx % 2 === 0 ? "#00e5ff" : "#ff9f1c";
          intensity = 1.7;
        } else {
          color = "#22c55e";
          intensity = 2.9;
        }

        return (
          <group key={lx} position={[lx, 9.85, 0]}>
            {/* Smooth rounded countdown signal pod */}
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.42, 0.42, 1.9, 18]} />
              <meshStandardMaterial color="#121821" roughness={0.35} metalness={0.82} />
            </mesh>
            <mesh position={[0, 0, 0.96]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.31, 0.31, 0.08, 18]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={intensity}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[0, 0, -0.96]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.31, 0.31, 0.08, 18]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={intensity}
                toneMapped={false}
              />
            </mesh>
          </group>
        );
      })}
    </>
  );
}

function isPlayerPayload(payload: IntersectionEnterPayload): boolean {
  return payload.other.rigidBodyObject?.name === "player-vehicle";
}

/**
 * Smooth stylized Neon Canyon modular circuit:
 * - 360-station Catmull-Rom road, curved beveled curbs, unified curved Jersey barriers & cylindrical neon rails
 * - Rolling desert canyon dunes, instanced smooth wind-eroded sandstone mesas & rounded boulders
 * - Curved catenary sandstone canyon arches, sleek tubular Start Gantry, Checkpoint Arches & gooseneck lamps
 */
export function NeonCanyonScene() {
  const track = simulationRuntime.track;
  const activeCheckpoint = useGameStore((s) => s.telemetry.checkpointIndex);
  const nextCheckpoint = (activeCheckpoint + 1) % track.checkpoints.length;

  const textures = useMemo(() => {
    const asphalt = createAsphaltTextures();
    const curb = createCurbTexture();
    const barrier = createBarrierTexture();
    const sandstone = createSandstoneTextures();
    const sand = createDesertSandTexture();
    const checker = createCheckerTexture();
    const ramp = createRampChevronTexture();
    const gantryBanner = createGantryBannerTexture();
    const boostPad = createBoostPadTexture();
    const chevronRight = createTurnChevronTexture(1);
    const chevronLeft = createTurnChevronTexture(-1);
    return {
      asphalt,
      curb,
      barrier,
      sandstone,
      sand,
      checker,
      ramp,
      gantryBanner,
      boostPad,
      chevronRight,
      chevronLeft,
    };
  }, []);

  const geometries = useMemo(() => {
    const hw = track.roadWidth * 0.5;
    const denseSamples = buildSmoothVisualSamples(track.samples, track.totalLength, 2);

    // Gentle cambered asphalt road deck
    const roadProfile: ProfilePoint[] = [
      { offset: -hw, y: 0.015, u: 0 },
      { offset: 0, y: 0.026, u: 0.5 },
      { offset: hw, y: 0.015, u: 1 },
    ];
    const road = buildClosedProfileRibbon(denseSamples, track.totalLength, roadProfile, 16);

    // Smooth rounded beveled apex curbs (left & right)
    const leftCurbProfile: ProfilePoint[] = [
      { offset: -hw - 1.56, y: 0.03, u: 0 },
      { offset: -hw - 1.25, y: 0.088, u: 0.3 },
      { offset: -hw - 0.32, y: 0.068, u: 0.78 },
      { offset: -hw + 0.02, y: 0.016, u: 1 },
    ];
    const rightCurbProfile: ProfilePoint[] = [
      { offset: hw - 0.02, y: 0.016, u: 0 },
      { offset: hw + 0.32, y: 0.068, u: 0.22 },
      { offset: hw + 1.25, y: 0.088, u: 0.7 },
      { offset: hw + 1.56, y: 0.03, u: 1 },
    ];
    const leftCurb = buildClosedProfileRibbon(denseSamples, track.totalLength, leftCurbProfile, 7.5);
    const rightCurb = buildClosedProfileRibbon(denseSamples, track.totalLength, rightCurbProfile, 7.5);

    // Unified smooth curved Jersey/tech concrete barrier profile (left & right)
    const makeBarrierProfile = (side: -1 | 1): ProfilePoint[] => {
      const pts: Array<[number, number, number]> = [
        [hw + 1.48, -0.22, 0],
        [hw + 1.62, 0.54, 0.24],
        [hw + 1.78, 1.22, 0.48],
        [hw + 2.28, 1.22, 0.68],
        [hw + 2.66, -0.28, 1],
      ];
      if (side === -1) {
        return [...pts].reverse().map(([off, y, u]) => ({ offset: -off, y, u: 1 - u }));
      }
      return pts.map(([off, y, u]) => ({ offset: off, y, u }));
    };
    const leftBarrier = buildClosedProfileRibbon(
      denseSamples,
      track.totalLength,
      makeBarrierProfile(-1),
      18,
    );
    const rightBarrier = buildClosedProfileRibbon(
      denseSamples,
      track.totalLength,
      makeBarrierProfile(1),
      18,
    );

    // Smooth cylindrical glowing neon guardrail tubes nestled cleanly along the inner barrier crest
    const makeNeonTubeProfile = (side: -1 | 1): ProfilePoint[] => {
      const cx = side * (hw + 1.62);
      const cy = 0.96;
      const r = 0.095;
      const segs = 6;
      const out: ProfilePoint[] = [];
      for (let k = 0; k <= segs; k++) {
        const a = (k / segs) * Math.PI * 2;
        out.push({
          offset: cx + Math.cos(a) * r,
          y: cy + Math.sin(a) * r,
          u: k / segs,
        });
      }
      return out;
    };
    const leftNeonTube = buildClosedProfileRibbon(
      denseSamples,
      track.totalLength,
      makeNeonTubeProfile(-1),
      16,
      true,
    );
    const rightNeonTube = buildClosedProfileRibbon(
      denseSamples,
      track.totalLength,
      makeNeonTubeProfile(1),
      16,
      true,
    );

    const { deck: rampDeck, sideRails: rampRails } = buildCurvedRampGeometry(9, 14, 2.0);
    const dunes = buildDesertDuneGeometry(track);
    const arches = track.arches.map((arch) => ({
      id: arch.id,
      arch,
      geo: buildNaturalArchGeometry(arch.span, arch.height),
    }));
    const props = buildTracksideArchGeometries(track.roadWidth);

    return {
      road,
      leftCurb,
      rightCurb,
      leftBarrier,
      rightBarrier,
      leftNeonTube,
      rightNeonTube,
      rampDeck,
      rampRails,
      dunes,
      arches,
      props,
    };
  }, [track]);

  const env = useMemo(() => generateCanyonEnvironment(track), [track]);
  const boostPadTexRef = useRef<THREE.CanvasTexture | null>(null);

  useEffect(() => {
    boostPadTexRef.current = textures.boostPad;
    return () => {
      boostPadTexRef.current = null;
      textures.asphalt.map.dispose();
      textures.asphalt.bumpMap.dispose();
      textures.asphalt.roughnessMap?.dispose();
      textures.curb.dispose();
      textures.barrier.dispose();
      textures.sandstone.map.dispose();
      textures.sandstone.bumpMap.dispose();
      textures.sand.dispose();
      textures.checker.dispose();
      textures.ramp.dispose();
      textures.gantryBanner.dispose();
      textures.boostPad.dispose();
      textures.chevronRight.dispose();
      textures.chevronLeft.dispose();

      geometries.road.dispose();
      geometries.leftCurb.dispose();
      geometries.rightCurb.dispose();
      geometries.leftBarrier.dispose();
      geometries.rightBarrier.dispose();
      geometries.leftNeonTube.dispose();
      geometries.rightNeonTube.dispose();
      geometries.rampDeck.dispose();
      geometries.rampRails.dispose();
      geometries.dunes.dispose();
      geometries.arches.forEach((a) => a.geo.dispose());
      Object.values(geometries.props).forEach((g) => g.dispose());
    };
  }, [textures, geometries]);

  useFrame((_, delta) => {
    const tex = boostPadTexRef.current;
    if (tex) {
      tex.offset.y = (tex.offset.y - Math.min(delta, 0.05) * 2.2) % 1;
    }
  });

  const finishCp = track.checkpoints[0]!;
  const pylonSamples = useMemo(
    () => track.samples.filter((_, idx) => idx % 9 === 0),
    [track.samples],
  );

  return (
    <group>
      <DesertDuskSky />
      <fog attach="fog" args={["#dd834d", 250, 920]} />

      <hemisphereLight args={["#84c2db", "#a84e31", 1.5]} />
      <ambientLight intensity={0.34} color="#ffe0c2" />
      <directionalLight position={[-65, 42, 95]} intensity={1.08} color="#a8d8ea" />
      <FollowSunLight />

      {/* Smooth undulating desert canyon floor */}
      <mesh geometry={geometries.dunes} position={[120, -0.22, 10]} receiveShadow>
        <meshLambertMaterial map={textures.sand} />
      </mesh>

      {/* Solid Rapier ground & jump ramps (physics geometry unchanged) */}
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

      {/* Smooth 360-segment PBR asphalt road ribbon */}
      <mesh geometry={geometries.road} frustumCulled={false} receiveShadow>
        <meshStandardMaterial
          map={textures.asphalt.map}
          bumpMap={textures.asphalt.bumpMap}
          bumpScale={0.04}
          roughnessMap={textures.asphalt.roughnessMap}
          roughness={0.74}
          metalness={0.12}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>

      {/* Smooth rounded beveled rumble curbs */}
      <mesh geometry={geometries.leftCurb} frustumCulled={false} receiveShadow>
        <meshStandardMaterial map={textures.curb} roughness={0.62} metalness={0.08} />
      </mesh>
      <mesh geometry={geometries.rightCurb} frustumCulled={false} receiveShadow>
        <meshStandardMaterial map={textures.curb} roughness={0.62} metalness={0.08} />
      </mesh>

      {/* Unified smooth curved concrete/steel barriers */}
      <mesh geometry={geometries.leftBarrier} frustumCulled={false} receiveShadow>
        <meshStandardMaterial
          map={textures.barrier}
          roughness={0.48}
          metalness={0.42}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh geometry={geometries.rightBarrier} frustumCulled={false} receiveShadow>
        <meshStandardMaterial
          map={textures.barrier}
          roughness={0.48}
          metalness={0.42}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Smooth cylindrical glowing neon guardrail tubes */}
      <mesh geometry={geometries.leftNeonTube} frustumCulled={false}>
        <meshStandardMaterial
          color="#00e5ff"
          emissive="#00e5ff"
          emissiveIntensity={2.1}
          toneMapped={false}
        />
      </mesh>
      <mesh geometry={geometries.rightNeonTube} frustumCulled={false}>
        <meshStandardMaterial
          color="#ff9f1c"
          emissive="#ff9f1c"
          emissiveIntensity={2.0}
          toneMapped={false}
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
            roughness={0.22}
            toneMapped={false}
            polygonOffset
            polygonOffsetFactor={-2}
          />
        </mesh>
      ))}

      {/* Smooth concave launch-curve jump ramps + glowing side tubes */}
      {track.ramps.map((ramp) => (
        <group
          key={ramp.id}
          position={[ramp.position[0], 0.03, ramp.position[2]]}
          rotation={[0, ramp.yaw, 0]}
        >
          <mesh geometry={geometries.rampDeck} castShadow receiveShadow>
            <meshStandardMaterial map={textures.ramp} roughness={0.34} metalness={0.42} />
          </mesh>
          <mesh geometry={geometries.rampRails}>
            <meshStandardMaterial
              color="#00e5ff"
              emissive="#00e5ff"
              emissiveIntensity={2.0}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}

      {/* Smooth circular starting grid pads (8 slots) */}
      {track.startingGrid.map((slot) => (
        <group
          key={slot.slot}
          position={[slot.position[0], 0.045, slot.position[2]]}
          rotation={[-Math.PI / 2, 0, slot.yaw]}
        >
          <mesh>
            <ringGeometry args={[1.42, 1.56, 32]} />
            <meshBasicMaterial color="#f8fafc" transparent opacity={0.38} depthWrite={false} />
          </mesh>
        </group>
      ))}

      {/* Sleek curved tubular Start / Finish Gantry with rounded banner & countdown pods */}
      <group position={finishCp.position} rotation={[0, finishCp.yaw, 0]}>
        <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[track.roadWidth - 0.8, 3.8]} />
          <meshStandardMaterial map={textures.checker} roughness={0.58} polygonOffset polygonOffsetFactor={-2} />
        </mesh>
        <mesh geometry={geometries.props.gantryArch} castShadow>
          <meshStandardMaterial color="#18212d" roughness={0.28} metalness={0.84} envMapIntensity={1.4} />
        </mesh>
        <mesh geometry={geometries.props.gantryTrim}>
          <meshStandardMaterial
            color="#00e5ff"
            emissive="#00e5ff"
            emissiveIntensity={2.3}
            toneMapped={false}
          />
        </mesh>
        <mesh geometry={geometries.props.gantryBannerShell} position={[0, 11.45, 0]} castShadow>
          <meshStandardMaterial color="#131b26" roughness={0.24} metalness={0.86} envMapIntensity={1.45} />
        </mesh>
        <mesh position={[0, 11.45, 1.2]}>
          <planeGeometry args={[21, 2.05]} />
          <meshStandardMaterial
            map={textures.gantryBanner}
            emissive="#ffffff"
            emissiveMap={textures.gantryBanner}
            emissiveIntensity={0.78}
            roughness={0.3}
          />
        </mesh>
        <mesh position={[0, 11.45, -1.2]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[21, 2.05]} />
          <meshStandardMaterial
            map={textures.gantryBanner}
            emissive="#ffffff"
            emissiveMap={textures.gantryBanner}
            emissiveIntensity={0.68}
            roughness={0.3}
          />
        </mesh>
        <StartGantryLights />
      </group>

      {/* Smooth parabolic tubular checkpoint arches (1..9), highlighting next target */}
      {track.checkpoints.slice(1).map((cp) => {
        const isNext = cp.index === nextCheckpoint;
        const accent = isNext ? "#00e5ff" : "#ff9f1c";
        const intensity = isNext ? 2.8 : 0.9;
        return (
          <group key={cp.index} position={cp.position} rotation={[0, cp.yaw, 0]}>
            <mesh geometry={geometries.props.cpFrame}>
              <meshStandardMaterial color="#1d2734" roughness={0.42} metalness={0.78} />
            </mesh>
            <mesh geometry={geometries.props.cpNeon}>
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

      {/* Smooth rounded beveled chevron corner warning signs */}
      {track.turnSigns.map((sign) => (
        <group key={sign.id} position={sign.position} rotation={[0, sign.yaw, 0]}>
          <mesh position={[0, 1.32, 0]}>
            <cylinderGeometry args={[0.1, 0.14, 2.65, 12]} />
            <meshStandardMaterial color="#252f3d" roughness={0.45} metalness={0.78} />
          </mesh>
          <mesh geometry={geometries.props.turnSignBoard} position={[0, 2.35, 0.04]}>
            <meshStandardMaterial color="#141a22" roughness={0.38} metalness={0.7} />
          </mesh>
          <mesh position={[0, 2.35, 0.145]}>
            <planeGeometry args={[3.15, 1.52]} />
            <meshStandardMaterial
              map={sign.direction > 0 ? textures.chevronRight : textures.chevronLeft}
              emissive="#ff9f1c"
              emissiveMap={sign.direction > 0 ? textures.chevronRight : textures.chevronLeft}
              emissiveIntensity={0.88}
              transparent
              side={THREE.DoubleSide}
            />
          </mesh>
        </group>
      ))}

      {/* Monumental smooth curved natural sandstone canyon arches */}
      {geometries.arches.map(({ id, arch, geo }) => (
        <mesh
          key={id}
          geometry={geo}
          position={[arch.position[0], -0.4, arch.position[2]]}
          rotation={[0, arch.yaw, 0]}
          castShadow
          receiveShadow
        >
          <meshLambertMaterial
            map={textures.sandstone.map}
            bumpMap={textures.sandstone.bumpMap}
            bumpScale={0.22}
          />
        </mesh>
      ))}

      {/* Smooth circular glowing pickup zone projector pads */}
      {track.pickupPads.map((pad) => (
        <group
          key={pad.id}
          position={[pad.position[0], 0.055, pad.position[2]]}
          rotation={[-Math.PI / 2, 0, pad.yaw]}
        >
          <mesh>
            <ringGeometry args={[0.88, 1.12, 32]} />
            <meshBasicMaterial
              color="#00e5ff"
              transparent
              opacity={0.62}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          <mesh>
            <circleGeometry args={[0.82, 28]} />
            <meshBasicMaterial
              color="#00e5ff"
              transparent
              opacity={0.14}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        </group>
      ))}

      {/* Graceful instanced gooseneck lamp pylons */}
      <CurvedLampPylons
        samples={pylonSamples}
        roadWidth={track.roadWidth}
        poleGeo={geometries.props.lampPole}
      />

      {/* Smooth wind-eroded instanced sandstone canyon mesas & distant rim */}
      <SmoothMesaField mesas={env.mesas} sandstoneMap={textures.sandstone.map} />

      {/* Smooth wind-rounded desert boulders */}
      <group position={[0, -0.25, 0]}>
        <BoulderInstances boulders={env.boulders} sandstoneMap={textures.sandstone.map} />
      </group>
    </group>
  );
}
