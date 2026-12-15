import { schema, type SchemaType } from "@colyseus/schema";

/**
 * Compact delta-compressed Colyseus Schema holding room-level metadata for `RaceRoom`.
 * High-frequency 20 Hz racer kinematics are broadcast as typed `RACE_SNAPSHOT` messages.
 */
export const RaceRoomState = schema({
  phase: "string",
  trackId: "string",
  countdown: "uint8",
  tick: "uint32",
  hostSessionId: "string",
  fillBots: "boolean",
  playerCount: "uint8",
});

export type RaceRoomStateType = SchemaType<typeof RaceRoomState>;
