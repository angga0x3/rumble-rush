import { clamp } from "../vehicle/vehicleController";

export interface TimedPose {
  timeMs: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  steerVisual: number;
  isBoosting: boolean;
  isDrifting: boolean;
  isWrecked: boolean;
  isInvulnerable: boolean;
  durability: number;
  lap: number;
  racePosition: number;
}

export interface ReconciliationResult {
  mode: "none" | "blend" | "snap";
  x: number;
  z: number;
  errorMeters: number;
}

function wrapAngleDelta(delta: number): number {
  let d = (delta + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

/**
 * Samples a smooth interpolated pose for a remote racer at `renderTimeMs`
 * (typically `now - 100ms` to absorb 20 Hz snapshot jitter).
 * Performs bounded dead-reckoning up to `maxExtrapolationMs` if a packet arrives late.
 */
export function sampleInterpolatedPose(
  buffer: readonly TimedPose[],
  renderTimeMs: number,
  maxExtrapolationMs = 120,
): TimedPose | null {
  const len = buffer.length;
  if (len === 0) return null;
  if (len === 1) return buffer[0]!;

  const oldest = buffer[0]!;
  if (renderTimeMs <= oldest.timeMs) {
    return oldest;
  }

  const newest = buffer[len - 1]!;
  if (renderTimeMs >= newest.timeMs) {
    const prev = buffer[len - 2]!;
    const span = newest.timeMs - prev.timeMs;
    if (span <= 1) return newest;
    const extra = Math.min(maxExtrapolationMs, renderTimeMs - newest.timeMs);
    const ratio = extra / span;
    return {
      ...newest,
      timeMs: renderTimeMs,
      x: newest.x + (newest.x - prev.x) * ratio,
      y: newest.y + (newest.y - prev.y) * ratio,
      z: newest.z + (newest.z - prev.z) * ratio,
      yaw: newest.yaw + wrapAngleDelta(newest.yaw - prev.yaw) * ratio,
    };
  }

  // Locate surrounding snapshot pair [a, b] where a.timeMs <= renderTimeMs <= b.timeMs
  for (let i = len - 2; i >= 0; i--) {
    const a = buffer[i]!;
    const b = buffer[i + 1]!;
    if (renderTimeMs >= a.timeMs && renderTimeMs <= b.timeMs) {
      const span = b.timeMs - a.timeMs;
      const t = span > 0 ? clamp((renderTimeMs - a.timeMs) / span, 0, 1) : 1;
      return {
        timeMs: renderTimeMs,
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
        yaw: a.yaw + wrapAngleDelta(b.yaw - a.yaw) * t,
        speed: a.speed + (b.speed - a.speed) * t,
        steerVisual: a.steerVisual + (b.steerVisual - a.steerVisual) * t,
        isBoosting: t < 0.5 ? a.isBoosting : b.isBoosting,
        isDrifting: t < 0.5 ? a.isDrifting : b.isDrifting,
        isWrecked: b.isWrecked,
        isInvulnerable: b.isInvulnerable,
        durability: b.durability,
        lap: b.lap,
        racePosition: b.racePosition,
      };
    }
  }

  return newest;
}

/**
 * Compares the client's predicted XZ position against the authoritative server position
 * and returns a smooth blend, hard snap, or no-op correction.
 */
export function computeReconciliationCorrection(
  predX: number,
  predZ: number,
  authX: number,
  authZ: number,
  blendFactor = 0.24,
): ReconciliationResult {
  const dx = authX - predX;
  const dz = authZ - predZ;
  const errorMeters = Math.hypot(dx, dz);

  if (!Number.isFinite(errorMeters) || errorMeters < 0.45) {
    return { mode: "none", x: predX, z: predZ, errorMeters: Number.isFinite(errorMeters) ? errorMeters : 0 };
  }
  if (errorMeters > 6.0) {
    return { mode: "snap", x: authX, z: authZ, errorMeters };
  }
  const f = clamp(blendFactor, 0.05, 1);
  return {
    mode: "blend",
    x: predX + dx * f,
    z: predZ + dz * f,
    errorMeters,
  };
}
