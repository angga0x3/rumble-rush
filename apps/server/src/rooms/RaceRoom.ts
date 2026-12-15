import { Room, type Client } from "@colyseus/core";
import {
  JoinRoomOptionsSchema,
  NET_MSG,
  PingMessageSchema,
  PlayerInputMessageSchema,
  RACE_CONFIG,
  ReadyMessageSchema,
  SelectVehicleMessageSchema,
  ToggleBotsMessageSchema,
} from "@rumble-rush/shared";
import { ServerRaceSimulation } from "../simulation/ServerRaceSimulation";
import { RaceRoomState, type RaceRoomStateType } from "./RaceRoomState";

const SNAPSHOT_INTERVAL_MS = 1000 / RACE_CONFIG.snapshotRate;

/**
 * Authoritative Colyseus multiplayer room supporting 2–8 players on Neon Canyon.
 * Runs `ServerRaceSimulation` at 30 Hz, broadcasts authoritative snapshots at 20 Hz,
 * validates every incoming WebSocket message via Zod, and enforces the 2-player minimum.
 */
export class RaceRoom extends Room<RaceRoomStateType> {
  public override maxClients: number = RACE_CONFIG.maxPlayers;
  public override autoDispose = true;

  private readonly sim = new ServerRaceSimulation();
  private snapshotAccumMs = 0;
  private finishedSnapshotSent = false;

  public override onCreate(): void {
    this.state = new RaceRoomState({
      phase: this.sim.raceState,
      trackId: this.sim.track.id,
      countdown: this.sim.countdownValue,
      tick: 0,
      hostSessionId: "",
      fillBots: this.sim.fillBots,
      playerCount: 0,
    });
    void this.syncMetadata();

    this.onMessage(NET_MSG.PLAYER_INPUT, (client, raw) => {
      const parsed = PlayerInputMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      this.sim.queueInput(client.sessionId, parsed.data);
    });

    this.onMessage(NET_MSG.SELECT_VEHICLE, (client, raw) => {
      const parsed = SelectVehicleMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      if (this.sim.setVehicle(client.sessionId, parsed.data.vehicleId)) {
        this.broadcastLobbyState();
      }
    });

    this.onMessage(NET_MSG.TOGGLE_BOTS, (client, raw) => {
      const parsed = ToggleBotsMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      if (this.sim.setFillBots(client.sessionId, parsed.data.enabled)) {
        this.broadcastLobbyState();
      }
    });

    this.onMessage(NET_MSG.READY, (client, raw) => {
      const parsed = ReadyMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      if (!this.sim.setReady(client.sessionId, parsed.data.ready)) return;
      this.broadcastLobbyState();

      if (this.sim.canStartCountdown()) {
        void this.beginCountdown();
      }
    });

    this.onMessage(NET_MSG.PING, (client, raw) => {
      const parsed = PingMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      client.send(NET_MSG.PONG, {
        type: NET_MSG.PONG,
        sentAt: parsed.data.sentAt,
        serverTimeMs: Date.now(),
      });
    });

    this.onMessage(NET_MSG.USE_WEAPON, (client) => {
      // Server-validated online combat ships in Sprint 6
      client.send(NET_MSG.RACE_EVENT, {
        type: "ROOM_NOTICE",
        message: "Senjata online akan aktif di Sprint 6.",
      });
    });

    this.setSimulationInterval((deltaTimeMs) => {
      this.onSimulationTick(deltaTimeMs);
    }, 1000 / RACE_CONFIG.tickRate);
  }

  public override onJoin(client: Client, options: unknown): void {
    const parsed = JoinRoomOptionsSchema.safeParse(options ?? {});
    const name = parsed.success ? parsed.data.name : undefined;
    const vehicleId = parsed.success ? parsed.data.vehicleId : undefined;

    if (!this.sim.addHuman(client.sessionId, name, vehicleId)) {
      client.leave(4001, "Room sudah dimulai atau penuh.");
      return;
    }

    this.syncSchemaState();
    void this.syncMetadata();
    this.broadcastLobbyState();

    // Send initial authoritative grid snapshot so joining client has immediate slot info
    client.send(NET_MSG.RACE_SNAPSHOT, this.sim.getSnapshot(Date.now()));
  }

  public override onLeave(client: Client): void {
    const removed = this.sim.removeHuman(client.sessionId);
    if (!removed) return;

    this.syncSchemaState();
    void this.syncMetadata();

    if (this.sim.raceState === "waiting") {
      if (this.locked && this.sim.getHumanCount() < this.maxClients) {
        void this.unlock();
      }
      this.broadcastLobbyState();
    } else if (this.sim.getHumanCount() > 0) {
      this.broadcast(NET_MSG.RACE_SNAPSHOT, this.sim.getSnapshot(Date.now()));
    }
  }

  private async beginCountdown(): Promise<void> {
    await this.lock();
    this.finishedSnapshotSent = false;
    this.snapshotAccumMs = 0;
    const events = this.sim.startCountdown();
    this.syncSchemaState();
    await this.syncMetadata();
    this.broadcastLobbyState();
    this.broadcast(NET_MSG.RACE_SNAPSHOT, this.sim.getSnapshot(Date.now()));
    for (const ev of events) {
      this.broadcast(NET_MSG.RACE_EVENT, ev);
    }
  }

  private onSimulationTick(deltaTimeMs: number): void {
    const now = Date.now();
    const events = this.sim.step(deltaTimeMs / 1000, now);
    this.syncSchemaState();

    for (const ev of events) {
      this.broadcast(NET_MSG.RACE_EVENT, ev);
    }

    if (this.sim.raceState === "countdown" || this.sim.raceState === "racing") {
      this.snapshotAccumMs += deltaTimeMs;
      if (this.snapshotAccumMs >= SNAPSHOT_INTERVAL_MS) {
        this.snapshotAccumMs %= SNAPSHOT_INTERVAL_MS;
        this.broadcast(NET_MSG.RACE_SNAPSHOT, this.sim.getSnapshot(now));
      }
    } else if (this.sim.raceState === "finished" && !this.finishedSnapshotSent) {
      this.finishedSnapshotSent = true;
      this.broadcast(NET_MSG.RACE_SNAPSHOT, this.sim.getSnapshot(now));
      this.broadcastLobbyState();
      void this.syncMetadata();
    }
  }

  private syncSchemaState(): void {
    this.state.phase = this.sim.raceState;
    this.state.countdown = this.sim.countdownValue;
    this.state.tick = this.sim.tick;
    this.state.hostSessionId = this.sim.hostSessionId;
    this.state.fillBots = this.sim.fillBots;
    this.state.playerCount = this.sim.getHumanCount();
  }

  private async syncMetadata(): Promise<void> {
    await this.setMetadata({
      trackId: this.sim.track.id,
      raceState: this.sim.raceState,
      playerCount: this.sim.getHumanCount(),
      maxPlayers: this.maxClients,
      fillBots: this.sim.fillBots,
    });
  }

  private broadcastLobbyState(): void {
    this.broadcast(NET_MSG.LOBBY_STATE, this.sim.getLobbyState(this.roomId));
  }
}
