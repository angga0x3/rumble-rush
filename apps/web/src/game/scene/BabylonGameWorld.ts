import {
  Color3,
  Color4,
  Constants,
  DirectionalLight,
  Engine,
  GlowLayer,
  HemisphericLight,
  ImageProcessingConfiguration,
  RawCubeTexture,
  Scene,
  ShadowGenerator,
  Vector3,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import {
  AI_ROSTER,
  getVehicleById,
  type QualityPreset,
  type VehicleId,
} from "@rumble-rush/shared";
import { sampleInterpolatedPose } from "@rumble-rush/game-logic";
import { inputManager } from "@/game/engine/InputManager";
import { audioEngine } from "@/game/audio/AudioEngine";
import { simulationRuntime, type RemoteRosterEntry } from "@/game/engine/SimulationRuntime";
import { useGameStore } from "@/stores/useGameStore";
import { RapierPhysicsBridge } from "@/game/physics/RapierPhysicsBridge";
import { createVfxTexturePack, type VfxTexturePack } from "@/game/effects/vfxTextures";
import { BabylonNeonCanyon } from "@/game/tracks/BabylonNeonCanyon";
import {
  createBabylonVehicle,
  type BabylonVehicleRig,
} from "@/game/vehicles/BabylonVehicleBuilder";
import { BabylonCameraRig } from "@/game/camera/BabylonCameraRig";
import { BabylonCombatArena } from "@/game/combat/BabylonCombatArena";
import { BabylonVfxSystem } from "@/game/effects/BabylonVfxSystem";

const INTERPOLATION_DELAY_MS = 100;
const COLOR_TIER_1 = Color3.FromHexString("#ffae00");
const COLOR_TIER_2 = Color3.FromHexString("#00f0ff");

/**
 * Generates a lightweight 100% offline 6-face studio-sunset reflection cubemap
 * so Babylon PBRMaterial clearcoat paint and glass canopies gleam realistically
 * with zero external CDN requests.
 */
function createOfflineSunsetEnvTexture(scene: Scene): RawCubeTexture {
  const size = 16;
  const faces: Uint8Array[] = [];

  // Face index order in Babylon RawCubeTexture: +X, -X, +Y, -Y, +Z, -Z
  const dirForFace = (face: number, u: number, v: number): [number, number, number] => {
    switch (face) {
      case 0: return [1, -v, -u];
      case 1: return [-1, -v, u];
      case 2: return [u, 1, v];
      case 3: return [u, -1, -v];
      case 4: return [u, -v, 1];
      default: return [-u, -v, -1];
    }
  };

  for (let face = 0; face < 6; face++) {
    const buf = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      const v = ((y + 0.5) / size) * 2 - 1;
      for (let x = 0; x < size; x++) {
        const u = ((x + 0.5) / size) * 2 - 1;
        const [dx, dy, dz] = dirForFace(face, u, v);
        const len = Math.hypot(dx, dy, dz) || 1;
        const nx = dx / len;
        const ny = dy / len;
        const nz = dz / len;

        // Sunset sky-to-desert reflection palette
        let r: number;
        let g: number;
        let b: number;
        if (ny >= 0) {
          const t = Math.pow(ny, 0.55);
          r = 0.96 * (1 - t) + 0.16 * t;
          g = 0.64 * (1 - t) + 0.44 * t;
          b = 0.38 * (1 - t) + 0.68 * t;
        } else {
          const t = Math.min(1, -ny * 1.4);
          r = 0.72 * (1 - t) + 0.32 * t;
          g = 0.42 * (1 - t) + 0.16 * t;
          b = 0.26 * (1 - t) + 0.12 * t;
        }

        // Bright warm studio-sun highlight lobe toward -Z/+Y
        const sunDot = Math.max(0, nx * 0.22 + ny * 0.28 - nz * 0.93);
        const sunBoost = Math.pow(sunDot, 6) * 0.95;
        // Cool overhead specular studio ring
        const topBoost = Math.max(0, ny) * 0.22;

        const idx = (y * size + x) * 4;
        buf[idx] = Math.min(255, Math.round((r + sunBoost + topBoost * 0.4) * 255));
        buf[idx + 1] = Math.min(255, Math.round((g + sunBoost * 0.85 + topBoost * 0.8) * 255));
        buf[idx + 2] = Math.min(255, Math.round((b + sunBoost * 0.55 + topBoost * 1.0) * 255));
        buf[idx + 3] = 255;
      }
    }
    faces.push(buf);
  }

  const cube = new RawCubeTexture(
    scene,
    faces,
    size,
    Constants.TEXTUREFORMAT_RGBA,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
    true,
    false,
    Constants.TEXTURE_TRILINEAR_SAMPLINGMODE,
  );
  cube.level = 1.1;
  return cube;
}

