import {
  AI_ROSTER,
  COMBAT_CONFIG,
  DEFAULT_TEST_VEHICLE,
  PHYSICS_CONFIG,
  RACE_CONFIG,
  WEAPONS,
  WORLD_CONFIG,
  getVehicleById,
  type AiDifficulty,
  type AiRacerProfile,
  type DriftTier,
  type HudTelemetry,
  type PlayerInputMessage,
  type RaceSnapshot,
  type RaceSummary,
  type RacerStanding,
  type SoloMode,
  type TrackPersonalBest,
  type Vec3,
  type VehicleId,
  type VehicleStats,
  type WeaponType,
} from "@rumble-rush/shared";
import {
  advanceCheckpointByIndex,
  checkCircleHit,
  computeAiControlInput,
  computeArcadeGear,
  computeArcadeVehicleStep,
  computeRaceProgressScore,
  computeReconciliationCorrection,
  computeWallImpactDamage,
  decideAiWeaponUse,
  evaluateCheckpointProgress,
  findMissileLockTarget,
  getNeonCanyonTrack,
  projectOntoTrack,
  rankRacers,
  resolveVehiclePairCollision,
  rollPickupWeapon,
  smoothControlAxis,
  stepHomingMissile,
  type ArcadeStepResult,
  type CollidableVehicle,
  type CombatTarget,
  type GeneratedTrack,
  type LockedTarget,
  type NearbyRacer,
  type RacerProgressEntry,
  type TimedPose,
} from "@rumble-rush/game-logic";
import { inputManager } from "./InputManager";

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export interface MutablePickupState {
  id: string;
  index: number;
  position: Vec3;
  yaw: number;
  active: boolean;
  respawnTimer: number;
}

export interface MutableMissile {
  active: boolean;
  seq: number;
  ownerId: string;
  ownerName: string;
  targetId: string | null;
  x: number;
  z: number;
  yaw: number;
  age: number;
}

export interface MutableMine {
  active: boolean;
  seq: number;
  ownerId: string;
  ownerName: string;
  x: number;
  z: number;
  age: number;
  armed: boolean;
}

type DamageOutcome = "damaged" | "wrecked" | "blocked" | "ignored";

export interface MutableVehicleRuntime {
  position: Vec3;
  yaw: number;
  renderPosition: Vec3;
  renderYaw: number;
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
  weapon: WeaponType | null;
  weaponCooldown: number;
  weaponCooldownMax: number;
  shieldTimer: number;
  shieldFlashTimer: number;
  nitroSurgeTimer: number;
  hitsLanded: number;
  takedowns: number;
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
  prevPosition: Vec3;
  prevYaw: number;
  renderPosition: Vec3;
  renderYaw: number;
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
  weapon: WeaponType | null;
  weaponCooldown: number;
  weaponCooldownMax: number;
  shieldTimer: number;
  shieldFlashTimer: number;
  nitroSurgeTimer: number;
  hitsLanded: number;
  takedowns: number;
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
  | { type: "PICKUP_COLLECTED"; weapon: WeaponType; position: Vec3; isPlayer: boolean }
  | { type: "WEAPON_USED"; weapon: WeaponType; position: Vec3; yaw: number; isPlayer: boolean; ownerName: string }
  | {
      type: "WEAPON_HIT";
      weapon: "missile" | "mine";
      position: Vec3;
      victimIsPlayer: boolean;
      attackerIsPlayer: boolean;
      victimName: string;
      attackerName: string;
      blockedByShield: boolean;
    }
  | { type: "RACER_WRECKED"; id: string; name: string; position: Vec3; isPlayer: boolean; byPlayer: boolean }
  | { type: "LANDING"; position: Vec3; speed: number }
  | { type: "COUNTDOWN_TICK"; value: number }
  | { type: "RACE_START" }
  | { type: "RACE_FINISH"; summary: RaceSummary };

export interface RemoteRacerRuntime {
  sessionId: string;
  name: string;
  vehicleId: VehicleId;
  accentColor: string;
  isBot: boolean;
  buffer: TimedPose[];
  latestX: number;
  latestZ: number;
  isWrecked: boolean;
}

export type RemoteRosterEntry = Pick<
  RemoteRacerRuntime,
  "sessionId" | "name" | "vehicleId" | "accentColor" | "isBot"
>;

export type RuntimePhase = "menu" | "lobby" | "countdown" | "racing" | "finished";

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
 * Coordinates the player vehicle, up to 7 offline AI rivals, Sprint 4 combat pools,
 * or Sprint 5 Colyseus online prediction/reconciliation & interpolated remote racers.
 */
export class SimulationRuntime {
  public readonly track: GeneratedTrack = getNeonCanyonTrack();
  public stats: VehicleStats = DEFAULT_TEST_VEHICLE;
  public soloMode: SoloMode = "race";
  public difficulty: AiDifficulty = "medium";
  public isOnline = false;
  public localSessionId: string | null = null;
  public readonly vehicle: MutableVehicleRuntime;
  public opponents: MutableAiRacer[] = [];
  public readonly remoteRacers = new Map<string, RemoteRacerRuntime>();
  public readonly pickups: MutablePickupState[];
  public readonly missiles: MutableMissile[];
  public readonly mines: MutableMine[];
  public lockedTarget: LockedTarget | null = null;
  public incomingMissileWarning = false;

