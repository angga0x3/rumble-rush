"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  CuboidCollider,
  RigidBody,
  useBeforePhysicsStep,
  type RapierRigidBody,
} from "@react-three/rapier";
import * as THREE from "three";
import { AI_ROSTER, type AiRacerProfile } from "@rumble-rush/shared";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import { useGameStore } from "@/stores/useGameStore";
import { VehicleChassis } from "./VehicleChassis";
import { ShieldDome } from "@/game/combat/ShieldDome";

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const scratchQuat = new THREE.Quaternion();

const WHEEL_OFFSETS: ReadonlyArray<{ id: string; pos: [number, number, number]; front: boolean }> = [
  { id: "fl", pos: [-1.04, 0.42, -1.42], front: true },
  { id: "fr", pos: [1.04, 0.42, -1.42], front: true },
  { id: "rl", pos: [-1.08, 0.45, 1.38], front: false },
  { id: "rr", pos: [1.08, 0.45, 1.38], front: false },
];

function createNameplateTexture(name: string, accent: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);

  ctx.clearRect(0, 0, 256, 64);
  ctx.fillStyle = "rgba(12, 20, 29, 0.82)";
  ctx.beginPath();
  ctx.roundRect(16, 10, 224, 44, 12);
  ctx.fill();

  // Left accent bar
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(16, 10, 12, 44, [12, 0, 0, 12]);
  ctx.fill();

  ctx.fillStyle = "#f8fafc";
  ctx.font = "italic 800 28px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(name, 134, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface AiRacerMeshProps {
  profile: AiRacerProfile;
  index: number;
}

