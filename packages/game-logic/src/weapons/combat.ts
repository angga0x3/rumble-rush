import {
  COMBAT_CONFIG,
  WEAPONS,
  type AiDifficulty,
  type WeaponType,
} from "@rumble-rush/shared";
import { clamp } from "../vehicle/vehicleController";

export interface CombatTarget {
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number;
  isWrecked: boolean;
  hasShield: boolean;
  isInvulnerable: boolean;
}

export interface LockedTarget {
  id: string;
  name: string;
  distance: number;
  angleRad: number;
}

export interface HomingMissileStepInput {
  x: number;
  z: number;
  yaw: number;
  age: number;
  speedMs?: number;
  turnRateRad?: number;
  maxDuration?: number;
}

export interface HomingMissileStepResult {
  x: number;
  z: number;
  yaw: number;
  age: number;
  expired: boolean;
}

export interface AiWeaponDecisionInput {
  weapon: WeaponType;
  difficulty: AiDifficulty;
  aggression: number;
  selfId: string;
  x: number;
  z: number;
  yaw: number;
  hpRatio: number;
  hasIncomingMissile: boolean;
  maxCurvatureAhead: number;
  lockedTarget: LockedTarget | null;
  candidates: readonly CombatTarget[];
  random01: number;
  dt: number;
}

const LEADER_WEIGHTS: ReadonlyArray<readonly [WeaponType, number]> = [
  ["mine", 0.36],
  ["shield", 0.34],
  ["nitro", 0.16],
  ["missile", 0.14],
];

const MID_WEIGHTS: ReadonlyArray<readonly [WeaponType, number]> = [
  ["missile", 0.3],
  ["nitro", 0.25],
  ["mine", 0.23],
  ["shield", 0.22],
];

const TRAILING_WEIGHTS: ReadonlyArray<readonly [WeaponType, number]> = [
  ["missile", 0.38],
  ["nitro", 0.34],
  ["shield", 0.16],
  ["mine", 0.12],
];

const AI_COMBAT_RATE: Record<AiDifficulty, number> = {
  easy: 0.45,
  medium: 0.85,
  hard: 1.35,
};

