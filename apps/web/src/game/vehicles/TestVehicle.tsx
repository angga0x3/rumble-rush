"use client";

import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  CuboidCollider,
  RigidBody,
  useBeforePhysicsStep,
  useRapier,
  type CollisionEnterPayload,
  type RapierRigidBody,
} from "@react-three/rapier";
import * as THREE from "three";
import { PHYSICS_CONFIG, getVehicleById } from "@rumble-rush/shared";
import { inputManager } from "@/game/engine/InputManager";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import { useGameStore } from "@/stores/useGameStore";
import { VehicleChassis } from "./VehicleChassis";
import { ShieldDome } from "@/game/combat/ShieldDome";

const WHEEL_POSITIONS: ReadonlyArray<{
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

// Reusable math scratchpad to avoid heap allocations in the 60+ FPS frame loop
const scratchQuat = new THREE.Quaternion();
const scratchEuler = new THREE.Euler(0, 0, 0, "YXZ");
const resetQuat = new THREE.Quaternion();
const UP_AXIS = new THREE.Vector3(0, 1, 0);
const COLOR_TIER_1 = new THREE.Color("#ffae00");
const COLOR_TIER_2 = new THREE.Color("#00f0ff");
const COLOR_DEFAULT = new THREE.Color("#00e5ff");

interface WheelMeshProps {
  isFront: boolean;
  side: -1 | 1;
  rimColor: string;
  isHeavy: boolean;
  spinRef: (node: THREE.Group | null) => void;
}

function StylizedWheel({ isFront, side, rimColor, isHeavy, spinRef }: WheelMeshProps) {
  const scale = isHeavy ? 1.09 : 1;
  const radius = (isFront ? 0.42 : 0.45) * scale;
  const width = (isFront ? 0.34 : 0.4) * scale;
  return (
    <group ref={spinRef}>
      <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[radius, radius, width, 18]} />
        <meshStandardMaterial color="#14171c" roughness={0.86} metalness={0.08} />
      </mesh>
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[radius * 0.62, radius * 0.62, width + 0.02, 12]} />
        <meshStandardMaterial color="#3a4350" roughness={0.32} metalness={0.82} />
      </mesh>
      <mesh>
        <boxGeometry args={[width + 0.035, radius * 1.05, 0.085]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.28} metalness={0.85} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <boxGeometry args={[width + 0.035, radius * 1.05, 0.085]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.28} metalness={0.85} />
      </mesh>
      <mesh rotation={[0, Math.PI / 2, 0]} position={[side * (width * 0.51), 0, 0]}>
        <torusGeometry args={[radius * 0.66, 0.024, 6, 18]} />
        <meshStandardMaterial
          color={rimColor}
          emissive={rimColor}
          emissiveIntensity={1.6}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

/**
 * Player vehicle driven by a Rapier dynamic RigidBody with downward raycast ground check
 * and collision contact reporting. Physics math executes inside `simulationRuntime`.
 */
export function TestVehicle() {
  const { rapier } = useRapier();
  const bodyRef = useRef<RapierRigidBody | null>(null);
  const chassisRef = useRef<THREE.Group | null>(null);
  const frontLeftPivotRef = useRef<THREE.Group | null>(null);
  const frontRightPivotRef = useRef<THREE.Group | null>(null);
  const wheelRefs = useRef<Array<THREE.Group | null>>([null, null, null, null]);
  const flameLeftRef = useRef<THREE.Mesh | null>(null);
  const flameRightRef = useRef<THREE.Mesh | null>(null);
  const brakeMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const emissiveTrimRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const rayRef = useRef<InstanceType<typeof rapier.Ray> | null>(null);

  const selectedVehicleId = useGameStore((s) => s.selectedVehicleId);
  const setSceneReady = useGameStore((s) => s.setSceneReady);
  const vehicleStats = getVehicleById(selectedVehicleId);
  const [spawn] = useState(() => simulationRuntime.getMenuSpawnTransform());

  useEffect(() => {
    rayRef.current = new rapier.Ray({ x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 });
    setSceneReady(true);
    return () => setSceneReady(false);
  }, [rapier, setSceneReady]);

  const handleCollisionEnter = (payload: CollisionEnterPayload) => {
    const otherName = payload.other.rigidBodyObject?.name;
    if (otherName !== "track-barriers") return;
    const speed = Math.hypot(simulationRuntime.vehicle.vx, simulationRuntime.vehicle.vz);
    simulationRuntime.onWallImpact(speed);
  };

  // Fixed 60 Hz physics lockstep so player, AI, collisions, and race timer share one clock at any FPS
  useBeforePhysicsStep((physicsWorld) => {
    const body = bodyRef.current;
    if (!body) return;

    const teleport = simulationRuntime.consumeTeleport();
    if (teleport) {
      resetQuat.setFromAxisAngle(UP_AXIS, teleport.yaw);
      body.setTranslation(
        { x: teleport.position[0], y: teleport.position[1], z: teleport.position[2] },
        true,
      );
      body.setRotation({ x: resetQuat.x, y: resetQuat.y, z: resetQuat.z, w: resetQuat.w }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }

    const t = body.translation();
    const r = body.rotation();
    const v = body.linvel();

    scratchQuat.set(r.x, r.y, r.z, r.w);
    scratchEuler.setFromQuaternion(scratchQuat, "YXZ");

    // True Rapier downward raycast ignoring sensors and the vehicle's own rigid body
    let isGrounded = t.y <= 0.28;
    const ray = rayRef.current;
    if (ray) {
      ray.origin.x = t.x;
      ray.origin.y = t.y + 0.55;
      ray.origin.z = t.z;
      const hit = physicsWorld.castRay(
        ray,
        0.78,
        true,
        rapier.QueryFilterFlags.EXCLUDE_SENSORS,
        undefined,
        undefined,
        body,
      );
      if (hit !== null) {
        isGrounded = true;
      }
    }

    const step = simulationRuntime.stepVehicle(
      {
        x: t.x,
        y: t.y,
        z: t.z,
        vx: v.x,
        vy: v.y,
        vz: v.z,
        yaw: scratchEuler.y,
        isGrounded,
      },
      PHYSICS_CONFIG.fixedTimeStep,
    );

    if (step.correctedX !== null && step.correctedZ !== null) {
      body.setTranslation({ x: step.correctedX, y: t.y, z: step.correctedZ }, true);
    }
    body.setLinvel({ x: step.vx, y: step.vy, z: step.vz }, true);
    body.setAngvel({ x: 0, y: step.yawVelocity, z: 0 }, true);
  });

  useFrame((state) => {
    const veh = simulationRuntime.vehicle;
    const isWrecked = veh.wreckTimer > 0;

    // Suspension roll, pitch, landing dip, wreck tilt, and respawn blink
    if (chassisRef.current) {
      const airPitch = veh.isGrounded ? 0 : Math.max(-0.26, Math.min(0.28, veh.vy * 0.025));
      const landingDip = -veh.landingImpulse * 0.14;
      chassisRef.current.position.y = isWrecked ? -0.06 : landingDip;
      chassisRef.current.rotation.z = isWrecked ? 0.16 : veh.bodyRollRad;
      chassisRef.current.rotation.x = isWrecked ? 0.08 : veh.bodyPitchRad + airPitch;
      chassisRef.current.visible =
        veh.invulnerableTimer > 0 ? Math.floor(state.clock.elapsedTime * 14) % 2 === 0 : true;
    }

    if (frontLeftPivotRef.current) frontLeftPivotRef.current.rotation.y = veh.steerVisual;
    if (frontRightPivotRef.current) frontRightPivotRef.current.rotation.y = veh.steerVisual;
    for (let i = 0; i < 4; i++) {
      const wheel = wheelRefs.current[i];
      if (wheel) wheel.rotation.x = -veh.wheelSpinRad;
    }

    // Reactive nitro & mini-turbo thruster flames
    const flicker = 0.88 + Math.sin(state.clock.elapsedTime * 58) * 0.15;
    const isPadOrMini = veh.padBoostRemaining > 0 || veh.miniTurboRemaining > 0;
    const boostScaleZ = veh.isBoosting
      ? (isPadOrMini ? 2.35 : 1.85) * flicker
      : veh.forwardSpeed > 6
        ? 0.32 * flicker
        : 0.01;
    const boostScaleXY = veh.isBoosting ? (isPadOrMini ? 1.3 : 1.12) : 0.62;
    const flameColor =
      veh.driftTier === 2 || veh.padBoostRemaining > 0
        ? COLOR_TIER_2
        : veh.driftTier === 1
          ? COLOR_TIER_1
          : COLOR_DEFAULT.set(simulationRuntime.stats.livery.emissive);

    if (flameLeftRef.current) {
      flameLeftRef.current.visible = boostScaleZ > 0.05;
      flameLeftRef.current.scale.set(boostScaleXY, boostScaleXY, boostScaleZ);
      (flameLeftRef.current.material as THREE.MeshBasicMaterial).color.copy(flameColor);
    }
    if (flameRightRef.current) {
      flameRightRef.current.visible = boostScaleZ > 0.05;
      flameRightRef.current.scale.set(boostScaleXY, boostScaleXY, boostScaleZ);
      (flameRightRef.current.material as THREE.MeshBasicMaterial).color.copy(flameColor);
    }

    // Pulse emissive trim smoothly when drift mini-turbo reaches tier 1/2
    if (emissiveTrimRef.current) {
      if (veh.driftTier === 2) {
        emissiveTrimRef.current.emissive.copy(COLOR_TIER_2);
        emissiveTrimRef.current.emissiveIntensity = 3.2;
      } else if (veh.driftTier === 1) {
        emissiveTrimRef.current.emissive.copy(COLOR_TIER_1);
        emissiveTrimRef.current.emissiveIntensity = 2.6;
      } else {
        emissiveTrimRef.current.emissive.copy(
          COLOR_DEFAULT.set(simulationRuntime.stats.livery.emissive),
        );
        emissiveTrimRef.current.emissiveIntensity = veh.isBoosting ? 2.8 : 1.7;
      }
    }

    if (brakeMatRef.current) {
      const input = inputManager.sample();
      brakeMatRef.current.emissiveIntensity = input.throttle < -0.05 || veh.isDrifting ? 4.0 : 1.6;
    }
  });

  const isHeavy = selectedVehicleId === "mk-07-titan";

  return (
    <RigidBody
      ref={bodyRef}
      name="player-vehicle"
      type="dynamic"
      colliders={false}
      position={spawn.position}
      rotation={[0, spawn.yaw, 0]}
      enabledRotations={[false, true, false]}
      linearDamping={0.18}
      angularDamping={4.5}
      onCollisionEnter={handleCollisionEnter}
      ccd
    >
      <CuboidCollider
        args={[isHeavy ? 1.18 : 1.1, 0.56, 2.38]}
        position={[0, 0.58, 0]}
        friction={0}
        restitution={0.22}
        mass={vehicleStats.mass}
      />

      <group ref={chassisRef}>
        <VehicleChassis
          vehicleId={selectedVehicleId}
          flameLeftRef={flameLeftRef}
          flameRightRef={flameRightRef}
          brakeMatRef={brakeMatRef}
          emissiveTrimRef={emissiveTrimRef}
        />
        <ShieldDome
          getState={() => ({
            remaining: simulationRuntime.vehicle.shieldTimer,
            flash: simulationRuntime.vehicle.shieldFlashTimer,
          })}
          scale={isHeavy ? [2.0, 1.48, 3.25] : [1.85, 1.35, 3.1]}
        />
      </group>

      {WHEEL_POSITIONS.map((w, idx) =>
        w.isFront ? (
          <group
            key={w.id}
            ref={w.id === "fl" ? frontLeftPivotRef : frontRightPivotRef}
            position={w.pos}
          >
            <StylizedWheel
              isFront
              side={w.side}
              rimColor={vehicleStats.livery.emissive}
              isHeavy={isHeavy}
              spinRef={(node) => {
                wheelRefs.current[idx] = node;
              }}
            />
          </group>
        ) : (
          <group key={w.id} position={w.pos}>
            <StylizedWheel
              isFront={false}
              side={w.side}
              rimColor={vehicleStats.livery.emissive}
              isHeavy={isHeavy}
              spinRef={(node) => {
                wheelRefs.current[idx] = node;
              }}
            />
          </group>
        ),
      )}
    </RigidBody>
  );
}