function AiRacerMesh({ profile, index }: AiRacerMeshProps) {
  const bodyRef = useRef<RapierRigidBody | null>(null);
  const chassisRef = useRef<THREE.Group | null>(null);
  const wheelRefs = useRef<Array<THREE.Mesh | null>>([null, null, null, null]);
  const flameLeftRef = useRef<THREE.Mesh | null>(null);
  const flameRightRef = useRef<THREE.Mesh | null>(null);
  const spriteRef = useRef<THREE.Sprite | null>(null);

  const labelTex = useMemo(
    () => createNameplateTexture(profile.name, profile.livery.accent),
    [profile.name, profile.livery.accent],
  );

  useEffect(() => () => labelTex.dispose(), [labelTex]);

  useBeforePhysicsStep(() => {
    const ai = simulationRuntime.opponents[index];
    const body = bodyRef.current;
    if (!ai || !body) return;

    scratchQuat.setFromAxisAngle(UP_AXIS, ai.yaw);
    body.setNextKinematicTranslation({ x: ai.position[0], y: ai.position[1], z: ai.position[2] });
    body.setNextKinematicRotation({
      x: scratchQuat.x,
      y: scratchQuat.y,
      z: scratchQuat.z,
      w: scratchQuat.w,
    });
  });

  useFrame((state) => {
    const ai = simulationRuntime.opponents[index];
    if (!ai) return;

    const isWrecked = ai.wreckTimer > 0;
    if (chassisRef.current) {
      chassisRef.current.position.y = isWrecked ? -0.06 : 0;
      chassisRef.current.rotation.z = isWrecked ? 0.16 : ai.bodyRollRad;
      chassisRef.current.rotation.x = isWrecked ? 0.08 : 0;
      chassisRef.current.visible =
        ai.invulnerableTimer > 0 ? Math.floor(state.clock.elapsedTime * 14) % 2 === 0 : true;
    }

    for (let i = 0; i < 4; i++) {
      const wheel = wheelRefs.current[i];
      if (wheel) wheel.rotation.x = -ai.wheelSpinRad;
    }

    const flicker = 0.88 + Math.sin(state.clock.elapsedTime * 52 + index) * 0.14;
    const flameZ =
      !isWrecked && ai.isBoosting
        ? 1.75 * flicker
        : !isWrecked && ai.forwardSpeed > 12
          ? 0.25 * flicker
          : 0.01;
    if (flameLeftRef.current) {
      flameLeftRef.current.visible = flameZ > 0.05;
      flameLeftRef.current.scale.set(ai.isBoosting ? 1.1 : 0.6, ai.isBoosting ? 1.1 : 0.6, flameZ);
    }
    if (flameRightRef.current) {
      flameRightRef.current.visible = flameZ > 0.05;
      flameRightRef.current.scale.set(ai.isBoosting ? 1.1 : 0.6, ai.isBoosting ? 1.1 : 0.6, flameZ);
    }

    // Show crisp floating nameplate only when reasonably close to player
    if (spriteRef.current) {
      const [px, , pz] = simulationRuntime.vehicle.position;
      const dist = Math.hypot(ai.position[0] - px, ai.position[2] - pz);
      spriteRef.current.visible = !isWrecked && dist > 4 && dist < 85;
    }
  });

  const isHeavy = profile.vehicleId === "mk-07-titan";
  const [initialPose] = useState<{ pos: [number, number, number]; yaw: number }>(() => {
    const initialAi = simulationRuntime.opponents[index];
    return initialAi
      ? {
          pos: [initialAi.position[0], initialAi.position[1], initialAi.position[2]],
          yaw: initialAi.yaw,
        }
      : { pos: [0, -50, 0], yaw: 0 };
  });

  return (
    <RigidBody
      ref={bodyRef}
      name={profile.id}
      type="kinematicPosition"
      colliders={false}
      position={initialPose.pos}
      rotation={[0, initialPose.yaw, 0]}
    >
      {/* Sensor collider exposes AI bounds in PHY wireframe debug and Sprint 4 combat sensors */}
      <CuboidCollider
        sensor
        args={[isHeavy ? 1.18 : 1.1, 0.56, 2.38]}
        position={[0, 0.58, 0]}
      />

      <group ref={chassisRef}>
        <VehicleChassis
          vehicleId={profile.vehicleId}
          liveryOverride={profile.livery}
          flameLeftRef={flameLeftRef}
          flameRightRef={flameRightRef}
        />
        <ShieldDome
          getState={() => {
            const ai = simulationRuntime.opponents[index];
            return ai
              ? { remaining: ai.shieldTimer, flash: ai.shieldFlashTimer }
              : { remaining: 0, flash: 0 };
          }}
          scale={isHeavy ? [2.0, 1.48, 3.25] : [1.85, 1.35, 3.1]}
        />
      </group>

      {WHEEL_OFFSETS.map((w, i) => {
        const radius = (w.front ? 0.42 : 0.45) * (isHeavy ? 1.09 : 1);
        const width = (w.front ? 0.34 : 0.4) * (isHeavy ? 1.09 : 1);
        return (
          <mesh
            key={w.id}
            ref={(node) => {
              wheelRefs.current[i] = node;
            }}
            position={w.pos}
            rotation={[0, 0, Math.PI / 2]}
          >
            <cylinderGeometry args={[radius, radius, width, 12]} />
            <meshStandardMaterial color="#14171c" roughness={0.86} metalness={0.1} />
          </mesh>
        );
      })}

      <sprite ref={spriteRef} position={[0, isHeavy ? 2.55 : 2.3, 0]} scale={[3.4, 0.85, 1]}>
        <spriteMaterial map={labelTex} transparent depthTest={false} />
      </sprite>
    </RigidBody>
  );
}

/**
 * Renders the 7 AI opponent vehicles during Race mode, reading directly from
 * `simulationRuntime.opponents` with zero per-frame React re-renders.
 */
export function AiRacers() {
  const phase = useGameStore((s) => s.phase);
  const soloMode = useGameStore((s) => s.soloMode);
  const isOnline = useGameStore((s) => s.isOnline);

  if (isOnline || phase === "menu" || phase === "lobby" || soloMode !== "race") return null;

  return (
    <group>
      {AI_ROSTER.map((profile, idx) => (
        <AiRacerMesh key={profile.id} profile={profile} index={idx} />
      ))}
    </group>
  );
}
