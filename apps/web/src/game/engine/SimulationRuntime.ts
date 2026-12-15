import {
  DEFAULT_TEST_VEHICLE,
  PHYSICS_CONFIG,
  RACE_CONFIG,
  WORLD_CONFIG,
  getVehicleById,
  type DriftTier,
  type HudTelemetry,
  type PlayerInputMessage,
  type RaceSummary,
  type TrackPersonalBest,
  type Vec3,
  type VehicleId,
  type VehicleStats,
} from "@rumble-rush/shared";
import {
  advanceCheckpointByIndex,
  computeArcadeGear,
  computeArcadeVehicleStep,
  evaluateCheckpointProgress,
  getNeonCanyonTrack,
  projectOntoTrack,
  type ArcadeStepResult,
  type GeneratedTrack,
} from "@rumble-rush/game-logic";
import { inputManager } from "./InputManager";

export interface MutableVehicleRuntime {
  position: Vec3;
  yaw: number;
  vx: number;
  vy: number;
  vz: number;
  forwardSpeed: number;
  lateralSpeed: number;
  steerVisual: number;
  wheelSpinRad: number;
  bodyRollRad: number;
  bodyPitchRad: number;
  boost: number;
  durability: number;
  driftCharge: number;
  driftTier: DriftTier;
  miniTurboRemaining: number;
  padBoostRemaining: number;
  isGrounded: boolean;
  isBoosting: boolean;
  isDrifting: boolean;
  isWrongWay: boolean;
  lookBack: boolean;
  driftDirection: number; // -1 left, +1 right, 0 none
  landingImpulse: number;
}

export interface PhysicsBodySnapshot {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  isGrounded: boolean;
}

export type GameEvent =
  | { type: "CHECKPOINT"; index: number; total: number; lapTimeMs: number }
  | { type: "LAP_COMPLETE"; completedLap: number; lapTimeMs: number; isBest: boolean }
  | { type: "BOOST_PAD"; padId: string; position: Vec3 }
  | { type: "MINI_TURBO"; tier: DriftTier; position: Vec3 }
  | { type: "WALL_IMPACT"; position: Vec3; intensity: number }
  | { type: "LANDING"; position: Vec3; speed: number }
  | { type: "COUNTDOWN_TICK"; value: number }
  | { type: "RACE_START" }
  | { type: "RACE_FINISH"; summary: RaceSummary };

export type RuntimePhase = "menu" | "countdown" | "racing" | "finished";

type HudListener = (snapshot: HudTelemetry) => void;
type EventListener = (event: GameEvent) => void;

const WHEEL_RADIUS_M = 0.43;
const HUD_SYNC_INTERVAL = 1 / PHYSICS_CONFIG.hudSyncHz;
const COUNTDOWN_DURATION_S = 3.0;
const BEST_RECORD_STORAGE_KEY = "rumble-rush:records:neon-canyon:v1";

function loadPersonalBest(): TrackPersonalBest {
  if (typeof window === "undefined") {
    return { bestRaceMs: null, bestLapMs: null, bestVehicleId: null };
  }
  try {
    const raw = window.localStorage.getItem(BEST_RECORD_STORAGE_KEY);
    if (!raw) return { bestRaceMs: null, bestLapMs: null, bestVehicleId: null };
    const parsed = JSON.parse(raw) as Partial<TrackPersonalBest>;
    return {
      bestRaceMs: typeof parsed.bestRaceMs === "number" ? parsed.bestRaceMs : null,
      bestLapMs: typeof parsed.bestLapMs === "number" ? parsed.bestLapMs : null,
      bestVehicleId: typeof parsed.bestVehicleId === "string" ? (parsed.bestVehicleId as VehicleId) : null,
    };
  } catch {
    return { bestRaceMs: null, bestLapMs: null, bestVehicleId: null };
  }
}

function savePersonalBest(record: TrackPersonalBest): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BEST_RECORD_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage quota / private mode failures cleanly
  }
}

