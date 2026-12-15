import { createServer } from "node:http";
import express from "express";
import cors from "cors";
import { Server, matchMaker } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { RACE_CONFIG } from "@rumble-rush/shared";
import { getNeonCanyonTrack } from "@rumble-rush/game-logic";
import { RaceRoom } from "./rooms/RaceRoom";

export interface RumbleRushServerInstance {
  gameServer: Server;
  httpServer: ReturnType<typeof createServer>;
  listen: (port: number, hostname?: string) => Promise<void>;
  shutdown: () => Promise<void>;
}

/**
 * Builds the Express + Colyseus multiplayer server instance with `/health`,
 * `/rooms` inspection endpoint, CORS support, and the `race` authoritative room.
 */
export function createRumbleRushServer(): RumbleRushServerInstance {
  const track = getNeonCanyonTrack();
  const app = express();
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "rumble-rush-server",
      trackId: track.id,
      trackLengthM: Math.round(track.totalLength),
      tickRate: RACE_CONFIG.tickRate,
      snapshotRate: RACE_CONFIG.snapshotRate,
      minPlayers: RACE_CONFIG.minPlayers,
      maxPlayers: RACE_CONFIG.maxPlayers,
      uptimeSec: Math.round(process.uptime()),
    });
  });

  app.get("/rooms", async (_req, res) => {
    try {
      const rooms = await matchMaker.query({ name: "race" });
      res.json({
        rooms: rooms.map((r) => ({
          roomId: r.roomId,
          clients: r.clients,
          maxClients: r.maxClients,
          locked: r.locked,
          metadata: r.metadata,
        })),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to query rooms" });
    }
  });

  const httpServer = createServer(app);
  const gameServer = new Server({
    transport: new WebSocketTransport({ server: httpServer }),
    greet: false,
    gracefullyShutdown: false,
  });

  gameServer.define("race", RaceRoom);

  return {
    gameServer,
    httpServer,
    listen: (port: number, hostname?: string) => gameServer.listen(port, hostname),
    shutdown: () => gameServer.gracefullyShutdown(false),
  };
}
