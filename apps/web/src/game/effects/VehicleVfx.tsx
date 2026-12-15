"use client";

import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import { useGameStore } from "@/stores/useGameStore";

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  gravity: number;
  r: number;
  g: number;
  b: number;
}

const MAX_PARTICLES = 380;
const MAX_SKIDS = 180;

const dummy = new THREE.Object3D();
const tempColor = new THREE.Color();

class ParticlePool {
  public readonly items: Particle[];
  public cursor = 0;
  public skidCursor = 0;
  public emitAccum = 0;
  public skidAccum = 0;
  private randSeed = 987654321;

  constructor() {
    this.items = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      x: 0,
      y: -100,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      life: 1,
      startScale: 0.1,
      endScale: 0.1,
      gravity: 0,
      r: 1,
      g: 1,
      b: 1,
    }));
  }

  public reset(): void {
    this.cursor = 0;
    this.skidCursor = 0;
    this.emitAccum = 0;
    this.skidAccum = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.items[i]!.active = false;
    }
  }

  public rand(): number {
    let s = (this.randSeed + 0x6d2b79f5) >>> 0;
    this.randSeed = s;
    s = Math.imul(s ^ (s >>> 15), 1 | s);
    s = (s + Math.imul(s ^ (s >>> 7), 61 | s)) ^ s;
    return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
  }

  public spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    startScale: number,
    endScale: number,
    gravity: number,
    hex: string,
  ): void {
    const idx = this.cursor;
    this.cursor = (idx + 1) % MAX_PARTICLES;
    const p = this.items[idx]!;
    tempColor.set(hex);
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.age = 0;
    p.life = life;
    p.startScale = startScale;
    p.endScale = endScale;
    p.gravity = gravity;
    p.r = tempColor.r;
    p.g = tempColor.g;
    p.b = tempColor.b;
  }
}

const vfxPool = new ParticlePool();

/**
 * Zero-allocation pooled InstancedMesh VFX for drift smoke, 2-tier mini-turbo sparks,
 * boost embers, wall-scrape sparks, landing dust, and ring-buffered skid marks.
 * Lives completely outside React's render/memo tree.
 */
