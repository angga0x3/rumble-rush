import {
  AI_ROSTER,
  DEFAULT_TEST_VEHICLE,
  PHYSICS_CONFIG,
  RACE_CONFIG,
  WORLD_CONFIG,
  getVehicleById,
  type AiDifficulty,
  type AiRacerProfile,
  type DriftTier,
  type HudTelemetry,
  type PlayerInputMessage,
  type RaceSummary,
  type RacerStanding,
  type SoloMode,
  type TrackPersonalBest,
  type Vec3,
  type VehicleId,
  type VehicleStats,
} from "@rumble-rush/shared";
import {
  advanceCheckpointByIndex,
  computeAiControlInput,
  computeArcadeGear,
  computeArcadeVehicleStep,
  computeRaceProgressScore,
  computeWallImpactDamage,
  evaluateCheckpointProgress,
  getNeonCanyonTrack,
  projectOntoTrack,
  rankRacers,
  resolveVehiclePairCollision,
  type ArcadeStepResult,
  type CollidableVehicle,
  type GeneratedTrack,
  type NearbyRacer,
  type RacerProgressEntry,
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
  maxDurability: number;
  wreckTimer: number;
  invulnerableTimer: number;
  driftCharge: number;
  driftTier: DriftTier;
  miniTurboRemaining: number;
  padBoostRemaining: number;
  isGrounded: boolean;
  isBoosting: boolean;
  isDrifting: boolean;
  isWrongWay: boolean;
  lookBack: boolean;
  driftDirection: number;
  landingImpulse: number;
}

export interface MutableAiRacer {
  profile: AiRacerProfile;
  stats: VehicleStats;
  scaledStats: VehicleStats;
  position: Vec3;
  yaw: number;
  vx: number;
  vz: number;
  forwardSpeed: number;
  lateralSpeed: number;
  steerVisual: number;
  wheelSpinRad: number;
  bodyRollRad: number;
  boost: number;
  durability: number;
  maxDurability: number;
  driftCharge: number;
  driftTier: DriftTier;
  miniTurboRemaining: number;
  padBoostRemaining: number;
  isBoosting: boolean;
  isDrifting: boolean;
  wreckTimer: number;
  invulnerableTimer: number;
  damageCooldown: number;
  wrecks: number;
  checkpointIndex: number;
  lap: number;
  finished: boolean;
  finishTimeMs: number | null;
  progressRatio: number;
  sampleIndex: number;
  racePosition: number;
  phaseSeed: number;
  padCooldowns: Map<string, number>;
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

export interface PlayerStepOutput extends ArcadeStepResult {
  correctedX: number | null;
  correctedZ: number | null;
}

export type GameEvent =
  | { type: "CHECKPOINT"; index: number; total: number; lapTimeMs: number }
  | { type: "LAP_COMPLETE"; completedLap: number; lapTimeMs: number; isBest: boolean }
  | { type: "BOOST_PAD"; padId: string; position: Vec3 }
  | { type: "MINI_TURBO"; tier: DriftTier; position: Vec3 }
  | { type: "WALL_IMPACT"; position: Vec3; intensity: number; isPlayer: boolean }
  | { type: "VEHICLE_COLLISION"; position: Vec3; intensity: number; involvesPlayer: boolean }
  | { type: "PLAYER_DAMAGED"; amount: number; remaining: number }
  | { type: "RACER_WRECKED"; id: string; name: string; position: Vec3; isPlayer: boolean; byPlayer: boolean }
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
const WRECK_DURATION_S = 2.4;
const INVULN_DURATION_S = 2.4;
const PLAYER_GRID_SLOT_RACE = 4; // P5 mid-pack launch in 8-car race
const BEST_RECORD_STORAGE_KEY = "rumble-rush:records:neon-canyon:v1";

function loadPersonalBest(): TrackPersonalBest {
  if (typeof window === "undefined") {
    return { bestRaceMs: null, bestLapMs: null, bestPosition: null, bestVehicleId: null };
  }
  try {
    const raw = window.localStorage.getItem(BEST_RECORD_STORAGE_KEY);
    if (!raw) return { bestRaceMs: null, bestLapMs: null, bestPosition: null, bestVehicleId: null };
    const parsed = JSON.parse(raw) as Partial<TrackPersonalBest>;
    return {
      bestRaceMs: typeof parsed.bestRaceMs === "number" ? parsed.bestRaceMs : null,
      bestLapMs: typeof parsed.bestLapMs === "number" ? parsed.bestLapMs : null,
      bestPosition: typeof parsed.bestPosition === "number" ? parsed.bestPosition : null,
      bestVehicleId:
        typeof parsed.bestVehicleId === "string" ? (parsed.bestVehicleId as VehicleId) : null,
    };
  } catch {
    return { bestRaceMs: null, bestLapMs: null, bestPosition: null, bestVehicleId: null };
  }
}

function savePersonalBest(record: TrackPersonalBest): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BEST_RECORD_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

/**
 * Standalone simulation engine completely separated from React's render lifecycle.
 * Coordinates the player vehicle, up to 7 spline-following AI rivals, pairwise capsule
 * collisions, durability/wreck/respawn, live standings, timers, and VFX event pub/sub.
 */
export class SimulationRuntime {
  public readonly track: GeneratedTrack = getNeonCanyonTrack();
  public stats: VehicleStats = DEFAULT_TEST_VEHICLE;
  public soloMode: SoloMode = "race";
  public difficulty: AiDifficulty = "medium";
  public readonly vehicle: MutableVehicleRuntime;
  public opponents: MutableAiRacer[] = [];