  private pendingReconcile: { x: number; z: number } | null = null;
  private inputSendAccum = 0;
  private inputSendCallback: ((msg: PlayerInputMessage) => void) | null = null;
  private onlineTotalRacers = 1;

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
  private smoothedSteering = 0;
  private smoothedThrottle = 0;
  private smoothedYawVelocity = 0;
  private wasGrounded = true;
  private lastVy = 0;
  private wrongWayTimer = 0;
  private lastWallImpactAt = -10;
  private playerDamageCooldown = 0;
  private combatSeed = 0x51f15e;
  private missileSeq = 1;
  private mineSeq = 1;
  private readonly boostPadCooldowns = new Map<string, number>();
  private clockSeconds = 0;
  private readonly hudListeners = new Set<HudListener>();
  private readonly eventListeners = new Set<EventListener>();

  // Pre-allocated collision / ranking / combat scratch arrays to avoid per-frame GC churn
  private readonly collidables: CollidableVehicle[] = [];
  private readonly nearbyScratch: NearbyRacer[] = [];
  private readonly progressScratch: RacerProgressEntry[] = [];
  private readonly combatTargetsScratch: CombatTarget[] = [];

  constructor() {
    const spawn = this.getMenuSpawnTransform();
    this.pickups = this.track.pickupPads.map((pad, index) => ({
      id: pad.id,
      index,
      position: [pad.position[0], pad.position[1], pad.position[2]],
      yaw: pad.yaw,
      active: false,
      respawnTimer: 0,
    }));
    this.missiles = Array.from({ length: COMBAT_CONFIG.maxActiveMissiles }, () => ({
      active: false,
      seq: 0,
      ownerId: "",
      ownerName: "",
      targetId: null,
      x: 0,
      z: 0,
      yaw: 0,
      age: 0,
    }));
    this.mines = Array.from({ length: COMBAT_CONFIG.maxActiveMines }, () => ({
      active: false,
      seq: 0,
      ownerId: "",
      ownerName: "",
      x: 0,
      z: 0,
      age: 0,
      armed: false,
    }));
    this.vehicle = {
      position: [...spawn.position] as Vec3,
      yaw: spawn.yaw,
      renderPosition: [...spawn.position] as Vec3,
      renderYaw: spawn.yaw,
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
      weapon: null,
      weaponCooldown: 0,
      weaponCooldownMax: 0,
      shieldTimer: 0,
      shieldFlashTimer: 0,
      nitroSurgeTimer: 0,
      hitsLanded: 0,
      takedowns: 0,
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

  private nextCombatRand(): number {
    let s = (this.combatSeed + 0x6d2b79f5) >>> 0;
    this.combatSeed = s;
    s = Math.imul(s ^ (s >>> 15), 1 | s);
    s = (s + Math.imul(s ^ (s >>> 7), 61 | s)) ^ s;
    return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
  }

  private resetCombatArena(enablePickups: boolean): void {
    for (const pad of this.pickups) {
      pad.active = enablePickups;
      pad.respawnTimer = 0;
    }
    for (const m of this.missiles) {
      m.active = false;
      m.targetId = null;
      m.age = 0;
    }
    for (const mine of this.mines) {
      mine.active = false;
      mine.armed = false;
      mine.age = 0;
    }
    this.lockedTarget = null;
    this.incomingMissileWarning = false;
    this.vehicle.weapon = null;
    this.vehicle.weaponCooldown = 0;
    this.vehicle.weaponCooldownMax = 0;
    this.vehicle.shieldTimer = 0;
    this.vehicle.shieldFlashTimer = 0;
    this.vehicle.nitroSurgeTimer = 0;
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
        prevPosition: [slot.position[0], 0.04, slot.position[2]],
        prevYaw: slot.yaw,
        renderPosition: [slot.position[0], 0.04, slot.position[2]],
        renderYaw: slot.yaw,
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
        weapon: null,
        weaponCooldown: 0,
        weaponCooldownMax: 0,
        shieldTimer: 0,
        shieldFlashTimer: 0,
        nitroSurgeTimer: 0,
        hitsLanded: 0,
        takedowns: 0,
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
    this.isOnline = false;
    this.localSessionId = null;
    this.remoteRacers.clear();
    this.pendingReconcile = null;
    this.inputSendAccum = 0;
    this.phase = "countdown";
    this.countdownRemaining = COUNTDOWN_DURATION_S;
    this.countdownValue = 3;
    this.checkpointIndex = 0;
    this.lap = 1;
    this.playerWrecks = 0;
    this.vehicle.hitsLanded = 0;
    this.vehicle.takedowns = 0;
    this.raceTimeMs = 0;
    this.currentLapMs = 0;
    this.lapTimesMs = [];
    this.bestLapMs = null;
    this.wrongWayTimer = 0;
    this.playerDamageCooldown = 0;
    this.boostPadCooldowns.clear();
    this.combatSeed = (this.combatSeed + 0x9e3779b9) >>> 0;
    this.resetCombatArena(this.soloMode === "race");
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

  public setOnlineInputSender(cb: ((msg: PlayerInputMessage) => void) | null): void {
    this.inputSendCallback = cb;
  }

  public enterOnlineLobby(sessionId: string): void {
    this.isOnline = true;
    this.localSessionId = sessionId;
    this.phase = "lobby";
    this.opponents = [];
    this.remoteRacers.clear();
    this.pendingReconcile = null;
    this.inputSendAccum = 0;
    this.onlineTotalRacers = 1;
    this.checkpointIndex = 0;
    this.lap = 1;
    this.racePosition = 1;
    this.playerWrecks = 0;
    this.vehicle.hitsLanded = 0;
    this.vehicle.takedowns = 0;
    this.raceTimeMs = 0;
    this.currentLapMs = 0;
    this.lapTimesMs = [];
    this.bestLapMs = null;
    this.wrongWayTimer = 0;
    this.vehicle.isWrongWay = false;
    this.vehicle.wreckTimer = 0;
    this.vehicle.invulnerableTimer = 0;
    this.resetCombatArena(false);
    this.queueTeleport(this.getMenuSpawnTransform(), true, true);
    this.emitHudSnapshot();
  }

  public exitOnlineMode(): void {
    this.isOnline = false;
    this.localSessionId = null;
    this.remoteRacers.clear();
    this.pendingReconcile = null;
    this.inputSendAccum = 0;
    this.onlineTotalRacers = 1;
    this.returnToMenu();
  }

  public applyOnlineSnapshot(
    snapshot: RaceSnapshot,
    mySessionId: string,
    receivedAtMs: number,
  ): { rosterChanged: boolean; roster: RemoteRosterEntry[] } {
    if (!this.isOnline) {
      return { rosterChanged: false, roster: [] };
    }

    this.localSessionId = mySessionId;
    this.onlineTotalRacers = Math.max(1, snapshot.players.length);
    this.raceTimeMs = snapshot.raceTimeMs;
    this.countdownValue = snapshot.countdownValue;

    const prevPhase = this.phase;
    const nextPhase: RuntimePhase =
      snapshot.raceState === "waiting"
        ? "lobby"
        : snapshot.raceState === "countdown"
          ? "countdown"
          : snapshot.raceState === "racing"
            ? "racing"
            : "finished";
    this.phase = nextPhase;

    const seen = new Set<string>();
    let rosterChanged = false;

    for (const p of snapshot.players) {
      if (p.sessionId === mySessionId) {
        this.lap = p.lap;
        this.checkpointIndex = p.checkpoint;
        this.racePosition = p.racePosition;
        this.vehicle.durability = p.durability;
        this.vehicle.maxDurability = p.maxDurability;
        this.vehicle.boost = p.boost;
        this.vehicle.wreckTimer = p.isWrecked ? Math.max(this.vehicle.wreckTimer, 0.5) : 0;
        this.vehicle.invulnerableTimer = p.isInvulnerable
          ? Math.max(this.vehicle.invulnerableTimer, 0.3)
          : 0;

        if (nextPhase === "countdown" && (prevPhase === "lobby" || prevPhase === "menu")) {
          this.queueTeleport({ position: [p.position[0], 0.08, p.position[2]], yaw: p.yaw }, true, true);
        } else if (nextPhase === "countdown") {
          const dist = Math.hypot(
            p.position[0] - this.vehicle.position[0],
            p.position[2] - this.vehicle.position[2],
          );
          if (dist > 0.35) {
            this.queueTeleport({ position: [p.position[0], 0.08, p.position[2]], yaw: p.yaw }, true, true);
          }
        } else if (nextPhase === "racing") {
          const corr = computeReconciliationCorrection(
            this.vehicle.position[0],
            this.vehicle.position[2],
            p.position[0],
            p.position[2],
          );
          if (corr.mode === "snap") {
            this.queueTeleport({ position: [p.position[0], 0.08, p.position[2]], yaw: p.yaw }, false, false);
          } else if (corr.mode === "blend") {
            this.pendingReconcile = { x: corr.x, z: corr.z };
            this.vehicle.vx += (p.vx - this.vehicle.vx) * 0.2;
            this.vehicle.vz += (p.vz - this.vehicle.vz) * 0.2;
          }
        }
        continue;
      }

      seen.add(p.sessionId);
      let remote = this.remoteRacers.get(p.sessionId);
      if (!remote) {
        remote = {
          sessionId: p.sessionId,
          name: p.name,
          vehicleId: p.vehicleId,
          accentColor: p.accentColor,
          isBot: p.isBot,
          buffer: [],
          latestX: p.position[0],
          latestZ: p.position[2],
          isWrecked: p.isWrecked,
        };
        this.remoteRacers.set(p.sessionId, remote);
        rosterChanged = true;
      } else if (remote.vehicleId !== p.vehicleId || remote.name !== p.name) {
        remote.vehicleId = p.vehicleId;
        remote.name = p.name;
        rosterChanged = true;
      }

      remote.latestX = p.position[0];
      remote.latestZ = p.position[2];
      remote.isWrecked = p.isWrecked;
      remote.buffer.push({
        timeMs: receivedAtMs,
        x: p.position[0],
        y: p.position[1],
        z: p.position[2],
        yaw: p.yaw,
        speed: p.speed,
        steerVisual: p.steerVisual,
        isBoosting: p.isBoosting,
        isDrifting: p.isDrifting,
        isWrecked: p.isWrecked,
        isInvulnerable: p.isInvulnerable,
        durability: p.durability,
        lap: p.lap,
        racePosition: p.racePosition,
      });
      if (remote.buffer.length > 20) {
        remote.buffer.shift();
      }
    }

    for (const id of Array.from(this.remoteRacers.keys())) {
      if (!seen.has(id)) {
        this.remoteRacers.delete(id);
        rosterChanged = true;
      }
    }

    this.emitHudSnapshot();

    const roster: RemoteRosterEntry[] = rosterChanged
      ? Array.from(this.remoteRacers.values()).map((r) => ({
          sessionId: r.sessionId,
          name: r.name,
          vehicleId: r.vehicleId,
          accentColor: r.accentColor,
          isBot: r.isBot,
        }))
      : [];
    return { rosterChanged, roster };
  }

  public returnToMenu(): void {
    this.phase = "menu";
    this.wrongWayTimer = 0;
    this.vehicle.isWrongWay = false;
    this.vehicle.wreckTimer = 0;
    this.vehicle.invulnerableTimer = 0;
    this.resetCombatArena(false);
    this.opponents = [];
    this.remoteRacers.clear();
    this.queueTeleport(this.getMenuSpawnTransform(), true, true);
    this.emitHudSnapshot();
  }

  public requestRespawnAtCheckpoint(): void {
    if (this.isOnline || this.phase === "menu" || this.phase === "lobby") return;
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
    this.vehicle.renderPosition = [...transform.position] as Vec3;
    this.vehicle.renderYaw = transform.yaw;
    this.smoothedSteering = 0;
    this.smoothedThrottle = 0;
    this.smoothedYawVelocity = 0;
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
    return !this.isOnline && this.soloMode === "race" && this.phase === "racing";
  }

  private applyPlayerDamage(amount: number, ignoreCooldown = false): DamageOutcome {
    if (!this.isDamageEnabled() || amount <= 0) return "ignored";
    if (this.vehicle.wreckTimer > 0 || this.vehicle.invulnerableTimer > 0) return "ignored";
    if (this.vehicle.shieldTimer > 0) {
      this.vehicle.shieldFlashTimer = 0.28;
      this.cameraShake = Math.max(this.cameraShake, 0.14);
      return "blocked";
    }
    if (!ignoreCooldown && this.playerDamageCooldown > 0) return "ignored";

    this.playerDamageCooldown = 0.32;
    this.vehicle.durability = Math.max(0, this.vehicle.durability - amount);
    this.emitEvent({
      type: "PLAYER_DAMAGED",
      amount,
      remaining: this.vehicle.durability,
    });

    let outcome: DamageOutcome = "damaged";
    if (this.vehicle.durability <= 0) {
      this.vehicle.wreckTimer = WRECK_DURATION_S;
      this.vehicle.isBoosting = false;
      this.vehicle.isDrifting = false;
      this.vehicle.driftCharge = 0;
      this.vehicle.driftTier = 0;
      this.vehicle.shieldTimer = 0;
      this.vehicle.nitroSurgeTimer = 0;
      this.playerWrecks += 1;
      this.cameraShake = 0.55;
      outcome = "wrecked";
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
    return outcome;
  }

  private applyAiDamage(
    ai: MutableAiRacer,
    amount: number,
    byPlayer: boolean,
    ignoreCooldown = false,
  ): DamageOutcome {
    if (!this.isDamageEnabled() || amount <= 0) return "ignored";
    if (ai.wreckTimer > 0 || ai.invulnerableTimer > 0) return "ignored";
    if (ai.shieldTimer > 0) {
      ai.shieldFlashTimer = 0.28;
      return "blocked";
    }
    if (!ignoreCooldown && ai.damageCooldown > 0) return "ignored";

    ai.damageCooldown = 0.32;
    ai.durability = Math.max(0, ai.durability - amount);
    if (ai.durability <= 0) {
      ai.wreckTimer = WRECK_DURATION_S;
      ai.isBoosting = false;
      ai.isDrifting = false;
      ai.shieldTimer = 0;
      ai.nitroSurgeTimer = 0;
      ai.wrecks += 1;
      if (byPlayer) {
        this.vehicle.takedowns += 1;
      }
      this.emitEvent({
        type: "RACER_WRECKED",
        id: ai.profile.id,
        name: ai.profile.name,
        position: [...ai.position] as Vec3,
        isPlayer: false,
        byPlayer,
      });
      return "wrecked";
    }
    return "damaged";
  }

  public onCheckpointSensor(index: number): void {
    if (this.isOnline || this.phase !== "racing" || this.vehicle.wreckTimer > 0) return;
    const progress = advanceCheckpointByIndex(
      index,
      this.track.checkpoints.length,
      this.checkpointIndex,
      this.lap,
    );
    this.applyCheckpointProgress(progress);
  }

  public onBoostPadSensor(padId: string): void {
    if (this.isOnline || this.phase !== "racing" || this.vehicle.wreckTimer > 0) return;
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
    if (this.isOnline || this.phase !== "racing") return;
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
        takedowns: this.vehicle.takedowns,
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
        takedowns: ai.takedowns,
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
      hitsLanded: this.vehicle.hitsLanded,
      takedowns: this.vehicle.takedowns,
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
      ai.prevPosition[0] = ai.position[0];
      ai.prevPosition[1] = ai.position[1];
      ai.prevPosition[2] = ai.position[2];
      ai.prevYaw = ai.yaw;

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
          ai.prevPosition[0] = ai.position[0];
          ai.prevPosition[1] = ai.position[1];
          ai.prevPosition[2] = ai.position[2];
          ai.prevYaw = ai.yaw;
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

  public usePlayerWeapon(): boolean {
    if (!this.isDamageEnabled()) return false;
    if (this.vehicle.wreckTimer > 0) return false;
    if (!this.vehicle.weapon || this.vehicle.weaponCooldown > 0) return false;

    const weapon = this.vehicle.weapon;
    const fired = this.fireWeapon(
      "player",
      "YOU",
      weapon,
      this.vehicle.position[0],
      this.vehicle.position[2],
      this.vehicle.yaw,
      this.lockedTarget ? this.lockedTarget.id : null,
      true,
    );
    if (!fired) return false;

    const cfg = WEAPONS[weapon];
    this.vehicle.weapon = null;
    this.vehicle.weaponCooldown = cfg.cooldown;
    this.vehicle.weaponCooldownMax = cfg.cooldown;
    if (weapon === "missile") {
      this.lockedTarget = null;
    }
    this.emitHudSnapshot();
    return true;
  }

  private fireWeapon(
    ownerId: string,
    ownerName: string,
    weapon: WeaponType,
    x: number,
    z: number,
    yaw: number,
    preferredTargetId: string | null,
    isPlayer: boolean,
  ): boolean {
    const cfg = WEAPONS[weapon];
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);

    if (weapon === "nitro") {
      if (isPlayer) {
        this.vehicle.padBoostRemaining = Math.max(this.vehicle.padBoostRemaining, cfg.duration);
        this.vehicle.nitroSurgeTimer = cfg.duration;
        this.vehicle.boost = 100;
        this.cameraShake = Math.max(this.cameraShake, 0.3);
      } else {
        const ai = this.opponents.find((o) => o.profile.id === ownerId);
        if (ai) {
          ai.padBoostRemaining = Math.max(ai.padBoostRemaining, cfg.duration);
          ai.nitroSurgeTimer = cfg.duration;
          ai.boost = 100;
        }
      }
    } else if (weapon === "shield") {
      if (isPlayer) {
        this.vehicle.shieldTimer = cfg.duration;
        this.vehicle.shieldFlashTimer = 0.22;
      } else {
        const ai = this.opponents.find((o) => o.profile.id === ownerId);
        if (ai) {
          ai.shieldTimer = cfg.duration;
          ai.shieldFlashTimer = 0.22;
        }
      }
    } else if (weapon === "mine") {
      let slot = this.mines.find((m) => !m.active);
      if (!slot) {
        slot = this.mines.reduce((oldest, m) => (m.seq < oldest.seq ? m : oldest), this.mines[0]!);
      }
      slot.active = true;
      slot.seq = this.mineSeq++;
      slot.ownerId = ownerId;
      slot.ownerName = ownerName;
      slot.x = x - fx * COMBAT_CONFIG.mineDropOffsetM;
      slot.z = z - fz * COMBAT_CONFIG.mineDropOffsetM;
      slot.age = 0;
      slot.armed = false;
    } else {
      // Homing missile
      let slot = this.missiles.find((m) => !m.active);
      if (!slot) {
        slot = this.missiles.reduce(
          (oldest, m) => (m.seq < oldest.seq ? m : oldest),
          this.missiles[0]!,
        );
      }
      slot.active = true;
      slot.seq = this.missileSeq++;
      slot.ownerId = ownerId;
      slot.ownerName = ownerName;
      slot.targetId = preferredTargetId;
      slot.x = x + fx * COMBAT_CONFIG.missileSpawnOffsetM;
      slot.z = z + fz * COMBAT_CONFIG.missileSpawnOffsetM;
      slot.yaw = yaw;
      slot.age = 0;
      if (isPlayer) {
        this.cameraShake = Math.max(this.cameraShake, 0.22);
      }
    }

    this.emitEvent({
      type: "WEAPON_USED",
      weapon,
      position: [x, 0.2, z],
      yaw,
      isPlayer,
      ownerName,
    });
    return true;
  }

  private stepCombat(dt: number): void {
    // Always tick down active player combat timers cleanly
    if (this.vehicle.weaponCooldown > 0) {
      this.vehicle.weaponCooldown = Math.max(0, this.vehicle.weaponCooldown - dt);
    }
    if (this.vehicle.shieldTimer > 0) {
      this.vehicle.shieldTimer = Math.max(0, this.vehicle.shieldTimer - dt);
    }
    if (this.vehicle.shieldFlashTimer > 0) {
      this.vehicle.shieldFlashTimer = Math.max(0, this.vehicle.shieldFlashTimer - dt);
    }
    if (this.vehicle.nitroSurgeTimer > 0) {
      this.vehicle.nitroSurgeTimer = Math.max(0, this.vehicle.nitroSurgeTimer - dt);
    }

    for (const ai of this.opponents) {
      if (ai.weaponCooldown > 0) ai.weaponCooldown = Math.max(0, ai.weaponCooldown - dt);
      if (ai.shieldTimer > 0) ai.shieldTimer = Math.max(0, ai.shieldTimer - dt);
      if (ai.shieldFlashTimer > 0) ai.shieldFlashTimer = Math.max(0, ai.shieldFlashTimer - dt);
      if (ai.nitroSurgeTimer > 0) ai.nitroSurgeTimer = Math.max(0, ai.nitroSurgeTimer - dt);
    }

    if (!this.isDamageEnabled()) {
      this.lockedTarget = null;
      this.incomingMissileWarning = false;
      return;
    }

    const totalRacers = 1 + this.opponents.length;

    // 1. Respawn & collect pickup pads
    for (const pad of this.pickups) {
      if (!pad.active) {
        pad.respawnTimer -= dt;
        if (pad.respawnTimer <= 0) {
          pad.active = true;
          pad.respawnTimer = 0;
        }
        continue;
      }

      if (
        this.vehicle.weapon === null &&
        this.vehicle.wreckTimer <= 0 &&
        checkCircleHit(
          this.vehicle.position[0],
          this.vehicle.position[2],
          pad.position[0],
          pad.position[2],
          COMBAT_CONFIG.pickupCollectRadius,
        )
      ) {
        const rolled = rollPickupWeapon(this.racePosition, totalRacers, this.nextCombatRand());
        this.vehicle.weapon = rolled;
        pad.active = false;
        pad.respawnTimer = COMBAT_CONFIG.pickupRespawnSeconds;
        this.emitEvent({
          type: "PICKUP_COLLECTED",
          weapon: rolled,
          position: [pad.position[0], pad.position[1], pad.position[2]],
          isPlayer: true,
        });
        this.emitHudSnapshot();
        continue;
      }

      for (const ai of this.opponents) {
        if (ai.weapon !== null || ai.wreckTimer > 0) continue;
        if (
          checkCircleHit(
            ai.position[0],
            ai.position[2],
            pad.position[0],
            pad.position[2],
            COMBAT_CONFIG.pickupCollectRadius,
          )
        ) {
          const rolled = rollPickupWeapon(ai.racePosition, totalRacers, this.nextCombatRand());
          ai.weapon = rolled;
          pad.active = false;
          pad.respawnTimer = COMBAT_CONFIG.pickupRespawnSeconds;
          this.emitEvent({
            type: "PICKUP_COLLECTED",
            weapon: rolled,
            position: [pad.position[0], pad.position[1], pad.position[2]],
            isPlayer: false,
          });
          break;
        }
      }
    }

    // 2. Refresh shared combat target list
    this.combatTargetsScratch.length = 0;
    this.combatTargetsScratch.push({
      id: "player",
      name: "YOU",
      x: this.vehicle.position[0],
      z: this.vehicle.position[2],
      yaw: this.vehicle.yaw,
      isWrecked: this.vehicle.wreckTimer > 0,
      hasShield: this.vehicle.shieldTimer > 0,
      isInvulnerable: this.vehicle.invulnerableTimer > 0,
    });
    for (const ai of this.opponents) {
      this.combatTargetsScratch.push({
        id: ai.profile.id,
        name: ai.profile.name,
        x: ai.position[0],
        z: ai.position[2],
        yaw: ai.yaw,
        isWrecked: ai.wreckTimer > 0,
        hasShield: ai.shieldTimer > 0,
        isInvulnerable: ai.invulnerableTimer > 0,
      });
    }

    const findTargetById = (id: string | null): CombatTarget | null => {
      if (!id) return null;
      return this.combatTargetsScratch.find((c) => c.id === id) ?? null;
    };

    // 3. Player lock-on indicator when holding a missile
    if (this.vehicle.weapon === "missile" && this.vehicle.wreckTimer <= 0) {
      this.lockedTarget = findMissileLockTarget(
        "player",
        this.vehicle.position[0],
        this.vehicle.position[2],
        this.vehicle.yaw,
        this.combatTargetsScratch,
      );
    } else {
      this.lockedTarget = null;
    }

    const halfRoad = this.track.roadWidth * 0.5;
    let incomingToPlayer = false;

    const applyOrdnanceHit = (
      weapon: "missile" | "mine",
      ownerId: string,
      ownerName: string,
      victim: CombatTarget,
      hitX: number,
      hitZ: number,
    ): void => {
      const dmg = WEAPONS[weapon].damage;
      const attackerIsPlayer = ownerId === "player";
      const victimIsPlayer = victim.id === "player";
      const slowFactor = weapon === "mine" ? 0.54 : 0.64;

      let outcome: DamageOutcome = "ignored";
      if (victimIsPlayer) {
        outcome = this.applyPlayerDamage(dmg, true);
        if (outcome === "damaged" || outcome === "wrecked") {
          this.vehicle.vx *= slowFactor;
          this.vehicle.vz *= slowFactor;
          this.cameraShake = Math.max(this.cameraShake, 0.42);
        }
      } else {
        const ai = this.opponents.find((o) => o.profile.id === victim.id);
        if (ai) {
          outcome = this.applyAiDamage(ai, dmg, attackerIsPlayer, true);
          if (outcome === "damaged" || outcome === "wrecked") {
            ai.vx *= slowFactor;
            ai.vz *= slowFactor;
          }
          if (outcome === "wrecked" && !attackerIsPlayer) {
            const attackerAi = this.opponents.find((o) => o.profile.id === ownerId);
            if (attackerAi) attackerAi.takedowns += 1;
          }
        }
      }

      const blockedByShield = outcome === "blocked";
      if ((outcome === "damaged" || outcome === "wrecked") && attackerIsPlayer && !victimIsPlayer) {
        this.vehicle.hitsLanded += 1;
      }

      this.emitEvent({
        type: "WEAPON_HIT",
        weapon,
        position: [hitX, 0.35, hitZ],
        victimIsPlayer,
        attackerIsPlayer,
        victimName: victim.name,
        attackerName: ownerName,
        blockedByShield,
      });
    };

    // 4. Advance homing missiles
    for (const m of this.missiles) {
      if (!m.active) continue;
      const target = findTargetById(m.targetId);
      const next = stepHomingMissile(m, target, dt);
      m.x = next.x;
      m.z = next.z;
      m.yaw = next.yaw;
      m.age = next.age;

      if (next.expired) {
        m.active = false;
        continue;
      }

      // Check track boundary so unguided missiles detonate on canyon walls
      const proj = projectOntoTrack(this.track, m.x, m.z, m.yaw);
      if (proj.lateralDistance > halfRoad + 2.2) {
        m.active = false;
        this.emitEvent({
          type: "WALL_IMPACT",
          position: [m.x, 0.9, m.z],
          intensity: 0.85,
          isPlayer: false,
        });
        continue;
      }

      let detonated = false;
      for (const candidate of this.combatTargetsScratch) {
        if (candidate.id === m.ownerId || candidate.isWrecked) continue;
        if (checkCircleHit(m.x, m.z, candidate.x, candidate.z, COMBAT_CONFIG.missileHitRadius)) {
          applyOrdnanceHit("missile", m.ownerId, m.ownerName, candidate, m.x, m.z);
          m.active = false;
          detonated = true;
          break;
        }
      }
      if (!detonated && m.targetId === "player") {
        incomingToPlayer = true;
      }
    }
    this.incomingMissileWarning = incomingToPlayer;

    // 5. Advance pulse mines
    for (const mine of this.mines) {
      if (!mine.active) continue;
      mine.age += dt;
      if (mine.age >= WEAPONS.mine.duration) {
        mine.active = false;
        continue;
      }
      if (!mine.armed && mine.age >= COMBAT_CONFIG.mineArmDelaySeconds) {
        mine.armed = true;
      }
      if (!mine.armed) continue;

      for (const candidate of this.combatTargetsScratch) {
        if (candidate.isWrecked) continue;
        if (candidate.id === mine.ownerId && mine.age < 1.5) continue;
        if (checkCircleHit(mine.x, mine.z, candidate.x, candidate.z, COMBAT_CONFIG.mineTriggerRadius)) {
          applyOrdnanceHit("mine", mine.ownerId, mine.ownerName, candidate, mine.x, mine.z);
          mine.active = false;
          break;
        }
      }
    }

    // 6. AI tactical weapon usage
    const sampleCount = this.track.samples.length;
    for (const ai of this.opponents) {
      if (!ai.weapon || ai.weaponCooldown > 0 || ai.wreckTimer > 0) continue;

      let maxCurvatureAhead = 0;
      for (const offset of [2, 5, 9]) {
        const s = this.track.samples[(ai.sampleIndex + offset) % sampleCount]!;
        const c = Math.abs(s.curvature);
        if (c > maxCurvatureAhead) maxCurvatureAhead = c;
      }

      const aiLock =
        ai.weapon === "missile"
          ? findMissileLockTarget(
              ai.profile.id,
              ai.position[0],
              ai.position[2],
              ai.yaw,
              this.combatTargetsScratch,
            )
          : null;
      const aiIncoming =
        ai.weapon === "shield" &&
        this.missiles.some((m) => m.active && m.targetId === ai.profile.id);

      const shouldFire = decideAiWeaponUse({
        weapon: ai.weapon,
        difficulty: this.difficulty,
        aggression: ai.profile.aggression,
        selfId: ai.profile.id,
        x: ai.position[0],
        z: ai.position[2],
        yaw: ai.yaw,
        hpRatio: ai.maxDurability > 0 ? ai.durability / ai.maxDurability : 1,
        hasIncomingMissile: aiIncoming,
        maxCurvatureAhead,
        lockedTarget: aiLock,
        candidates: this.combatTargetsScratch,
        random01: this.nextCombatRand(),
        dt,
      });

      if (shouldFire) {
        const chosen = ai.weapon;
        this.fireWeapon(
          ai.profile.id,
          ai.profile.name,
          chosen,
          ai.position[0],
          ai.position[2],
          ai.yaw,
          aiLock ? aiLock.id : null,
          false,
        );
        ai.weapon = null;
        ai.weaponCooldown = WEAPONS[chosen].cooldown;
        ai.weaponCooldownMax = WEAPONS[chosen].cooldown;
      }
    }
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

    // Handle offline 3-2-1-GO countdown (online countdown is server-authoritative)
    if (!this.isOnline && this.phase === "countdown") {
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

    // Auto-respawn player after wreck timer expires (offline only)
    if (!this.isOnline && this.phase === "racing" && this.vehicle.wreckTimer > 0) {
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

    // Progressive steering & throttle ramping makes touch buttons & keyboard feel buttery-smooth
    this.smoothedSteering = smoothControlAxis(this.smoothedSteering, activeInput.steering, safeDt, {
      riseRate: 6.4,
      returnRate: 10.5,
      reverseRate: 13.0,
    });
    this.smoothedThrottle = smoothControlAxis(this.smoothedThrottle, activeInput.throttle, safeDt, {
      riseRate: 4.8,
      returnRate: 7.5,
      reverseRate: 9.5,
    });

    const smoothInput = {
      ...activeInput,
      steering: this.smoothedSteering,
      throttle: this.smoothedThrottle,
    };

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
      input: smoothInput,
      stats: this.stats,
      dt: safeDt,
    });

    // Smooth angular yaw inertia prevents abrupt robotic snapping when tapping steer
    const yawLambda = Math.abs(result.yawVelocity) < 0.05 ? 16.0 : 13.5;
    this.smoothedYawVelocity +=
      (result.yawVelocity - this.smoothedYawVelocity) * (1 - Math.exp(-yawLambda * safeDt));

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

    let collisionPos: { x: number; z: number } | null = null;
    if (!this.isOnline) {
      // Step offline AI rivals, resolve 8-car pairwise collisions, and step combat pickups/weapons
      this.stepOpponents(safeDt);
      collisionPos = this.resolveAllVehicleCollisions();
      this.stepCombat(safeDt);
    } else if (this.pendingReconcile) {
      collisionPos = this.pendingReconcile;
      this.pendingReconcile = null;
    }

    const targetDriftDir = this.vehicle.isDrifting ? Math.sign(this.smoothedSteering) : 0;
    this.vehicle.driftDirection +=
      (targetDriftDir - this.vehicle.driftDirection) * (1 - Math.exp(-7 * safeDt));
    this.vehicle.landingImpulse *= Math.exp(-9 * safeDt);

    const steerTarget =
      -(this.phase === "countdown" ? rawInput.steering : this.smoothedSteering) * 0.45;
    this.vehicle.steerVisual += (steerTarget - this.vehicle.steerVisual) * (1 - Math.exp(-15 * safeDt));
    this.vehicle.wheelSpinRad += (result.forwardSpeed / WHEEL_RADIUS_M) * safeDt;

    const speedRatio = Math.min(Math.abs(result.forwardSpeed) / this.stats.topSpeedMs, 1.35);
    const rollTarget = this.smoothedSteering * (this.vehicle.isDrifting ? 0.12 : 0.068) * speedRatio;
    this.vehicle.bodyRollRad += (rollTarget - this.vehicle.bodyRollRad) * (1 - Math.exp(-10 * safeDt));

    const accel = (result.forwardSpeed - this.lastForwardSpeed) / safeDt;
    const revKick = revvingInCountdown ? 0.025 + Math.sin(this.clockSeconds * 42) * 0.008 : 0;
    const pitchTarget = Math.max(-0.065, Math.min(0.075, accel * 0.00125)) + revKick;
    this.vehicle.bodyPitchRad += (pitchTarget - this.vehicle.bodyPitchRad) * (1 - Math.exp(-11 * safeDt));
    this.lastForwardSpeed = result.forwardSpeed;

    const baselineShake = this.vehicle.isBoosting ? 0.11 : 0;
    this.cameraShake += (baselineShake - this.cameraShake) * (1 - Math.exp(-11 * safeDt));

    if (this.phase === "racing") {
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

      if (!this.isOnline) {
        const dtMs = safeDt * 1000;
        this.raceTimeMs += dtMs;
        this.currentLapMs += dtMs;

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
      }
    } else {
      this.vehicle.isWrongWay = false;
    }

    if (!this.isOnline && body.y < -12) {
      this.requestRespawnAtCheckpoint();
    }

    this.tick += 1;
    this.inputSequence += 1;

    // Stream validated player inputs to authoritative Colyseus server at 30 Hz
    if (this.isOnline && (this.phase === "countdown" || this.phase === "racing")) {
      this.inputSendAccum += safeDt;
      const sendInterval = 1 / RACE_CONFIG.tickRate;
      if (this.inputSendAccum >= sendInterval) {
        this.inputSendAccum %= sendInterval;
        this.inputSendCallback?.(this.getLatestInputMessage());
      }
    }

    this.hudAccumulator += safeDt;
    if (this.hudAccumulator >= HUD_SYNC_INTERVAL) {
      this.hudAccumulator %= HUD_SYNC_INTERVAL;
      this.emitHudSnapshot();
    }

    return {
      ...result,
      vx: this.vehicle.vx,
      vz: this.vehicle.vz,
      yawVelocity: this.smoothedYawVelocity,
      correctedX: collisionPos ? collisionPos.x : null,
      correctedZ: collisionPos ? collisionPos.z : null,
    };
  }

  /**
   * Computes sub-step interpolated render poses (`alpha in [0, 1]`) for the player
   * and all offline AI rivals so 60 Hz physics displays silk-smooth on 90/120/144 Hz screens.
   */
  public updateRenderInterpolation(
    alpha: number,
    prevPlayer: { x: number; y: number; z: number; yaw: number },
    currPlayer: { x: number; y: number; z: number; yaw: number },
  ): void {
    const t = Math.max(0, Math.min(1, alpha));
    this.vehicle.renderPosition[0] = prevPlayer.x + (currPlayer.x - prevPlayer.x) * t;
    this.vehicle.renderPosition[1] = prevPlayer.y + (currPlayer.y - prevPlayer.y) * t;
    this.vehicle.renderPosition[2] = prevPlayer.z + (currPlayer.z - prevPlayer.z) * t;
    this.vehicle.renderYaw = lerpAngle(prevPlayer.yaw, currPlayer.yaw, t);

    for (let i = 0; i < this.opponents.length; i++) {
      const ai = this.opponents[i]!;
      ai.renderPosition[0] = ai.prevPosition[0] + (ai.position[0] - ai.prevPosition[0]) * t;
      ai.renderPosition[1] = ai.prevPosition[1] + (ai.position[1] - ai.prevPosition[1]) * t;
      ai.renderPosition[2] = ai.prevPosition[2] + (ai.position[2] - ai.prevPosition[2]) * t;
      ai.renderYaw = lerpAngle(ai.prevYaw, ai.yaw, t);
    }
  }

  public getLatestInputMessage(): PlayerInputMessage {
    const input = inputManager.sample();
    return {
      type: "PLAYER_INPUT",
      sequence: this.inputSequence,
      tick: this.tick,
      throttle: this.smoothedThrottle,
      steering: this.smoothedSteering,
      brake: input.throttle < 0,
      boost: input.boost,
      drift: input.drift,
    };
  }

  public getHudSnapshot(): HudTelemetry {
    const forwardKmh = this.vehicle.forwardSpeed * WORLD_CONFIG.kmhPerMeterPerSecond;
    const speedMs = Math.hypot(this.vehicle.vx, this.vehicle.vz);
    const minimapOpponents = this.isOnline
      ? Array.from(this.remoteRacers.values()).map((r) => ({
          id: r.sessionId,
          x: r.latestX,
          z: r.latestZ,
          color: r.accentColor,
          isWrecked: r.isWrecked,
        }))
      : this.opponents.map((ai) => ({
          id: ai.profile.id,
          x: ai.position[0],
          z: ai.position[2],
          color: ai.profile.livery.accent,
          isWrecked: ai.wreckTimer > 0,
        }));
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
      totalRacers: this.isOnline ? this.onlineTotalRacers : 1 + this.opponents.length,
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
      opponents: minimapOpponents,
      weapon: this.vehicle.weapon,
      weaponCooldown: this.vehicle.weaponCooldown,
      weaponCooldownMax: this.vehicle.weaponCooldownMax,
      shieldRemaining: this.vehicle.shieldTimer,
      shieldDuration: WEAPONS.shield.duration,
      nitroSurgeRemaining: this.vehicle.nitroSurgeTimer,
      lockedTargetName: this.lockedTarget ? this.lockedTarget.name : null,
      lockedTargetDistance: this.lockedTarget ? Math.round(this.lockedTarget.distance) : null,
      incomingMissileWarning: this.incomingMissileWarning,
      hitsLanded: this.vehicle.hitsLanded,
      takedowns: this.vehicle.takedowns,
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