interface RemoteRigEntry {
  rig: BabylonVehicleRig;
  spinRad: number;
  vehicleId: VehicleId;
  accentColor: string;
}

/**
 * Master Babylon.js 3D game world orchestrating:
 *  - WebGL2 Engine, ACES tone mapping, GlowLayer neon bloom, & following PCF ShadowGenerator
 *  - Fixed 60 Hz Rapier 3D physics lockstep + SimulationRuntime
 *  - Smooth Neon Canyon track, PBR clearcoat player/AI/remote vehicles, combat arena, & ThinInstanced VFX
 */
export class BabylonGameWorld {
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly vfxTextures: VfxTexturePack;
  private readonly envTexture: RawCubeTexture;
  private readonly sunLight: DirectionalLight;
  private shadowGenerator: ShadowGenerator | null = null;
  private glowLayer: GlowLayer | null = null;

  private readonly physics: RapierPhysicsBridge;
  private readonly canyon: BabylonNeonCanyon;
  private readonly cameraRig: BabylonCameraRig;
  private readonly combatArena: BabylonCombatArena;
  private readonly vfxSystem: BabylonVfxSystem;

  private playerRig: BabylonVehicleRig;
  private playerVehicleId: VehicleId;
  private readonly aiRigs: BabylonVehicleRig[] = [];
  private readonly remoteRigs = new Map<string, RemoteRigEntry>();

  private currentQuality: QualityPreset;
  private elapsedSeconds = 0;
  private disposed = false;
  private readonly resizeObserver: ResizeObserver;
  private readonly unsubStore: () => void;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const initialState = useGameStore.getState();
    this.currentQuality = initialState.quality;
    this.playerVehicleId = initialState.selectedVehicleId;

    this.engine = new Engine(canvas, this.currentQuality !== "low", {
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
      stencil: true,
      adaptToDeviceRatio: true,
    });
    this.applyHardwareScaling(this.currentQuality);

    this.scene = new Scene(this.engine);
    // Match right-handed coordinate convention (+X right, +Y up, -Z forward) used by Rapier & game-logic
    this.scene.useRightHandedSystem = true;
    this.scene.clearColor = new Color4(0.05, 0.14, 0.21, 1);

    // ACES Filmic Tone Mapping for vibrant stylized arcade contrast
    this.scene.imageProcessingConfiguration.toneMappingEnabled = true;
    this.scene.imageProcessingConfiguration.toneMappingType =
      ImageProcessingConfiguration.TONEMAPPING_ACES;
    this.scene.imageProcessingConfiguration.exposure = 1.1;
    this.scene.imageProcessingConfiguration.contrast = 1.08;

    // Warm desert canyon atmospheric fog
    this.scene.fogMode = Scene.FOGMODE_LINEAR;
    this.scene.fogColor = Color3.FromHexString("#dd834d");
    this.scene.fogStart = 250;
    this.scene.fogEnd = 920;

    // Offline studio-sunset PBR reflections
    this.envTexture = createOfflineSunsetEnvTexture(this.scene);
    this.scene.environmentTexture = this.envTexture;
    this.scene.environmentIntensity = 0.85;

    // Lighting rig: warm sunset key sun + desert hemisphere bounce + cool cyan rim fill
    const hemi = new HemisphericLight("canyonHemi", new Vector3(0, 1, 0), this.scene);
    hemi.diffuse = Color3.FromHexString("#a4d8ee");
    hemi.groundColor = Color3.FromHexString("#b45534");
    hemi.intensity = 1.0;

    this.sunLight = new DirectionalLight("canyonSun", new Vector3(-0.36, -0.52, 0.9), this.scene);
    this.sunLight.position = new Vector3(36, 52, -90);
    this.sunLight.diffuse = Color3.FromHexString("#ffd4a3");
    this.sunLight.specular = Color3.FromHexString("#ffe6c4");
    this.sunLight.intensity = 2.05;
    this.sunLight.shadowMinZ = 10;
    this.sunLight.shadowMaxZ = 220;

    const fillLight = new DirectionalLight("canyonFill", new Vector3(0.55, -0.35, -0.78), this.scene);
    fillLight.diffuse = Color3.FromHexString("#a8d8ea");
    fillLight.specular = Color3.Black();
    fillLight.intensity = 0.65;