/**
 * Standalone simulation state manager separated from React's render lifecycle.
 * Handles fixed-step arcade vehicle physics, 3-2-1-GO countdown, lap & split timers,
 * Rapier sensor events, wrong-way detection, personal best persistence, and VFX event pub/sub.
 */
export class SimulationRuntime {
  public readonly track: GeneratedTrack = getNeonCanyonTrack();
  public stats: VehicleStats = DEFAULT_TEST_VEHICLE;
  public readonly vehicle: MutableVehicleRuntime;

  public phase: RuntimePhase = "menu";
  public checkpointIndex = 0;
  public lap = 1;
  public readonly totalLaps: number = RACE_CONFIG.laps;
  public raceTimeMs = 0;
  public currentLapMs = 0;
  public lapTimesMs: number[] = [];
  public bestLapMs: number | null = null;
  public personalBest: TrackPersonalBest = { bestRaceMs: null, bestLapMs: null, bestVehicleId: null };
  public countdownRemaining = COUNTDOWN_DURATION_S;
  public countdownValue = 3;
  public progressRatio = 0;
  public tick = 0;
  public inputSequence = 0;
  public cameraShake = 0;

  private pendingTeleport: { position: Vec3; yaw: number } | null = null;
  private hudAccumulator = 0;
  private lastForwardSpeed = 0;
  private wasGrounded = true;
  private lastVy = 0;
  private wrongWayTimer = 0;
  private lastWallImpactAt = -10;
  private readonly boostPadCooldowns = new Map<string, number>();
  private clockSeconds = 0;
  private readonly hudListeners = new Set<HudListener>();
  private readonly eventListeners = new Set<EventListener>();

  constructor() {
    const spawn = this.getGridSpawnTransform();
    this.vehicle = {
      position: [...spawn.position] as Vec3,
      yaw: spawn.yaw,
      vx: 0,
      vy: 0,
      vz: 0,
      forwardSpeed: 0,
      lateralSpeed: 0,
      steerVisual: 0,
      wheelSpinRad: 0,
      bodyRollRad: 0,
      bodyPitchRad: 0,
      boost: 100,
      durability: this.stats.maxDurability,
      driftCharge: 0,
      driftTier: 0,
      miniTurboRemaining: 0,
      padBoostRemaining: 0,
      isGrounded: true,
      isBoosting: false,
      isDrifting: false,
      isWrongWay: false,
      lookBack: false,
      driftDirection: 0,
      landingImpulse: 0,
    };
  }

  public hydrateRecords(): TrackPersonalBest {
    this.personalBest = loadPersonalBest();
    return this.personalBest;
  }

  public setVehicle(id: VehicleId): void {
    this.stats = getVehicleById(id);
    this.vehicle.durability = this.stats.maxDurability;
  }

  public getGridSpawnTransform(): { position: Vec3; yaw: number } {
    const grid = this.track.startingGrid[0];
    if (!grid) {
      return { position: [0, 0.08, 22], yaw: 0 };
    }
    return {
      position: [0, 0.08, grid.position[2] + 3],
      yaw: grid.yaw,
    };
  }

  public getCheckpointSpawnTransform(): { position: Vec3; yaw: number } {
    if (this.checkpointIndex === 0 && this.lap === 1 && this.raceTimeMs < 1500) {
      return this.getGridSpawnTransform();
    }
    const cp = this.track.checkpoints[this.checkpointIndex];
    if (!cp) return this.getGridSpawnTransform();
    return {
      position: [cp.position[0], 0.35, cp.position[2]],
      yaw: cp.yaw,
    };
  }

  public beginRaceCountdown(): void {
    this.phase = "countdown";
    this.countdownRemaining = COUNTDOWN_DURATION_S;
    this.countdownValue = 3;
    this.checkpointIndex = 0;
    this.lap = 1;
    this.raceTimeMs = 0;
    this.currentLapMs = 0;
    this.lapTimesMs = [];
    this.bestLapMs = null;
    this.progressRatio = 0;
    this.wrongWayTimer = 0;
    this.boostPadCooldowns.clear();
    this.queueTeleport(this.getGridSpawnTransform(), true);
    this.emitEvent({ type: "COUNTDOWN_TICK", value: 3 });
    this.emitHudSnapshot();
  }

