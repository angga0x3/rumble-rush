export const PLAYER_COLLIDER_BEVEL = 0.24;

export interface RampColliderSpec {
  halfWidth: number;
  halfThickness: number;
  halfLength: number;
  localOffsetY: number;
  localOffsetZ: number;
  pitchQuat: { x: number; y: number; z: number; w: number };
}

/**
 * Computes a buried-entry sloped ramp collider whose top face emerges flush at y = 0
 * along the ramp entrance with zero exposed vertical front lip to snag car bumpers.
 */
export function computeRampColliderSpec(ramp: {
  width: number;
  length: number;
  height: number;
}): RampColliderSpec {
  const slopeAngle = Math.atan2(ramp.height, ramp.length);
  const slopeLen = Math.hypot(ramp.length, ramp.height);
  const cosA = Math.cos(slopeAngle);
  const sinA = Math.sin(slopeAngle);
  const halfThickness = 0.25;
  // Extend entry 3 m underground so the ramp surface emerges smoothly at y = 0 with zero vertical step face
  const entryLead = 3.0;
  const totalLen = slopeLen + entryLead;
  const topCenterY = ramp.height * 0.5 - entryLead * 0.5 * sinA;
  const topCenterZ = entryLead * 0.5 * cosA;
  const localOffsetY = topCenterY - halfThickness * cosA;
  const localOffsetZ = topCenterZ - halfThickness * sinA;

  return {
    halfWidth: ramp.width * 0.5,
    halfThickness,
    halfLength: totalLen * 0.5,
    localOffsetY,
    localOffsetZ,
    pitchQuat: { x: Math.sin(slopeAngle * 0.5), y: 0, z: 0, w: Math.cos(slopeAngle * 0.5) },
  };
}