    // Shared VFX & vehicle textures + core scene subsystems
    this.vfxTextures = createVfxTexturePack(this.scene);
    this.cameraRig = new BabylonCameraRig(this.scene, this.engine);
    this.canyon = new BabylonNeonCanyon(simulationRuntime.track, this.scene);
    this.combatArena = new BabylonCombatArena(this.scene, this.vfxTextures);
    this.vfxSystem = new BabylonVfxSystem(this.scene, this.vfxTextures);

    // Build player vehicle + 7 AI rival vehicles
    this.playerRig = this.spawnPlayerRig(this.playerVehicleId);
    for (let i = 0; i < AI_ROSTER.length; i++) {
      const profile = AI_ROSTER[i]!;
      const aiRig = createBabylonVehicle(`ai_${profile.id}`, profile.vehicleId, this.scene, this.vfxTextures, {
        liveryOverride: profile.livery,
        withShield: true,
        nameplateText: profile.name,
        nameplateAccent: profile.livery.accent,
      });
      aiRig.setVisible(false);
      this.aiRigs.push(aiRig);
    }

    // Quality-dependent GlowLayer neon bloom & ShadowGenerator
    this.configureQualityEffects(this.currentQuality);

    // Direct Rapier 3D WASM physics bridge
    this.physics = new RapierPhysicsBridge(simulationRuntime.track, this.playerVehicleId);

    // Sync Zustand store changes reactively without re-mounting WebGL canvas
    this.unsubStore = useGameStore.subscribe((state, prev) => {
      if (state.selectedVehicleId !== prev.selectedVehicleId) {
        this.swapPlayerVehicle(state.selectedVehicleId);
      }
      if (state.quality !== prev.quality) {
        this.currentQuality = state.quality;
        this.applyHardwareScaling(state.quality);
        this.configureQualityEffects(state.quality);
      }
      if (state.remoteRoster !== prev.remoteRoster) {
        this.syncRemoteRoster(state.remoteRoster);
      }
    });

    // Responsive viewport resize handling (desktop + Android portrait/landscape rotation)
    this.resizeObserver = new ResizeObserver(() => {
      if (!this.disposed) this.engine.resize();
    });
    this.resizeObserver.observe(canvas);

