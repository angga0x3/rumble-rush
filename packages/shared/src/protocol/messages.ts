import { z } from "zod";
import type { Quat, RaceState, RacerStanding, Vec3, VehicleId } from "../types/game";
import type { WeaponType } from "../config/weapons";

export const VehicleIdSchema = z.enum(["vx-01-striker", "rs-04-viper", "mk-07-titan"]);

export const JoinRoomOptionsSchema = z.object({
  name: z.string().trim().min(1).max(18).optional(),
  vehicleId: VehicleIdSchema.optional(),
});

export const PlayerInputMessageSchema = z.object({
  type: z.literal("PLAYER_INPUT"),
  sequence: z.number().int().nonnegative(),
  tick: z.number().int().nonnegative(),
  throttle: z.number().finite().min(-1).max(1),
  steering: z.number().finite().min(-1).max(1),
  brake: z.boolean(),
  boost: z.boolean(),
  drift: z.boolean().optional().default(false),
});

export const UseWeaponMessageSchema = z.object({
  type: z.literal("USE_WEAPON"),
  weapon: z.enum(["missile", "mine", "nitro", "shield"]),
});

export const ReadyMessageSchema = z.object({
  type: z.literal("READY"),
  ready: z.boolean().optional(),
});

export const SelectVehicleMessageSchema = z.object({
  type: z.literal("SELECT_VEHICLE"),
  vehicleId: VehicleIdSchema,
});

export const ToggleBotsMessageSchema = z.object({
  type: z.literal("TOGGLE_BOTS"),
  enabled: z.boolean(),
});

export const PingMessageSchema = z.object({
  type: z.literal("PING"),
  sentAt: z.number().finite().nonnegative(),
});

export const ClientMessageSchema = z.discriminatedUnion("type", [
  PlayerInputMessageSchema,
  UseWeaponMessageSchema,
  ReadyMessageSchema,
  SelectVehicleMessageSchema,
  ToggleBotsMessageSchema,
  PingMessageSchema,
]);

export type JoinRoomOptions = z.infer<typeof JoinRoomOptionsSchema>;
export type PlayerInputMessage = z.input<typeof PlayerInputMessageSchema>;
export type ValidatedPlayerInput = z.output<typeof PlayerInputMessageSchema>;
export type UseWeaponMessage = z.infer<typeof UseWeaponMessageSchema>;
export type ReadyMessage = z.infer<typeof ReadyMessageSchema>;
export type SelectVehicleMessage = z.infer<typeof SelectVehicleMessageSchema>;
export type ToggleBotsMessage = z.infer<typeof ToggleBotsMessageSchema>;
export type PingMessage = z.infer<typeof PingMessageSchema>;
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

export const NET_MSG = {
  PLAYER_INPUT: "PLAYER_INPUT",
  USE_WEAPON: "USE_WEAPON",
  READY: "READY",
  SELECT_VEHICLE: "SELECT_VEHICLE",
  TOGGLE_BOTS: "TOGGLE_BOTS",
  PING: "PING",
  PONG: "PONG",
  LOBBY_STATE: "LOBBY_STATE",
  RACE_SNAPSHOT: "RACE_SNAPSHOT",
  RACE_EVENT: "RACE_EVENT",
} as const;

export interface LobbyPlayerInfo {
  sessionId: string;
  name: string;
  vehicleId: VehicleId;
  ready: boolean;
  isHost: boolean;
  isBot: boolean;
  slotIndex: number;
  accentColor: string;
}

export interface LobbyStateMessage {
  type: "LOBBY_STATE";
  roomId: string;
  raceState: RaceState;
  trackId: string;
  maxPlayers: number;
  minPlayers: number;
  hostSessionId: string;
  fillBots: boolean;
  players: LobbyPlayerInfo[];
}

export interface PlayerSnapshot {
  sessionId: string;
  name: string;
  vehicleId: VehicleId;
  isBot: boolean;
  accentColor: string;
  position: Vec3;
  rotation: Quat;
  yaw: number;
  vx: number;
  vz: number;
  speed: number;
  steerVisual: number;
  isBoosting: boolean;
  isDrifting: boolean;
  isWrecked: boolean;
  isInvulnerable: boolean;
  lap: number;
  checkpoint: number;
  durability: number;
  maxDurability: number;
  boost: number;
  weapon: WeaponType | null;
  racePosition: number;
  finished: boolean;
  lastProcessedSeq: number;
}

export interface RaceSnapshot {
  tick: number;
  serverTimeMs: number;
  raceTimeMs: number;
  raceState: RaceState;
  countdownValue: number;
  players: PlayerSnapshot[];
}

export type ServerRaceEvent =
  | { type: "COUNTDOWN_TICK"; value: number }
  | { type: "RACE_START"; serverTimeMs: number }
  | { type: "CHECKPOINT"; sessionId: string; index: number; total: number; lapTimeMs: number }
  | { type: "LAP_COMPLETE"; sessionId: string; completedLap: number; lapTimeMs: number; isBest: boolean }
  | { type: "BOOST_PAD"; sessionId: string; padId: string; position: Vec3 }
  | { type: "RACE_FINISH"; standings: RacerStanding[]; totalTimeMs: number }
  | { type: "ROOM_NOTICE"; message: string };
