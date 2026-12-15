"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import { useGameStore } from "@/stores/useGameStore";

const desiredPos = new THREE.Vector3();
const desiredLook = new THREE.Vector3();
const currentLook = new THREE.Vector3(0, 1.5, 0);

const CAMERA_PROFILES = {
  chase: { distance: 9.2, height: 3.35, lookAhead: 12, baseFov: 60, boostFov: 74 },
  near: { distance: 6.4, height: 2.3, lookAhead: 14, baseFov: 64, boostFov: 78 },
  hood: { distance: -0.35, height: 1.5, lookAhead: 26, baseFov: 68, boostFov: 80 },
} as const;

/**
 * Smooth velocity-, drift-, and boost-reactive third-person camera with:
 * - Menu 3/4 showcase framing (highlights sculpted vehicle silhouette on the right)
 * - Countdown dramatic sweep from front-side around to chase position
 * - Drift outside swing lag, landing dip compression, boost FOV punch, and rear-view look-back
 * - Portrait mobile FOV & pullback adaptation
 */
export function ThirdPersonCamera() {
  const initializedRef = useRef(false);

  useFrame((state, delta) => {
    const camera = state.camera;
    const dt = Math.min(delta, 0.05);
    const { phase: rawPhase, cameraMode } = useGameStore.getState();
    const phase = rawPhase === "lobby" ? "menu" : rawPhase;
    const veh = simulationRuntime.vehicle;
    const [vx, vy, vz] = veh.position;

    const forwardX = -Math.sin(veh.yaw);
    const forwardZ = -Math.cos(veh.yaw);
    const rightX = Math.cos(veh.yaw);
    const rightZ = -Math.sin(veh.yaw);

    const aspect = camera instanceof THREE.PerspectiveCamera ? camera.aspect : 16 / 9;
    const isPortrait = aspect < 0.9;

    if (phase === "menu") {
      // Gently sway around the front-right 3/4 angle so the sculpted nose, livery, and turret pop
      const t = state.clock.elapsedTime * 0.24;
      const sway = Math.sin(t) * 0.42;
      const angle = 0.78 + sway; // ~45 deg off front-right nose
      const radius = isPortrait ? 8.8 : 7.0;
      const sideX = Math.sin(angle);
      const frontZ = Math.cos(angle);
      desiredPos.set(
        vx + rightX * (sideX * radius) + forwardX * (frontZ * radius),
        vy + (isPortrait ? 2.5 : 1.95) + Math.cos(t * 1.3) * 0.14,
        vz + rightZ * (sideX * radius) + forwardZ * (frontZ * radius),
      );
      // Offset look target slightly to camera-left so the car rests on the right on desktop
      if (isPortrait) {
        desiredLook.set(vx, vy + 0.35, vz);
      } else {
        const lx = vx - desiredPos.x;
        const lz = vz - desiredPos.z;
        const lLen = Math.hypot(lx, lz) || 1;
        // camRight = normalize(lookDir) x (0, 1, 0) = (-lz/lLen, 0, lx/lLen)
        const camLeftX = lz / lLen;
        const camLeftZ = -lx / lLen;
        desiredLook.set(vx + camLeftX * 1.9, vy + 0.85, vz + camLeftZ * 1.9);
      }
    } else if (phase === "countdown") {
      // Smoothly sweep from side-3/4 around behind the car as countdown ticks 3 -> 0
      const progress = 1 - Math.max(0, Math.min(1, simulationRuntime.countdownRemaining / 3));
      const eased = 1 - Math.pow(1 - progress, 3);
      const startAngle = Math.PI * 0.52;
      const endAngle = Math.PI; // directly behind
      const angle = startAngle + (endAngle - startAngle) * eased;
      const profile = CAMERA_PROFILES[cameraMode];
      const baseDist = (cameraMode === "hood" ? 7.5 : profile.distance) + (isPortrait ? 3.2 : 0);
      const radius = baseDist * (1.05 - 0.05 * eased);
      const side = Math.sin(angle);
      const along = Math.cos(angle);
      desiredPos.set(
        vx + rightX * (side * radius) + forwardX * (along * radius),
        vy + 2.3 + (profile.height - 2.3) * eased + (isPortrait ? 0.65 : 0),
        vz + rightZ * (side * radius) + forwardZ * (along * radius),
      );
      desiredLook.set(vx + forwardX * (8 * eased), vy + 1.25, vz + forwardZ * (8 * eased));
    } else if (phase === "finished") {
      // Celebratory wide orbit as the car glides past the finish line
      const t = state.clock.elapsedTime * 0.55;
      const radius = 10.5;
      desiredPos.set(
        vx + Math.cos(t) * radius,
        vy + 3.6 + Math.sin(t * 0.7) * 0.4,
        vz + Math.sin(t) * radius,
      );
      desiredLook.set(vx, vy + 1.0, vz);
    } else {
      const profile = CAMERA_PROFILES[cameraMode];
      const portraitPull = isPortrait && cameraMode !== "hood" ? 3.2 : 0;
      const speedPullback =
        cameraMode === "hood" ? 0 : Math.min(Math.abs(veh.forwardSpeed) * 0.032, 2.2);
      const dist = profile.distance + portraitPull + speedPullback;

      const dirSign = veh.lookBack ? -1 : 1;
      // Outside drift swing gives a clear view into the corner apex
      const driftSwing =
        veh.lookBack || cameraMode === "hood" ? 0 : -veh.driftDirection * 2.15;
      const lateralLead = veh.lookBack ? 0 : -veh.steerVisual * (cameraMode === "hood" ? 1.1 : 3.0);
      const landingDip = -veh.landingImpulse * 0.42;

      const shake = simulationRuntime.cameraShake;
      const shakeX = shake > 0.01 ? Math.sin(state.clock.elapsedTime * 68) * shake : 0;
      const shakeY = shake > 0.01 ? Math.cos(state.clock.elapsedTime * 79) * shake * 0.65 : 0;

      const effectiveDist = veh.lookBack && cameraMode === "hood" ? 7.5 : dist;
      desiredPos.set(
        vx - forwardX * (effectiveDist * dirSign) + rightX * (driftSwing + lateralLead * 0.16 + shakeX),
        Math.max(
          vy + profile.height + (isPortrait && cameraMode !== "hood" ? 0.65 : 0) + landingDip + shakeY,
          1.15,
        ),
        vz - forwardZ * (effectiveDist * dirSign) + rightZ * (driftSwing + lateralLead * 0.16 + shakeX),
      );
      desiredLook.set(
        vx + forwardX * (profile.lookAhead * dirSign) + rightX * lateralLead,
        vy + 1.35,
        vz + forwardZ * (profile.lookAhead * dirSign) + rightZ * lateralLead,
      );
    }

    if (!initializedRef.current) {
      camera.position.copy(desiredPos);
      currentLook.copy(desiredLook);
      initializedRef.current = true;
    } else {
      const snap = phase === "racing" && veh.lookBack;
      const posLambda = snap
        ? 30
        : phase === "menu"
          ? 4.2
          : phase === "countdown"
            ? 8.5
            : cameraMode === "hood"
              ? 28
              : 9.5;
      const lookLambda = snap ? 30 : phase === "menu" ? 5 : 14;
      camera.position.lerp(desiredPos, 1 - Math.exp(-posLambda * dt));
      currentLook.lerp(desiredLook, 1 - Math.exp(-lookLambda * dt));
    }

    camera.lookAt(currentLook);

    if (camera instanceof THREE.PerspectiveCamera) {
      const profile = CAMERA_PROFILES[cameraMode];
      const portraitFovBoost = isPortrait ? 10 : 0;
      const superKick =
        veh.padBoostRemaining > 0 || veh.miniTurboRemaining > 0.3 ? 4 : 0;
      const targetFov =
        phase === "menu"
          ? 44 + portraitFovBoost
          : phase === "countdown"
            ? 54 + portraitFovBoost
            : phase === "finished"
              ? 48 + portraitFovBoost
              : (veh.isBoosting
                  ? profile.boostFov + superKick
                  : profile.baseFov + Math.min(Math.abs(veh.forwardSpeed) * 0.12, 6)) +
                portraitFovBoost;
      const nextFov = camera.fov + (targetFov - camera.fov) * (1 - Math.exp(-6.5 * dt));
      if (Math.abs(nextFov - camera.fov) > 0.02) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }
    }
  });

  return null;
}
