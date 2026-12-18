"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import { useGameStore } from "@/stores/useGameStore";
import {
  getFeatheredSkidTexture,
  getGlowSparkTexture,
  getSoftSmokeTexture,
} from "./vfxTextures";

type ParticleKind = "smoke" | "spark";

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
  spin: number;
  spinSpeed: number;
  peakAlpha: number;
  r: number;
  g: number;
  b: number;
}

const MAX_SMOKE = 220;
const MAX_SPARKS = 220;
const MAX_SKIDS = 180;

const dummy = new THREE.Object3D();
const tempColor = new THREE.Color();
const zAxis = new THREE.Vector3(0, 0, 1);
const rotZQuat = new THREE.Quaternion();
const camRight = new THREE.Vector3();
const camUp = new THREE.Vector3();

class DualParticlePool {
  public readonly smoke: Particle[];
  public readonly sparks: Particle[];
  public smokeCursor = 0;
  public sparkCursor = 0;
  public skidCursor = 0;
  public emitAccum = 0;
  public skidAccum = 0;
  private randSeed = 987654321;

  constructor() {
    const makeEmpty = (): Particle => ({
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
      spin: 0,
      spinSpeed: 0,
      peakAlpha: 0.7,
      r: 1,
      g: 1,
      b: 1,
    });
    this.smoke = Array.from({ length: MAX_SMOKE }, makeEmpty);
    this.sparks = Array.from({ length: MAX_SPARKS }, makeEmpty);
  }

  public reset(): void {
    this.smokeCursor = 0;
    this.sparkCursor = 0;
    this.skidCursor = 0;
    this.emitAccum = 0;
    this.skidAccum = 0;
    for (let i = 0; i < MAX_SMOKE; i++) this.smoke[i]!.active = false;
    for (let i = 0; i < MAX_SPARKS; i++) this.sparks[i]!.active = false;
  }

  public rand(): number {
    let s = (this.randSeed + 0x6d2b79f5) >>> 0;
    this.randSeed = s;
    s = Math.imul(s ^ (s >>> 15), 1 | s);
    s = (s + Math.imul(s ^ (s >>> 7), 61 | s)) ^ s;
    return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
  }

  public spawn(
    kind: ParticleKind,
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
    peakAlpha = kind === "smoke" ? 0.62 : 0.96,
  ): void {
    const list = kind === "smoke" ? this.smoke : this.sparks;
    const max = kind === "smoke" ? MAX_SMOKE : MAX_SPARKS;
    const idx = kind === "smoke" ? this.smokeCursor : this.sparkCursor;
    if (kind === "smoke") {
      this.smokeCursor = (idx + 1) % max;
    } else {
      this.sparkCursor = (idx + 1) % max;
    }

    const p = list[idx]!;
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
    p.spin = this.rand() * Math.PI * 2;
    p.spinSpeed = (this.rand() - 0.5) * 2.6;
    p.peakAlpha = peakAlpha;
    p.r = tempColor.r;
    p.g = tempColor.g;
    p.b = tempColor.b;
  }
}

const vfxPool = new DualParticlePool();

