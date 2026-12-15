import type { DriftTier, VehicleStats } from "@rumble-rush/shared";

export interface ControlInput {
  /** Forward (+1) to reverse (-1). */
  throttle: number;
  /** Left (-1) to right (+1). */
  steering: number;
  /** Drift / handbrake input. */
  drift: boolean;
  /** Nitro boost input. */
  boost: boolean;
  /** Rear-view look-back camera flag (optional, defaults to false). */
  lookBack?: boolean;
}

export interface ArcadeStepInput {
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  boost: number;
  driftCharge?: number;
  miniTurboRemaining?: number;
  padBoostRemaining?: number;
  isGrounded: boolean;
  input: ControlInput;
  stats: VehicleStats;
  dt: number;
}

export interface ArcadeStepResult {
  vx: number;
  vy: number;
  vz: number;
  yawVelocity: number;
  forwardSpeed: number;
  lateralSpeed: number;
  boost: number;
  driftCharge: number;
  driftTier: DriftTier;
  releasedMiniTurboTier: DriftTier;
  miniTurboRemaining: number;
  padBoostRemaining: number;
  isBoosting: boolean;
  isDrifting: boolean;
}

export const DRIFT_TIER_1_THRESHOLD = 0.48;
export const DRIFT_TIER_2_THRESHOLD = 0.96;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function getDriftTier(charge: number): DriftTier {
  if (charge >= DRIFT_TIER_2_THRESHOLD) return 2;
  if (charge >= DRIFT_TIER_1_THRESHOLD) return 1;
  return 0;
}

export function sanitizeControlInput(input: ControlInput): Required<ControlInput> {
  return {
    throttle: clamp(Number.isFinite(input.throttle) ? input.throttle : 0, -1, 1),
    steering: clamp(Number.isFinite(input.steering) ? input.steering : 0, -1, 1),
    drift: Boolean(input.drift),
    boost: Boolean(input.boost),
    lookBack: Boolean(input.lookBack),
  };
}

/**
 * Pure arcade vehicle handling solver shared between client prediction (Rapier body)
 * and future authoritative Colyseus server simulation.
 *
 * Includes 2-tier drift mini-turbo charge (Amber -> Cyan) and boost pad surge.
 * Uses Three.js right-handed Y-up convention where yaw = 0 faces -Z.
 */