export function VehicleVfx() {
  const particleMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const skidMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const quality = useGameStore((s) => s.quality);

  useEffect(() => {
    vfxPool.reset();
    dummy.position.set(0, -100, 0);
    dummy.scale.set(0.001, 0.001, 0.001);
    dummy.updateMatrix();
    if (particleMeshRef.current) {
      for (let i = 0; i < MAX_PARTICLES; i++) {
        particleMeshRef.current.setMatrixAt(i, dummy.matrix);
        particleMeshRef.current.setColorAt(i, tempColor.set("#ffffff"));
      }
      particleMeshRef.current.instanceMatrix.needsUpdate = true;
      if (particleMeshRef.current.instanceColor) {
        particleMeshRef.current.instanceColor.needsUpdate = true;
      }
    }
    if (skidMeshRef.current) {
      for (let i = 0; i < MAX_SKIDS; i++) {
        skidMeshRef.current.setMatrixAt(i, dummy.matrix);
      }
      skidMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    return simulationRuntime.subscribeEvents((event) => {
      if (useGameStore.getState().quality === "low") return;
      if (event.type === "WALL_IMPACT") {
        const count = Math.round(10 + event.intensity * 12);
        const [ex, ey, ez] = event.position;
        for (let i = 0; i < count; i++) {
          const ang = vfxPool.rand() * Math.PI * 2;
          const spd = 6 + vfxPool.rand() * 14 * (0.5 + event.intensity);
          vfxPool.spawn(
            ex + (vfxPool.rand() - 0.5) * 1.6,
            ey + 0.55 + vfxPool.rand() * 0.4,
            ez + (vfxPool.rand() - 0.5) * 2.2,
            Math.cos(ang) * spd,
            3 + vfxPool.rand() * 7,
            Math.sin(ang) * spd,
            0.28 + vfxPool.rand() * 0.22,
            0.14,
            0.02,
            -22,
            vfxPool.rand() > 0.35 ? "#ffd166" : "#ff6b35",
          );
        }
      } else if (event.type === "LANDING") {
        const [ex, ey, ez] = event.position;
        for (let i = 0; i < 12; i++) {
          const ang = (i / 12) * Math.PI * 2;
          const spd = 3 + vfxPool.rand() * 5;
          vfxPool.spawn(
            ex + Math.cos(ang) * 1.1,
            ey + 0.15,
            ez + Math.sin(ang) * 1.5,
            Math.cos(ang) * spd,
            1.4 + vfxPool.rand() * 2.2,
            Math.sin(ang) * spd,
            0.42 + vfxPool.rand() * 0.25,
            0.28,
            0.85,
            -2,
            "#d9a07e",
          );
        }
      } else if (event.type === "VEHICLE_COLLISION") {
        const count = Math.round(10 + event.intensity * 16);
        const [ex, ey, ez] = event.position;
        for (let i = 0; i < count; i++) {
          const ang = vfxPool.rand() * Math.PI * 2;
          const spd = 6 + vfxPool.rand() * 16 * (0.5 + event.intensity);
          vfxPool.spawn(
            ex + (vfxPool.rand() - 0.5) * 0.9,
            ey + vfxPool.rand() * 0.4,
            ez + (vfxPool.rand() - 0.5) * 0.9,
            Math.cos(ang) * spd,
            3 + vfxPool.rand() * 8,
            Math.sin(ang) * spd,
            0.24 + vfxPool.rand() * 0.2,
            0.16,
            0.02,
            -24,
            vfxPool.rand() > 0.3 ? "#ffffff" : "#ffae00",
          );
        }
      } else if (event.type === "RACER_WRECKED") {
        const [ex, ey, ez] = event.position;
        for (let i = 0; i < 30; i++) {
          const ang = vfxPool.rand() * Math.PI * 2;
          const spd = 4 + vfxPool.rand() * 18;
          const isFire = i < 18;
          vfxPool.spawn(
            ex + (vfxPool.rand() - 0.5) * 1.4,
            ey + 0.5 + vfxPool.rand() * 0.6,
            ez + (vfxPool.rand() - 0.5) * 1.8,
            Math.cos(ang) * spd,
            (isFire ? 4 : 2) + vfxPool.rand() * (isFire ? 11 : 6),
            Math.sin(ang) * spd,
            isFire ? 0.38 + vfxPool.rand() * 0.28 : 0.7 + vfxPool.rand() * 0.4,
            isFire ? 0.42 : 0.55,
            isFire ? 0.08 : 1.5,
            isFire ? -14 : 1.5,
            isFire ? (vfxPool.rand() > 0.4 ? "#ff6b1a" : "#fde047") : "#262930",
          );
        }
      } else if (event.type === "MINI_TURBO" || event.type === "BOOST_PAD") {
        const [ex, ey, ez] = event.position;
        const yaw = simulationRuntime.vehicle.yaw;
        const backX = Math.sin(yaw);
        const backZ = Math.cos(yaw);
        const col = event.type === "MINI_TURBO" && event.tier === 1 ? "#ffae00" : "#00f0ff";
        for (let i = 0; i < 14; i++) {
          vfxPool.spawn(
            ex + backX * 2.3 + (vfxPool.rand() - 0.5) * 1.0,
            ey + 0.42 + (vfxPool.rand() - 0.5) * 0.25,
            ez + backZ * 2.3 + (vfxPool.rand() - 0.5) * 1.0,
            backX * (12 + vfxPool.rand() * 14) + (vfxPool.rand() - 0.5) * 4,
            0.8 + vfxPool.rand() * 3,
            backZ * (12 + vfxPool.rand() * 14) + (vfxPool.rand() - 0.5) * 4,
            0.26 + vfxPool.rand() * 0.18,
            0.22,
            0.03,
            -4,
            col,
          );
        }
      } else if (event.type === "PICKUP_COLLECTED") {
        const [ex, ey, ez] = event.position;
        for (let i = 0; i < 14; i++) {
          const ang = (i / 14) * Math.PI * 2;
          const spd = 4 + vfxPool.rand() * 7;
          vfxPool.spawn(
            ex,
            ey + 1.1,
            ez,
            Math.cos(ang) * spd,
            4 + vfxPool.rand() * 6,
            Math.sin(ang) * spd,
            0.36 + vfxPool.rand() * 0.18,
            0.2,
            0.02,
            -6,
            i % 2 === 0 ? "#00e5ff" : "#ffbe0b",
          );
        }
      } else if (event.type === "WEAPON_USED" && event.weapon === "nitro") {
        const [ex, ey, ez] = event.position;
        const backX = Math.sin(event.yaw);
        const backZ = Math.cos(event.yaw);
        for (let i = 0; i < 18; i++) {
          vfxPool.spawn(
            ex + backX * 2.4 + (vfxPool.rand() - 0.5) * 1.2,
            ey + 0.5 + (vfxPool.rand() - 0.5) * 0.3,
            ez + backZ * 2.4 + (vfxPool.rand() - 0.5) * 1.2,
            backX * (16 + vfxPool.rand() * 18) + (vfxPool.rand() - 0.5) * 5,
            0.5 + vfxPool.rand() * 3.5,
            backZ * (16 + vfxPool.rand() * 18) + (vfxPool.rand() - 0.5) * 5,
            0.3 + vfxPool.rand() * 0.18,
            0.26,
            0.03,
            -3,
            i % 3 === 0 ? "#ffffff" : "#00e5ff",
          );
        }
      } else if (event.type === "WEAPON_HIT") {
        const [ex, ey, ez] = event.position;
        if (event.blockedByShield) {
          for (let i = 0; i < 20; i++) {
            const ang = vfxPool.rand() * Math.PI * 2;
            const spd = 6 + vfxPool.rand() * 14;
            vfxPool.spawn(
              ex + Math.cos(ang) * 0.8,
              ey + 0.7 + vfxPool.rand() * 0.6,
              ez + Math.sin(ang) * 0.8,
              Math.cos(ang) * spd,
              3 + vfxPool.rand() * 8,
              Math.sin(ang) * spd,
              0.3 + vfxPool.rand() * 0.2,
              0.22,
              0.02,
              -10,
              i % 2 === 0 ? "#34d399" : "#a7f3d0",
            );
          }
        } else {
          for (let i = 0; i < 26; i++) {
            const ang = vfxPool.rand() * Math.PI * 2;
            const spd = 5 + vfxPool.rand() * 18;
            const isFire = i < 16;
            vfxPool.spawn(
              ex + (vfxPool.rand() - 0.5) * 1.0,
              ey + 0.45 + vfxPool.rand() * 0.5,
              ez + (vfxPool.rand() - 0.5) * 1.0,
              Math.cos(ang) * spd,
              (isFire ? 4.5 : 2) + vfxPool.rand() * (isFire ? 11 : 6),
              Math.sin(ang) * spd,
              isFire ? 0.34 + vfxPool.rand() * 0.24 : 0.6 + vfxPool.rand() * 0.32,
              isFire ? 0.38 : 0.48,
              isFire ? 0.06 : 1.35,
              isFire ? -16 : 1.2,
              isFire
                ? event.weapon === "mine"
                  ? vfxPool.rand() > 0.4
                    ? "#facc15"
                    : "#ef4444"
                  : vfxPool.rand() > 0.4
                    ? "#ff6b1a"
                    : "#fde047"
                : "#262930",
            );
          }
        }
      }
    });
  }, []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const veh = simulationRuntime.vehicle;
    const pMesh = particleMeshRef.current;
    const sMesh = skidMeshRef.current;
    if (!pMesh || !sMesh) return;

    const enableVfx = quality !== "low";
    const [vx, vy, vz] = veh.position;
    const rightX = Math.cos(veh.yaw);
    const rightZ = -Math.sin(veh.yaw);
    const backX = Math.sin(veh.yaw);
    const backZ = Math.cos(veh.yaw);

    if (enableVfx && simulationRuntime.phase === "racing") {
      if (veh.isDrifting && veh.isGrounded) {
        vfxPool.emitAccum += dt;
        const interval = quality === "high" ? 0.025 : 0.045;
        while (vfxPool.emitAccum >= interval) {
          vfxPool.emitAccum -= interval;
          for (const side of [-1, 1] as const) {
            const wx = vx + rightX * side * 1.04 + backX * 1.4;
            const wz = vz + rightZ * side * 1.04 + backZ * 1.4;
            vfxPool.spawn(
              wx + (vfxPool.rand() - 0.5) * 0.25,
              vy + 0.18,
              wz + (vfxPool.rand() - 0.5) * 0.25,
              veh.vx * 0.15 + (vfxPool.rand() - 0.5) * 2.4,
              1.1 + vfxPool.rand() * 1.6,
              veh.vz * 0.15 + (vfxPool.rand() - 0.5) * 2.4,
              0.38 + vfxPool.rand() * 0.2,
              0.2,
              0.68,
              -0.5,
              "#d6cfc7",
            );
            if (veh.driftTier > 0) {
              const sparkHex = veh.driftTier === 2 ? "#00f0ff" : "#ffae00";
              vfxPool.spawn(
                wx,
                vy + 0.14,
                wz,
                backX * (8 + vfxPool.rand() * 8) -
                  veh.driftDirection * rightX * (3 + vfxPool.rand() * 5),
                2.2 + vfxPool.rand() * 4.2,
                backZ * (8 + vfxPool.rand() * 8) -
                  veh.driftDirection * rightZ * (3 + vfxPool.rand() * 5),
                0.22 + vfxPool.rand() * 0.14,
                0.13,
                0.02,
                -18,
                sparkHex,
              );
            }
          }
        }

        vfxPool.skidAccum += dt;
        if (vfxPool.skidAccum >= 0.035) {
          vfxPool.skidAccum = 0;
          for (const side of [-1, 1] as const) {
            const idx = vfxPool.skidCursor;
            vfxPool.skidCursor = (idx + 1) % MAX_SKIDS;
            dummy.position.set(
              vx + rightX * side * 1.04 + backX * 1.4,
              0.045,
              vz + rightZ * side * 1.04 + backZ * 1.4,
            );
            dummy.rotation.set(-Math.PI / 2, 0, veh.yaw);
            dummy.scale.set(0.36, 1.35, 1);
            dummy.updateMatrix();
            sMesh.setMatrixAt(idx, dummy.matrix);
          }
          sMesh.instanceMatrix.needsUpdate = true;
        }
      } else if (veh.isBoosting) {
        vfxPool.emitAccum += dt;
        const interval = quality === "high" ? 0.03 : 0.055;
        while (vfxPool.emitAccum >= interval) {
          vfxPool.emitAccum -= interval;
          const col =
            veh.padBoostRemaining > 0
              ? "#00f0ff"
              : simulationRuntime.stats.livery.emissive;
          for (const side of [-0.46, 0.46] as const) {
            vfxPool.spawn(
              vx + rightX * side + backX * 2.55,
              vy + 0.44 + (vfxPool.rand() - 0.5) * 0.12,
              vz + rightZ * side + backZ * 2.55,
              backX * (5 + vfxPool.rand() * 6) + (vfxPool.rand() - 0.5) * 1.5,
              (vfxPool.rand() - 0.5) * 1.2,
              backZ * (5 + vfxPool.rand() * 6) + (vfxPool.rand() - 0.5) * 1.5,
              0.18 + vfxPool.rand() * 0.1,
              0.16,
              0.02,
              0,
              col,
            );
          }
        }
      }
      // Damage engine smoke & fire embers for player when durability drops below 55%
      const hpRatio = veh.maxDurability > 0 ? veh.durability / veh.maxDurability : 1;
      if ((hpRatio < 0.55 || veh.wreckTimer > 0) && vfxPool.rand() < (hpRatio < 0.3 || veh.wreckTimer > 0 ? 0.75 : 0.35)) {
        const critical = hpRatio < 0.3 || veh.wreckTimer > 0;
        const isSpark = critical && vfxPool.rand() < 0.25;
        vfxPool.spawn(
          vx - backX * 1.15 + (vfxPool.rand() - 0.5) * 0.5,
          vy + 0.85,
          vz - backZ * 1.15 + (vfxPool.rand() - 0.5) * 0.5,
          (vfxPool.rand() - 0.5) * 2.2,
          (isSpark ? 4 : 2.2) + vfxPool.rand() * 2.5,
          (vfxPool.rand() - 0.5) * 2.2,
          isSpark ? 0.24 : 0.55 + vfxPool.rand() * 0.3,
          isSpark ? 0.14 : 0.26,
          isSpark ? 0.02 : 0.95,
          isSpark ? -14 : 0.8,
          isSpark ? "#ff7b00" : critical ? "#2b2f38" : "#9ca3af",
        );
      }

      // Damage smoke for nearby AI rivals
      for (const ai of simulationRuntime.opponents) {
        const aiHp = ai.maxDurability > 0 ? ai.durability / ai.maxDurability : 1;
        if (aiHp >= 0.5 && ai.wreckTimer <= 0) continue;
        const dx = ai.position[0] - vx;
        const dz = ai.position[2] - vz;
        if (dx * dx + dz * dz > 6400) continue;
        if (vfxPool.rand() < 0.35) {
          vfxPool.spawn(
            ai.position[0] + (vfxPool.rand() - 0.5) * 0.6,
            0.85,
            ai.position[2] + (vfxPool.rand() - 0.5) * 0.6,
            (vfxPool.rand() - 0.5) * 1.8,
            2.2 + vfxPool.rand() * 2,
            (vfxPool.rand() - 0.5) * 1.8,
            0.5,
            0.25,
            0.85,
            0.6,
            ai.wreckTimer > 0 || aiHp < 0.25 ? "#262930" : "#9ca3af",
          );
        }
      }

      // Exhaust smoke and ember trails for active homing missiles
      for (const m of simulationRuntime.missiles) {
        if (!m.active) continue;
        const mBackX = Math.sin(m.yaw);
        const mBackZ = Math.cos(m.yaw);
        vfxPool.spawn(
          m.x + mBackX * 1.15 + (vfxPool.rand() - 0.5) * 0.14,
          1.05 + (vfxPool.rand() - 0.5) * 0.14,
          m.z + mBackZ * 1.15 + (vfxPool.rand() - 0.5) * 0.14,
          mBackX * 5 + (vfxPool.rand() - 0.5) * 1.6,
          (vfxPool.rand() - 0.5) * 1.4,
          mBackZ * 5 + (vfxPool.rand() - 0.5) * 1.6,
          0.26 + vfxPool.rand() * 0.12,
          0.2,
          0.62,
          0.3,
          vfxPool.rand() > 0.35 ? "#e2e8f0" : "#ff8c1a",
        );
      }
    }

    let dirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = vfxPool.items[i]!;
      if (!p.active) continue;
      dirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        dummy.position.set(0, -100, 0);
        dummy.scale.set(0.001, 0.001, 0.001);
        dummy.updateMatrix();
        pMesh.setMatrixAt(i, dummy.matrix);
        continue;
      }

      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.06) {
        p.y = 0.06;
        p.vy = Math.abs(p.vy) * 0.25;
      }

      const ratio = p.age / p.life;
      const sc = p.startScale + (p.endScale - p.startScale) * ratio;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.age * 4, p.age * 5, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      pMesh.setMatrixAt(i, dummy.matrix);
      tempColor.setRGB(p.r, p.g, p.b);
      pMesh.setColorAt(i, tempColor);
    }

    if (dirty) {
      pMesh.instanceMatrix.needsUpdate = true;
      if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;
    }
  });

  return (
    <group>
      <instancedMesh ref={particleMeshRef} args={[undefined, undefined, MAX_PARTICLES]} frustumCulled={false}>
        <octahedronGeometry args={[1, 0]} />
        <meshBasicMaterial transparent opacity={0.85} toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={skidMeshRef} args={[undefined, undefined, MAX_SKIDS]} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial
          color="#0a0c10"
          transparent
          opacity={0.42}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
        />
      </instancedMesh>
    </group>
  );
}
