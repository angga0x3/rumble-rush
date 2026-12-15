import type { AiDifficulty } from "@rumble-rush/shared";
import type { GeneratedTrack } from "../track/neonCanyonTrack";
import { clamp, type ControlInput } from "../vehicle/vehicleController";

export interface NearbyRacer {
  id: string;
  x: number;
  z: number;
  isWrecked: boolean;
}

export interface AiDriverInput {
  track: GeneratedTrack;
  selfId: string;
  sampleIndex: number;
  x: number;
  z: number;
  yaw: number;
  speedMs: number;
  boost: number;
  preferredLane: number;
  skill: number;
  difficulty: AiDifficulty;
  aggression: number;
  /** (selfScore - playerScore) in meters; positive means AI is ahead of player. */
  gapToPlayerMeters: number;
  nearbyRacers: readonly NearbyRacer[];
  /** Subtle deterministic wander offset in meters. */
  laneWave: number;
}

export interface AiDriverOutput {
  input: Required<ControlInput>;
  /** Effective speed/throttle multiplier incorporating skill, difficulty, and rubber-banding. */
  paceMultiplier: number;
}

export const AI_DIFFICULTY_SCALE: Record<AiDifficulty, number> = {
  easy: 0.78,
  medium: 0.9,
  hard: 1.0,
};

/**
 * Pure spline-following AI driver controller shared between client Sprint 3 races
 * and future Sprint 5 authoritative Colyseus server bots.
 */
export function computeAiControlInput(params: AiDriverInput): AiDriverOutput {
  const {
    track,
    selfId,
    sampleIndex,
    x,
    z,
    yaw,
    speedMs,
    boost,
    preferredLane,
    skill,
    difficulty,
    aggression,
    gapToPlayerMeters,
    nearbyRacers,
    laneWave,
  } = params;

  const n = track.samples.length;
  const segLen = track.totalLength / n;
  const lookAheadMeters = clamp(18 + speedMs * 0.42, 18, 42);
  const lookSteps = Math.max(2, Math.round(lookAheadMeters / segLen));
  const targetSample = track.samples[(sampleIndex + lookSteps) % n]!;

  // Start from preferred lane with gentle natural weave
  const maxLane = track.roadWidth * 0.5 - 2.6;
  let targetLane = clamp(preferredLane + laneWave, -maxLane, maxLane);

  // Local vehicle basis (yaw = 0 faces -Z)
  const forwardX = -Math.sin(yaw);
  const forwardZ = -Math.cos(yaw);
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);

  // Subtle overtake / obstacle avoidance against rivals immediately ahead
  let avoidShift = 0;
  for (const other of nearbyRacers) {
    if (other.id === selfId || other.isWrecked) continue;
    const dx = other.x - x;
    const dz = other.z - z;
    const along = dx * forwardX + dz * forwardZ;
    if (along < -1.5 || along > 22) continue;
    const across = dx * rightX + dz * rightZ;
    if (Math.abs(across) > 3.8) continue;
    const urgency = 1 - along / 22;
    avoidShift += (across >= 0 ? -1 : 1) * urgency * 4.4;
  }
  targetLane = clamp(targetLane + avoidShift, -maxLane, maxLane);

  // World-space target point
  const tx = targetSample.position[0] + targetSample.right[0] * targetLane;
  const tz = targetSample.position[2] + targetSample.right[1] * targetLane;
  const toX = tx - x;
  const toZ = tz - z;

  const localForward = toX * forwardX + toZ * forwardZ;
  const localRight = toX * rightX + toZ * rightZ;
  const headingError = Math.atan2(localRight, Math.max(0.1, localForward));

  const steering = clamp(headingError * 1.95, -1, 1);

  // Look ahead at curvature to modulate speed and trigger clean arcade drifts
  let maxCurvature = 0;
  for (const offset of [2, 5, 9]) {
    const s = track.samples[(sampleIndex + offset) % n]!;
    const c = Math.abs(s.curvature);
    if (c > maxCurvature) maxCurvature = c;
  }

  let throttle = 1;
  if (maxCurvature > 0.015 && speedMs > 38) {
    throttle = 0.62;
  } else if (maxCurvature > 0.0105 && speedMs > 44) {
    throttle = 0.82;
  }

  const drift = maxCurvature > 0.0125 && speedMs > 30 && Math.abs(steering) > 0.42;

  // Trigger nitro on straight segments once enough reserve is available
  const boostThreshold = 68 - aggression * 28;
  const shouldBoost =
    maxCurvature < 0.0068 &&
    Math.abs(steering) < 0.2 &&
    speedMs > 24 &&
    boost > boostThreshold;

  // Combine difficulty, individual bot skill, and gentle rubber-banding for close packs
  const basePace = AI_DIFFICULTY_SCALE[difficulty] * skill;
  const rubberStrength = difficulty === "hard" ? 0.03 : 0.06;
  let rubberBonus = 0;
  if (gapToPlayerMeters < -85) {
    rubberBonus = clamp((-gapToPlayerMeters - 85) / 220, 0, 1) * rubberStrength;
  } else if (gapToPlayerMeters > 105) {
    rubberBonus = -clamp((gapToPlayerMeters - 105) / 240, 0, 1) * rubberStrength * 0.7;
  }
  const paceMultiplier = clamp(basePace + rubberBonus, 0.65, 1.06);

  return {
    input: {
      throttle,
      steering,
      drift,
      boost: shouldBoost,
      lookBack: false,
    },
    paceMultiplier,
  };
}