export function computeArcadeVehicleStep(params: ArcadeStepInput): ArcadeStepResult {
  const { vx, vy, vz, yaw, isGrounded, stats, dt } = params;
  const input = sanitizeControlInput(params.input);

  const forwardX = -Math.sin(yaw);
  const forwardZ = -Math.cos(yaw);
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);

  let forwardSpeed = vx * forwardX + vz * forwardZ;
  let lateralSpeed = vx * rightX + vz * rightZ;

  let miniTurboRemaining = Math.max(0, (params.miniTurboRemaining ?? 0) - dt);
  const padBoostRemaining = Math.max(0, (params.padBoostRemaining ?? 0) - dt);
  const prevDriftCharge = clamp(params.driftCharge ?? 0, 0, 1);

  const isDrifting =
    isGrounded && input.drift && forwardSpeed > 12 && Math.abs(input.steering) > 0.14;

  let driftCharge = prevDriftCharge;
  let releasedMiniTurboTier: DriftTier = 0;

  if (isDrifting) {
    const steerIntensity = 0.55 + 0.45 * Math.abs(input.steering);
    const speedFactor = clamp(forwardSpeed / stats.topSpeedMs, 0.5, 1.15);
    driftCharge = clamp(prevDriftCharge + 0.62 * steerIntensity * speedFactor * dt, 0, 1);
  } else {
    // Release earned mini-turbo burst when exiting a drift cleanly
    const prevTier = getDriftTier(prevDriftCharge);
    if (prevTier > 0 && isGrounded && forwardSpeed > 8) {
      releasedMiniTurboTier = prevTier;
      miniTurboRemaining = Math.max(miniTurboRemaining, prevTier === 2 ? 1.25 : 0.7);
      forwardSpeed = Math.min(
        stats.boostTopSpeedMs + stats.miniTurboBonusMs,
        forwardSpeed + (prevTier === 2 ? stats.miniTurboBonusMs : stats.miniTurboBonusMs * 0.6),
      );
    }
    driftCharge = 0;
  }

  const driftTier = getDriftTier(driftCharge);

  // Manual nitro boost reserve consumption & passive recharge (faster during drift)
  const manualBoost = input.boost && params.boost > 1 && input.throttle >= 0;
  let nextBoost = params.boost;
  if (manualBoost) {
    nextBoost = clamp(nextBoost - stats.boostDrainRate * dt, 0, 100);
  } else {
    const recharge = isDrifting ? stats.boostRechargeRate * 2.1 : stats.boostRechargeRate;
    nextBoost = clamp(nextBoost + recharge * dt, 0, 100);
  }
  if (releasedMiniTurboTier > 0) {
    nextBoost = clamp(nextBoost + (releasedMiniTurboTier === 2 ? 16 : 8), 0, 100);
  }

  const hasMiniTurbo = miniTurboRemaining > 0;
  const hasPadBoost = padBoostRemaining > 0;
  const isBoosting = manualBoost || hasMiniTurbo || hasPadBoost;

  if (isGrounded) {
    const maxSpeed = hasPadBoost
      ? stats.boostTopSpeedMs + 8
      : manualBoost || hasMiniTurbo
        ? stats.boostTopSpeedMs + (hasMiniTurbo ? stats.miniTurboBonusMs * 0.45 : 0)
        : stats.topSpeedMs;

    if (isBoosting && input.throttle >= -0.05) {
      const accel = hasPadBoost ? stats.boostAcceleration * 1.4 : stats.boostAcceleration;
      if (forwardSpeed < maxSpeed) {
        forwardSpeed = Math.min(maxSpeed, forwardSpeed + accel * dt);
      } else {
        forwardSpeed = Math.max(maxSpeed, forwardSpeed - stats.coastDeceleration * 1.6 * dt);
      }
    } else if (input.throttle > 0.01) {
      if (forwardSpeed < maxSpeed) {
        forwardSpeed = Math.min(maxSpeed, forwardSpeed + input.throttle * stats.acceleration * dt);
      } else {
        // Smooth bleed-off when transitioning down from nitro/pad top speed
        forwardSpeed = Math.max(maxSpeed, forwardSpeed - stats.coastDeceleration * 1.6 * dt);
      }
    } else if (input.throttle < -0.01) {
      if (forwardSpeed > 1) {
        forwardSpeed += input.throttle * stats.brakeDeceleration * dt;
      } else {
        forwardSpeed = Math.max(
          -stats.reverseSpeedMs,
          forwardSpeed + input.throttle * (stats.acceleration * 0.65) * dt,
        );
      }
    } else {
      const drag = stats.coastDeceleration * dt;
      if (Math.abs(forwardSpeed) <= drag) {
        forwardSpeed = 0;
      } else {
        forwardSpeed -= Math.sign(forwardSpeed) * drag;
      }
    }

    // Subtle speed retention while carving a drift
    if (isDrifting && forwardSpeed > stats.topSpeedMs * 0.92 && !isBoosting) {
      forwardSpeed -= 2.2 * dt;
    }

    // Lateral friction (tight grip normally, controlled arcade slide while drifting)
    const grip = isDrifting ? stats.driftLateralGrip : stats.lateralGrip;
    lateralSpeed *= Math.exp(-grip * dt);
  } else {
    forwardSpeed *= Math.exp(-0.22 * dt);
    lateralSpeed *= Math.exp(-0.75 * dt);
  }

  // Speed-sensitive steering (scales smoothly from standstill, trims gently at top speed)
  const absSpeed = Math.abs(forwardSpeed);
  const speedFactor = clamp(absSpeed / 9.5, 0, 1);
  const highSpeedTrim = 1 - clamp((absSpeed - 32) / 88, 0, 0.28);
  const reverseSign = forwardSpeed >= -0.5 ? 1 : -1;
  const driftMult = isDrifting ? stats.driftSteerMultiplier : 1;
  const airMult = isGrounded ? 1 : 0.32;

  const yawVelocity =
    -input.steering *
    stats.maxSteerRate *
    speedFactor *
    highSpeedTrim *
    driftMult *
    airMult *
    reverseSign;

  return {
    vx: forwardX * forwardSpeed + rightX * lateralSpeed,
    vy,
    vz: forwardZ * forwardSpeed + rightZ * lateralSpeed,
    yawVelocity,
    forwardSpeed,
    lateralSpeed,
    boost: nextBoost,
    driftCharge,
    driftTier,
    releasedMiniTurboTier,
    miniTurboRemaining,
    padBoostRemaining,
    isBoosting,
    isDrifting,
  };
}

/**
 * Computes a classic 6-speed arcade gear label from forward velocity in km/h.
 */
export function computeArcadeGear(forwardSpeedKmh: number): string {
  if (forwardSpeedKmh < -2) return "R";
  if (forwardSpeedKmh < 3) return "N";
  if (forwardSpeedKmh < 40) return "1";
  if (forwardSpeedKmh < 78) return "2";
  if (forwardSpeedKmh < 118) return "3";
  if (forwardSpeedKmh < 160) return "4";
  if (forwardSpeedKmh < 205) return "5";
  return "6";
}
