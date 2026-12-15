"use client";

import { useEffect, useMemo, type RefObject } from "react";
import * as THREE from "three";
import { getVehicleById, type VehicleId, type VehicleLivery } from "@rumble-rush/shared";

interface VehicleChassisProps {
  vehicleId: VehicleId;
  liveryOverride?: VehicleLivery;
  flameLeftRef?: RefObject<THREE.Mesh | null>;
  flameRightRef?: RefObject<THREE.Mesh | null>;
  brakeMatRef?: RefObject<THREE.MeshStandardMaterial | null>;
  emissiveTrimRef?: RefObject<THREE.MeshStandardMaterial | null>;
}

/**
 * Helper that extrudes a 2D side-profile shape (nose at +X, tail at -X)
 * centered along width so rotating by +PI/2 around Y points the nose down -Z.
 */
function extrudeCenteredProfile(
  points: ReadonlyArray<[number, number]>,
  width: number,
  bevelSize = 0.08,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const first = points[0]!;
  shape.moveTo(first[0], first[1]);
  for (let i = 1; i < points.length; i++) {
    const p = points[i]!;
    shape.lineTo(p[0], p[1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: bevelSize,
    bevelSize: bevelSize * 0.75,
    bevelSegments: 2,
    curveSegments: 6,
  });
  geo.translate(0, 0, -width * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function buildSculptedGeometries(vehicleId: VehicleId) {
  if (vehicleId === "rs-04-viper") {
    // Low-slung razor hypercar interceptor silhouette
    const hull = extrudeCenteredProfile(
      [
        [-2.25, 0.28],
        [2.28, 0.24],
        [2.44, 0.42],
        [1.92, 0.58],
        [0.85, 0.68],
        [-0.35, 0.72],
        [-1.85, 0.78],
        [-2.26, 0.62],
      ],
      1.68,
      0.08,
    );
    const canopy = extrudeCenteredProfile(
      [
        [-1.18, 0.68],
        [1.08, 0.64],
        [0.32, 1.04],
        [-0.68, 1.02],
      ],
      1.1,
      0.06,
    );
    const sidepod = extrudeCenteredProfile(
      [
        [-1.32, 0.26],
        [1.15, 0.26],
        [0.88, 0.62],
        [-1.18, 0.68],
      ],
      0.26,
      0.04,
    );
    return { hull, canopy, sidepod, canopyColor: "#0c222e" };
  }

  if (vehicleId === "mk-07-titan") {
    // Broad, muscular armored desert combat brawler
    const hull = extrudeCenteredProfile(
      [
        [-2.2, 0.34],
        [2.18, 0.34],
        [2.32, 0.64],
        [1.65, 0.84],
        [0.55, 0.9],
        [-1.95, 0.94],
        [-2.24, 0.74],
      ],
      1.86,
      0.09,
    );
    const canopy = extrudeCenteredProfile(
      [
        [-1.1, 0.88],
        [0.95, 0.86],
        [0.48, 1.32],
        [-0.78, 1.32],
      ],
      1.3,
      0.06,
    );
    const sidepod = extrudeCenteredProfile(
      [
        [-1.45, 0.34],
        [1.35, 0.34],
        [1.18, 0.78],
        [-1.32, 0.82],
      ],
      0.34,
      0.05,
    );
    return { hull, canopy, sidepod, canopyColor: "#142029" };
  }

  // Default: Striker VX-01 balanced GT combat coupe
  const hull = extrudeCenteredProfile(
    [
      [-2.22, 0.3],
      [2.22, 0.28],
      [2.38, 0.48],
      [1.75, 0.68],
      [0.72, 0.78],
      [-0.6, 0.82],
      [-1.95, 0.86],
      [-2.24, 0.66],
    ],
    1.72,
    0.08,
  );
  const canopy = extrudeCenteredProfile(
    [
      [-1.12, 0.76],
      [0.98, 0.72],
      [0.32, 1.18],
      [-0.72, 1.16],
    ],
    1.18,
    0.06,
  );
  const sidepod = extrudeCenteredProfile(
    [
      [-1.3, 0.28],
      [1.2, 0.28],
      [0.96, 0.68],
      [-1.16, 0.74],
    ],
    0.28,
    0.04,
  );
  return { hull, canopy, sidepod, canopyColor: "#0e2430" };
}

/**
 * Sculpted beveled procedural vehicle bodywork supporting all three Sprint 2 classes.
 * Designed as a clean drop-in boundary so external `.glb` meshes can replace it later.
 */
export function VehicleChassis({
  vehicleId,
  liveryOverride,
  flameLeftRef,
  flameRightRef,
  brakeMatRef,
  emissiveTrimRef,
}: VehicleChassisProps) {
  const vehicle = getVehicleById(vehicleId);
  const livery = liveryOverride ?? vehicle.livery;
  const isTitan = vehicleId === "mk-07-titan";
  const isViper = vehicleId === "rs-04-viper";

  const geos = useMemo(() => buildSculptedGeometries(vehicleId), [vehicleId]);

  useEffect(() => {
    return () => {
      geos.hull.dispose();
      geos.canopy.dispose();
      geos.sidepod.dispose();
    };
  }, [geos]);

  const sideOffset = isTitan ? 1.04 : 0.96;
  const wingY = isViper ? 1.02 : isTitan ? 1.24 : 1.16;
  const wingZ = isViper ? 2.1 : 2.04;
  const roofY = isViper ? 1.1 : isTitan ? 1.39 : 1.24;

  return (
    <group>
      {/* Sculpted main beveled fuselage */}
      <mesh geometry={geos.hull} rotation={[0, Math.PI / 2, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={livery.primary} roughness={0.24} metalness={0.42} />
      </mesh>

      {/* Glossy sculpted fighter canopy */}
      <mesh geometry={geos.canopy} rotation={[0, Math.PI / 2, 0]} castShadow>
        <meshStandardMaterial color={geos.canopyColor} roughness={0.08} metalness={0.94} />
      </mesh>

      {/* Sculpted sidepod intakes */}
      <mesh
        geometry={geos.sidepod}
        position={[-sideOffset, 0, 0]}
        rotation={[0, Math.PI / 2, 0]}
        castShadow
      >
        <meshStandardMaterial color={livery.accent} roughness={0.3} metalness={0.32} />
      </mesh>
      <mesh
        geometry={geos.sidepod}
        position={[sideOffset, 0, 0]}
        rotation={[0, Math.PI / 2, 0]}
        castShadow
      >
        <meshStandardMaterial color={livery.accent} roughness={0.3} metalness={0.32} />
      </mesh>

      {/* Shared reactive emissive neon side trim & headlights */}
      <mesh position={[-(sideOffset + 0.16), isTitan ? 0.56 : 0.48, 0.08]}>
        <boxGeometry args={[0.05, 0.08, 1.9]} />
        <meshStandardMaterial
          ref={emissiveTrimRef}
          color={livery.emissive}
          emissive={livery.emissive}
          emissiveIntensity={1.7}
          toneMapped={false}
        />
      </mesh>
      <mesh position={[sideOffset + 0.16, isTitan ? 0.56 : 0.48, 0.08]}>
        <boxGeometry args={[0.05, 0.08, 1.9]} />
        <meshStandardMaterial
          color={livery.emissive}
          emissive={livery.emissive}
          emissiveIntensity={1.7}
          toneMapped={false}
        />
      </mesh>

      {/* Dark carbon undertray & rear diffuser */}
      <mesh position={[0, 0.25, 0]} castShadow receiveShadow>
        <boxGeometry args={[isTitan ? 2.16 : 2.0, 0.14, 4.48]} />
        <meshStandardMaterial color={livery.secondary} roughness={0.65} metalness={0.45} />
      </mesh>
      <mesh position={[0, 0.34, 2.2]}>
        <boxGeometry args={[1.65, 0.22, 0.24]} />
        <meshStandardMaterial color="#11151b" roughness={0.5} metalness={0.65} />
      </mesh>

      {/* Front splitter / bullbar bumper */}
      <mesh position={[0, isTitan ? 0.48 : 0.28, -2.36]} castShadow>
        <boxGeometry args={[isTitan ? 2.28 : 2.12, isTitan ? 0.3 : 0.16, 0.3]} />
        <meshStandardMaterial color={livery.secondary} roughness={0.42} metalness={0.72} />
      </mesh>
      <mesh position={[0, isTitan ? 0.56 : 0.36, -2.49]}>
        <boxGeometry args={[isTitan ? 1.85 : 1.5, 0.06, 0.08]} />
        <meshStandardMaterial color={livery.accent} roughness={0.35} metalness={0.45} />
      </mesh>

      {/* Hood racing stripe */}
      <mesh position={[0, isViper ? 0.65 : isTitan ? 0.87 : 0.74, -1.35]} rotation={[0.14, 0, 0]}>
        <boxGeometry args={[isViper ? 0.32 : 0.46, 0.025, 1.48]} />
        <meshStandardMaterial color={livery.accent} roughness={0.3} metalness={0.28} />
      </mesh>

      {/* Roof weapon hardpoint (class-distinct silhouette, active combat in Sprint 4) */}
      <group position={[0, roofY, 0.22]}>
        <mesh castShadow>
          <boxGeometry args={[isTitan ? 0.92 : isViper ? 0.52 : 0.66, isTitan ? 0.2 : 0.14, 0.72]} />
          <meshStandardMaterial color="#252d3a" roughness={0.34} metalness={0.8} />
        </mesh>
        {isTitan ? (
          <>
            <mesh position={[-0.32, 0.04, -0.36]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.09, 0.09, 0.46, 8]} />
              <meshStandardMaterial color="#475569" roughness={0.3} metalness={0.86} />
            </mesh>
            <mesh position={[0, 0.04, -0.36]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.09, 0.09, 0.46, 8]} />
              <meshStandardMaterial color="#475569" roughness={0.3} metalness={0.86} />
            </mesh>
            <mesh position={[0.32, 0.04, -0.36]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.09, 0.09, 0.46, 8]} />
              <meshStandardMaterial color="#475569" roughness={0.3} metalness={0.86} />
            </mesh>
          </>
        ) : (
          <>
            <mesh position={[-0.18, 0.02, -0.42]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.055, 0.055, 0.42, 8]} />
              <meshStandardMaterial color="#64748b" roughness={0.28} metalness={0.88} />
            </mesh>
            <mesh position={[0.18, 0.02, -0.42]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.055, 0.055, 0.42, 8]} />
              <meshStandardMaterial color="#64748b" roughness={0.28} metalness={0.88} />
            </mesh>
          </>
        )}
        <mesh position={[0, isTitan ? 0.12 : 0.09, -0.14]}>
          <boxGeometry args={[0.32, 0.04, 0.08]} />
          <meshStandardMaterial
            color={livery.accent}
            emissive={livery.accent}
            emissiveIntensity={1.9}
            toneMapped={false}
          />
        </mesh>
      </group>

      {/* Rear aero spoiler wing */}
      <group position={[0, wingY, wingZ]}>
        <mesh position={[-0.68, -0.18, 0]} castShadow>
          <boxGeometry args={[0.08, 0.34, 0.28]} />
          <meshStandardMaterial color={livery.secondary} roughness={0.4} metalness={0.75} />
        </mesh>
        <mesh position={[0.68, -0.18, 0]} castShadow>
          <boxGeometry args={[0.08, 0.34, 0.28]} />
          <meshStandardMaterial color={livery.secondary} roughness={0.4} metalness={0.75} />
        </mesh>
        <mesh rotation={[0.14, 0, 0]} castShadow>
          <boxGeometry args={[isViper ? 2.26 : isTitan ? 2.18 : 2.12, 0.08, isViper ? 0.4 : 0.48]} />
          <meshStandardMaterial color={livery.secondary} roughness={0.26} metalness={0.72} />
        </mesh>
        <mesh position={[isViper ? -1.14 : -1.07, 0.02, 0.02]}>
          <boxGeometry args={[0.06, isViper ? 0.34 : 0.28, 0.56]} />
          <meshStandardMaterial color={livery.accent} roughness={0.3} metalness={0.35} />
        </mesh>
        <mesh position={[isViper ? 1.14 : 1.07, 0.02, 0.02]}>
          <boxGeometry args={[0.06, isViper ? 0.34 : 0.28, 0.56]} />
          <meshStandardMaterial color={livery.accent} roughness={0.3} metalness={0.35} />
        </mesh>
      </group>

      {/* Razor LED headlights */}
      <mesh position={[-0.62, isTitan ? 0.68 : 0.54, -2.26]}>
        <boxGeometry args={[0.48, 0.08, 0.09]} />
        <meshStandardMaterial
          color="#e0faff"
          emissive={livery.emissive}
          emissiveIntensity={2.8}
          toneMapped={false}
        />
      </mesh>
      <mesh position={[0.62, isTitan ? 0.68 : 0.54, -2.26]}>
        <boxGeometry args={[0.48, 0.08, 0.09]} />
        <meshStandardMaterial
          color="#e0faff"
          emissive={livery.emissive}
          emissiveIntensity={2.8}
          toneMapped={false}
        />
      </mesh>

      {/* Full-width reactive crimson taillight blade */}
      <mesh position={[0, isTitan ? 0.78 : isViper ? 0.64 : 0.72, 2.24]}>
        <boxGeometry args={[1.72, 0.1, 0.07]} />
        <meshStandardMaterial
          ref={brakeMatRef}
          color="#ff3b5c"
          emissive="#ff1e42"
          emissiveIntensity={1.6}
          toneMapped={false}
        />
      </mesh>

      {/* Twin rear nitro thruster nozzles + animated plasma cones */}
      <group position={[-0.46, 0.44, 2.3]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.16, 0.2, 0.24, 12]} />
          <meshStandardMaterial color="#334155" roughness={0.24} metalness={0.9} />
        </mesh>
        <mesh ref={flameLeftRef} position={[0, 0, 0.68]} rotation={[Math.PI / 2, 0, 0]} visible={false}>
          <coneGeometry args={[0.17, 1.35, 10]} />
          <meshBasicMaterial color={livery.emissive} transparent opacity={0.88} toneMapped={false} />
        </mesh>
      </group>
      <group position={[0.46, 0.44, 2.3]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.16, 0.2, 0.24, 12]} />
          <meshStandardMaterial color="#334155" roughness={0.24} metalness={0.9} />
        </mesh>
        <mesh ref={flameRightRef} position={[0, 0, 0.68]} rotation={[Math.PI / 2, 0, 0]} visible={false}>
          <coneGeometry args={[0.17, 1.35, 10]} />
          <meshBasicMaterial color={livery.emissive} transparent opacity={0.88} toneMapped={false} />
        </mesh>
      </group>

      {/* Subtle underglow wash */}
      <mesh position={[0, 0.19, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1.8, 3.8]} />
        <meshBasicMaterial
          color={livery.emissive}
          transparent
          opacity={0.14}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}
