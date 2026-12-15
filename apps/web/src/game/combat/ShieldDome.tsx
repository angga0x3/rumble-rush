"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

interface ShieldDomeProps {
  /** Reads remaining shield seconds and hit-flash timer directly from mutable runtime state. */
  getState: () => { remaining: number; flash: number };
  scale?: [number, number, number];
}

/**
 * Lightweight translucent Aegis Shield energy bubble attached directly to a vehicle chassis
 * so it stays pixel-locked during Rapier interpolation with zero React re-renders.
 */
export function ShieldDome({ getState, scale = [1.85, 1.35, 3.1] }: ShieldDomeProps) {
  const groupRef = useRef<THREE.Group | null>(null);
  const shellMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const wireMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const wireMeshRef = useRef<THREE.Mesh | null>(null);

  useFrame((state, delta) => {
    const group = groupRef.current;
    if (!group) return;

    const { remaining, flash } = getState();
    const active = remaining > 0;
    group.visible = active;
    if (!active) return;

    const t = state.clock.elapsedTime;
    const expireBlink = remaining < 1.1 ? 0.55 + 0.45 * Math.sin(t * 28) : 1;
    const pulse = 1 + Math.sin(t * 6.5) * 0.025 + (flash > 0 ? 0.08 : 0);
    group.scale.set(scale[0] * pulse, scale[1] * pulse, scale[2] * pulse);

    if (wireMeshRef.current) {
      wireMeshRef.current.rotation.y += Math.min(delta, 0.05) * 0.85;
    }
    if (shellMatRef.current) {
      shellMatRef.current.opacity = (flash > 0 ? 0.42 : 0.18) * expireBlink;
      shellMatRef.current.color.set(flash > 0 ? "#a7f3d0" : "#10b981");
    }
    if (wireMatRef.current) {
      wireMatRef.current.opacity = (flash > 0 ? 0.85 : 0.42) * expireBlink;
    }
  });

  return (
    <group ref={groupRef} visible={false} position={[0, 0.78, 0]}>
      <mesh>
        <icosahedronGeometry args={[1, 2]} />
        <meshBasicMaterial
          ref={shellMatRef}
          color="#10b981"
          transparent
          opacity={0.18}
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </mesh>
      <mesh ref={wireMeshRef}>
        <icosahedronGeometry args={[1.01, 1]} />
        <meshBasicMaterial
          ref={wireMatRef}
          color="#6ee7b7"
          wireframe
          transparent
          opacity={0.42}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}