function createSoftBillboardMaterial(
  map: THREE.CanvasTexture,
  additive: boolean,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    toneMapped: !additive,
    uniforms: {
      uMap: { value: map },
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aAlpha;
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vUv = uv;
        vColor = aColor;
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 tex = texture2D(uMap, vUv);
        float a = tex.a * vAlpha;
        if (a < 0.01) discard;
        gl_FragColor = vec4(tex.rgb * vColor, a);
      }
    `,
  });
}

function createInstancedQuadGeometry(count: number) {
  const geo = new THREE.PlaneGeometry(1, 1);
  const colors = new Float32Array(count * 3);
  const alphas = new Float32Array(count);
  const colorAttr = new THREE.InstancedBufferAttribute(colors, 3);
  const alphaAttr = new THREE.InstancedBufferAttribute(alphas, 1);
  colorAttr.setUsage(THREE.DynamicDrawUsage);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("aColor", colorAttr);
  geo.setAttribute("aAlpha", alphaAttr);
  return { geo, colorAttr, alphaAttr };
}

/**
 * Zero-allocation smooth pooled VFX system:
 *  - Soft volumetric billboard smoke/dust/fire clouds with smooth alpha fade-in/out
 *  - Velocity-aligned additive luminous spark & nitro plasma streaks
 *  - Feathered dual-ribbed tire rubber skid marks
 */
export function VehicleVfx() {
  const smokeMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const sparkMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const skidMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const quality = useGameStore((s) => s.quality);

  const resources = useMemo(() => {
    const smokeTex = getSoftSmokeTexture();
    const sparkTex = getGlowSparkTexture();
    const skidTex = getFeatheredSkidTexture();
    const smokeBuf = createInstancedQuadGeometry(MAX_SMOKE);
    const sparkBuf = createInstancedQuadGeometry(MAX_SPARKS);
    const smokeMat = createSoftBillboardMaterial(smokeTex, false);
    const sparkMat = createSoftBillboardMaterial(sparkTex, true);
    return { skidTex, smokeBuf, sparkBuf, smokeMat, sparkMat };
  }, []);

  useEffect(() => {
    return () => {
      resources.smokeBuf.geo.dispose();
      resources.sparkBuf.geo.dispose();
      resources.smokeMat.dispose();
      resources.sparkMat.dispose();
    };
  }, [resources]);

  useEffect(() => {
    vfxPool.reset();
    dummy.position.set(0, -100, 0);
    dummy.scale.set(0.001, 0.001, 0.001);
    dummy.updateMatrix();

    if (smokeMeshRef.current) {
      const alphaAttr = smokeMeshRef.current.geometry.getAttribute("aAlpha") as THREE.InstancedBufferAttribute;
      for (let i = 0; i < MAX_SMOKE; i++) {
        smokeMeshRef.current.setMatrixAt(i, dummy.matrix);
        alphaAttr.setX(i, 0);
      }
      smokeMeshRef.current.instanceMatrix.needsUpdate = true;
      alphaAttr.needsUpdate = true;
    }
    if (sparkMeshRef.current) {
      const alphaAttr = sparkMeshRef.current.geometry.getAttribute("aAlpha") as THREE.InstancedBufferAttribute;
      for (let i = 0; i < MAX_SPARKS; i++) {
        sparkMeshRef.current.setMatrixAt(i, dummy.matrix);
        alphaAttr.setX(i, 0);
      }
      sparkMeshRef.current.instanceMatrix.needsUpdate = true;
      alphaAttr.needsUpdate = true;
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
        const count = Math.round(12 + event.intensity * 14);
        const [ex, ey, ez] = event.position;
        for (let i = 0; i < count; i++) {
          const ang = vfxPool.rand() * Math.PI * 2;
          const spd = 7 + vfxPool.rand() * 16 * (0.5 + event.intensity);
          vfxPool.spawn(
            "spark",
            ex + (vfxPool.rand() - 0.5) * 1.4,
            ey + 0.5 + vfxPool.rand() * 0.4,
            ez + (vfxPool.rand() - 0.5) * 2.0,
            Math.cos(ang) * spd,
            3 + vfxPool.rand() * 8,
            Math.sin(ang) * spd,
            0.24 + vfxPool.rand() * 0.22,
            0.34,
            0.08,
            -22,
            vfxPool.rand() > 0.35 ? "#ffe082" : "#ff7043",
          );
        }
      } else if (event.type === "LANDING") {
        const [ex, ey, ez] = event.position;
        for (let i = 0; i < 14; i++) {
          const ang = (i / 14) * Math.PI * 2;
          const spd = 3.2 + vfxPool.rand() * 5.2;
          vfxPool.spawn(
            "smoke",
            ex + Math.cos(ang) * 1.15,
            ey + 0.25,
            ez + Math.sin(ang) * 1.5,
            Math.cos(ang) * spd,
            1.2 + vfxPool.rand() * 2.0,
            Math.sin(ang) * spd,
            0.48 + vfxPool.rand() * 0.28,
            0.75,
            2.1,
            -1.4,
            "#d9a07e",
            0.54,
          );
        }
      } else if (event.type === "VEHICLE_COLLISION") {
        const count = Math.round(12 + event.intensity * 16);
        const [ex, ey, ez] = event.position;
        for (let i = 0; i < count; i++) {
          const ang = vfxPool.rand() * Math.PI * 2;
          const spd = 7 + vfxPool.rand() * 16 * (0.5 + event.intensity);
          vfxPool.spawn(
            "spark",
            ex + (vfxPool.rand() - 0.5) * 0.8,
            ey + vfxPool.rand() * 0.4,
            ez + (vfxPool.rand() - 0.5) * 0.8,
            Math.cos(ang) * spd,
            3.5 + vfxPool.rand() * 8,
            Math.sin(ang) * spd,
            0.22 + vfxPool.rand() * 0.18,
            0.38,
            0.08,
            -24,
            vfxPool.rand() > 0.3 ? "#ffffff" : "#ffbe0b",
          );
        }
      } else if (event.type === "RACER_WRECKED") {
        const [ex, ey, ez] = event.position;
        for (let i = 0; i < 16; i++) {
          const ang = vfxPool.rand() * Math.PI * 2;
          const spd = 4 + vfxPool.rand() * 14;
          vfxPool.spawn(
            "spark",
            ex + (vfxPool.rand() - 0.5) * 1.2,
            ey + 0.6 + vfxPool.rand() * 0.6,
            ez + (vfxPool.rand() - 0.5) * 1.6,
            Math.cos(ang) * spd,
            5 + vfxPool.rand() * 12,
            Math.sin(ang) * spd,
            0.36 + vfxPool.rand() * 0.28,
            0.78,
            0.22,
            -16,
            vfxPool.rand() > 0.4 ? "#ff6b1a" : "#fef08a",
          );
        }
        for (let i = 0; i < 14; i++) {
          const ang = vfxPool.rand() * Math.PI * 2;
          const spd = 2.5 + vfxPool.rand() * 9;
          vfxPool.spawn(
            "smoke",
            ex + (vfxPool.rand() - 0.5) * 1.4,
            ey + 0.6 + vfxPool.rand() * 0.7,
            ez + (vfxPool.rand() - 0.5) * 1.6,
            Math.cos(ang) * spd,
            2.4 + vfxPool.rand() * 6,
            Math.sin(ang) * spd,
            0.78 + vfxPool.rand() * 0.42,
            1.1,
            3.4,
            1.4,
            i < 5 ? "#ff7b1a" : "#272b34",
            0.74,
          );
        }
      } else if (event.type === "MINI_TURBO" || event.type === "BOOST_PAD") {
        const [ex, ey, ez] = event.position;
        const yaw = simulationRuntime.vehicle.yaw;
        const backX = Math.sin(yaw);
        const backZ = Math.cos(yaw);
        const col = event.type === "MINI_TURBO" && event.tier === 1 ? "#ffae00" : "#00f0ff";
        for (let i = 0; i < 16; i++) {
          vfxPool.spawn(
            "spark",
            ex + backX * 2.3 + (vfxPool.rand() - 0.5) * 1.0,
            ey + 0.42 + (vfxPool.rand() - 0.5) * 0.25,
            ez + backZ * 2.3 + (vfxPool.rand() - 0.5) * 1.0,
            backX * (13 + vfxPool.rand() * 16) + (vfxPool.rand() - 0.5) * 4,
            0.8 + vfxPool.rand() * 2.6,
            backZ * (13 + vfxPool.rand() * 16) + (vfxPool.rand() - 0.5) * 4,
            0.24 + vfxPool.rand() * 0.16,
            0.44,
            0.1,
            -3,
            col,
          );
        }
      } else if (event.type === "PICKUP_COLLECTED") {
        const [ex, ey, ez] = event.position;
        for (let i = 0; i < 16; i++) {
          const ang = (i / 16) * Math.PI * 2;
          const spd = 4.5 + vfxPool.rand() * 7.5;
          vfxPool.spawn(
            "spark",
            ex,
            ey + 1.1,
            ez,
            Math.cos(ang) * spd,
            4 + vfxPool.rand() * 6,
            Math.sin(ang) * spd,
            0.34 + vfxPool.rand() * 0.18,
            0.46,
            0.1,
            -5,
            i % 2 === 0 ? "#00e5ff" : "#ffbe0b",
          );
        }
      } else if (event.type === "WEAPON_USED" && event.weapon === "nitro") {
        const [ex, ey, ez] = event.position;
        const backX = Math.sin(event.yaw);
        const backZ = Math.cos(event.yaw);
        for (let i = 0; i < 20; i++) {
          vfxPool.spawn(
            "spark",
            ex + backX * 2.4 + (vfxPool.rand() - 0.5) * 1.2,
            ey + 0.5 + (vfxPool.rand() - 0.5) * 0.3,
            ez + backZ * 2.4 + (vfxPool.rand() - 0.5) * 1.2,
            backX * (16 + vfxPool.rand() * 18) + (vfxPool.rand() - 0.5) * 5,
            0.5 + vfxPool.rand() * 3.2,
            backZ * (16 + vfxPool.rand() * 18) + (vfxPool.rand() - 0.5) * 5,
            0.28 + vfxPool.rand() * 0.16,
            0.52,
            0.1,
            -2,
            i % 3 === 0 ? "#ffffff" : "#00e5ff",
          );
        }
      } else if (event.type === "WEAPON_HIT") {
        const [ex, ey, ez] = event.position;
        if (event.blockedByShield) {
          for (let i = 0; i < 20; i++) {
            const ang = vfxPool.rand() * Math.PI * 2;
            const spd = 6 + vfxPool.rand() * 15;
            vfxPool.spawn(
              "spark",
              ex + Math.cos(ang) * 0.8,
              ey + 0.7 + vfxPool.rand() * 0.6,
              ez + Math.sin(ang) * 0.8,
              Math.cos(ang) * spd,
              3 + vfxPool.rand() * 8,
              Math.sin(ang) * spd,
              0.28 + vfxPool.rand() * 0.2,
              0.46,
              0.1,
              -9,
              i % 2 === 0 ? "#34d399" : "#a7f3d0",
            );
          }
        } else {
          for (let i = 0; i < 16; i++) {
            const ang = vfxPool.rand() * Math.PI * 2;
            const spd = 6 + vfxPool.rand() * 18;
            vfxPool.spawn(
              "spark",
              ex + (vfxPool.rand() - 0.5) * 0.9,
              ey + 0.5 + vfxPool.rand() * 0.5,
              ez + (vfxPool.rand() - 0.5) * 0.9,
              Math.cos(ang) * spd,
              4.5 + vfxPool.rand() * 11,
              Math.sin(ang) * spd,
              0.32 + vfxPool.rand() * 0.22,
              0.7,
              0.16,
              -15,
              event.weapon === "mine"
                ? vfxPool.rand() > 0.4
                  ? "#facc15"
                  : "#ef4444"
                : vfxPool.rand() > 0.4
                  ? "#ff6b1a"
                  : "#fde047",
            );
          }
          for (let i = 0; i < 12; i++) {
            const ang = vfxPool.rand() * Math.PI * 2;
            const spd = 2 + vfxPool.rand() * 9;
            vfxPool.spawn(
              "smoke",
              ex + (vfxPool.rand() - 0.5) * 1.0,
              ey + 0.5 + vfxPool.rand() * 0.5,
              ez + (vfxPool.rand() - 0.5) * 1.0,
              Math.cos(ang) * spd,
              2.2 + vfxPool.rand() * 5.5,
              Math.sin(ang) * spd,
              0.62 + vfxPool.rand() * 0.34,
              1.05,
              3.0,
              1.2,
              i < 4 ? "#ff7b1a" : "#272b34",
              0.72,
            );
          }
        }
      }
    });
  }, []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const veh = simulationRuntime.vehicle;
    const smokeMesh = smokeMeshRef.current;
    const sparkMesh = sparkMeshRef.current;
    const sMesh = skidMeshRef.current;
    if (!smokeMesh || !sparkMesh || !sMesh) return;

    const enableVfx = quality !== "low";
    const [vx, vy, vz] = veh.position;
    const rightX = Math.cos(veh.yaw);
    const rightZ = -Math.sin(veh.yaw);
    const backX = Math.sin(veh.yaw);
    const backZ = Math.cos(veh.yaw);

    if (enableVfx && simulationRuntime.phase === "racing") {
      if (veh.isDrifting && veh.isGrounded) {
        vfxPool.emitAccum += dt;
        const interval = quality === "high" ? 0.028 : 0.048;
        while (vfxPool.emitAccum >= interval) {
          vfxPool.emitAccum -= interval;
          for (const side of [-1, 1] as const) {
            const wx = vx + rightX * side * 1.04 + backX * 1.4;
            const wz = vz + rightZ * side * 1.04 + backZ * 1.4;
            vfxPool.spawn(
              "smoke",
              wx + (vfxPool.rand() - 0.5) * 0.25,
              vy + 0.26,
              wz + (vfxPool.rand() - 0.5) * 0.25,
              veh.vx * 0.14 + (vfxPool.rand() - 0.5) * 2.2,
              1.0 + vfxPool.rand() * 1.5,
              veh.vz * 0.14 + (vfxPool.rand() - 0.5) * 2.2,
              0.42 + vfxPool.rand() * 0.22,
              0.55,
              1.75,
              -0.3,
              "#ded7cf",
              0.48,
            );
            if (veh.driftTier > 0) {
              const sparkHex = veh.driftTier === 2 ? "#00f0ff" : "#ffae00";
              vfxPool.spawn(
                "spark",
                wx,
                vy + 0.16,
                wz,
                backX * (9 + vfxPool.rand() * 9) -
                  veh.driftDirection * rightX * (3 + vfxPool.rand() * 5),
                2.2 + vfxPool.rand() * 4.2,
                backZ * (9 + vfxPool.rand() * 9) -
                  veh.driftDirection * rightZ * (3 + vfxPool.rand() * 5),
                0.2 + vfxPool.rand() * 0.14,
                0.32,
                0.08,
                -18,
                sparkHex,
              );
            }
          }
        }

        vfxPool.skidAccum += dt;
        if (vfxPool.skidAccum >= 0.032) {
          vfxPool.skidAccum = 0;
          for (const side of [-1, 1] as const) {
            const idx = vfxPool.skidCursor;
            vfxPool.skidCursor = (idx + 1) % MAX_SKIDS;
            dummy.position.set(
              vx + rightX * side * 1.04 + backX * 1.4,
              0.048,
              vz + rightZ * side * 1.04 + backZ * 1.4,
            );
            dummy.rotation.set(-Math.PI / 2, 0, veh.yaw);
            dummy.scale.set(0.46, 1.55, 1);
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
              "spark",
              vx + rightX * side + backX * 2.55,
              vy + 0.44 + (vfxPool.rand() - 0.5) * 0.12,
              vz + rightZ * side + backZ * 2.55,
              backX * (7 + vfxPool.rand() * 8) + (vfxPool.rand() - 0.5) * 1.4,
              (vfxPool.rand() - 0.5) * 1.0,
              backZ * (7 + vfxPool.rand() * 8) + (vfxPool.rand() - 0.5) * 1.4,
              0.16 + vfxPool.rand() * 0.1,
              0.36,
              0.08,
              0,
              col,
            );
          }
        }
      }

      // Soft engine damage smoke & sparks when player durability drops below 55%
      const hpRatio = veh.maxDurability > 0 ? veh.durability / veh.maxDurability : 1;
      if (
        (hpRatio < 0.55 || veh.wreckTimer > 0) &&
        vfxPool.rand() < (hpRatio < 0.3 || veh.wreckTimer > 0 ? 0.72 : 0.34)
      ) {
        const critical = hpRatio < 0.3 || veh.wreckTimer > 0;
        const isSpark = critical && vfxPool.rand() < 0.28;
        vfxPool.spawn(
          isSpark ? "spark" : "smoke",
          vx - backX * 1.15 + (vfxPool.rand() - 0.5) * 0.5,
          vy + 0.85,
          vz - backZ * 1.15 + (vfxPool.rand() - 0.5) * 0.5,
          (vfxPool.rand() - 0.5) * 2.2,
          (isSpark ? 4.2 : 2.1) + vfxPool.rand() * 2.4,
          (vfxPool.rand() - 0.5) * 2.2,
          isSpark ? 0.24 : 0.6 + vfxPool.rand() * 0.3,
          isSpark ? 0.32 : 0.68,
          isSpark ? 0.08 : 2.2,
          isSpark ? -14 : 0.8,
          isSpark ? "#ff7b00" : critical ? "#2b2f38" : "#9ca3af",
          isSpark ? 0.95 : 0.58,
        );
      }

      // Soft damage smoke for nearby AI rivals
      for (const ai of simulationRuntime.opponents) {
        const aiHp = ai.maxDurability > 0 ? ai.durability / ai.maxDurability : 1;
        if (aiHp >= 0.5 && ai.wreckTimer <= 0) continue;
        const dx = ai.position[0] - vx;
        const dz = ai.position[2] - vz;
        if (dx * dx + dz * dz > 6400) continue;
        if (vfxPool.rand() < 0.32) {
          vfxPool.spawn(
            "smoke",
            ai.position[0] + (vfxPool.rand() - 0.5) * 0.6,
            0.88,
            ai.position[2] + (vfxPool.rand() - 0.5) * 0.6,
            (vfxPool.rand() - 0.5) * 1.8,
            2.1 + vfxPool.rand() * 2,
            (vfxPool.rand() - 0.5) * 1.8,
            0.55,
            0.65,
            2.0,
            0.6,
            ai.wreckTimer > 0 || aiHp < 0.25 ? "#262930" : "#9ca3af",
            0.56,
          );
        }
      }

      // Smooth exhaust smoke + glowing ember trails for active homing missiles
      for (const m of simulationRuntime.missiles) {
        if (!m.active) continue;
        const mBackX = Math.sin(m.yaw);
        const mBackZ = Math.cos(m.yaw);
        vfxPool.spawn(
          "smoke",
          m.x + mBackX * 1.2 + (vfxPool.rand() - 0.5) * 0.14,
          1.05 + (vfxPool.rand() - 0.5) * 0.14,
          m.z + mBackZ * 1.2 + (vfxPool.rand() - 0.5) * 0.14,
          mBackX * 4 + (vfxPool.rand() - 0.5) * 1.4,
          (vfxPool.rand() - 0.5) * 1.2,
          mBackZ * 4 + (vfxPool.rand() - 0.5) * 1.4,
          0.32 + vfxPool.rand() * 0.14,
          0.55,
          1.6,
          0.25,
          "#e2e8f0",
          0.52,
        );
        vfxPool.spawn(
          "spark",
          m.x + mBackX * 1.15,
          1.05,
          m.z + mBackZ * 1.15,
          mBackX * 9 + (vfxPool.rand() - 0.5) * 2.0,
          (vfxPool.rand() - 0.5) * 1.6,
          mBackZ * 9 + (vfxPool.rand() - 0.5) * 2.0,
          0.16,
          0.34,
          0.08,
          0,
          "#ff9f1c",
        );
      }
    }

    // Extract camera right & up axes for smooth billboarding and velocity-streak alignment
    const cam = state.camera;
    const me = cam.matrixWorld.elements;
    camRight.set(me[0]!, me[1]!, me[2]!).normalize();
    camUp.set(me[4]!, me[5]!, me[6]!).normalize();

    // Update soft smoke/dust/cloud billboards
    let smokeDirty = false;
    const smokeColorAttr = smokeMesh.geometry.getAttribute("aColor") as THREE.InstancedBufferAttribute;
    const smokeAlphaAttr = smokeMesh.geometry.getAttribute("aAlpha") as THREE.InstancedBufferAttribute;
    for (let i = 0; i < MAX_SMOKE; i++) {
      const p = vfxPool.smoke[i]!;
      if (!p.active) continue;
      smokeDirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        dummy.position.set(0, -100, 0);
        dummy.scale.set(0.001, 0.001, 0.001);
        dummy.updateMatrix();
        smokeMesh.setMatrixAt(i, dummy.matrix);
        smokeAlphaAttr.setX(i, 0);
        continue;
      }

      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.spin += p.spinSpeed * dt;
      if (p.y < 0.18) {
        p.y = 0.18;
        p.vy = Math.abs(p.vy) * 0.2;
      }

      const ratio = p.age / p.life;
      // Smooth ease-in and quadratic fade-out alpha envelope
      const fadeIn = Math.min(1, ratio / 0.14);
      const fadeOut = Math.pow(1 - ratio, 1.45);
      const sc = p.startScale + (p.endScale - p.startScale) * Math.pow(ratio, 0.72);

      dummy.position.set(p.x, p.y, p.z);
      dummy.quaternion.copy(cam.quaternion);
      rotZQuat.setFromAxisAngle(zAxis, p.spin);
      dummy.quaternion.multiply(rotZQuat);
      dummy.scale.set(sc, sc, 1);
      dummy.updateMatrix();

      smokeMesh.setMatrixAt(i, dummy.matrix);
      smokeColorAttr.setXYZ(i, p.r, p.g, p.b);
      smokeAlphaAttr.setX(i, p.peakAlpha * fadeIn * fadeOut);
    }
    if (smokeDirty) {
      smokeMesh.instanceMatrix.needsUpdate = true;
      smokeColorAttr.needsUpdate = true;
      smokeAlphaAttr.needsUpdate = true;
    }

    // Update velocity-stretched additive spark & plasma streaks
    let sparkDirty = false;
    const sparkColorAttr = sparkMesh.geometry.getAttribute("aColor") as THREE.InstancedBufferAttribute;
    const sparkAlphaAttr = sparkMesh.geometry.getAttribute("aAlpha") as THREE.InstancedBufferAttribute;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const p = vfxPool.sparks[i]!;
      if (!p.active) continue;
      sparkDirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        dummy.position.set(0, -100, 0);
        dummy.scale.set(0.001, 0.001, 0.001);
        dummy.updateMatrix();
        sparkMesh.setMatrixAt(i, dummy.matrix);
        sparkAlphaAttr.setX(i, 0);
        continue;
      }

      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.06) {
        p.y = 0.06;
        p.vy = Math.abs(p.vy) * 0.38;
      }

      const ratio = p.age / p.life;
      const sc = p.startScale + (p.endScale - p.startScale) * ratio;
      const speed = Math.hypot(p.vx, p.vy, p.vz);
      const projX = p.vx * camRight.x + p.vy * camRight.y + p.vz * camRight.z;
      const projY = p.vx * camUp.x + p.vy * camUp.y + p.vz * camUp.z;
      const streakAng = Math.atan2(projY, projX);
      const streakLen = sc * (1.7 + Math.min(speed * 0.14, 2.8));
      const streakThick = sc * 0.56;

      dummy.position.set(p.x, p.y, p.z);
      dummy.quaternion.copy(cam.quaternion);
      rotZQuat.setFromAxisAngle(zAxis, streakAng);
      dummy.quaternion.multiply(rotZQuat);
      dummy.scale.set(streakLen, streakThick, 1);
      dummy.updateMatrix();

      sparkMesh.setMatrixAt(i, dummy.matrix);
      sparkColorAttr.setXYZ(i, p.r, p.g, p.b);
      sparkAlphaAttr.setX(i, p.peakAlpha * Math.pow(1 - ratio, 0.85));
    }
    if (sparkDirty) {
      sparkMesh.instanceMatrix.needsUpdate = true;
      sparkColorAttr.needsUpdate = true;
      sparkAlphaAttr.needsUpdate = true;
    }
  });

  return (
    <group>
      <instancedMesh
        ref={smokeMeshRef}
        args={[resources.smokeBuf.geo, resources.smokeMat, MAX_SMOKE]}
        frustumCulled={false}
        renderOrder={2}
      />
      <instancedMesh
        ref={sparkMeshRef}
        args={[resources.sparkBuf.geo, resources.sparkMat, MAX_SPARKS]}
        frustumCulled={false}
        renderOrder={3}
      />
      <instancedMesh ref={skidMeshRef} args={[undefined, undefined, MAX_SKIDS]} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial
          map={resources.skidTex}
          transparent
          opacity={0.56}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
        />
      </instancedMesh>
    </group>
  );
}