  public returnToMenu(): void {
    this.phase = "menu";
    this.wrongWayTimer = 0;
    this.vehicle.isWrongWay = false;
    this.emitHudSnapshot();
  }

  public requestRespawnAtCheckpoint(): void {
    if (this.phase === "menu") return;
    this.wrongWayTimer = 0;
    this.queueTeleport(this.getCheckpointSpawnTransform(), false);
  }

  private queueTeleport(transform: { position: Vec3; yaw: number }, refillBoost: boolean): void {
    this.pendingTeleport = transform;
    this.vehicle.position = [...transform.position] as Vec3;
    this.vehicle.yaw = transform.yaw;
    this.vehicle.vx = 0;
    this.vehicle.vy = 0;
    this.vehicle.vz = 0;
    this.vehicle.forwardSpeed = 0;
    this.vehicle.lateralSpeed = 0;
    this.vehicle.steerVisual = 0;
    this.vehicle.bodyRollRad = 0;
    this.vehicle.bodyPitchRad = 0;
    this.vehicle.driftCharge = 0;
    this.vehicle.driftTier = 0;
    this.vehicle.miniTurboRemaining = 0;
    this.vehicle.padBoostRemaining = 0;
    this.vehicle.isBoosting = false;
    this.vehicle.isDrifting = false;
    this.vehicle.isWrongWay = false;
    this.vehicle.isGrounded = true;
    this.vehicle.driftDirection = 0;
    if (refillBoost) {
      this.vehicle.boost = 100;
    }
    this.cameraShake = 0;
    this.lastForwardSpeed = 0;
    this.emitHudSnapshot();
  }

  public consumeTeleport(): { position: Vec3; yaw: number } | null {
    const next = this.pendingTeleport;
    this.pendingTeleport = null;
    return next;
  }

  public onCheckpointSensor(index: number): void {
    if (this.phase !== "racing") return;
    const progress = advanceCheckpointByIndex(
      index,
      this.track.checkpoints.length,
      this.checkpointIndex,
      this.lap,
    );
    this.applyCheckpointProgress(progress);
  }

  public onBoostPadSensor(padId: string): void {
    if (this.phase !== "racing") return;
    const last = this.boostPadCooldowns.get(padId) ?? -10;
    if (this.clockSeconds - last < 1.1) return;
    this.boostPadCooldowns.set(padId, this.clockSeconds);

    this.vehicle.padBoostRemaining = 1.05;
    this.vehicle.boost = Math.min(100, this.vehicle.boost + 18);
    this.cameraShake = Math.max(this.cameraShake, 0.24);
    this.emitEvent({
      type: "BOOST_PAD",
      padId,
      position: [...this.vehicle.position] as Vec3,
    });
  }

  public onWallImpact(speedMs: number): void {
    if (this.phase !== "racing") return;
    if (speedMs < 9) return;
    if (this.clockSeconds - this.lastWallImpactAt < 0.08) return;
    this.lastWallImpactAt = this.clockSeconds;

    const intensity = Math.min(1, (speedMs - 8) / 38);
    this.cameraShake = Math.max(this.cameraShake, intensity * 0.26);
    this.emitEvent({
      type: "WALL_IMPACT",
      position: [...this.vehicle.position] as Vec3,
      intensity,
    });
  }

