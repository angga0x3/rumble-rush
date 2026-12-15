export type WeaponType = "missile" | "mine" | "nitro" | "shield";

export interface WeaponConfig {
  id: WeaponType;
  label: string;
  cooldown: number;
  duration: number;
  damage: number;
  maxRange: number;
}

export const WEAPONS: Record<WeaponType, WeaponConfig> = {
  missile: {
    id: "missile",
    label: "Homing Missile",
    cooldown: 2.5,
    duration: 4,
    damage: 30,
    maxRange: 100,
  },
  mine: {
    id: "mine",
    label: "Pulse Mine",
    cooldown: 5,
    duration: 15,
    damage: 40,
    maxRange: 20,
  },
  nitro: {
    id: "nitro",
    label: "Nitro Surge",
    cooldown: 8,
    duration: 3,
    damage: 0,
    maxRange: 0,
  },
  shield: {
    id: "shield",
    label: "Aegis Shield",
    cooldown: 10,
    duration: 5,
    damage: 0,
    maxRange: 0,
  },
};
