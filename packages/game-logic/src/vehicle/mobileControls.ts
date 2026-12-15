import { clamp } from "./vehicleController";

export interface GyroTiltParams {
  /** DeviceOrientationEvent.beta (front-to-back tilt in degrees, [-180, 180]). */
  beta: number | null;
  /** DeviceOrientationEvent.gamma (left-to-right tilt in degrees, [-90, 90]). */
  gamma: number | null;
  /** Screen orientation angle in degrees (0, 90, 180, 270 / -90). */
  screenAngle: number;
  /** Calibrated neutral tilt angle in degrees on the active steering axis. */
  neutralDeg?: number;
  /** Sensitivity multiplier in [0.5, 2.0]. 1.0 reaches full lock at 28 degrees. */
  sensitivity?: number;
  /** Center deadzone in degrees [0, 12] to ignore minor hand jitter. */
  deadzoneDeg?: number;
  /** Reverses left/right steering output when true. */
  invert?: boolean;
}

export interface JoystickOutput {
  /** Normalized horizontal steering in [-1, 1] after deadzone remapping. */
  x: number;
  /** Normalized vertical axis in [-1, 1] after deadzone remapping. */
  y: number;
  /** Clamped pixel offset X for rendering the thumb knob inside `maxRadius`. */
  knobX: number;
  /** Clamped pixel offset Y for rendering the thumb knob inside `maxRadius`. */
  knobY: number;
}

const BASE_FULL_LOCK_DEG = 28;

function normalizeScreenAngle(angle: number): 0 | 90 | 180 | 270 {
  const normalized = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
  if (normalized === 90 || normalized === 180 || normalized === 270) return normalized;
  return 0;
}

/**
 * Extracts the raw left/right tilt angle (degrees, positive = tilt right)
 * following the W3C DeviceOrientationEvent coordinate convention across all orientations.
 */
export function extractRawTiltDeg(
  beta: number | null,
  gamma: number | null,
  screenAngle: number,
): number {
  const b = typeof beta === "number" && Number.isFinite(beta) ? beta : 0;
  const g = typeof gamma === "number" && Number.isFinite(gamma) ? gamma : 0;
  const orientation = normalizeScreenAngle(screenAngle);

  switch (orientation) {
    case 90:
      // Landscape-primary (top of phone on left): lowering right/bottom increases beta
      return b;
    case 270:
      // Landscape-secondary (top of phone on right): lowering right/top decreases beta
      return -b;
    case 180:
      // Upside-down portrait
      return -g;
    case 0:
    default:
      // Upright portrait: lowering right edge increases gamma
      return g;
  }
}

/**
 * Converts device orientation tilt angles into a smooth normalized steering value in [-1, 1],
 * with calibration offset, smoothly remapped deadzone, sensitivity scaling, and invert toggle.
 */
export function computeGyroSteering(params: GyroTiltParams): number {
  const raw = extractRawTiltDeg(params.beta, params.gamma, params.screenAngle);
  const neutral = params.neutralDeg ?? 0;
  const sensitivity = clamp(params.sensitivity ?? 1, 0.5, 2.0);
  const deadzone = clamp(params.deadzoneDeg ?? 3, 0, 12);
  const fullLock = Math.max(deadzone + 4, BASE_FULL_LOCK_DEG / sensitivity);

  const delta = raw - neutral;
  const absDelta = Math.abs(delta);
  if (absDelta <= deadzone) return 0;

  const remapped = clamp((absDelta - deadzone) / (fullLock - deadzone), 0, 1);
  // Slight response curve keeps straight-line driving steady while corners stay snappy
  const curved = remapped * (0.75 + 0.25 * remapped);
  const signed = Math.sign(delta) * curved;
  return params.invert ? -signed : signed;
}

/**
 * Maps pointer offset `(dx, dy)` inside a virtual joystick circle into clamped knob
 * coordinates and normalized analog axes in [-1, 1] with smooth radial deadzone remapping.
 */
export function computeJoystickAxis(
  dx: number,
  dy: number,
  maxRadius: number,
  deadzoneRatio = 0.08,
): JoystickOutput {
  const radius = Math.max(1, maxRadius);
  const dz = clamp(deadzoneRatio, 0, 0.45);
  const dist = Math.hypot(dx, dy);

  if (dist === 0) {
    return { x: 0, y: 0, knobX: 0, knobY: 0 };
  }

  const clampedDist = Math.min(dist, radius);
  const nx = dx / dist;
  const ny = dy / dist;
  const knobX = nx * clampedDist;
  const knobY = ny * clampedDist;

  const normMag = clampedDist / radius;
  if (normMag <= dz) {
    return { x: 0, y: 0, knobX, knobY };
  }

  const remapped = clamp((normMag - dz) / (1 - dz), 0, 1);
  return {
    x: clamp(nx * remapped, -1, 1),
    y: clamp(ny * remapped, -1, 1),
    knobX,
    knobY,
  };
}