  private applyCheckpointProgress(progress: ReturnType<typeof advanceCheckpointByIndex>): void {
    if (!progress.crossedCheckpoint) return;

    this.checkpointIndex = progress.checkpointIndex;
    if (progress.completedLap) {
      const completedLap = this.lap;
      const lapTime = Math.round(this.currentLapMs);
      this.lapTimesMs = [...this.lapTimesMs, lapTime];
      const isBest = this.bestLapMs === null || lapTime < this.bestLapMs;
      if (isBest) this.bestLapMs = lapTime;
      this.currentLapMs = 0;

      this.emitEvent({
        type: "LAP_COMPLETE",
        completedLap,
        lapTimeMs: lapTime,
        isBest,
      });

      if (completedLap >= this.totalLaps) {
        this.finishRace();
      } else {
        this.lap = progress.lap;
      }
    } else {
      this.emitEvent({
        type: "CHECKPOINT",
        index: progress.checkpointIndex,
        total: this.track.checkpoints.length,
        lapTimeMs: Math.round(this.currentLapMs),
      });
    }
    this.emitHudSnapshot();
  }

  private finishRace(): void {
    this.phase = "finished";
    const totalTimeMs = Math.round(this.raceTimeMs);
    const bestLapMs = this.bestLapMs ?? totalTimeMs;

    const isNewBestRace =
      this.personalBest.bestRaceMs === null || totalTimeMs < this.personalBest.bestRaceMs;
    const isNewBestLap =
      this.personalBest.bestLapMs === null || bestLapMs < this.personalBest.bestLapMs;

    if (isNewBestRace || isNewBestLap) {
      this.personalBest = {
        bestRaceMs: isNewBestRace ? totalTimeMs : this.personalBest.bestRaceMs,
        bestLapMs: isNewBestLap ? bestLapMs : this.personalBest.bestLapMs,
        bestVehicleId: isNewBestRace ? this.stats.id : this.personalBest.bestVehicleId,
      };
      savePersonalBest(this.personalBest);
    }

    const summary: RaceSummary = {
      trackId: this.track.id,
      vehicleId: this.stats.id,
      totalTimeMs,
      bestLapMs,
      lapTimesMs: [...this.lapTimesMs],
      isNewBestRace,
      isNewBestLap,
      finishedAtIso: new Date().toISOString(),
    };
    this.emitEvent({ type: "RACE_FINISH", summary });
  }

