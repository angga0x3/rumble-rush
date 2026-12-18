import { FreeCamera, Vector3, type Engine, type Scene } from "@babylonjs/core";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import { useGameStore } from "@/stores/useGameStore";

const CAMERA_PROFILES = {
  chase: { distance: 9.2, height: 3.35, lookAhead: 12, baseFov: 60, boostFov: 74 },
  near: { distance: 6.4, height: 2.3, lookAhead: 14, baseFov: 64, boostFov: 78 },
  hood: { distance: -0.35, height: 1.5, lookAhead: 26, baseFov: 68, boostFov: 80 },
} as const;

const DEG2RAD = Math.PI / 180;

/**
 * Smooth velocity-, drift-, and boost-reactive Babylon.js third-person camera:
 *  - Menu 3/4 showcase sway framing the sculpted vehicle on the right (centered on portrait phones)
 *  - Countdown dramatic front-to-rear sweep
 *  - Chase / Near / Hood profiles, drift apex outside swing, landing dip, shake, rear look-back, & boost FOV punch
 */
export class BabylonCameraRig {
  public readonly camera: FreeCamera;
  private initialized = false;
  private readonly desiredPos = new Vector3();
  private readonly desiredLook = new Vector3();
  private readonly currentLook = new Vector3(0, 1.5, 0);
  private currentFovDeg = 44;
  private smoothedLateralLead = 0;
  private smoothedDriftSwing = 0;

  constructor(private readonly scene: Scene, private readonly engine: Engine) {
    this.camera = new FreeCamera("rumbleMainCamera", new Vector3(5, 2.2, 16), scene);
    this.camera.minZ = 0.5;
    this.camera.maxZ = 1650;
    this.camera.fov = this.currentFovDeg * DEG2RAD;
    scene.activeCamera = this.camera;
  }

