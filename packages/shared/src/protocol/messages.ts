import { z } from "zod";
import type { Quat, RaceState, Vec3 } from "../types/game";
import type { WeaponType } from "../config/weapons";

export const PlayerInputMessageSchema = z.object({
  type: z.literal("PLAYER_INPUT"),
  sequence: z.number().int().nonnegative(),
  tick: z.number().int().nonnegative(),
  throttle: z.number().min(-1).max(1),
  steering: z.number().min(-1).max(1),
  brake: z.boolean(),
  boost: z.boolean(),
});

export const UseWeaponMessageSchema = z.object({
  type: z.literal("USE_WEAPON"),
  weapon: z.enum(["missile", "mine", "nitro", "shield"]),
});

export const ReadyMessageSchema = z.object({
  type: z.literal("READY"),
});

export const ClientMessageSchema = z.discriminatedUnion("type", [
  PlayerInputMessageSchema,
  UseWeaponMessageSchema,
  ReadyMessageSchema,
]);

export type PlayerInputMessage = z.infer<typeof PlayerInputMessageSchema>;
export type UseWeaponMessage = z.infer<typeof UseWeaponMessageSchema>;
export type ReadyMessage = z.infer<typeof ReadyMessageSchema>;
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

export interface PlayerSnapshot {
  sessionId: string;
  position: Vec3;
  rotation: Quat;
  speed: number;
  lap: number;
  checkpoint: number;
  durability: number;
  boost: number;
  weapon: WeaponType | null;
  racePosition: number;
}

export interface RaceSnapshot {
  tick: number;
  raceState: RaceState;
  players: PlayerSnapshot[];
}