  public stepVehicle(body: PhysicsBodySnapshot, dt: number): ArcadeStepResult {
    const safeDt = Math.min(Math.max(dt, 0.001), PHYSICS_CONFIG.maxFrameDelta);
    this.clockSeconds += safeDt;

    // Handle 3-2-1-GO countdown with launch hold
    if (this.phase === "countdown") {
      this.countdownRemaining -= safeDt;
      const nextInt = Math.max(0, Math.ceil(this.countdownRemaining));
      if (nextInt !== this.countdownValue && nextInt > 0) {
        this.countdownValue = nextInt;
        this.emitEvent({ type: "COUNTDOWN_TICK", value: nextInt });
        this.emitHudSnapshot();
      }
      if (this.countdownRemaining <= 0) {
        this.phase = "racing";
        this.countdownValue = 0;
        this.emitEvent({ type: "COUNTDOWN_TICK", value: 0 });
        this.emitEvent({ type: "RACE_START" });
        this.emitHudSnapshot();
      }
    }

    const rawInput = inputManager.sample();
    const canDrive = this.phase === "racing";
    const activeInput = canDrive
      ? rawInput
      : { throttle: 0, steering: 0, drift: false, boost: false, lookBack: false };

    // Allow playful revving look (pitch kick) during countdown if holding throttle
    const revvingInCountdown = this.phase === "countdown" && rawInput.throttle > 0.2;

    const result = computeArcadeVehicleStep({
      vx: canDrive || this.phase === "finished" ? body.vx : 0,
      vy: body.vy,
      vz: canDrive || this.phase === "finished" ? body.vz : 0,
      yaw: body.yaw,
      boost: this.vehicle.boost,
      driftCharge: this.vehicle.driftCharge,
      miniTurboRemaining: this.vehicle.miniTurboRemaining,
      padBoostRemaining: this.vehicle.padBoostRemaining,
      isGrounded: body.isGrounded,
      input: activeInput,
      stats: this.stats,
      dt: safeDt,
    });

    // Landing impact detection from Rapier raycast transition
    if (body.isGrounded && !this.wasGrounded && this.lastVy < -7.5) {
      const impact = Math.min(1, Math.abs(this.lastVy) / 22);
      this.vehicle.landingImpulse = impact;
      this.cameraShake = Math.max(this.cameraShake, impact * 0.2);
      this.emitEvent({
        type: "LANDING",
        position: [body.x, body.y, body.z],
        speed: Math.abs(this.lastVy),
      });
    }
    this.wasGrounded = body.isGrounded;
    this.lastVy = body.vy;

    // Emit mini-turbo burst event when released after a drift
    if (result.releasedMiniTurboTier > 0) {
      this.cameraShake = Math.max(this.cameraShake, result.releasedMiniTurboTier === 2 ? 0.22 : 0.14);
      this.emitEvent({
        type: "MINI_TURBO",
        tier: result.releasedMiniTurboTier,
        position: [body.x, body.y, body.z],
      });
    }

    // Update mutable runtime state
    this.vehicle.position[0] = body.x;
    this.vehicle.position[1] = body.y;
    this.vehicle.position[2] = body.z;
    this.vehicle.yaw = body.yaw;
    this.vehicle.vx = result.vx;
    this.vehicle.vy = result.vy;
    this.vehicle.vz = result.vz;
    this.vehicle.forwardSpeed = result.forwardSpeed;
    this.vehicle.lateralSpeed = result.lateralSpeed;
    this.vehicle.boost = result.boost;
    this.vehicle.driftCharge = result.driftCharge;
    this.vehicle.driftTier = result.driftTier;
    this.vehicle.miniTurboRemaining = result.miniTurboRemaining;
    this.vehicle.padBoostRemaining = result.padBoostRemaining;
    this.vehicle.isGrounded = body.isGrounded;
    this.vehicle.isBoosting = result.isBoosting;
    this.vehicle.isDrifting = result.isDrifting;
    this.vehicle.lookBack = canDrive && rawInput.lookBack;

    const targetDriftDir = result.isDrifting ? Math.sign(activeInput.steering) : 0;
    this.vehicle.driftDirection +=
      (targetDriftDir - this.vehicle.driftDirection) * (1 - Math.exp(-7 * safeDt));
    this.vehicle.landingImpulse *= Math.exp(-9 * safeDt);

    // Smooth visual suspension cues (cosmetic only)
    const steerTarget = -(this.phase === "countdown" ? rawInput.steering : activeInput.steering) * 0.45;
    this.vehicle.steerVisual += (steerTarget - this.vehicle.steerVisual) * (1 - Math.exp(-15 * safeDt));
    this.vehicle.wheelSpinRad += (result.forwardSpeed / WHEEL_RADIUS_M) * safeDt;

    const speedRatio = Math.min(Math.abs(result.forwardSpeed) / this.stats.topSpeedMs, 1.35);
    const rollTarget = activeInput.steering * (result.isDrifting ? 0.12 : 0.068) * speedRatio;
    this.vehicle.bodyRollRad += (rollTarget - this.vehicle.bodyRollRad) * (1 - Math.exp(-10 * safeDt));

    const accel = (result.forwardSpeed - this.lastForwardSpeed) / safeDt;
    const revKick = revvingInCountdown ? 0.025 + Math.sin(this.clockSeconds * 42) * 0.008 : 0;
    const pitchTarget = Math.max(-0.065, Math.min(0.075, accel * 0.00125)) + revKick;
    this.vehicle.bodyPitchRad += (pitchTarget - this.vehicle.bodyPitchRad) * (1 - Math.exp(-11 * safeDt));
    this.lastForwardSpeed = result.forwardSpeed;

    // Camera shake decay
    const baselineShake = result.isBoosting ? 0.11 : 0;
    this.cameraShake += (baselineShake - this.cameraShake) * (1 - Math.exp(-11 * safeDt));

    // Race timers, wrong-way check, and geometric checkpoint fallback
    if (this.phase === "racing") {
      const dtMs = safeDt * 1000;
      this.raceTimeMs += dtMs;
      this.currentLapMs += dtMs;

      const proj = projectOntoTrack(this.track, body.x, body.z, body.yaw);
      this.progressRatio = proj.progressRatio;

      if (proj.alignment < -0.45 && result.forwardSpeed > 4) {
        this.wrongWayTimer += safeDt;
      } else if (proj.alignment > -0.1) {
        this.wrongWayTimer = 0;
      }
      this.vehicle.isWrongWay = this.wrongWayTimer > 0.65;

      // Geometric backup ensures ultra-fast frames never miss a thin sensor gate
      const fallback = evaluateCheckpointProgress(
        this.vehicle.position,
        this.track.checkpoints,
        this.checkpointIndex,
        this.lap,
      );
      this.applyCheckpointProgress(fallback);
    } else {
      this.vehicle.isWrongWay = false;
    }

    if (body.y < -12) {
      this.requestRespawnAtCheckpoint();
    }

    this.tick += 1;
    this.inputSequence += 1;

    this.hudAccumulator += safeDt;
    if (this.hudAccumulator >= HUD_SYNC_INTERVAL) {
      this.hudAccumulator %= HUD_SYNC_INTERVAL;
      this.emitHudSnapshot();
    }

    return result;
  }