function wrapAngleDelta(a: number): number {
  let d = (a + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

/**
 * Rolls a combat pickup weapon using position-weighted odds so leaders receive
 * slightly more defensive tools (Mine/Shield) and trailing racers gain catch-up
 * tools (Missile/Nitro). Pure and deterministic for Sprint 5 server authority.
 */
export function rollPickupWeapon(
  racePosition: number,
  totalRacers: number,
  random01: number,
): WeaponType {
  const safeTotal = Math.max(1, totalRacers);
  const ratio = clamp((racePosition - 1) / Math.max(1, safeTotal - 1), 0, 1);
  const table = ratio <= 0.2 ? LEADER_WEIGHTS : ratio <= 0.65 ? MID_WEIGHTS : TRAILING_WEIGHTS;
  const r = clamp(Number.isFinite(random01) ? random01 : 0, 0, 0.999999);

  let acc = 0;
  for (const [weapon, weight] of table) {
    acc += weight;
    if (r < acc) return weapon;
  }
  return table[table.length - 1]![0];
}

/**
 * Selects the best valid target inside the shooter's forward lock-on cone.
 * Uses Three.js right-handed Y-up convention where yaw = 0 faces -Z.
 */
export function findMissileLockTarget(
  shooterId: string,
  x: number,
  z: number,
  yaw: number,
  candidates: readonly CombatTarget[],
  maxRange: number = WEAPONS.missile.maxRange,
): LockedTarget | null {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  const maxRangeSq = maxRange * maxRange;

  let best: LockedTarget | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const c of candidates) {
    if (c.id === shooterId || c.isWrecked) continue;
    const dx = c.x - x;
    const dz = c.z - z;
    const distSq = dx * dx + dz * dz;
    if (distSq < 9 || distSq > maxRangeSq) continue;

    const dist = Math.sqrt(distSq);
    const cosAngle = (dx * fx + dz * fz) / dist;
    if (cosAngle < COMBAT_CONFIG.missileLockConeCos) continue;

    const localRight = dx * rx + dz * rz;
    const angleRad = Math.atan2(localRight, dx * fx + dz * fz);
    // Favor targets closely aligned to the nose and nearby
    const score = dist * (1.25 - 0.55 * cosAngle);
    if (score < bestScore) {
      bestScore = score;
      best = { id: c.id, name: c.name, distance: dist, angleRad };
    }
  }

  return best;
}

/**
 * Advances a homing missile by one fixed timestep, steering yaw smoothly toward
 * its active target within `turnRateRad`.
 */
export function stepHomingMissile(
  missile: HomingMissileStepInput,
  target: CombatTarget | null,
  dt: number,
): HomingMissileStepResult {
  const speed = missile.speedMs ?? COMBAT_CONFIG.missileSpeedMs;
  const turnRate = missile.turnRateRad ?? COMBAT_CONFIG.missileTurnRateRad;
  const maxDuration = missile.maxDuration ?? WEAPONS.missile.duration;

  let yaw = missile.yaw;
  if (target && !target.isWrecked) {
    const dx = target.x - missile.x;
    const dz = target.z - missile.z;
    if (dx * dx + dz * dz > 1) {
      const desiredYaw = Math.atan2(-dx, -dz);
      const delta = wrapAngleDelta(desiredYaw - yaw);
      const maxTurn = turnRate * dt;
      yaw += clamp(delta, -maxTurn, maxTurn);
    }
  }

  const nextX = missile.x + -Math.sin(yaw) * speed * dt;
  const nextZ = missile.z + -Math.cos(yaw) * speed * dt;
  const nextAge = missile.age + dt;

  return {
    x: nextX,
    z: nextZ,
    yaw,
    age: nextAge,
    expired: nextAge >= maxDuration,
  };
}

export function checkCircleHit(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  radius: number,
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  return dx * dx + dz * dz <= radius * radius;
}

/**
 * Evaluates whether an AI opponent should activate its currently held weapon
 * on this tick, scaled by AI difficulty and bot aggression.
 */
export function decideAiWeaponUse(params: AiWeaponDecisionInput): boolean {
  const {
    weapon,
    difficulty,
    aggression,
    selfId,
    x,
    z,
    yaw,
    hpRatio,
    hasIncomingMissile,
    maxCurvatureAhead,
    lockedTarget,
    candidates,
    random01,
    dt,
  } = params;

  const rateScale = AI_COMBAT_RATE[difficulty] * (0.7 + aggression * 0.55);

  if (weapon === "shield") {
    if (hasIncomingMissile) {
      return random01 < clamp(dt * (difficulty === "hard" ? 18 : difficulty === "medium" ? 9 : 3.5), 0, 1);
    }
    if (hpRatio < 0.48) {
      return random01 < clamp(dt * 0.9 * rateScale, 0, 1);
    }
    return false;
  }

  if (weapon === "nitro") {
    if (maxCurvatureAhead < 0.008) {
      return random01 < clamp(dt * 1.15 * rateScale, 0, 1);
    }
    return false;
  }

  if (weapon === "missile") {
    if (lockedTarget && lockedTarget.distance <= WEAPONS.missile.maxRange) {
      const urgency = lockedTarget.distance < 48 ? 1.8 : 1.0;
      return random01 < clamp(dt * 1.1 * urgency * rateScale, 0, 1);
    }
    return false;
  }

  // Mine: drop when a rival is chasing closely behind
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  let hasChaser = false;
  for (const c of candidates) {
    if (c.id === selfId || c.isWrecked) continue;
    const dx = c.x - x;
    const dz = c.z - z;
    const along = dx * fx + dz * fz;
    const across = Math.abs(dx * rx + dz * rz);
    if (along < -3.5 && along > -COMBAT_CONFIG.mineChaseDetectRange && across < 6.5) {
      hasChaser = true;
      break;
    }
  }
  if (hasChaser) {
    return random01 < clamp(dt * 1.45 * rateScale, 0, 1);
  }
  return false;
}
