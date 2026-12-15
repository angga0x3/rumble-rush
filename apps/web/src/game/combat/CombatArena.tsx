"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { COMBAT_CONFIG } from "@rumble-rush/shared";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import { useGameStore } from "@/stores/useGameStore";

const MISSILE_SLOTS = Array.from({ length: COMBAT_CONFIG.maxActiveMissiles }, (_, i) => i);
const MINE_SLOTS = Array.from({ length: COMBAT_CONFIG.maxActiveMines }, (_, i) => i);

/**
 * Renders all Sprint 4 3D combat entities directly from `simulationRuntime` mutable pools
 * with zero per-frame React re-renders:
 *  - 18 floating rotating pickup crystals (6 zones × 3 pads) with respawn pop-in animation
 *  - 12 pooled homing missiles with glowing exhaust cones
 *  - 24 pooled pulse mines with pulsing hazard ground rings
 *  - 3D rotating lock-on reticle hovering above the player's locked missile target
 */
export function CombatArena() {
  const phase = useGameStore((s) => s.phase);
  const soloMode = useGameStore((s) => s.soloMode);
  const isOnline = useGameStore((s) => s.isOnline);

  const pickupRefs = useRef<Array<THREE.Group | null>>([]);
  const pickupInnerRefs = useRef<Array<THREE.Mesh | null>>([]);
  const missileRefs = useRef<Array<THREE.Group | null>>([]);
  const mineRefs = useRef<Array<THREE.Group | null>>([]);
  const mineRingRefs = useRef<Array<THREE.Mesh | null>>([]);
  const reticleRef = useRef<THREE.Group | null>(null);

  const pickups = simulationRuntime.pickups;

  useFrame((state, delta) => {
    if (isOnline || phase === "menu" || phase === "lobby" || soloMode !== "race") return;
    const t = state.clock.elapsedTime;
    const dt = Math.min(delta, 0.05);

    // 1. Animate 18 pickup crystals
    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i]!;
      const group = pickupRefs.current[i];
      if (!group) continue;
      const targetScale = p.active ? 1 : 0.001;
      const nextScale = THREE.MathUtils.lerp(group.scale.x, targetScale, 1 - Math.exp(-14 * dt));
      group.visible = nextScale > 0.02;
      group.scale.setScalar(nextScale);
      if (group.visible) {
        group.position.set(p.position[0], 1.28 + Math.sin(t * 3.1 + i * 0.7) * 0.22, p.position[2]);
        group.rotation.y = t * 1.9 + i * 0.45;
        const inner = pickupInnerRefs.current[i];
        if (inner) {
          inner.rotation.y = -t * 3.4;
          inner.rotation.x = t * 2.2;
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
        group.rotation.set(0, m.yaw, t * 12);
      }
    }

    // 3. Update pooled pulse mines & hazard rings
    const mines = simulationRuntime.mines;
    for (let i = 0; i < mines.length; i++) {
      const mine = mines[i]!;
      const group = mineRefs.current[i];
      if (!group) continue;
      group.visible = mine.active;
      if (mine.active) {
        group.position.set(mine.x, 0.14, mine.z);
        const ring = mineRingRefs.current[i];
        if (ring) {
          const pulseFreq = mine.armed ? 6.5 : 2.2;
          const pulse = 0.65 + 0.42 * (0.5 + 0.5 * Math.sin(t * pulseFreq + i));
          ring.scale.setScalar(pulse * (mine.armed ? 1 : 0.55));
        }
      }
    }

    // 4. Update 3D lock-on diamond reticle over targeted rival when player holds a missile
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
        const lockPulse = 1 + Math.sin(t * 16) * 0.12;
        reticle.position.set(targetAi.position[0], 1.45, targetAi.position[2]);
        reticle.lookAt(state.camera.position);
        reticle.rotateZ(t * 3.5);
        reticle.scale.setScalar(lockPulse);
      }
    }
  });

  if (isOnline || phase === "menu" || phase === "lobby" || soloMode !== "race") return null;

  return (
    <group>
      {/* Floating pickup power-up crystals */}
      {pickups.map((pad, idx) => (
        <group
          key={pad.id}
          ref={(node) => {
            pickupRefs.current[idx] = node;
          }}
          position={[pad.position[0], 1.28, pad.position[2]]}
        >
          <mesh>
            <octahedronGeometry args={[0.78, 0]} />
            <meshBasicMaterial
              color="#00e5ff"
              wireframe
              transparent
              opacity={0.9}
              toneMapped={false}
            />
          </mesh>
          <mesh
            ref={(node) => {
              pickupInnerRefs.current[idx] = node;
            }}
          >
            <octahedronGeometry args={[0.42, 0]} />
            <meshBasicMaterial color="#ffbe0b" toneMapped={false} />
          </mesh>
        </group>
      ))}

      {/* Pooled homing missiles (local -Z is nose forward) */}
      {MISSILE_SLOTS.map((idx) => (
        <group
          key={`missile-${idx}`}
          ref={(node) => {
            missileRefs.current[idx] = node;
          }}
          visible={false}
        >
          {/* Body cylinder */}
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.16, 0.18, 1.55, 8]} />
            <meshStandardMaterial color="#f1f5f9" roughness={0.25} metalness={0.65} />
          </mesh>
          {/* Crimson warhead cone */}
          <mesh position={[0, 0, -1.02]} rotation={[-Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.17, 0.56, 8]} />
            <meshBasicMaterial color="#ef4444" toneMapped={false} />
          </mesh>
          {/* Stabilizer tail fins */}
          <mesh position={[0, 0, 0.58]}>
            <boxGeometry args={[0.72, 0.05, 0.36]} />
            <meshStandardMaterial color="#ef4444" roughness={0.4} />
          </mesh>
          <mesh position={[0, 0, 0.58]}>
            <boxGeometry args={[0.05, 0.72, 0.36]} />
            <meshStandardMaterial color="#ef4444" roughness={0.4} />
          </mesh>
          {/* Glowing thruster plume */}
          <mesh position={[0, 0, 1.08]} rotation={[Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.16, 0.7, 6]} />
            <meshBasicMaterial color="#ffae00" toneMapped={false} />
          </mesh>
        </group>
      ))}

      {/* Pooled pulse mines */}
      {MINE_SLOTS.map((idx) => (
        <group
          key={`mine-${idx}`}
          ref={(node) => {
            mineRefs.current[idx] = node;
          }}
          visible={false}
        >
          <mesh>
            <cylinderGeometry args={[0.72, 0.88, 0.28, 10]} />
            <meshStandardMaterial color="#18181b" roughness={0.35} metalness={0.8} />
          </mesh>
          <mesh position={[0, 0.18, 0]}>
            <sphereGeometry args={[0.3, 10, 8]} />
            <meshBasicMaterial color="#facc15" toneMapped={false} />
          </mesh>
          <mesh
            ref={(node) => {
              mineRingRefs.current[idx] = node;
            }}
            position={[0, -0.05, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
          >
            <ringGeometry args={[1.45, 1.9, 20]} />
            <meshBasicMaterial
              color="#ef4444"
              transparent
              opacity={0.7}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}

      {/* 3D missile target lock-on reticle */}
      <group ref={reticleRef} visible={false}>
        <mesh>
          <ringGeometry args={[1.65, 1.95, 4]} />
          <meshBasicMaterial
            color="#ef4444"
            transparent
            opacity={0.95}
            depthTest={false}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
        <mesh rotation={[0, 0, Math.PI / 4]}>
          <ringGeometry args={[1.15, 1.32, 4]} />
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