  public phase: RuntimePhase = "menu";
  public checkpointIndex = 0;
  public lap = 1;
  public readonly totalLaps: number = RACE_CONFIG.laps;
  public racePosition = 1;
  public playerWrecks = 0;
  public raceTimeMs = 0;
  public currentLapMs = 0;
  public lapTimesMs: number[] = [];
  public bestLapMs: number | null = null;
  public personalBest: TrackPersonalBest = {
    bestRaceMs: null,
    bestLapMs: null,
    bestPosition: null,
    bestVehicleId: null,
  };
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
  private playerDamageCooldown = 0;
  private readonly boostPadCooldowns = new Map<string, number>();
  private clockSeconds = 0;
  private readonly hudListeners = new Set<HudListener>();
  private readonly eventListeners = new Set<EventListener>();

  // Pre-allocated collision / ranking scratch arrays to avoid per-frame GC churn
  private readonly collidables: CollidableVehicle[] = [];
  private readonly nearbyScratch: NearbyRacer[] = [];
  private readonly progressScratch: RacerProgressEntry[] = [];

  constructor() {
    const spawn = this.getMenuSpawnTransform();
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
      maxDurability: this.stats.maxDurability,
      wreckTimer: 0,
      invulnerableTimer: 0,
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
    this.vehicle.maxDurability = this.stats.maxDurability;
    this.vehicle.durability = this.stats.maxDurability;
  }

  public setSoloMode(mode: SoloMode): void {
    this.soloMode = mode;
  }

  public setDifficulty(difficulty: AiDifficulty): void {
    this.difficulty = difficulty;
  }

  public getMenuSpawnTransform(): { position: Vec3; yaw: number } {
    const grid = this.track.startingGrid[0];
    if (!grid) return { position: [0, 0.08, 22], yaw: 0 };
    return { position: [0, 0.08, grid.position[2] + 3], yaw: grid.yaw };
  }

  public getGridSpawnTransform(): { position: Vec3; yaw: number } {
    if (this.soloMode === "race") {
      const slot = this.track.startingGrid[PLAYER_GRID_SLOT_RACE];
      if (slot) {
        return { position: [slot.position[0], 0.08, slot.position[2]], yaw: slot.yaw };
      }
    }
    return this.getMenuSpawnTransform();
  }

  public getCheckpointSpawnTransform(): { position: Vec3; yaw: number } {
    if (this.checkpointIndex === 0 && this.lap === 1 && this.raceTimeMs < 1500) {
      return this.getGridSpawnTransform();
    }
    const cp = this.track.checkpoints[this.checkpointIndex];
    if (!cp) return this.getGridSpawnTransform();
    return { position: [cp.position[0], 0.35, cp.position[2]], yaw: cp.yaw };
  }

  private buildOpponentsForGrid(): MutableAiRacer[] {
    if (this.soloMode !== "race") return [];
    const aiSlots = [0, 1, 2, 3, 5, 6, 7];
    return AI_ROSTER.map((profile, idx) => {
      const slotIdx = aiSlots[idx] ?? idx;
      const slot = this.track.startingGrid[slotIdx]!;
      const stats = getVehicleById(profile.vehicleId);
      const gridProj = projectOntoTrack(this.track, slot.position[0], slot.position[2], slot.yaw);
      return {
        profile,
        stats,
        scaledStats: { ...stats },
        position: [slot.position[0], 0.04, slot.position[2]],
        yaw: slot.yaw,
        vx: 0,
        vz: 0,
        forwardSpeed: 0,
        lateralSpeed: 0,
        steerVisual: 0,
        wheelSpinRad: 0,
        bodyRollRad: 0,
        boost: 100,
        durability: stats.maxDurability,
        maxDurability: stats.maxDurability,
        driftCharge: 0,
        driftTier: 0,
        miniTurboRemaining: 0,
        padBoostRemaining: 0,
        isBoosting: false,
        isDrifting: false,
        wreckTimer: 0,
        invulnerableTimer: 0,
        damageCooldown: 0,
        wrecks: 0,
        checkpointIndex: 0,
        lap: 1,
        finished: false,
        finishTimeMs: null,
        progressRatio: gridProj.progressRatio,
        sampleIndex: gridProj.sampleIndex,
        racePosition: slotIdx + 1,
        phaseSeed: (idx + 1) * 1.73,
        padCooldowns: new Map<string, number>(),
      };
    });
  }

