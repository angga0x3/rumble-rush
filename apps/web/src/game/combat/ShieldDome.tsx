"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

interface ShieldDomeProps {
  /** Reads remaining shield seconds and hit-flash timer directly from mutable runtime state. */
  getState: () => { remaining: number; flash: number };
  scale?: [number, number, number];
}

/**
 * Smooth Fresnel + animated energy-wave Aegis Shield dome attached directly to a vehicle chassis.
 * Replaces faceted wireframe spheres with a high-segment curved energy field that stays crisp
 * around the car interior and flashes brightly on impact.
 */
export function ShieldDome({ getState, scale = [1.85, 1.35, 3.1] }: ShieldDomeProps) {
  const groupRef = useRef<THREE.Group | null>(null);

  const shaderMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.FrontSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0 },
          uFlash: { value: 0 },
          uBaseColor: { value: new THREE.Color("#10b981") },
          uRimColor: { value: new THREE.Color("#5eead4") },
          uFlashColor: { value: new THREE.Color("#ecfdf5") },
        },
        vertexShader: `
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          varying vec3 vLocalPos;
          void main() {
            vLocalPos = normalize(position);
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vNormalView = normalize(normalMatrix * normal);
            vViewDir = normalize(-mvPos.xyz);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uOpacity;
          uniform float uFlash;
          uniform vec3 uBaseColor;
          uniform vec3 uRimColor;
          uniform vec3 uFlashColor;
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          varying vec3 vLocalPos;

          void main() {
            float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
            float fresnel = pow(1.0 - ndotv, 2.35);

            // Smooth flowing hexagonal/harmonic energy ripples across the dome surface
            float wave1 = sin(vLocalPos.y * 18.0 - uTime * 5.2) * 0.5 + 0.5;
            float wave2 = sin((vLocalPos.x * 14.0 + vLocalPos.z * 14.0) + uTime * 3.4) * 0.5 + 0.5;
            float lattice = smoothstep(0.68, 0.96, wave1 * 0.55 + wave2 * 0.45);
            float scanBand = pow(0.5 + 0.5 * sin(vLocalPos.y * 8.0 - uTime * 6.5), 6.0);

            vec3 col = mix(uBaseColor, uRimColor, fresnel * 0.85 + scanBand * 0.35);
            col = mix(col, uFlashColor, uFlash * 0.78);

            float alpha = (0.08 + fresnel * 0.78 + lattice * 0.14 + scanBand * 0.12 + uFlash * 0.45) * uOpacity;
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
          }
        `,
      }),
    [],
  );

  const shaderMatRef = useRef<THREE.ShaderMaterial | null>(null);

  useEffect(() => {
    shaderMatRef.current = shaderMat;
    return () => {
      shaderMatRef.current = null;
      shaderMat.dispose();
    };
  }, [shaderMat]);

  useFrame((state) => {
    const group = groupRef.current;
    const mat = shaderMatRef.current;
    if (!group || !mat) return;

    const { remaining, flash } = getState();
    const active = remaining > 0;
    group.visible = active;
    if (!active) return;

    const t = state.clock.elapsedTime;
    const expireBlink = remaining < 1.1 ? 0.5 + 0.5 * Math.sin(t * 28) : 1;
    const pulse = 1 + Math.sin(t * 6.2) * 0.02 + (flash > 0 ? 0.065 : 0);
    group.scale.set(scale[0] * pulse, scale[1] * pulse, scale[2] * pulse);

    mat.uniforms.uTime!.value = t;
    mat.uniforms.uOpacity!.value = expireBlink;
    mat.uniforms.uFlash!.value = Math.min(1, flash * 2.4);
  });

  return (
    <group ref={groupRef} visible={false} position={[0, 0.78, 0]}>
      <mesh material={shaderMat}>
        <sphereGeometry args={[1, 24, 16]} />
      </mesh>
    </group>
  );
}
