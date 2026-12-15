import type { WeaponType } from "../config/weapons";

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

export type GameMode = "practice" | "combat-racing";
export type SoloMode = "race" | "time-trial";
export type MenuMode = "race" | "time-trial" | "online";
export type OnlineConnectionStatus = "idle" | "connecting" | "connected" | "error";
export type AiDifficulty = "easy" | "medium" | "hard";
export type RaceState = "waiting" | "countdown" | "racing" | "finished";
export type CameraMode = "chase" | "near" | "hood";
export type QualityPreset = "high" | "medium" | "low";
export type VehicleId = "vx-01-striker" | "rs-04-viper" | "mk-07-titan";
export type DriftTier = 0 | 1 | 2;
export type MobileControlMode = "buttons" | "joystick" | "gyro";
export type GyroPermissionState = "idle" | "granted" | "denied" | "unsupported";

export interface MobileControlSettings {
  steeringMode: MobileControlMode;
  gyroSensitivity: number;
  gyroDeadzoneDeg: number;
  gyroInvert: boolean;
  autoAccelerate: boolean;
  alwaysShowTouchControls: boolean;
}

export const DEFAULT_MOBILE_CONTROLS: MobileControlSettings = {
  steeringMode: "buttons",
  gyroSensitivity: 1.0,
  gyroDeadzoneDeg: 3,
  gyroInvert: false,
  autoAccelerate: false,
  alwaysShowTouchControls: false,
};

export interface VehicleLivery {
  primary: string;
  secondary: string;
  accent: string;
  emissive: string;
}

export interface VehicleStats {
  id: VehicleId;
  name: string;
  codename: string;
  archetype: string;
  livery: VehicleLivery;
  /** 1-100 display bars for the vehicle selector UI. */
  ratings: {
    speed: number;
    accel: number;
    handling: number;
    armor: number;
  };
  topSpeedMs: number;
  boostTopSpeedMs: number;
  miniTurboBonusMs: number;
  reverseSpeedMs: number;
  acceleration: number;
  boostAcceleration: number;
  brakeDeceleration: number;
  coastDeceleration: number;
  maxSteerRate: number;
  driftSteerMultiplier: number;
  lateralGrip: number;
  driftLateralGrip: number;
  boostDrainRate: number;
  boostRechargeRate: number;
  mass: number;
  maxDurability: number;
}

export interface TrackMetadata {
  id: string;
  name: string;
  environment: string;
  roadType: string;
  layout: "closed-circuit";
  laps: number;
  checkpointCount: number;
  pickupZoneCount: number;
  boostPadCount: number;
  startingGridSize: number;
  roadWidth: number;
}

export interface MinimapRacer {
  id: string;
  x: number;
  z: number;
  color: string;
  isWrecked: boolean;
}

export interface HudTelemetry {
  speedKmh: number;
  speedMs: number;
  gear: string;
  boost: number;
  durability: number;
  maxDurability: number;
  wreckTimer: number;
  isWrecked: boolean;
  isInvulnerable: boolean;
  isGrounded: boolean;
  isBoosting: boolean;
  isDrifting: boolean;
  isWrongWay: boolean;
  driftCharge: number; // 0..1 normalized across tier 2
  driftTier: DriftTier;
  miniTurboRemaining: number;
  steering: number;
  racePosition: number; // 1..8
  totalRacers: number;
  checkpointIndex: number;
  checkpointCount: number;
  lap: number;
  totalLaps: number;
  raceTimeMs: number;
  currentLapMs: number;
  bestLapMs: number | null;
  lapTimesMs: number[];
  countdownValue: number; // 3, 2, 1, 0 (GO)
  progressRatio: number; // 0..1 along current lap
  position: Vec3;
  headingRad: number;
  opponents: MinimapRacer[];
  weapon: WeaponType | null;
  weaponCooldown: number;
  weaponCooldownMax: number;
  shieldRemaining: number;
  shieldDuration: number;
  nitroSurgeRemaining: number;
  lockedTargetName: string | null;
  lockedTargetDistance: number | null;
  incomingMissileWarning: boolean;
  hitsLanded: number;
  takedowns: number;
  tick: number;
}

export interface RacerStanding {
  id: string;
  name: string;
  vehicleId: VehicleId;
  isPlayer: boolean;
  position: number;
  finishTimeMs: number | null;
  estimated: boolean;
  lap: number;
  wrecks: number;
  takedowns: number;
  accentColor: string;
}

export interface RaceSummary {
  trackId: string;
  soloMode: SoloMode;
  isOnline?: boolean;
  difficulty: AiDifficulty;
  vehicleId: VehicleId;
  finalPosition: number;
  totalRacers: number;
  totalTimeMs: number;
  bestLapMs: number;
  lapTimesMs: number[];
  wrecks: number;
  hitsLanded: number;
  takedowns: number;
  standings: RacerStanding[];
  isNewBestRace: boolean;
  isNewBestLap: boolean;
  finishedAtIso: string;
}

export interface TrackPersonalBest {
  bestRaceMs: number | null;
  bestLapMs: number | null;
  bestPosition: number | null;
  bestVehicleId: VehicleId | null;
}

export interface AiRacerProfile {
  id: string;
  name: string;
  vehicleId: VehicleId;
  /** Preferred lateral lane offset from centerline in meters. */
  preferredLane: number;
  /** Base skill multiplier (0.86..1.04), scaled further by AiDifficulty. */
  skill: number;
  /** How aggressively this bot triggers nitro on straights (0..1). */
  aggression: number;
  livery: VehicleLivery;
}

