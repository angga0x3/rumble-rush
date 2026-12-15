"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { getVehicleById, type VehicleId } from "@rumble-rush/shared";
import { sampleInterpolatedPose } from "@rumble-rush/game-logic";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import { useGameStore } from "@/stores/useGameStore";
import { VehicleChassis } from "./VehicleChassis";

const INTERPOLATION_DELAY_MS = 100;

const WHEEL_OFFSETS: ReadonlyArray<{ id: string; pos: [number, number, number]; front: boolean }> = [
  { id: "fl", pos: [-1.04, 0.42, -1.42], front: true },
  { id: "fr", pos: [1.04, 0.42, -1.42], front: true },
  { id: "rl", pos: [-1.08, 0.45, 1.38], front: false },
  { id: "rr", pos: [1.08, 0.45, 1.38], front: false },
];

function createRemoteNameplate(name: string, accent: string, isBot: boolean): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 288;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);

  ctx.clearRect(0, 0, 288, 64);
  ctx.fillStyle = "rgba(12, 20, 29, 0.86)";
  ctx.beginPath();
  ctx.roundRect(12, 10, 264, 44, 12);
  ctx.fill();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(12, 10, 12, 44, [12, 0, 0, 12]);
  ctx.fill();

  ctx.fillStyle = isBot ? "#cbd5e1" : "#ffffff";
  ctx.font = "italic 800 26px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(isBot ? `${name} · AI` : name, 148, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface RemoteRacerMeshProps {
  sessionId: string;
  name: string;
  vehicleId: VehicleId;
  accentColor: string;
  isBot: boolean;
}

function RemoteRacerMesh({
  sessionId,
  name,
  vehicleId,
  accentColor,
  isBot,
}: RemoteRacerMeshProps) {
  const rootRef = useRef<THREE.Group | null>(null);
  const chassisRef = useRef<THREE.Group | null>(null);
  const wheelRefs = useRef<Array<THREE.Mesh | null>>([null, null, null, null]);
  const flameLeftRef = useRef<THREE.Mesh | null>(null);
  const flameRightRef = useRef<THREE.Mesh | null>(null);
  const spriteRef = useRef<THREE.Sprite | null>(null);
  const spinRef = useRef(0);

  const livery = useMemo(() => {
    const base = getVehicleById(vehicleId).livery;
    return {
      ...base,
      accent: accentColor,
      emissive: accentColor,
    };
  }, [vehicleId, accentColor]);

  const labelTex = useMemo(
    () => createRemoteNameplate(name, accentColor, isBot),
    [name, accentColor, isBot],
  );
  useEffect(() => () => labelTex.dispose(), [labelTex]);

  useFrame((state, delta) => {
    const remote = simulationRuntime.remoteRacers.get(sessionId);
    const root = rootRef.current;
    if (!remote || !root) return;

    const renderTimeMs = performance.now() - INTERPOLATION_DELAY_MS;
    const pose = sampleInterpolatedPose(remote.buffer, renderTimeMs, 120);
    if (!pose) {
      root.visible = false;
      return;
    }

    root.visible = true;
    root.position.set(pose.x, pose.y, pose.z);
    root.rotation.set(0, pose.yaw, 0);

    if (chassisRef.current) {
      chassisRef.current.position.y = pose.isWrecked ? -0.06 : 0;
      chassisRef.current.rotation.z = pose.isWrecked ? 0.16 : -pose.steerVisual * 0.14;
      chassisRef.current.visible = pose.isInvulnerable
        ? Math.floor(state.clock.elapsedTime * 14) % 2 === 0
        : true;
    }

    spinRef.current += (pose.speed / 0.43) * Math.min(delta, 0.05);
    for (let i = 0; i < 4; i++) {
      const wheel = wheelRefs.current[i];
      if (wheel) wheel.rotation.x = -spinRef.current;
    }

    const flicker = 0.88 + Math.sin(state.clock.elapsedTime * 52) * 0.14;
    const flameZ = !pose.isWrecked && pose.isBoosting ? 1.8 * flicker : !pose.isWrecked && pose.speed > 10 ? 0.25 * flicker : 0.01;
    if (flameLeftRef.current) {
      flameLeftRef.current.visible = flameZ > 0.05;
      flameLeftRef.current.scale.set(pose.isBoosting ? 1.1 : 0.6, pose.isBoosting ? 1.1 : 0.6, flameZ);
    }
    if (flameRightRef.current) {
      flameRightRef.current.visible = flameZ > 0.05;
      flameRightRef.current.scale.set(pose.isBoosting ? 1.1 : 0.6, pose.isBoosting ? 1.1 : 0.6, flameZ);
    }

    if (spriteRef.current) {
      const [px, , pz] = simulationRuntime.vehicle.position;
      const dist = Math.hypot(pose.x - px, pose.z - pz);
      spriteRef.current.visible = !pose.isWrecked && dist > 3 && dist < 110;
    }
  });

  const isHeavy = vehicleId === "mk-07-titan";

  return (
    <group ref={rootRef} visible={false}>
      <group ref={chassisRef}>
        <VehicleChassis
          vehicleId={vehicleId}
          liveryOverride={livery}
          flameLeftRef={flameLeftRef}
          flameRightRef={flameRightRef}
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
      <sprite ref={spriteRef} position={[0, isHeavy ? 2.6 : 2.35, 0]} scale={[3.8, 0.85, 1]}>
        <spriteMaterial map={labelTex} transparent depthTest={false} />
      </sprite>
    </group>
  );
}

/**
 * Renders smoothly interpolated remote human players (and server-simulated AI bots)
 * during Online multiplayer races, reading directly from `simulationRuntime.remoteRacers`.
 */
export function RemoteRacers() {
  const phase = useGameStore((s) => s.phase);
  const isOnline = useGameStore((s) => s.isOnline);
  const remoteRoster = useGameStore((s) => s.remoteRoster);

  if (!isOnline || (phase !== "countdown" && phase !== "racing" && phase !== "finished")) {
    return null;
  }

  return (
    <group>
      {remoteRoster.map((r) => (
        <RemoteRacerMesh
          key={r.sessionId}
          sessionId={r.sessionId}
          name={r.name}
          vehicleId={r.vehicleId}
          accentColor={r.accentColor}
          isBot={r.isBot}
        />
      ))}
    </group>
  );
}
