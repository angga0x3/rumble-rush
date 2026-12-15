import { clamp } from "../vehicle/vehicleController";

export interface CollidableVehicle {
  id: string;
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  mass: number;
  isWrecked: boolean;
  isInvulnerable: boolean;
}

export interface VehicleCollisionOutcome {
  idA: string;
  idB: string;
  contactX: number;
  contactZ: number;
  closingSpeed: number;
  damageToA: number;
  damageToB: number;
}

const CAPSULE_HALF_SPAN = 1.22;
const CAPSULE_RADIUS = 1.06;
const MIN_DIST = CAPSULE_RADIUS * 2;
const MIN_DIST_SQ = MIN_DIST * MIN_DIST;

/**
 * Resolves a pairwise 2-circle capsule collision between two racing vehicles in-place.
 * Separates overlaps inversely by mass, applies a crisp elastic-damped arcade bounce,
 * and returns mass-weighted durability damage (heavier cars dish more ram damage).
 */
export function resolveVehiclePairCollision(
  a: CollidableVehicle,
  b: CollidableVehicle,
): VehicleCollisionOutcome | null {
  if (a.isWrecked || b.isWrecked) return null;

  // Fast broad-phase AABB rejection
  const roughDx = b.x - a.x;
  const roughDz = b.z - a.z;
  if (roughDx * roughDx + roughDz * roughDz > 26) return null;

  const afx = -Math.sin(a.yaw) * CAPSULE_HALF_SPAN;
  const afz = -Math.cos(a.yaw) * CAPSULE_HALF_SPAN;
  const bfx = -Math.sin(b.yaw) * CAPSULE_HALF_SPAN;
  const bfz = -Math.cos(b.yaw) * CAPSULE_HALF_SPAN;

  let bestDistSq = MIN_DIST_SQ;
  let bestDx = 0;
  let bestDz = 0;
  let bestCx = (a.x + b.x) * 0.5;
  let bestCz = (a.z + b.z) * 0.5;
  let collided = false;

  for (const sa of [-1, 1] as const) {
    const ax = a.x + afx * sa;
    const az = a.z + afz * sa;
    for (const sb of [-1, 1] as const) {
      const bx = b.x + bfx * sb;
      const bz = b.z + bfz * sb;
      const dx = bx - ax;
      const dz = bz - az;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestDx = dx;
        bestDz = dz;
        bestCx = (ax + bx) * 0.5;
        bestCz = (az + bz) * 0.5;
        collided = true;
      }
    }
  }

  if (!collided) return null;

  const dist = Math.sqrt(bestDistSq);
  const nx = dist > 0.0001 ? bestDx / dist : 1;
  const nz = dist > 0.0001 ? bestDz / dist : 0;
  const penetration = MIN_DIST - dist;

  const invMassA = 1 / Math.max(100, a.mass);
  const invMassB = 1 / Math.max(100, b.mass);
  const invSum = invMassA + invMassB;

  // Positional separation (slight extra slack prevents prolonged sticky overlap)
  const sep = penetration * 1.02;
  a.x -= nx * sep * (invMassA / invSum);
  a.z -= nz * sep * (invMassA / invSum);
  b.x += nx * sep * (invMassB / invSum);
  b.z += nz * sep * (invMassB / invSum);

  // Relative velocity of B minus A along collision normal (A -> B)
  const rvx = b.vx - a.vx;
  const rvz = b.vz - a.vz;
  const velAlongNormal = rvx * nx + rvz * nz;
  const closingSpeed = Math.max(0, -velAlongNormal);

  if (velAlongNormal < 0) {
    const restitution = 0.28;
    const j = (-(1 + restitution) * velAlongNormal) / invSum;
    a.vx -= nx * j * invMassA;
    a.vz -= nz * j * invMassA;
    b.vx += nx * j * invMassB;
    b.vz += nz * j * invMassB;
  }

  // Only high-energy slams inflict durability damage
  let damageToA = 0;
  let damageToB = 0;
  if (closingSpeed > 6.5) {
    const baseDamage = clamp((closingSpeed - 6.5) * 1.05, 2, 34);
    const ratioA = clamp(b.mass / a.mass, 0.55, 1.65);
    const ratioB = clamp(a.mass / b.mass, 0.55, 1.65);
    damageToA = a.isInvulnerable ? 0 : Math.round(baseDamage * ratioA);
    damageToB = b.isInvulnerable ? 0 : Math.round(baseDamage * ratioB);
  }

  return {
    idA: a.id,
    idB: b.id,
    contactX: bestCx,
    contactZ: bestCz,
    closingSpeed,
    damageToA,
    damageToB,
  };
}

/**
 * Computes durability damage from slamming into track barriers at high speed.
 * Gentle wall-scraping stays non-lethal to keep arcade flow fun.
 */
export function computeWallImpactDamage(speedMs: number, mass: number): number {
  if (speedMs < 18) return 0;
  const armorFactor = clamp(1150 / Math.max(400, mass), 0.72, 1.2);
  const raw = (speedMs - 18) * 0.42 * armorFactor;
  return Math.round(clamp(raw, 2, 26));
}