export const AI_ROSTER: readonly AiRacerProfile[] = [
  {
    id: "ai-kairo",
    name: "KAIRO",
    vehicleId: "rs-04-viper",
    preferredLane: -3.2,
    skill: 1.0,
    aggression: 0.85,
    livery: { primary: "#1d4ed8", secondary: "#0f172a", accent: "#38bdf8", emissive: "#38bdf8" },
  },
  {
    id: "ai-nova",
    name: "NOVA",
    vehicleId: "vx-01-striker",
    preferredLane: 3.4,
    skill: 0.96,
    aggression: 0.72,
    livery: { primary: "#be123c", secondary: "#18181b", accent: "#fda4af", emissive: "#fb7185" },
  },
  {
    id: "ai-titan-rex",
    name: "DRAKE",
    vehicleId: "mk-07-titan",
    preferredLane: -5.4,
    skill: 0.93,
    aggression: 0.9,
    livery: { primary: "#3f6212", secondary: "#18181b", accent: "#bef264", emissive: "#a3e635" },
  },
  {
    id: "ai-sora",
    name: "SORA",
    vehicleId: "rs-04-viper",
    preferredLane: 0.4,
    skill: 0.91,
    aggression: 0.65,
    livery: { primary: "#eab308", secondary: "#1c1917", accent: "#18181b", emissive: "#fde047" },
  },
  {
    id: "ai-vex",
    name: "VEX",
    vehicleId: "vx-01-striker",
    preferredLane: 5.5,
    skill: 0.88,
    aggression: 0.78,
    livery: { primary: "#475569", secondary: "#0f172a", accent: "#f97316", emissive: "#fb923c" },
  },
  {
    id: "ai-lyra",
    name: "LYRA",
    vehicleId: "vx-01-striker",
    preferredLane: -1.4,
    skill: 0.86,
    aggression: 0.58,
    livery: { primary: "#0e7490", secondary: "#0f172a", accent: "#67e8f9", emissive: "#22d3ee" },
  },
  {
    id: "ai-blitz",
    name: "BLITZ",
    vehicleId: "mk-07-titan",
    preferredLane: 2.2,
    skill: 0.83,
    aggression: 0.62,
    livery: { primary: "#9a3412", secondary: "#1c1917", accent: "#fde68a", emissive: "#fbbf24" },
  },
] as const;

export const VEHICLE_CATALOG: readonly VehicleStats[] = [
  {
    id: "vx-01-striker",
    name: "Striker VX-01",
    codename: "BALANCED // 01",
    archetype: "All-Rounder",
    livery: {
      primary: "#edf2f7",
      secondary: "#1a2029",
      accent: "#ff8c1a",
      emissive: "#00e5ff",
    },
    ratings: { speed: 80, accel: 82, handling: 84, armor: 72 },
    topSpeedMs: 50,
    boostTopSpeedMs: 70,
    miniTurboBonusMs: 11,
    reverseSpeedMs: 19,
    acceleration: 35,
    boostAcceleration: 60,
    brakeDeceleration: 56,
    coastDeceleration: 13.5,
    maxSteerRate: 2.38,
    driftSteerMultiplier: 1.4,
    lateralGrip: 9.8,
    driftLateralGrip: 3.1,
    boostDrainRate: 32,
    boostRechargeRate: 9.5,
    mass: 1150,
    maxDurability: 100,
  },
  {
    id: "rs-04-viper",
    name: "Viper RS-04",
    codename: "INTERCEPTOR // 04",
    archetype: "Speed & Drift",
    livery: {
      primary: "#0f766e",
      secondary: "#121a21",
      accent: "#38f2ff",
      emissive: "#ffbe0b",
    },
    ratings: { speed: 94, accel: 88, handling: 90, armor: 58 },
    topSpeedMs: 54,
    boostTopSpeedMs: 75,
    miniTurboBonusMs: 14,
    reverseSpeedMs: 20,
    acceleration: 38,
    boostAcceleration: 66,
    brakeDeceleration: 54,
    coastDeceleration: 12.5,
    maxSteerRate: 2.55,
    driftSteerMultiplier: 1.48,
    lateralGrip: 9.2,
    driftLateralGrip: 2.75,
    boostDrainRate: 30,
    boostRechargeRate: 10.5,
    mass: 980,
    maxDurability: 85,
  },
  {
    id: "mk-07-titan",
    name: "Titan MK-7",
    codename: "ENFORCER // 07",
    archetype: "Heavy & Grip",
    livery: {
      primary: "#c2410c",
      secondary: "#18181b",
      accent: "#facc15",
      emissive: "#00e5ff",
    },
    ratings: { speed: 78, accel: 76, handling: 79, armor: 96 },
    topSpeedMs: 48,
    boostTopSpeedMs: 68,
    miniTurboBonusMs: 10,
    reverseSpeedMs: 17,
    acceleration: 33,
    boostAcceleration: 58,
    brakeDeceleration: 60,
    coastDeceleration: 14.5,
    maxSteerRate: 2.22,
    driftSteerMultiplier: 1.32,
    lateralGrip: 11.2,
    driftLateralGrip: 3.6,
    boostDrainRate: 34,
    boostRechargeRate: 9,
    mass: 1420,
    maxDurability: 135,
  },
] as const;

export const DEFAULT_TEST_VEHICLE: VehicleStats = VEHICLE_CATALOG[0]!;

export function getVehicleById(id: VehicleId): VehicleStats {
  return VEHICLE_CATALOG.find((v) => v.id === id) ?? DEFAULT_TEST_VEHICLE;
}

export const NEON_CANYON_META: TrackMetadata = {
  id: "neon-canyon",
  name: "Neon Canyon",
  environment: "Desert Canyon",
  roadType: "Asphalt Racing",
  layout: "closed-circuit",
  laps: 3,
  checkpointCount: 10,
  pickupZoneCount: 6,
  boostPadCount: 4,
  startingGridSize: 8,
  roadWidth: 24,
};
