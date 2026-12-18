"use client";

import { useMemo } from "react";
import * as THREE from "three";
import { getTireTreadTexture } from "@/game/effects/vfxTextures";

interface WheelGeoBundle {
  tire: THREE.BufferGeometry;
  alloyAssembly: THREE.BufferGeometry;
  neonRing: THREE.BufferGeometry;
}

const wheelGeoCache = new Map<string, WheelGeoBundle>();

/**
 * Lightweight non-indexed BufferGeometry merger for static rigid wheel sub-parts
 * (collapses 7 separate rim/spoke/hub meshes into 1 single draw call per wheel).
 */
function mergeGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position!.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  let offset = 0;

  for (const g of nonIndexed) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute;
    positions.set(pos.array as Float32Array, offset * 3);
    normals.set(norm.array as Float32Array, offset * 3);
    offset += pos.count;
  }

  for (let i = 0; i < nonIndexed.length; i++) {
    if (nonIndexed[i] !== geos[i]) nonIndexed[i]!.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Builds a rounded LatheGeometry racing tire and a single merged concave 5-spoke alloy rim
 * (only 3 draw calls per wheel across all 8 cars on track).
 */
function getWheelGeoBundle(radius: number, width: number, side: -1 | 1): WheelGeoBundle {
  const key = `${radius.toFixed(3)}-${width.toFixed(3)}-${side}`;
  const cached = wheelGeoCache.get(key);
  if (cached) return cached;

  const hw = width * 0.5;
  const innerR = radius * 0.62;
  const rimShoulder = radius * 0.94;

  // Rounded pneumatic tire cross-section (20 smooth radial segments)
  const tirePts: THREE.Vector2[] = [
    new THREE.Vector2(innerR, -hw * 0.84),
    new THREE.Vector2(innerR + (radius - innerR) * 0.36, -hw * 0.98),
    new THREE.Vector2(rimShoulder, -hw),
    new THREE.Vector2(radius * 1.01, 0),
    new THREE.Vector2(rimShoulder, hw),
    new THREE.Vector2(innerR + (radius - innerR) * 0.36, hw * 0.98),
    new THREE.Vector2(innerR, hw * 0.84),
  ];
  const tire = new THREE.LatheGeometry(tirePts, 20);
  tire.rotateZ(Math.PI / 2);
  tire.computeVertexNormals();

  // Concave alloy dish barrel + hub cap + 5 tapered turbine spokes merged into 1 geometry
  const rimPts: THREE.Vector2[] = [
    new THREE.Vector2(innerR * 0.24, -hw * 0.66),
    new THREE.Vector2(innerR * 1.01, -hw * 0.84),
    new THREE.Vector2(innerR * 1.01, hw * 0.84),
    new THREE.Vector2(innerR * 0.82, hw * 0.68),
    new THREE.Vector2(innerR * 0.28, hw * 0.42),
    new THREE.Vector2(0.01, hw * 0.5),
  ];
  const rimDish = new THREE.LatheGeometry(rimPts, 18);
  rimDish.rotateZ(Math.PI / 2);
  if (side > 0) rimDish.rotateY(Math.PI);

  const hubCap = new THREE.CylinderGeometry(innerR * 0.24, innerR * 0.3, width * 0.94, 12);
  hubCap.rotateZ(Math.PI / 2);

  const parts: THREE.BufferGeometry[] = [rimDish, hubCap];
  const spokeLen = innerR * 0.86;
  const outerFaceX = side * (width * 0.39);
  for (let i = 0; i < 5; i++) {
    const spoke = new THREE.CylinderGeometry(0.022, 0.036, spokeLen, 6);
    spoke.translate(0, spokeLen * 0.5, 0);
    spoke.rotateX((i / 5) * Math.PI * 2);
    spoke.translate(outerFaceX, 0, 0);
    parts.push(spoke);
  }

  const alloyAssembly = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());

  // Smooth glowing neon rim accent ring (20 segments)
  const neonRing = new THREE.TorusGeometry(innerR * 1.01, 0.022, 7, 20);
  neonRing.rotateY(Math.PI / 2);
  neonRing.translate(side * (width * 0.46), 0, 0);

  const bundle: WheelGeoBundle = { tire, alloyAssembly, neonRing };
  wheelGeoCache.set(key, bundle);
  return bundle;
}

export interface SmoothWheelProps {
  isFront: boolean;
  side: -1 | 1;
  rimColor: string;
  isHeavy: boolean;
  detailed?: boolean;
  spinRef?: (node: THREE.Group | null) => void;
}

/**
 * Shared smooth rounded 3D racing wheel used across Player, AI, and Online remote vehicles.
 * Merged alloy assembly keeps every wheel to just 3 draw calls with cached BufferGeometries.
 */
export function SmoothWheel({
  isFront,
  side,
  rimColor,
  isHeavy,
  detailed = true,
  spinRef,
}: SmoothWheelProps) {
  const scale = isHeavy ? 1.09 : 1;
  const radius = (isFront ? 0.42 : 0.45) * scale;
  const width = (isFront ? 0.35 : 0.42) * scale;
  const geos = useMemo(() => getWheelGeoBundle(radius, width, side), [radius, width, side]);
  const treadTex = useMemo(() => getTireTreadTexture(), []);

  return (
    <group ref={spinRef}>
      <mesh geometry={geos.tire} castShadow={detailed}>
        <meshStandardMaterial
          color="#161a21"
          roughness={0.82}
          metalness={0.08}
          bumpMap={detailed ? treadTex : null}
          bumpScale={0.025}
        />
      </mesh>
      <mesh geometry={geos.alloyAssembly}>
        <meshStandardMaterial
          color="#b8c4d4"
          roughness={0.24}
          metalness={0.88}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh geometry={geos.neonRing}>
        <meshStandardMaterial
          color={rimColor}
          emissive={rimColor}
          emissiveIntensity={1.65}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}
