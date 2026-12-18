"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { COMBAT_CONFIG } from "@rumble-rush/shared";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import { useGameStore } from "@/stores/useGameStore";
import { getGlowSparkTexture, getPlasmaFlameTexture } from "@/game/effects/vfxTextures";

const MISSILE_SLOTS = Array.from({ length: COMBAT_CONFIG.maxActiveMissiles }, (_, i) => i);
const MINE_SLOTS = Array.from({ length: COMBAT_CONFIG.maxActiveMines }, (_, i) => i);

function buildCombatGeometries() {
  // Smooth aerodynamic ogive homing missile fuselage (LatheGeometry, nose at -Z)
  const missilePts: THREE.Vector2[] = [
    new THREE.Vector2(0.002, 1.32), // nose tip (+Y before rotateX(-PI/2) -> -Z)
    new THREE.Vector2(0.07, 1.18),
    new THREE.Vector2(0.135, 0.96),
    new THREE.Vector2(0.165, 0.72),
    new THREE.Vector2(0.175, 0.35),
    new THREE.Vector2(0.175, -0.58),
    new THREE.Vector2(0.15, -0.82),
    new THREE.Vector2(0.11, -0.88),
  ];
  const missileBody = new THREE.LatheGeometry(missilePts, 14);
  missileBody.rotateX(-Math.PI / 2);
  missileBody.computeVertexNormals();

  // Crimson warhead collar band
  const missileCollar = new THREE.TorusGeometry(0.168, 0.024, 8, 16);

  // Swept rounded delta tail fin
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.quadraticCurveTo(0.18, 0.16, 0.34, 0.32);
  finShape.lineTo(0.36, 0.06);
  finShape.quadraticCurveTo(0.24, -0.06, 0.04, -0.08);
  finShape.closePath();
  const missileFin = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.032,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.008,
    bevelSegments: 2,
    curveSegments: 6,
  });
  missileFin.translate(0, 0, -0.016);
  missileFin.rotateY(Math.PI / 2);
  missileFin.computeVertexNormals();

  // Smooth volumetric thruster plume for missiles
  const plumePts: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const r = 0.15 * Math.pow(1 - t, 0.75) * (0.4 + 0.6 * Math.sin(t * Math.PI * 0.75 + 0.35));
    plumePts.push(new THREE.Vector2(Math.max(0.002, r), t * 0.95));
  }
  const missilePlume = new THREE.LatheGeometry(plumePts, 12);
  missilePlume.rotateX(Math.PI / 2);
  const pPos = missilePlume.attributes.position as THREE.BufferAttribute;
  const pUv = missilePlume.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pPos.count; i++) {
    pUv.setY(i, 1 - Math.max(0, Math.min(1, pPos.getZ(i) / 0.95)));
  }
  pUv.needsUpdate = true;

  // Smooth domed high-tech pulse mine disc (LatheGeometry, 18 segments)
  const minePts: THREE.Vector2[] = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.86, 0),
    new THREE.Vector2(0.92, 0.08),
    new THREE.Vector2(0.82, 0.2),
    new THREE.Vector2(0.56, 0.3),
    new THREE.Vector2(0.32, 0.33),
    new THREE.Vector2(0.01, 0.33),
  ];
  const mineShell = new THREE.LatheGeometry(minePts, 18);
  mineShell.computeVertexNormals();

  const mineRim = new THREE.TorusGeometry(0.72, 0.042, 8, 20);
  mineRim.rotateX(Math.PI / 2);

  // Smooth holographic pickup orb + twin gyroscopic energy rings
  const pickupCore = new THREE.SphereGeometry(0.38, 16, 12);
  const pickupRingOuter = new THREE.TorusGeometry(0.74, 0.052, 8, 24);
  const pickupRingInner = new THREE.TorusGeometry(0.56, 0.036, 8, 20);

  // Smooth circular precision lock-on reticle arcs
  const reticleArc = new THREE.RingGeometry(1.58, 1.82, 16, 1, -0.42, 0.84);
  const reticleInner = new THREE.RingGeometry(1.06, 1.18, 28);

  return {
    missileBody,
    missileCollar,
    missileFin,
    missilePlume,
    mineShell,
    mineRim,
    pickupCore,
    pickupRingOuter,
    pickupRingInner,
    reticleArc,
    reticleInner,
  };
}

/**
 * Renders all Sprint 4 3D combat entities directly from `simulationRuntime` mutable pools
 * with zero per-frame React re-renders using smooth curved LatheGeometry & shader assets:
 *  - 18 smooth holographic gyro-ring pickup energy orbs
 *  - 12 pooled aerodynamic ogive homing missiles with volumetric plasma plumes
 *  - 24 pooled domed pulse mines with smooth pulsing radial danger shader rings
 *  - Smooth circular 3D precision lock-on reticle
 */
