import { RACE_CONFIG } from "@rumble-rush/shared";
import { getNeonCanyonTrack } from "@rumble-rush/game-logic";

/**
 * Sprint 1 placeholder entrypoint.
 * Colyseus authoritative race rooms, WebSocket transport, matchmaking,
 * PostgreSQL (Prisma), and Redis will be wired here starting in Sprint 5.
 */
const track = getNeonCanyonTrack();

console.info(
  `[Rumble Rush Server Stub] Ready for Sprint 5. Track="${track.name}" (${Math.round(
    track.totalLength,
  )}m), tickRate=${RACE_CONFIG.tickRate}Hz, maxPlayers=${RACE_CONFIG.maxPlayers}.`,
);