  public beginRaceCountdown(): void {
    this.phase = "countdown";
    this.countdownRemaining = COUNTDOWN_DURATION_S;
    this.countdownValue = 3;
    this.checkpointIndex = 0;
    this.lap = 1;
    this.playerWrecks = 0;
    this.raceTimeMs = 0;
    this.currentLapMs = 0;
    this.lapTimesMs = [];
    this.bestLapMs = null;
    this.wrongWayTimer = 0;
    this.playerDamageCooldown = 0;
    this.boostPadCooldowns.clear();
    this.opponents = this.buildOpponentsForGrid();
    this.racePosition = this.soloMode === "race" ? PLAYER_GRID_SLOT_RACE + 1 : 1;

    const spawn = this.getGridSpawnTransform();
    const spawnProj = projectOntoTrack(
      this.track,
      spawn.position[0],
      spawn.position[2],
      spawn.yaw,
    );
    this.progressRatio = spawnProj.progressRatio;
    this.queueTeleport(spawn, true, true);
    this.updateStandings();
    this.emitEvent({ type: "COUNTDOWN_TICK", value: 3 });
    this.emitHudSnapshot();
  }

  public returnToMenu(): void {
    this.phase = "menu";
    this.wrongWayTimer = 0;
    this.vehicle.isWrongWay = false;
    this.vehicle.wreckTimer = 0;
    this.vehicle.invulnerableTimer = 0;
    this.opponents = [];
    this.queueTeleport(this.getMenuSpawnTransform(), true, true);
    this.emitHudSnapshot();
  }

  public requestRespawnAtCheckpoint(): void {
    if (this.phase === "menu") return;
    this.wrongWayTimer = 0;
    const restoreHp = this.vehicle.wreckTimer > 0;
    const spawn = this.getCheckpointSpawnTransform();
    const spawnProj = projectOntoTrack(
      this.track,
      spawn.position[0],
      spawn.position[2],
      spawn.yaw,
    );
    this.progressRatio = spawnProj.progressRatio;
    this.queueTeleport(spawn, false, restoreHp);
    if (restoreHp) {
      this.vehicle.invulnerableTimer = INVULN_DURATION_S;
    }
    if (this.opponents.length > 0) {
      this.updateStandings();
    }
    this.emitHudSnapshot();
  }