    // Boot Rapier WASM then mark scene ready and begin render loop
    void this.start();
  }

  private async start(): Promise<void> {
    try {
      await this.physics.init();
      if (this.disposed) return;

      this.syncRemoteRoster(useGameStore.getState().remoteRoster);
      useGameStore.getState().setSceneReady(true);

      this.engine.runRenderLoop(() => {
        if (this.disposed) return;
        const deltaSec = Math.min(this.engine.getDeltaTime() * 0.001, 0.1);
        this.elapsedSeconds += deltaSec;
        this.updateFrame(deltaSec);
        this.scene.render();
      });
    } catch (err) {
      console.error("[BabylonGameWorld] Initialization failed:", err);
      if (!this.disposed) {
        useGameStore.getState().setSceneReady(false);
      }
    }
  }

  private applyHardwareScaling(quality: QualityPreset): void {
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const maxDpr = quality === "high" ? 2 : quality === "medium" ? 1.5 : 1;
    const targetDpr = Math.min(dpr, maxDpr);
    this.engine.setHardwareScalingLevel(1 / targetDpr);
  }

  private configureQualityEffects(quality: QualityPreset): void {
    // 1. Real Neon Bloom via Babylon GlowLayer (off on low preset)
    if (quality === "low") {
      if (this.glowLayer) {
        this.glowLayer.dispose();
        this.glowLayer = null;
      }
    } else if (!this.glowLayer) {
      this.glowLayer = new GlowLayer("neonBloom", this.scene, {
        mainTextureFixedSize: 256,
        blurKernelSize: quality === "high" ? 28 : 20,
      });
      this.glowLayer.intensity = 0.52;
    }

    // 2. Soft PCF car shadows via ShadowGenerator (off on low preset)
    if (this.shadowGenerator) {
      this.shadowGenerator.dispose();
      this.shadowGenerator = null;
    }
    if (quality !== "low") {
      const mapSize = quality === "high" ? 1024 : 512;
      const sg = new ShadowGenerator(mapSize, this.sunLight);
      sg.usePercentageCloserFiltering = true;
      sg.filteringQuality = ShadowGenerator.QUALITY_LOW;
      sg.bias = 0.0006;
      sg.normalBias = 0.02;
      this.shadowGenerator = sg;
      this.registerShadowCasters();
    }
  }

  private registerShadowCasters(): void {
    const sg = this.shadowGenerator;
    if (!sg) return;
    for (const m of this.playerRig.shadowCasters) {
      sg.addShadowCaster(m, false);
    }
    for (const ai of this.aiRigs) {
      for (const m of ai.shadowCasters) {
        sg.addShadowCaster(m, false);
      }
    }
  }

  private spawnPlayerRig(vehicleId: VehicleId): BabylonVehicleRig {
    const rig = createBabylonVehicle(`player_${vehicleId}`, vehicleId, this.scene, this.vfxTextures, {
      withShield: true,
    });
    const spawn = simulationRuntime.getMenuSpawnTransform();
    rig.root.position.set(spawn.position[0], spawn.position[1], spawn.position[2]);
    rig.root.rotation.y = spawn.yaw;
    return rig;
  }

  private swapPlayerVehicle(vehicleId: VehicleId): void {
    if (vehicleId === this.playerVehicleId) return;
    this.playerVehicleId = vehicleId;
    if (this.shadowGenerator) {
      for (const m of this.playerRig.shadowCasters) {
        this.shadowGenerator.removeShadowCaster(m);
      }
    }
    this.playerRig.dispose();
    this.playerRig = this.spawnPlayerRig(vehicleId);
    if (this.shadowGenerator) {
      for (const m of this.playerRig.shadowCasters) {
        this.shadowGenerator.addShadowCaster(m, false);
      }
    }
    this.physics.setVehicleClass(vehicleId);
  }

  private syncRemoteRoster(roster: RemoteRosterEntry[]): void {
    const activeIds = new Set(roster.map((r) => r.sessionId));
    for (const [id, entry] of this.remoteRigs.entries()) {
      if (!activeIds.has(id)) {
        entry.rig.dispose();
        this.remoteRigs.delete(id);
      }
    }
    for (const r of roster) {
      const existing = this.remoteRigs.get(r.sessionId);
      if (existing && existing.vehicleId === r.vehicleId && existing.accentColor === r.accentColor) {
        continue;
      }
      if (existing) {
        existing.rig.dispose();
        this.remoteRigs.delete(r.sessionId);
      }
      const baseLivery = getVehicleById(r.vehicleId).livery;
      const rig = createBabylonVehicle(`remote_${r.sessionId}`, r.vehicleId, this.scene, this.vfxTextures, {
        liveryOverride: { ...baseLivery, accent: r.accentColor, emissive: r.accentColor },
        withShield: false,
        nameplateText: r.isBot ? `${r.name} · AI` : r.name,
        nameplateAccent: r.accentColor,
      });
      rig.setVisible(false);
      this.remoteRigs.set(r.sessionId, {
        rig,
        spinRad: 0,
        vehicleId: r.vehicleId,
        accentColor: r.accentColor,
      });
    }
  }

  private updateFrame(deltaSec: number): void {
    const store = useGameStore.getState();

    // 1. Advance fixed 60 Hz Rapier + SimulationRuntime lockstep
    this.physics.update(deltaSec);
    this.physics.updateDebugWireframe(this.scene, store.showPhysicsDebug);

    // 2. Sync player vehicle visuals from sub-step interpolated render pose
    const veh = simulationRuntime.vehicle;
    const isWrecked = veh.wreckTimer > 0;
    this.playerRig.root.position.set(
      veh.renderPosition[0],
      veh.renderPosition[1],
      veh.renderPosition[2],
    );
    this.playerRig.root.rotation.set(0, veh.renderYaw, 0);

    const airPitch = veh.isGrounded ? 0 : Math.max(-0.26, Math.min(0.28, veh.vy * 0.025));
    const landingDip = -veh.landingImpulse * 0.14;
    this.playerRig.chassisPivot.position.y = isWrecked ? -0.06 : landingDip;
    this.playerRig.chassisPivot.rotation.z = isWrecked ? 0.16 : veh.bodyRollRad;
    this.playerRig.chassisPivot.rotation.x = isWrecked ? 0.08 : veh.bodyPitchRad + airPitch;
    this.playerRig.setChassisVisible(
      veh.invulnerableTimer > 0 ? Math.floor(this.elapsedSeconds * 14) % 2 === 0 : true,
    );

    this.playerRig.frontLeftSteer.rotation.y = veh.steerVisual;
    this.playerRig.frontRightSteer.rotation.y = veh.steerVisual;
    for (let i = 0; i < 4; i++) {
      this.playerRig.wheelSpinNodes[i]!.rotation.x = -veh.wheelSpinRad;
    }

    // Reactive nitro / mini-turbo plasma plumes & drift tier emissive trim
    const flicker = 0.88 + Math.sin(this.elapsedSeconds * 58) * 0.15;
    const isPadOrMini = veh.padBoostRemaining > 0 || veh.miniTurboRemaining > 0;
    const boostScaleZ = veh.isBoosting
      ? (isPadOrMini ? 2.35 : 1.85) * flicker
      : veh.forwardSpeed > 6
        ? 0.32 * flicker
        : 0.01;
    const boostScaleXY = veh.isBoosting ? (isPadOrMini ? 1.3 : 1.12) : 0.62;
    const showFlame = boostScaleZ > 0.05;
    const baseEmissive = Color3.FromHexString(simulationRuntime.stats.livery.emissive);
    const activeColor =
      veh.driftTier === 2 || veh.padBoostRemaining > 0
        ? COLOR_TIER_2
        : veh.driftTier === 1
          ? COLOR_TIER_1
          : baseEmissive;

    this.playerRig.flameLeft.setEnabled(showFlame);
    this.playerRig.flameRight.setEnabled(showFlame);
    if (showFlame) {
      this.playerRig.flameLeft.scaling.set(boostScaleXY, boostScaleXY, boostScaleZ);
      this.playerRig.flameRight.scaling.set(boostScaleXY, boostScaleXY, boostScaleZ);
      this.playerRig.flameOuterMat.emissiveColor.copyFrom(activeColor);
    }
    this.playerRig.trimMat.emissiveColor.copyFrom(activeColor);

    const input = inputManager.sample();
    const braking = input.throttle < -0.05 || veh.isDrifting;
    this.playerRig.brakeMat.emissiveColor.set(braking ? 1.8 : 0.95, braking ? 0.16 : 0.1, braking ? 0.28 : 0.18);

    // 3. Move following directional sun shadow frustum smoothly over player car
    this.sunLight.position.set(veh.renderPosition[0] + 36, 52, veh.renderPosition[2] - 90);

    // 4. Update camera BEFORE billboards/shields/VFX so basis vectors are fresh this frame
    this.cameraRig.update(deltaSec, this.elapsedSeconds);
    const camPos = this.cameraRig.camera.position;

    this.playerRig.shield?.update(veh.shieldTimer, veh.shieldFlashTimer, this.elapsedSeconds, camPos);

    // 5. Sync 7 offline AI rivals
    const showAi =
      !store.isOnline &&
      store.phase !== "menu" &&
      store.phase !== "lobby" &&
      store.soloMode === "race";
    for (let i = 0; i < this.aiRigs.length; i++) {
      const rig = this.aiRigs[i]!;
      const ai = showAi ? simulationRuntime.opponents[i] : undefined;
      if (!ai) {
        rig.setVisible(false);
        continue;
      }
      rig.setVisible(true);
      rig.root.position.set(ai.renderPosition[0], ai.renderPosition[1], ai.renderPosition[2]);
      rig.root.rotation.set(0, ai.renderYaw, 0);

      const aiWrecked = ai.wreckTimer > 0;
      rig.chassisPivot.position.y = aiWrecked ? -0.06 : 0;
      rig.chassisPivot.rotation.z = aiWrecked ? 0.16 : ai.bodyRollRad;
      rig.chassisPivot.rotation.x = aiWrecked ? 0.08 : 0;
      rig.setChassisVisible(
        ai.invulnerableTimer > 0 ? Math.floor(this.elapsedSeconds * 14) % 2 === 0 : true,
      );

      for (let w = 0; w < 4; w++) {
        rig.wheelSpinNodes[w]!.rotation.x = -ai.wheelSpinRad;
      }

      const aiFlicker = 0.88 + Math.sin(this.elapsedSeconds * 52 + i) * 0.14;
      const aiFlameZ =
        !aiWrecked && ai.isBoosting
          ? 1.75 * aiFlicker
          : !aiWrecked && ai.forwardSpeed > 12
            ? 0.25 * aiFlicker
            : 0.01;
      const showAiFlame = aiFlameZ > 0.05;
      rig.flameLeft.setEnabled(showAiFlame);
      rig.flameRight.setEnabled(showAiFlame);
      if (showAiFlame) {
        const sxy = ai.isBoosting ? 1.1 : 0.6;
        rig.flameLeft.scaling.set(sxy, sxy, aiFlameZ);
        rig.flameRight.scaling.set(sxy, sxy, aiFlameZ);
      }

      rig.shield?.update(ai.shieldTimer, ai.shieldFlashTimer, this.elapsedSeconds, camPos);

      if (rig.nameplate) {
        const dist = Math.hypot(
          ai.renderPosition[0] - veh.renderPosition[0],
          ai.renderPosition[2] - veh.renderPosition[2],
        );
        rig.nameplate.isVisible = !aiWrecked && dist > 4 && dist < 85;
      }
    }

    // 6. Sync interpolated online remote racers (Sprint 5 Colyseus)
    const showRemote =
      store.isOnline &&
      (store.phase === "countdown" || store.phase === "racing" || store.phase === "finished");
    const renderTimeMs = performance.now() - INTERPOLATION_DELAY_MS;
    for (const [sessionId, entry] of this.remoteRigs.entries()) {
      if (!showRemote) {
        entry.rig.setVisible(false);
        continue;
      }
      const remote = simulationRuntime.remoteRacers.get(sessionId);
      const pose = remote ? sampleInterpolatedPose(remote.buffer, renderTimeMs, 120) : null;
      if (!pose) {
        entry.rig.setVisible(false);
        continue;
      }
      entry.rig.setVisible(true);
      entry.rig.root.position.set(pose.x, pose.y, pose.z);
      entry.rig.root.rotation.set(0, pose.yaw, 0);

      entry.rig.chassisPivot.position.y = pose.isWrecked ? -0.06 : 0;
      entry.rig.chassisPivot.rotation.z = pose.isWrecked ? 0.16 : -pose.steerVisual * 0.14;
      entry.rig.setChassisVisible(
        pose.isInvulnerable ? Math.floor(this.elapsedSeconds * 14) % 2 === 0 : true,
      );

      entry.spinRad += (pose.speed / 0.43) * Math.min(deltaSec, 0.05);
      for (let w = 0; w < 4; w++) {
        entry.rig.wheelSpinNodes[w]!.rotation.x = -entry.spinRad;
      }

      const rFlicker = 0.88 + Math.sin(this.elapsedSeconds * 52) * 0.14;
      const rFlameZ =
        !pose.isWrecked && pose.isBoosting
          ? 1.8 * rFlicker
          : !pose.isWrecked && pose.speed > 10
            ? 0.25 * rFlicker
            : 0.01;
      const showRFlame = rFlameZ > 0.05;
      entry.rig.flameLeft.setEnabled(showRFlame);
      entry.rig.flameRight.setEnabled(showRFlame);
      if (showRFlame) {
        const sxy = pose.isBoosting ? 1.1 : 0.6;
        entry.rig.flameLeft.scaling.set(sxy, sxy, rFlameZ);
        entry.rig.flameRight.scaling.set(sxy, sxy, rFlameZ);
      }

      if (entry.rig.nameplate) {
        const dist = Math.hypot(pose.x - veh.renderPosition[0], pose.z - veh.renderPosition[2]);
        entry.rig.nameplate.isVisible = !pose.isWrecked && dist > 3 && dist < 110;
      }
    }

    // 7. Update Neon Canyon boost pad scroll, Start Gantry lights, & Checkpoint highlights
    this.canyon.update(
      deltaSec,
      store.phase,
      store.telemetry.countdownValue,
      store.telemetry.checkpointIndex,
    );

    // 8. Update 3D combat entities, ThinInstanced soft VFX, & real-time engine/drift audio
    this.combatArena.update(deltaSec, this.elapsedSeconds, showAi, this.cameraRig.camera);
    this.vfxSystem.update(deltaSec, this.cameraRig.camera);
    audioEngine.updateContinuous(deltaSec, store.phase, this.playerVehicleId);
  }

  public dispose(): void {
    this.disposed = true;
    this.unsubStore();
    this.resizeObserver.disconnect();
    this.engine.stopRenderLoop();
    this.physics.dispose();
    this.vfxSystem.dispose();
    this.combatArena.dispose();
    this.canyon.dispose();
    this.playerRig.dispose();
    this.aiRigs.forEach((r) => r.dispose());
    this.remoteRigs.forEach((e) => e.rig.dispose());
    this.remoteRigs.clear();
    this.cameraRig.dispose();
    this.shadowGenerator?.dispose();
    this.glowLayer?.dispose();
    this.vfxTextures.dispose();
    this.envTexture.dispose();
    this.scene.dispose();
    this.engine.dispose();
    useGameStore.getState().setSceneReady(false);
  }
}