  public getLatestInputMessage(): PlayerInputMessage {
    const input = inputManager.sample();
    return {
      type: "PLAYER_INPUT",
      sequence: this.inputSequence,
      tick: this.tick,
      throttle: input.throttle,
      steering: input.steering,
      brake: input.throttle < 0 || input.drift,
      boost: input.boost,
    };
  }

  public getHudSnapshot(): HudTelemetry {
    const forwardKmh = this.vehicle.forwardSpeed * WORLD_CONFIG.kmhPerMeterPerSecond;
    const speedMs = Math.hypot(this.vehicle.vx, this.vehicle.vz);
    return {
      speedKmh: Math.round(speedMs * WORLD_CONFIG.kmhPerMeterPerSecond),
      speedMs,
      gear: computeArcadeGear(forwardKmh),
      boost: Math.round(this.vehicle.boost),
      durability: this.vehicle.durability,
      isGrounded: this.vehicle.isGrounded,
      isBoosting: this.vehicle.isBoosting,
      isDrifting: this.vehicle.isDrifting,
      isWrongWay: this.vehicle.isWrongWay,
      driftCharge: this.vehicle.driftCharge,
      driftTier: this.vehicle.driftTier,
      miniTurboRemaining: this.vehicle.miniTurboRemaining,
      steering: this.vehicle.steerVisual,
      checkpointIndex: this.checkpointIndex,
      checkpointCount: this.track.checkpoints.length,
      lap: this.lap,
      totalLaps: this.totalLaps,
      raceTimeMs: Math.round(this.raceTimeMs),
      currentLapMs: Math.round(this.currentLapMs),
      bestLapMs: this.bestLapMs,
      lapTimesMs: this.lapTimesMs,
      countdownValue: this.countdownValue,
      progressRatio: this.progressRatio,
      position: [this.vehicle.position[0], this.vehicle.position[1], this.vehicle.position[2]],
      headingRad: this.vehicle.yaw,
      tick: this.tick,
    };
  }

  public subscribeHud(listener: HudListener): () => void {
    this.hudListeners.add(listener);
    listener(this.getHudSnapshot());
    return () => {
      this.hudListeners.delete(listener);
    };
  }

  public subscribeEvents(listener: EventListener): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  public emitHudSnapshot(): void {
    if (this.hudListeners.size === 0) return;
    const snapshot = this.getHudSnapshot();
    this.hudListeners.forEach((listener) => listener(snapshot));
  }

  private emitEvent(event: GameEvent): void {
    if (this.eventListeners.size === 0) return;
    this.eventListeners.forEach((listener) => listener(event));
  }
}

export const simulationRuntime = new SimulationRuntime();