  private queueTeleport(
    transform: { position: Vec3; yaw: number },
    refillBoost: boolean,
    restoreHp: boolean,
  ): void {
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
    this.vehicle.wreckTimer = 0;
    if (refillBoost) this.vehicle.boost = 100;
    if (restoreHp) {
      this.vehicle.maxDurability = this.stats.maxDurability;
      this.vehicle.durability = this.stats.maxDurability;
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

  private isDamageEnabled(): boolean {
    return this.soloMode === "race" && this.phase === "racing";
  }

  private applyPlayerDamage(amount: number): void {
    if (!this.isDamageEnabled() || amount <= 0) return;
    if (this.vehicle.wreckTimer > 0 || this.vehicle.invulnerableTimer > 0) return;
    if (this.playerDamageCooldown > 0) return;

    this.playerDamageCooldown = 0.32;
    this.vehicle.durability = Math.max(0, this.vehicle.durability - amount);
    this.emitEvent({
      type: "PLAYER_DAMAGED",
      amount,
      remaining: this.vehicle.durability,
    });

    if (this.vehicle.durability <= 0) {
      this.vehicle.wreckTimer = WRECK_DURATION_S;
      this.vehicle.isBoosting = false;
      this.vehicle.isDrifting = false;
      this.vehicle.driftCharge = 0;
      this.vehicle.driftTier = 0;
      this.playerWrecks += 1;
      this.cameraShake = 0.55;
      this.emitEvent({
        type: "RACER_WRECKED",
        id: "player",
        name: "YOU",
        position: [...this.vehicle.position] as Vec3,
        isPlayer: true,
        byPlayer: false,
      });
    }
    this.emitHudSnapshot();
  }

  private applyAiDamage(ai: MutableAiRacer, amount: number, byPlayer: boolean): void {
    if (!this.isDamageEnabled() || amount <= 0) return;
    if (ai.wreckTimer > 0 || ai.invulnerableTimer > 0 || ai.damageCooldown > 0) return;

    ai.damageCooldown = 0.32;
    ai.durability = Math.max(0, ai.durability - amount);
    if (ai.durability <= 0) {
      ai.wreckTimer = WRECK_DURATION_S;
      ai.isBoosting = false;
      ai.isDrifting = false;
      ai.wrecks += 1;
      this.emitEvent({
        type: "RACER_WRECKED",
        id: ai.profile.id,
        name: ai.profile.name,
        position: [...ai.position] as Vec3,
        isPlayer: false,
        byPlayer,
      });
    }
  }

  public onCheckpointSensor(index: number): void {
    if (this.phase !== "racing" || this.vehicle.wreckTimer > 0) return;
    const progress = advanceCheckpointByIndex(
      index,
      this.track.checkpoints.length,
      this.checkpointIndex,
      this.lap,
    );
    this.applyCheckpointProgress(progress);
  }

  public onBoostPadSensor(padId: string): void {
    if (this.phase !== "racing" || this.vehicle.wreckTimer > 0) return;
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
    if (this.clockSeconds - this.lastWallImpactAt < 0.1) return;
    this.lastWallImpactAt = this.clockSeconds;

    const intensity = Math.min(1, (speedMs - 8) / 38);
    this.cameraShake = Math.max(this.cameraShake, intensity * 0.26);
    this.emitEvent({
      type: "WALL_IMPACT",
      position: [...this.vehicle.position] as Vec3,
      intensity,
      isPlayer: true,
    });

    const dmg = computeWallImpactDamage(speedMs, this.stats.mass);
    if (dmg > 0) {
      this.applyPlayerDamage(dmg);
    }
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

  private updateStandings(): Map<string, number> {
    this.progressScratch.length = 0;
    const totalLength = this.track.totalLength;
    const checkpointCount = this.track.checkpoints.length;

    this.progressScratch.push({
      id: "player",
      lap: this.lap,
      checkpointIndex: this.checkpointIndex,
      checkpointCount,
      progressRatio: this.progressRatio,
      totalLength,
      finished: this.phase === "finished",
      finishTimeMs: this.phase === "finished" ? this.raceTimeMs : null,
    });

    for (const ai of this.opponents) {
      this.progressScratch.push({
        id: ai.profile.id,
        lap: ai.lap,
        checkpointIndex: ai.checkpointIndex,
        checkpointCount,
        progressRatio: ai.progressRatio,
        totalLength,
        finished: ai.finished,
        finishTimeMs: ai.finishTimeMs,
      });
    }

    const ranking = rankRacers(this.progressScratch);
    this.racePosition = ranking.get("player") ?? 1;
    for (const ai of this.opponents) {
      ai.racePosition = ranking.get(ai.profile.id) ?? 2;
    }
    return ranking;
  }

  private buildFinalStandings(totalTimeMs: number): RacerStanding[] {
    const ranking = this.updateStandings();
    const totalRaceMeters = this.totalLaps * this.track.totalLength;
    const list: RacerStanding[] = [
      {
        id: "player",
        name: "YOU",
        vehicleId: this.stats.id,
        isPlayer: true,
        position: ranking.get("player") ?? 1,
        finishTimeMs: totalTimeMs,
        estimated: false,
        lap: this.totalLaps,
        wrecks: this.playerWrecks,
        accentColor: this.stats.livery.accent,
      },
    ];

    for (const ai of this.opponents) {
      let finishMs = ai.finishTimeMs;
      let estimated = false;
      if (finishMs === null) {
        const covered = Math.max(
          0,
          computeRaceProgressScore({
            id: ai.profile.id,
            lap: ai.lap,
            checkpointIndex: ai.checkpointIndex,
            checkpointCount: this.track.checkpoints.length,
            progressRatio: ai.progressRatio,
            totalLength: this.track.totalLength,
            finished: false,
            finishTimeMs: null,
          }),
        );
        const remaining = Math.max(5, totalRaceMeters - covered);
        const avgSpeed = Math.max(24, ai.stats.topSpeedMs * 0.85 * ai.profile.skill);
        finishMs = Math.round(totalTimeMs + (remaining / avgSpeed) * 1000);
        estimated = true;
      }
      list.push({
        id: ai.profile.id,
        name: ai.profile.name,
        vehicleId: ai.profile.vehicleId,
        isPlayer: false,
        position: ranking.get(ai.profile.id) ?? 8,
        finishTimeMs: finishMs,
        estimated,
        lap: ai.lap,
        wrecks: ai.wrecks,
        accentColor: ai.profile.livery.accent,
      });
    }

    list.sort((a, b) => a.position - b.position);
    return list;
  }

  private finishRace(): void {
    this.phase = "finished";
    const totalTimeMs = Math.round(this.raceTimeMs);
    const bestLapMs = this.bestLapMs ?? totalTimeMs;
    const standings = this.buildFinalStandings(totalTimeMs);
    const finalPosition = standings.find((s) => s.isPlayer)?.position ?? 1;

    const isNewBestRace =
      this.personalBest.bestRaceMs === null || totalTimeMs < this.personalBest.bestRaceMs;
    const isNewBestLap =
      this.personalBest.bestLapMs === null || bestLapMs < this.personalBest.bestLapMs;
    const isNewBestPos =
      this.soloMode === "race" &&
      (this.personalBest.bestPosition === null || finalPosition < this.personalBest.bestPosition);

    if (isNewBestRace || isNewBestLap || isNewBestPos) {
      this.personalBest = {
        bestRaceMs: isNewBestRace ? totalTimeMs : this.personalBest.bestRaceMs,
        bestLapMs: isNewBestLap ? bestLapMs : this.personalBest.bestLapMs,
        bestPosition: isNewBestPos ? finalPosition : this.personalBest.bestPosition,
        bestVehicleId: isNewBestRace ? this.stats.id : this.personalBest.bestVehicleId,
      };
      savePersonalBest(this.personalBest);
    }

    const summary: RaceSummary = {
      trackId: this.track.id,
      soloMode: this.soloMode,
      difficulty: this.difficulty,
      vehicleId: this.stats.id,
      finalPosition,
      totalRacers: standings.length,
      totalTimeMs,
      bestLapMs,
      lapTimesMs: [...this.lapTimesMs],
      wrecks: this.playerWrecks,
      standings,
      isNewBestRace,
      isNewBestLap,
      finishedAtIso: new Date().toISOString(),
    };
    this.emitEvent({ type: "RACE_FINISH", summary });
  }

  private stepOpponents(dt: number): void {
    if (this.opponents.length === 0) return;
    if (this.phase !== "racing" && this.phase !== "finished") return;

    const totalLength = this.track.totalLength;
    const checkpointCount = this.track.checkpoints.length;
    const halfRoad = this.track.roadWidth * 0.5;
    const maxLateral = halfRoad - 1.25;

    const playerScore = computeRaceProgressScore({
      id: "player",
      lap: this.lap,
      checkpointIndex: this.checkpointIndex,
      checkpointCount,
      progressRatio: this.progressRatio,
      totalLength,
      finished: this.phase === "finished",
      finishTimeMs: this.phase === "finished" ? this.raceTimeMs : null,
    });

    // Populate nearby-racer scratch array once for all AI bots
    this.nearbyScratch.length = 0;
    this.nearbyScratch.push({
      id: "player",
      x: this.vehicle.position[0],
      z: this.vehicle.position[2],
      isWrecked: this.vehicle.wreckTimer > 0,
    });
    for (const ai of this.opponents) {
      this.nearbyScratch.push({
        id: ai.profile.id,
        x: ai.position[0],
        z: ai.position[2],
        isWrecked: ai.wreckTimer > 0,
      });
    }

    for (const ai of this.opponents) {
      if (ai.invulnerableTimer > 0) ai.invulnerableTimer = Math.max(0, ai.invulnerableTimer - dt);
      if (ai.damageCooldown > 0) ai.damageCooldown = Math.max(0, ai.damageCooldown - dt);

      if (ai.wreckTimer > 0) {
        ai.wreckTimer = Math.max(0, ai.wreckTimer - dt);
        ai.vx *= Math.exp(-3.5 * dt);
        ai.vz *= Math.exp(-3.5 * dt);
        ai.position[0] += ai.vx * dt;
        ai.position[2] += ai.vz * dt;
        ai.forwardSpeed = Math.hypot(ai.vx, ai.vz);
        if (ai.wreckTimer <= 0) {
          const cp = this.track.checkpoints[ai.checkpointIndex] ?? this.track.checkpoints[0]!;
          const rx = Math.cos(cp.yaw);
          const rz = -Math.sin(cp.yaw);
          const offset = ai.profile.preferredLane * 0.65;
          ai.position[0] = cp.position[0] + rx * offset;
          ai.position[2] = cp.position[2] + rz * offset;
          ai.yaw = cp.yaw;
          ai.vx = 0;
          ai.vz = 0;
          ai.forwardSpeed = 0;
          ai.durability = ai.maxDurability;
          ai.invulnerableTimer = INVULN_DURATION_S;
        }
        continue;
      }

      const proj = projectOntoTrack(this.track, ai.position[0], ai.position[2], ai.yaw);
      ai.sampleIndex = proj.sampleIndex;
      ai.progressRatio = proj.progressRatio;

      const aiScore = computeRaceProgressScore({
        id: ai.profile.id,
        lap: ai.lap,
        checkpointIndex: ai.checkpointIndex,
        checkpointCount,
        progressRatio: ai.progressRatio,
        totalLength,
        finished: ai.finished,
        finishTimeMs: ai.finishTimeMs,
      });

      const laneWave = Math.sin(this.clockSeconds * 0.45 + ai.phaseSeed) * 1.4;
      const decision = computeAiControlInput({
        track: this.track,
        selfId: ai.profile.id,
        sampleIndex: ai.sampleIndex,
        x: ai.position[0],
        z: ai.position[2],
        yaw: ai.yaw,
        speedMs: Math.hypot(ai.vx, ai.vz),
        boost: ai.boost,
        preferredLane: ai.profile.preferredLane,
        skill: ai.profile.skill,
        difficulty: this.difficulty,
        aggression: ai.profile.aggression,
        gapToPlayerMeters: aiScore - playerScore,
        nearbyRacers: this.nearbyScratch,
        laneWave,
      });

      // Gentle cooldown pace once an AI completes the race
      const pace = ai.finished ? decision.paceMultiplier * 0.65 : decision.paceMultiplier;
      ai.scaledStats.topSpeedMs = ai.stats.topSpeedMs * pace;
      ai.scaledStats.boostTopSpeedMs = ai.stats.boostTopSpeedMs * pace;
      ai.scaledStats.acceleration = ai.stats.acceleration * (0.85 + 0.15 * pace);

      const step = computeArcadeVehicleStep({
        vx: ai.vx,
        vy: 0,
        vz: ai.vz,
        yaw: ai.yaw,
        boost: ai.boost,
        driftCharge: ai.driftCharge,
        miniTurboRemaining: ai.miniTurboRemaining,
        padBoostRemaining: ai.padBoostRemaining,
        isGrounded: true,
        input: decision.input,
        stats: ai.scaledStats,
        dt,
      });

      ai.vx = step.vx;
      ai.vz = step.vz;
      ai.yaw += step.yawVelocity * dt;
      ai.position[0] += ai.vx * dt;
      ai.position[2] += ai.vz * dt;
      ai.forwardSpeed = step.forwardSpeed;
      ai.lateralSpeed = step.lateralSpeed;
      ai.boost = step.boost;
      ai.driftCharge = step.driftCharge;
      ai.driftTier = step.driftTier;
      ai.miniTurboRemaining = step.miniTurboRemaining;
      ai.padBoostRemaining = step.padBoostRemaining;
      ai.isBoosting = step.isBoosting;
      ai.isDrifting = step.isDrifting;

      ai.steerVisual +=
        (-decision.input.steering * 0.42 - ai.steerVisual) * (1 - Math.exp(-12 * dt));
      ai.wheelSpinRad += (ai.forwardSpeed / WHEEL_RADIUS_M) * dt;
      ai.bodyRollRad +=
        (decision.input.steering * (ai.isDrifting ? 0.1 : 0.055) - ai.bodyRollRad) *
        (1 - Math.exp(-10 * dt));

      // Keep AI smoothly contained within Neon Canyon barriers
      const afterProj = projectOntoTrack(this.track, ai.position[0], ai.position[2], ai.yaw);
      if (Math.abs(afterProj.signedLateralDistance) > maxLateral) {
        const s = this.track.samples[afterProj.sampleIndex]!;
        const side = Math.sign(afterProj.signedLateralDistance);
        ai.position[0] = s.position[0] + s.right[0] * side * maxLateral;
        ai.position[2] = s.position[2] + s.right[1] * side * maxLateral;
        const outward = ai.vx * s.right[0] * side + ai.vz * s.right[1] * side;
        if (outward > 0) {
          ai.vx -= s.right[0] * side * outward * 1.15;
          ai.vz -= s.right[1] * side * outward * 1.15;
          if (outward > 11) {
            this.emitEvent({
              type: "WALL_IMPACT",
              position: [...ai.position] as Vec3,
              intensity: Math.min(1, outward / 30),
              isPlayer: false,
            });
            this.applyAiDamage(ai, computeWallImpactDamage(outward * 1.5, ai.stats.mass), false);
          }
        }
      }

      // Check turbo boost pads for AI
      for (const pad of this.track.boostPads) {
        const dx = ai.position[0] - pad.position[0];
        const dz = ai.position[2] - pad.position[2];
        if (dx * dx + dz * dz < 16) {
          const last = ai.padCooldowns.get(pad.id) ?? -10;
          if (this.clockSeconds - last > 1.3) {
            ai.padCooldowns.set(pad.id, this.clockSeconds);
            ai.padBoostRemaining = 0.95;
            ai.boost = Math.min(100, ai.boost + 14);
          }
        }
      }

      // Sequential checkpoints & finish detection for AI
      if (!ai.finished && this.phase === "racing") {
        const cpProg = evaluateCheckpointProgress(
          ai.position,
          this.track.checkpoints,
          ai.checkpointIndex,
          ai.lap,
        );
        if (cpProg.crossedCheckpoint) {
          ai.checkpointIndex = cpProg.checkpointIndex;
          if (cpProg.completedLap) {
            if (ai.lap >= this.totalLaps) {
              ai.finished = true;
              ai.finishTimeMs = Math.round(this.raceTimeMs);
            } else {
              ai.lap = cpProg.lap;
            }
          }
        }
      }
    }
  }

  private resolveAllVehicleCollisions(): { x: number; z: number } | null {
    if (this.opponents.length === 0 || this.phase !== "racing") return null;

    this.collidables.length = 0;
    this.collidables.push({
      id: "player",
      x: this.vehicle.position[0],
      z: this.vehicle.position[2],
      yaw: this.vehicle.yaw,
      vx: this.vehicle.vx,
      vz: this.vehicle.vz,
      mass: this.stats.mass,
      isWrecked: this.vehicle.wreckTimer > 0,
      isInvulnerable: this.vehicle.invulnerableTimer > 0,
    });
    for (const ai of this.opponents) {
      this.collidables.push({
        id: ai.profile.id,
        x: ai.position[0],
        z: ai.position[2],
        yaw: ai.yaw,
        vx: ai.vx,
        vz: ai.vz,
        mass: ai.stats.mass,
        isWrecked: ai.wreckTimer > 0,
        isInvulnerable: ai.invulnerableTimer > 0,
      });
    }

    let playerMoved = false;
    const n = this.collidables.length;
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = this.collidables[i]!;
        const b = this.collidables[j]!;
        const hit = resolveVehiclePairCollision(a, b);
        if (!hit) continue;

        if (i === 0) playerMoved = true;

        if (hit.closingSpeed > 3.5) {
          const involvesPlayer = i === 0;
          const intensity = Math.min(1, hit.closingSpeed / 30);
          if (involvesPlayer) {
            this.cameraShake = Math.max(this.cameraShake, 0.12 + intensity * 0.28);
          }
          this.emitEvent({
            type: "VEHICLE_COLLISION",
            position: [hit.contactX, 0.55, hit.contactZ],
            intensity,
            involvesPlayer,
          });
        }

        if (i === 0) {
          const aiB = this.opponents[j - 1]!;
          if (hit.damageToA > 0) this.applyPlayerDamage(hit.damageToA);
          if (hit.damageToB > 0) this.applyAiDamage(aiB, hit.damageToB, true);
        } else {
          const aiA = this.opponents[i - 1]!;
          const aiB = this.opponents[j - 1]!;
          if (hit.damageToA > 0) this.applyAiDamage(aiA, hit.damageToA, false);
          if (hit.damageToB > 0) this.applyAiDamage(aiB, hit.damageToB, false);
        }
      }
    }

    // Write resolved positions & velocities back
    for (let k = 1; k < n; k++) {
      const c = this.collidables[k]!;
      const ai = this.opponents[k - 1]!;
      ai.position[0] = c.x;
      ai.position[2] = c.z;
      ai.vx = c.vx;
      ai.vz = c.vz;
    }

    if (playerMoved) {
      const pc = this.collidables[0]!;
      this.vehicle.position[0] = pc.x;
      this.vehicle.position[2] = pc.z;
      this.vehicle.vx = pc.vx;
      this.vehicle.vz = pc.vz;
      return { x: pc.x, z: pc.z };
    }
    return null;
  }

  public stepVehicle(body: PhysicsBodySnapshot, dt: number): PlayerStepOutput {
    const safeDt = Math.min(Math.max(dt, 0.001), PHYSICS_CONFIG.maxFrameDelta);
    this.clockSeconds += safeDt;

    if (this.vehicle.invulnerableTimer > 0) {
      this.vehicle.invulnerableTimer = Math.max(0, this.vehicle.invulnerableTimer - safeDt);
    }
    if (this.playerDamageCooldown > 0) {
      this.playerDamageCooldown = Math.max(0, this.playerDamageCooldown - safeDt);
    }

    // Handle 3-2-1-GO countdown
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

    // Auto-respawn player after wreck timer expires
    if (this.phase === "racing" && this.vehicle.wreckTimer > 0) {
      this.vehicle.wreckTimer = Math.max(0, this.vehicle.wreckTimer - safeDt);
      if (this.vehicle.wreckTimer <= 0) {
        this.queueTeleport(this.getCheckpointSpawnTransform(), false, true);
        this.vehicle.invulnerableTimer = INVULN_DURATION_S;
      }
    }

    const rawInput = inputManager.sample();
    const isWrecked = this.vehicle.wreckTimer > 0;
    const canDrive = this.phase === "racing" && !isWrecked;
    const activeInput = canDrive
      ? rawInput
      : { throttle: 0, steering: 0, drift: false, boost: false, lookBack: false };

    const revvingInCountdown = this.phase === "countdown" && rawInput.throttle > 0.2;

    const result = computeArcadeVehicleStep({
      vx: canDrive || this.phase === "finished" || isWrecked ? body.vx : 0,
      vy: body.vy,
      vz: canDrive || this.phase === "finished" || isWrecked ? body.vz : 0,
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

    if (result.releasedMiniTurboTier > 0) {
      this.cameraShake = Math.max(this.cameraShake, result.releasedMiniTurboTier === 2 ? 0.22 : 0.14);
      this.emitEvent({
        type: "MINI_TURBO",
        tier: result.releasedMiniTurboTier,
        position: [body.x, body.y, body.z],
      });
    }

    this.vehicle.position[0] = body.x;
    this.vehicle.position[1] = body.y;
    this.vehicle.position[2] = body.z;
    this.vehicle.yaw = body.yaw;
    this.vehicle.vx = isWrecked ? result.vx * Math.exp(-3 * safeDt) : result.vx;
    this.vehicle.vy = result.vy;
    this.vehicle.vz = isWrecked ? result.vz * Math.exp(-3 * safeDt) : result.vz;
    this.vehicle.forwardSpeed = result.forwardSpeed;
    this.vehicle.lateralSpeed = result.lateralSpeed;
    this.vehicle.boost = result.boost;
    this.vehicle.driftCharge = result.driftCharge;
    this.vehicle.driftTier = result.driftTier;
    this.vehicle.miniTurboRemaining = result.miniTurboRemaining;
    this.vehicle.padBoostRemaining = result.padBoostRemaining;
    this.vehicle.isGrounded = body.isGrounded;
    this.vehicle.isBoosting = result.isBoosting && !isWrecked;
    this.vehicle.isDrifting = result.isDrifting && !isWrecked;
    this.vehicle.lookBack = canDrive && rawInput.lookBack;

    // Step AI rivals and resolve 8-car pairwise collisions
    this.stepOpponents(safeDt);
    const collisionPos = this.resolveAllVehicleCollisions();

    const targetDriftDir = this.vehicle.isDrifting ? Math.sign(activeInput.steering) : 0;
    this.vehicle.driftDirection +=
      (targetDriftDir - this.vehicle.driftDirection) * (1 - Math.exp(-7 * safeDt));
    this.vehicle.landingImpulse *= Math.exp(-9 * safeDt);

    const steerTarget =
      -(this.phase === "countdown" ? rawInput.steering : activeInput.steering) * 0.45;
    this.vehicle.steerVisual += (steerTarget - this.vehicle.steerVisual) * (1 - Math.exp(-15 * safeDt));
    this.vehicle.wheelSpinRad += (result.forwardSpeed / WHEEL_RADIUS_M) * safeDt;

    const speedRatio = Math.min(Math.abs(result.forwardSpeed) / this.stats.topSpeedMs, 1.35);
    const rollTarget = activeInput.steering * (this.vehicle.isDrifting ? 0.12 : 0.068) * speedRatio;
    this.vehicle.bodyRollRad += (rollTarget - this.vehicle.bodyRollRad) * (1 - Math.exp(-10 * safeDt));

    const accel = (result.forwardSpeed - this.lastForwardSpeed) / safeDt;
    const revKick = revvingInCountdown ? 0.025 + Math.sin(this.clockSeconds * 42) * 0.008 : 0;
    const pitchTarget = Math.max(-0.065, Math.min(0.075, accel * 0.00125)) + revKick;
    this.vehicle.bodyPitchRad += (pitchTarget - this.vehicle.bodyPitchRad) * (1 - Math.exp(-11 * safeDt));
    this.lastForwardSpeed = result.forwardSpeed;

    const baselineShake = this.vehicle.isBoosting ? 0.11 : 0;
    this.cameraShake += (baselineShake - this.cameraShake) * (1 - Math.exp(-11 * safeDt));

    if (this.phase === "racing") {
      const dtMs = safeDt * 1000;
      this.raceTimeMs += dtMs;
      this.currentLapMs += dtMs;

      const proj = projectOntoTrack(
        this.track,
        this.vehicle.position[0],
        this.vehicle.position[2],
        this.vehicle.yaw,
      );
      this.progressRatio = proj.progressRatio;

      if (!isWrecked && proj.alignment < -0.45 && result.forwardSpeed > 4) {
        this.wrongWayTimer += safeDt;
      } else if (proj.alignment > -0.1 || isWrecked) {
        this.wrongWayTimer = 0;
      }
      this.vehicle.isWrongWay = this.wrongWayTimer > 0.65;

      if (!isWrecked) {
        const fallback = evaluateCheckpointProgress(
          this.vehicle.position,
          this.track.checkpoints,
          this.checkpointIndex,
          this.lap,
        );
        this.applyCheckpointProgress(fallback);
      }

      if (this.opponents.length > 0 && this.tick % 3 === 0) {
        this.updateStandings();
      }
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

    return {
      ...result,
      vx: this.vehicle.vx,
      vz: this.vehicle.vz,
      correctedX: collisionPos ? collisionPos.x : null,
      correctedZ: collisionPos ? collisionPos.z : null,
    };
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
      durability: Math.round(this.vehicle.durability),
      maxDurability: this.vehicle.maxDurability,
      wreckTimer: this.vehicle.wreckTimer,
      isWrecked: this.vehicle.wreckTimer > 0,
      isInvulnerable: this.vehicle.invulnerableTimer > 0,
      isGrounded: this.vehicle.isGrounded,
      isBoosting: this.vehicle.isBoosting,
      isDrifting: this.vehicle.isDrifting,
      isWrongWay: this.vehicle.isWrongWay,
      driftCharge: this.vehicle.driftCharge,
      driftTier: this.vehicle.driftTier,
      miniTurboRemaining: this.vehicle.miniTurboRemaining,
      steering: this.vehicle.steerVisual,
      racePosition: this.racePosition,
      totalRacers: 1 + this.opponents.length,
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
      opponents: this.opponents.map((ai) => ({
        id: ai.profile.id,
        x: ai.position[0],
        z: ai.position[2],
        color: ai.profile.livery.accent,
        isWrecked: ai.wreckTimer > 0,
      })),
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