  public update(deltaSeconds: number, elapsedSeconds: number): void {
    const dt = Math.min(deltaSeconds, 0.05);
    const { phase: rawPhase, cameraMode } = useGameStore.getState();
    const phase = rawPhase === "lobby" ? "menu" : rawPhase;
    const veh = simulationRuntime.vehicle;
    const [vx, vy, vz] = veh.renderPosition;
    const yaw = veh.renderYaw;

    const forwardX = -Math.sin(yaw);
    const forwardZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    const w = this.engine.getRenderWidth() || 1280;
    const h = this.engine.getRenderHeight() || 720;
    const aspect = w / h;
    const isPortrait = aspect < 0.9;

    if (phase === "menu") {
      this.smoothedLateralLead = 0;
      this.smoothedDriftSwing = 0;
      const t = elapsedSeconds * 0.24;
      const sway = Math.sin(t) * 0.42;
      const angle = 0.78 + sway;
      const radius = isPortrait ? 8.8 : 7.0;
      const sideX = Math.sin(angle);
      const frontZ = Math.cos(angle);
      this.desiredPos.set(
        vx + rightX * (sideX * radius) + forwardX * (frontZ * radius),
        vy + (isPortrait ? 2.5 : 1.95) + Math.cos(t * 1.3) * 0.14,
        vz + rightZ * (sideX * radius) + forwardZ * (frontZ * radius),
      );
      if (isPortrait) {
        this.desiredLook.set(vx, vy + 0.35, vz);
      } else {
        const lx = vx - this.desiredPos.x;
        const lz = vz - this.desiredPos.z;
        const lLen = Math.hypot(lx, lz) || 1;
        const camLeftX = lz / lLen;
        const camLeftZ = -lx / lLen;
        this.desiredLook.set(vx + camLeftX * 1.9, vy + 0.85, vz + camLeftZ * 1.9);
      }
    } else if (phase === "countdown") {
      this.smoothedLateralLead = 0;
      this.smoothedDriftSwing = 0;
      const progress = 1 - Math.max(0, Math.min(1, simulationRuntime.countdownRemaining / 3));
      const eased = 1 - Math.pow(1 - progress, 3);
      const startAngle = Math.PI * 0.52;
      const endAngle = Math.PI;
      const angle = startAngle + (endAngle - startAngle) * eased;
      const profile = CAMERA_PROFILES[cameraMode];
      const baseDist = (cameraMode === "hood" ? 7.5 : profile.distance) + (isPortrait ? 3.2 : 0);
      const radius = baseDist * (1.05 - 0.05 * eased);
      const side = Math.sin(angle);
      const along = Math.cos(angle);
      this.desiredPos.set(
        vx + rightX * (side * radius) + forwardX * (along * radius),
        vy + 2.3 + (profile.height - 2.3) * eased + (isPortrait ? 0.65 : 0),
        vz + rightZ * (side * radius) + forwardZ * (along * radius),
      );
      this.desiredLook.set(vx + forwardX * (8 * eased), vy + 1.25, vz + forwardZ * (8 * eased));
    } else if (phase === "finished") {
      this.smoothedLateralLead = 0;
      this.smoothedDriftSwing = 0;
      const t = elapsedSeconds * 0.55;
      const radius = 10.5;
      this.desiredPos.set(
        vx + Math.cos(t) * radius,
        vy + 3.6 + Math.sin(t * 0.7) * 0.4,
        vz + Math.sin(t) * radius,
      );
      this.desiredLook.set(vx, vy + 1.0, vz);
    } else {
      const profile = CAMERA_PROFILES[cameraMode];
      const portraitPull = isPortrait && cameraMode !== "hood" ? 3.2 : 0;
      const speedPullback =
        cameraMode === "hood" ? 0 : Math.min(Math.abs(veh.forwardSpeed) * 0.032, 2.2);
      const dist = profile.distance + portraitPull + speedPullback;

      const dirSign = veh.lookBack ? -1 : 1;
      const targetDriftSwing = veh.lookBack || cameraMode === "hood" ? 0 : -veh.driftDirection * 2.15;
      const targetLateralLead = veh.lookBack ? 0 : -veh.steerVisual * (cameraMode === "hood" ? 1.1 : 3.0);
      const swayAlpha = veh.lookBack ? 1 : 1 - Math.exp(-9.5 * dt);
      this.smoothedDriftSwing += (targetDriftSwing - this.smoothedDriftSwing) * swayAlpha;
      this.smoothedLateralLead += (targetLateralLead - this.smoothedLateralLead) * swayAlpha;
      const driftSwing = this.smoothedDriftSwing;
      const lateralLead = this.smoothedLateralLead;
      const landingDip = -veh.landingImpulse * 0.42;

      const shake = simulationRuntime.cameraShake;
      const shakeX = shake > 0.01 ? Math.sin(elapsedSeconds * 68) * shake : 0;
      const shakeY = shake > 0.01 ? Math.cos(elapsedSeconds * 79) * shake * 0.65 : 0;

      const effectiveDist = veh.lookBack && cameraMode === "hood" ? 7.5 : dist;
      this.desiredPos.set(
        vx - forwardX * (effectiveDist * dirSign) + rightX * (driftSwing + lateralLead * 0.16 + shakeX),
        Math.max(
          vy + profile.height + (isPortrait && cameraMode !== "hood" ? 0.65 : 0) + landingDip + shakeY,
          1.15,
        ),
        vz - forwardZ * (effectiveDist * dirSign) + rightZ * (driftSwing + lateralLead * 0.16 + shakeX),
      );
      this.desiredLook.set(
        vx + forwardX * (profile.lookAhead * dirSign) + rightX * lateralLead,
        vy + 1.35,
        vz + forwardZ * (profile.lookAhead * dirSign) + rightZ * lateralLead,
      );
    }

    if (!this.initialized) {
      this.camera.position.copyFrom(this.desiredPos);
      this.currentLook.copyFrom(this.desiredLook);
      this.initialized = true;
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
      const posAlpha = 1 - Math.exp(-posLambda * dt);
      const lookAlpha = 1 - Math.exp(-lookLambda * dt);
      Vector3.LerpToRef(this.camera.position, this.desiredPos, posAlpha, this.camera.position);
      Vector3.LerpToRef(this.currentLook, this.desiredLook, lookAlpha, this.currentLook);
    }

    this.camera.setTarget(this.currentLook);

    const profile = CAMERA_PROFILES[cameraMode];
    const portraitFovBoost = isPortrait ? 10 : 0;
    const superKick = veh.padBoostRemaining > 0 || veh.miniTurboRemaining > 0.3 ? 4 : 0;
    const targetFovDeg =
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

    this.currentFovDeg += (targetFovDeg - this.currentFovDeg) * (1 - Math.exp(-6.5 * dt));
    this.camera.fov = this.currentFovDeg * DEG2RAD;
  }

  public dispose(): void {
    this.camera.dispose();
  }
}