export function CombatArena() {
  const phase = useGameStore((s) => s.phase);
  const soloMode = useGameStore((s) => s.soloMode);
  const isOnline = useGameStore((s) => s.isOnline);

  const pickupRefs = useRef<Array<THREE.Group | null>>([]);
  const pickupRingARefs = useRef<Array<THREE.Mesh | null>>([]);
  const pickupRingBRefs = useRef<Array<THREE.Mesh | null>>([]);
  const missileRefs = useRef<Array<THREE.Group | null>>([]);
  const mineRefs = useRef<Array<THREE.Group | null>>([]);
  const mineRingRefs = useRef<Array<THREE.Mesh | null>>([]);
  const reticleRef = useRef<THREE.Group | null>(null);

  const geos = useMemo(() => buildCombatGeometries(), []);
  const plasmaTex = useMemo(() => getPlasmaFlameTexture(), []);
  const glowTex = useMemo(() => getGlowSparkTexture(), []);

  // Smooth concentric pulsing radial hazard ring shader for armed mines
  const minePulseMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color("#ef4444") },
          uAccent: { value: new THREE.Color("#facc15") },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uColor;
          uniform vec3 uAccent;
          varying vec2 vUv;
          void main() {
            float d = length(vUv - 0.5) * 2.0;
            if (d > 1.0) discard;
            float outerRing = smoothstep(0.76, 0.88, d) * smoothstep(1.0, 0.9, d);
            float pulseR = fract(uTime * 1.15);
            float wave = smoothstep(0.14, 0.0, abs(d - pulseR)) * (1.0 - pulseR);
            float innerGlow = (1.0 - smoothstep(0.15, 0.72, d)) * 0.22;
            vec3 col = mix(uColor, uAccent, wave * 0.65);
            float alpha = clamp(outerRing * 0.85 + wave * 0.7 + innerGlow, 0.0, 0.9);
            gl_FragColor = vec4(col, alpha);
          }
        `,
      }),
    [],
  );

  const minePulseMatRef = useRef<THREE.ShaderMaterial | null>(null);

  useEffect(() => {
    minePulseMatRef.current = minePulseMat;
    return () => {
      minePulseMatRef.current = null;
      Object.values(geos).forEach((g) => g.dispose());
      minePulseMat.dispose();
    };
  }, [geos, minePulseMat]);

  const pickups = simulationRuntime.pickups;

  useFrame((state, delta) => {
    if (isOnline || phase === "menu" || phase === "lobby" || soloMode !== "race") return;
    const t = state.clock.elapsedTime;
    const dt = Math.min(delta, 0.05);
    if (minePulseMatRef.current) {
      minePulseMatRef.current.uniforms.uTime!.value = t;
    }

    // 1. Animate 18 smooth holographic pickup energy orbs
    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i]!;
      const group = pickupRefs.current[i];
      if (!group) continue;
      const targetScale = p.active ? 1 : 0.001;
      const nextScale = THREE.MathUtils.lerp(group.scale.x, targetScale, 1 - Math.exp(-14 * dt));
      group.visible = nextScale > 0.02;
      group.scale.setScalar(nextScale);
      if (group.visible) {
        group.position.set(p.position[0], 1.28 + Math.sin(t * 3.1 + i * 0.7) * 0.2, p.position[2]);
        const ringA = pickupRingARefs.current[i];
        const ringB = pickupRingBRefs.current[i];
        if (ringA) {
          ringA.rotation.y = t * 2.1 + i * 0.5;
          ringA.rotation.x = 0.55 + Math.sin(t * 1.4 + i) * 0.25;
        }
        if (ringB) {
          ringB.rotation.y = -t * 2.9 - i * 0.35;
          ringB.rotation.z = t * 1.8;
        }
      }
    }

    // 2. Update pooled homing missiles
    const missiles = simulationRuntime.missiles;
    for (let i = 0; i < missiles.length; i++) {
      const m = missiles[i]!;
      const group = missileRefs.current[i];
      if (!group) continue;
      group.visible = m.active;
      if (m.active) {
        group.position.set(m.x, 1.05, m.z);
        group.rotation.set(0, m.yaw, t * 10);
      }
    }

    // 3. Update pooled pulse mines & smooth hazard pulse rings
    const mines = simulationRuntime.mines;
    for (let i = 0; i < mines.length; i++) {
      const mine = mines[i]!;
      const group = mineRefs.current[i];
      if (!group) continue;
      group.visible = mine.active;
      if (mine.active) {
        group.position.set(mine.x, 0.05, mine.z);
        const ring = mineRingRefs.current[i];
        if (ring) {
          const targetS = mine.armed ? 1.05 : 0.55;
          ring.scale.setScalar(targetS);
        }
      }
    }

    // 4. Update smooth circular 3D lock-on reticle over targeted rival
    const reticle = reticleRef.current;
    if (reticle) {
      const lock = simulationRuntime.lockedTarget;
      const targetAi = lock ? simulationRuntime.opponents.find((o) => o.profile.id === lock.id) : null;
      const show = Boolean(
        phase === "racing" &&
          simulationRuntime.vehicle.weapon === "missile" &&
          targetAi &&
          targetAi.wreckTimer <= 0,
      );
      reticle.visible = show;
      if (show && targetAi) {
        const lockPulse = 1 + Math.sin(t * 14) * 0.09;
        reticle.position.set(targetAi.position[0], 1.45, targetAi.position[2]);
        reticle.lookAt(state.camera.position);
        reticle.rotateZ(t * 2.8);
        reticle.scale.setScalar(lockPulse);
      }
    }
  });

  if (isOnline || phase === "menu" || phase === "lobby" || soloMode !== "race") return null;

  return (
    <group>
      {/* Floating smooth holographic pickup energy orbs */}
      {pickups.map((pad, idx) => (
        <group
          key={pad.id}
          ref={(node) => {
            pickupRefs.current[idx] = node;
          }}
          position={[pad.position[0], 1.28, pad.position[2]]}
        >
          <mesh geometry={geos.pickupCore}>
            <meshStandardMaterial
              color="#ffbe0b"
              emissive="#ff9f1c"
              emissiveIntensity={1.7}
              roughness={0.1}
              metalness={0.35}
              toneMapped={false}
            />
          </mesh>
          <mesh
            ref={(node) => {
              pickupRingARefs.current[idx] = node;
            }}
            geometry={geos.pickupRingOuter}
          >
            <meshStandardMaterial
              color="#00e5ff"
              emissive="#00e5ff"
              emissiveIntensity={2.1}
              roughness={0.2}
              metalness={0.5}
              toneMapped={false}
            />
          </mesh>
          <mesh
            ref={(node) => {
              pickupRingBRefs.current[idx] = node;
            }}
            geometry={geos.pickupRingInner}
          >
            <meshStandardMaterial
              color="#7df9ff"
              emissive="#38bdf8"
              emissiveIntensity={1.9}
              roughness={0.2}
              metalness={0.5}
              toneMapped={false}
            />
          </mesh>
          <sprite scale={[2.1, 2.1, 1]}>
            <spriteMaterial
              map={glowTex}
              color="#00e5ff"
              transparent
              opacity={0.35}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              toneMapped={false}
            />
          </sprite>
        </group>
      ))}

      {/* Pooled smooth aerodynamic ogive homing missiles */}
      {MISSILE_SLOTS.map((idx) => (
        <group
          key={`missile-${idx}`}
          ref={(node) => {
            missileRefs.current[idx] = node;
          }}
          visible={false}
        >
          <mesh geometry={geos.missileBody}>
            <meshStandardMaterial color="#e2e8f0" roughness={0.18} metalness={0.82} />
          </mesh>
          <mesh geometry={geos.missileCollar} position={[0, 0, -0.78]}>
            <meshStandardMaterial
              color="#ef4444"
              emissive="#ef4444"
              emissiveIntensity={2.4}
              toneMapped={false}
            />
          </mesh>
          {[0, 1, 2, 3].map((f) => (
            <mesh
              key={f}
              geometry={geos.missileFin}
              position={[0, 0, 0.52]}
              rotation={[0, 0, (f * Math.PI) / 2]}
            >
              <meshStandardMaterial color="#dc2626" roughness={0.32} metalness={0.55} />
            </mesh>
          ))}
          <mesh geometry={geos.missilePlume} position={[0, 0, 0.88]}>
            <meshBasicMaterial
              color="#ffae00"
              map={plasmaTex}
              transparent
              opacity={0.92}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              side={THREE.DoubleSide}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}

      {/* Pooled smooth domed pulse mines */}
      {MINE_SLOTS.map((idx) => (
        <group
          key={`mine-${idx}`}
          ref={(node) => {
            mineRefs.current[idx] = node;
          }}
          visible={false}
        >
          <mesh geometry={geos.mineShell}>
            <meshStandardMaterial color="#1c222b" roughness={0.24} metalness={0.88} />
          </mesh>
          <mesh geometry={geos.mineRim} position={[0, 0.16, 0]}>
            <meshStandardMaterial
              color="#ef4444"
              emissive="#ef4444"
              emissiveIntensity={2.0}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0, 0.24, 0]}>
            <sphereGeometry args={[0.28, 20, 14]} />
            <meshStandardMaterial
              color="#fde047"
              emissive="#facc15"
              emissiveIntensity={2.4}
              toneMapped={false}
            />
          </mesh>
          <mesh
            ref={(node) => {
              mineRingRefs.current[idx] = node;
            }}
            position={[0, 0.02, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            material={minePulseMat}
          >
            <planeGeometry args={[4.2, 4.2]} />
          </mesh>
        </group>
      ))}

      {/* Smooth circular precision 3D missile lock-on reticle */}
      <group ref={reticleRef} visible={false}>
        {[0, 1, 2, 3].map((k) => (
          <mesh key={k} geometry={geos.reticleArc} rotation={[0, 0, (k * Math.PI) / 2]}>
            <meshBasicMaterial
              color="#ef4444"
              transparent
              opacity={0.95}
              depthTest={false}
              side={THREE.DoubleSide}
              toneMapped={false}
            />
          </mesh>
        ))}
        <mesh geometry={geos.reticleInner}>
          <meshBasicMaterial
            color="#fde047"
            transparent
            opacity={0.9}
            depthTest={false}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}
