export const RACE_CONFIG = {
  maxPlayers: 8,
  minPlayers: 2,
  laps: 3,
  countdownSeconds: 5,
  tickRate: 30,
  snapshotRate: 20,
  disconnectGraceSeconds: 20,
  trackId: "neon-canyon",
  gameMode: "combat-racing",
} as const;

export const PHYSICS_CONFIG = {
  fixedTimeStep: 1 / 60,
  maxFrameDelta: 0.05,
  gravity: -28,
  hudSyncHz: 20,
} as const;

export const WORLD_CONFIG = {
  metersPerUnit: 1,
  kmhPerMeterPerSecond: 3.6,
} as const;
