"use client";

import { useMemo, type RefObject } from "react";
import * as THREE from "three";
import { getVehicleById, type VehicleId, type VehicleLivery } from "@rumble-rush/shared";
import {
  getContactShadowTexture,
  getPlasmaFlameTexture,
  getSoftUnderglowTexture,
} from "@/game/effects/vfxTextures";
import { getSmoothVehicleGeometries } from "./vehicleGeometry";

interface VehicleChassisProps {
  vehicleId: VehicleId;
  liveryOverride?: VehicleLivery;
  flameLeftRef?: RefObject<THREE.Mesh | null>;
  flameRightRef?: RefObject<THREE.Mesh | null>;
  brakeMatRef?: RefObject<THREE.MeshStandardMaterial | null>;
  emissiveTrimRef?: RefObject<THREE.MeshStandardMaterial | null>;
}

/**
 * Smooth 3D lofted arcade vehicle bodywork with automotive clearcoat paint,
 * curved wheel arches, wrap-around glass canopy, cambered airfoil GT wing,
 * curved LED lightblades, radial soft underglow, and volumetric plasma plumes.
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

  const geos = useMemo(() => getSmoothVehicleGeometries(vehicleId), [vehicleId]);
  const plasmaTex = useMemo(() => getPlasmaFlameTexture(), []);
  const underglowTex = useMemo(() => getSoftUnderglowTexture(), []);
  const shadowTex = useMemo(() => getContactShadowTexture(), []);

  const endplateX = geos.wingSpan * 0.5;

  return (
    <group>
      {/* Smooth 3D lofted main fuselage with glossy automotive finish */}
      <mesh geometry={geos.hull} castShadow receiveShadow>
        <meshStandardMaterial
          color={livery.primary}
          roughness={0.16}
          metalness={0.5}
          envMapIntensity={1.55}
        />
      </mesh>

      {/* Smooth wrap-around teardrop tinted glass canopy */}
      <mesh geometry={geos.canopy} castShadow>
        <meshStandardMaterial
          color={geos.canopyColor}
          roughness={0.06}
          metalness={0.92}
          envMapIntensity={1.9}
        />
      </mesh>

      {/* Smooth curved aerodynamic sidepod intakes */}
      <mesh geometry={geos.sidepodLeft} castShadow>
        <meshStandardMaterial color={livery.accent} roughness={0.22} metalness={0.38} envMapIntensity={1.25} />
      </mesh>
      <mesh geometry={geos.sidepodRight} castShadow>
        <meshStandardMaterial color={livery.accent} roughness={0.22} metalness={0.38} envMapIntensity={1.25} />
      </mesh>

      {/* Curved neon side-trim energy tubes hugging the sidepods */}
      <mesh geometry={geos.sideTrimLeft}>
        <meshStandardMaterial
          ref={emissiveTrimRef}
          color={livery.emissive}
          emissive={livery.emissive}
          emissiveIntensity={1.85}
          toneMapped={false}
        />
      </mesh>
      <mesh geometry={geos.sideTrimRight}>
        <meshStandardMaterial
          color={livery.emissive}
          emissive={livery.emissive}
          emissiveIntensity={1.85}
          toneMapped={false}
        />
      </mesh>

      {/* Curved aerodynamic front splitter lip */}
      <mesh geometry={geos.splitter} position={[0, geos.splitterY, geos.splitterZ]} castShadow>
        <meshStandardMaterial color={livery.secondary} roughness={0.36} metalness={0.74} />
      </mesh>

      {/* Smooth sculpted roof combat weapon fairing & cylindrical barrels */}
      <group position={geos.roofPodPos}>
        <mesh geometry={geos.roofPod} castShadow>
          <meshStandardMaterial color="#202938" roughness={0.24} metalness={0.84} envMapIntensity={1.3} />
        </mesh>
        {isTitan ? (
          <>
            {[-0.28, 0, 0.28].map((bx) => (
              <mesh key={bx} position={[bx, 0.06, -0.34]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.075, 0.088, 0.48, 12]} />
                <meshStandardMaterial color="#475569" roughness={0.26} metalness={0.88} />
              </mesh>
            ))}
          </>
        ) : (
          <>
            {[-0.15, 0.15].map((bx) => (
              <mesh key={bx} position={[bx, 0.04, -0.38]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.048, 0.056, 0.44, 12]} />
                <meshStandardMaterial color="#64748b" roughness={0.24} metalness={0.9} />
              </mesh>
            ))}
          </>
        )}
        {/* Smooth cylindrical weapon status core */}
        <mesh position={[0, isTitan ? 0.16 : 0.12, -0.06]} rotation={[0, 0, Math.PI / 2]}>
          <capsuleGeometry args={[0.028, 0.22, 4, 8]} />
          <meshStandardMaterial
            color={livery.accent}
            emissive={livery.accent}
            emissiveIntensity={2.0}
            toneMapped={false}
          />
        </mesh>
      </group>

      {/* Cambered airfoil rear GT wing + curved swan-neck pylons + beveled endplates */}
      <group position={geos.wingPos}>
        <mesh geometry={geos.wingPylonLeft} castShadow>
          <meshStandardMaterial color={livery.secondary} roughness={0.34} metalness={0.8} />
        </mesh>
        <mesh geometry={geos.wingPylonRight} castShadow>
          <meshStandardMaterial color={livery.secondary} roughness={0.34} metalness={0.8} />
        </mesh>
        <mesh geometry={geos.wingBlade} rotation={[0.14, 0, 0]} castShadow>
          <meshStandardMaterial color={livery.secondary} roughness={0.2} metalness={0.76} envMapIntensity={1.35} />
        </mesh>
        <mesh geometry={geos.wingEndplate} position={[-endplateX, 0.05, 0.08]}>
          <meshStandardMaterial color={livery.accent} roughness={0.24} metalness={0.4} />
        </mesh>
        <mesh geometry={geos.wingEndplate} position={[endplateX, 0.05, 0.08]}>
          <meshStandardMaterial color={livery.accent} roughness={0.24} metalness={0.4} />
        </mesh>
      </group>

      {/* Curved swept LED headlight blades */}
      <mesh geometry={geos.headlightLeft}>
        <meshStandardMaterial
          color="#e8fcff"
          emissive={livery.emissive}
          emissiveIntensity={2.9}
          toneMapped={false}
        />
      </mesh>
      <mesh geometry={geos.headlightRight}>
        <meshStandardMaterial
          color="#e8fcff"
          emissive={livery.emissive}
          emissiveIntensity={2.9}
          toneMapped={false}
        />
      </mesh>

      {/* Curved full-width reactive crimson LED taillight arc */}
      <mesh geometry={geos.taillightBar}>
        <meshStandardMaterial
          ref={brakeMatRef}
          color="#ff3b5c"
          emissive="#ff1e42"
          emissiveIntensity={1.8}
          toneMapped={false}
        />
      </mesh>

      {/* Twin smooth LatheGeometry thruster nozzles + dual-layer additive plasma plumes */}
      <group position={[-geos.nozzleX, geos.nozzleY, geos.nozzleZ]}>
        <mesh geometry={geos.nozzle}>
          <meshStandardMaterial color="#334155" roughness={0.22} metalness={0.92} side={THREE.DoubleSide} />
        </mesh>
        <mesh ref={flameLeftRef} geometry={geos.plumeOuter} position={[0, 0, 0.06]} visible={false}>
          <meshBasicMaterial
            color={livery.emissive}
            map={plasmaTex}
            transparent
            opacity={0.86}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
          <mesh geometry={geos.plumeCore}>
            <meshBasicMaterial
              color="#ffffff"
              map={plasmaTex}
              transparent
              opacity={0.92}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              side={THREE.DoubleSide}
              toneMapped={false}
            />
          </mesh>
        </mesh>
      </group>
      <group position={[geos.nozzleX, geos.nozzleY, geos.nozzleZ]}>
        <mesh geometry={geos.nozzle}>
          <meshStandardMaterial color="#334155" roughness={0.22} metalness={0.92} side={THREE.DoubleSide} />
        </mesh>
        <mesh ref={flameRightRef} geometry={geos.plumeOuter} position={[0, 0, 0.06]} visible={false}>
          <meshBasicMaterial
            color={livery.emissive}
            map={plasmaTex}
            transparent
            opacity={0.86}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
          <mesh geometry={geos.plumeCore}>
            <meshBasicMaterial
              color="#ffffff"
              map={plasmaTex}
              transparent
              opacity={0.92}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              side={THREE.DoubleSide}
              toneMapped={false}
            />
          </mesh>
        </mesh>
      </group>

      {/* Soft grounded ambient-occlusion shadow + smooth radial neon underglow halo */}
      <mesh position={[0, 0.055, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={geos.underglowScale} />
        <meshBasicMaterial
          map={shadowTex}
          transparent
          opacity={0.62}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
        />
      </mesh>
      <mesh position={[0, 0.065, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[geos.underglowScale[0] * 1.05, geos.underglowScale[1] * 1.04]} />
        <meshBasicMaterial
          color={livery.emissive}
          map={underglowTex}
          transparent
          opacity={0.34}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
          polygonOffset
          polygonOffsetFactor={-3}
        />
      </mesh>
    </group>
  );
}
