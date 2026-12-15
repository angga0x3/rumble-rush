export type WeaponType = "missile" | "mine" | "nitro" | "shield";

export const WEAPON_TYPES: readonly WeaponType[] = ["missile", "mine", "nitro", "shield"] as const;

export interface WeaponConfig {
  id: WeaponType;
  label: string;
  shortLabel: string;
  color: string;
  accent: string;
  cooldown: number;
  duration: number;
  damage: number;
  maxRange: number;
}

export const WEAPONS: Record<WeaponType, WeaponConfig> = {
  missile: {
    id: "missile",
    label: "Homing Missile",
    shortLabel: "MISSILE",
    color: "#ef4444",
    accent: "#fca5a5",
    cooldown: 2.5,
    duration: 4,
    damage: 30,
    maxRange: 100,
  },
  mine: {
    id: "mine",
    label: "Pulse Mine",
    shortLabel: "MINE",
    color: "#eab308",
    accent: "#fde047",
    cooldown: 5,
    duration: 15,
    damage: 40,
    maxRange: 20,
  },
  nitro: {
    id: "nitro",
    label: "Nitro Surge",
    shortLabel: "NITRO",
    color: "#00e5ff",
    accent: "#a5f3fc",
    cooldown: 8,
    duration: 3,
    damage: 0,
    maxRange: 0,
  },
  shield: {
    id: "shield",
    label: "Aegis Shield",
    shortLabel: "SHIELD",
    color: "#10b981",
    accent: "#6ee7b7",
    cooldown: 10,
    duration: 5,
    damage: 0,
    maxRange: 0,
  },
};

export const COMBAT_CONFIG = {
  pickupRespawnSeconds: 7,
  pickupCollectRadius: 3.1,
  missileSpeedMs: 92,
  missileTurnRateRad: 3.15,
  missileLockConeCos: 0.65,
  missileHitRadius: 2.65,
  missileSpawnOffsetM: 3.2,
  mineDropOffsetM: 3.2,
  mineArmDelaySeconds: 0.45,
  mineTriggerRadius: 2.9,
  mineChaseDetectRange: 28,
  maxActiveMissiles: 12,
  maxActiveMines: 24,
} as const;
