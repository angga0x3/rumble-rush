import { Client, type Room } from "colyseus.js";
import {
  NET_MSG,
  type LobbyStateMessage,
  type PlayerInputMessage,
  type RaceSnapshot,
  type ServerRaceEvent,
  type VehicleId,
} from "@rumble-rush/shared";

export interface MultiplayerCallbacks {
  onLobbyState: (lobby: LobbyStateMessage, sessionId: string) => void;
  onSnapshot: (snapshot: RaceSnapshot, sessionId: string, receivedAtMs: number) => void;
  onRaceEvent: (event: ServerRaceEvent, sessionId: string) => void;
  onPing: (rttMs: number) => void;
  onDisconnected: (code: number, reason?: string) => void;
}

const DEFAULT_DEV_PORT = 2567;

export function resolveMultiplayerEndpoint(): string {
  const configured = process.env.NEXT_PUBLIC_MULTIPLAYER_URL?.trim();
  if (configured) return configured;
  if (typeof window !== "undefined") {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const host = window.location.hostname || "localhost";
    return `${proto}//${host}:${DEFAULT_DEV_PORT}`;
  }
  return `ws://localhost:${DEFAULT_DEV_PORT}`;
}

/**
 * Decoupled Colyseus WebSocket client living outside React's render tree.
 * Handles Quick Match (`joinOrCreate`), room-code join (`joinById`), ping/RTT probes,
 * 30 Hz input transmission, and forwarding authoritative snapshots/events.
 */
export class MultiplayerClient {
  private client: Client | null = null;
  private room: Room | null = null;
  private pingTimer: number | null = null;
  private callbacks: MultiplayerCallbacks | null = null;
  private intentionalLeave = false;

  public get sessionId(): string | null {
    return this.room ? this.room.sessionId : null;
  }

  public get roomId(): string | null {
    return this.room ? this.room.roomId : null;
  }

  public get isConnected(): boolean {
    return this.room !== null;
  }

  public setCallbacks(callbacks: MultiplayerCallbacks | null): void {
    this.callbacks = callbacks;
  }

  private ensureClient(): Client {
    if (!this.client) {
      this.client = new Client(resolveMultiplayerEndpoint());
    }
    return this.client;
  }

  public async quickMatch(name: string, vehicleId: VehicleId): Promise<{ roomId: string; sessionId: string }> {
    await this.leave(true);
    const client = this.ensureClient();
    const room = await client.joinOrCreate("race", { name: name.trim() || undefined, vehicleId });
    this.attachRoom(room);
    return { roomId: room.roomId, sessionId: room.sessionId };
  }

  public async joinByRoomId(
    roomId: string,
    name: string,
    vehicleId: VehicleId,
  ): Promise<{ roomId: string; sessionId: string }> {
    const cleanId = roomId.trim();
    if (!cleanId) {
      throw new Error("Masukkan kode room terlebih dahulu.");
    }
    await this.leave(true);
    const client = this.ensureClient();
    const room = await client.joinById(cleanId, { name: name.trim() || undefined, vehicleId });
    this.attachRoom(room);
    return { roomId: room.roomId, sessionId: room.sessionId };
  }

  private attachRoom(room: Room): void {
    this.room = room;
    this.intentionalLeave = false;

    room.onMessage(NET_MSG.LOBBY_STATE, (payload: LobbyStateMessage) => {
      this.callbacks?.onLobbyState(payload, room.sessionId);
    });

    room.onMessage(NET_MSG.RACE_SNAPSHOT, (payload: RaceSnapshot) => {
      this.callbacks?.onSnapshot(payload, room.sessionId, performance.now());
    });

    room.onMessage(NET_MSG.RACE_EVENT, (payload: ServerRaceEvent) => {
      this.callbacks?.onRaceEvent(payload, room.sessionId);
    });

    room.onMessage(NET_MSG.PONG, (payload: { sentAt?: number }) => {
      if (typeof payload?.sentAt === "number") {
        const rtt = Math.max(0, Math.round(performance.now() - payload.sentAt));
        this.callbacks?.onPing(rtt);
      }
    });

    room.onLeave((code) => {
      const wasIntentional = this.intentionalLeave;
      if (this.room === room) {
        this.room = null;
      }
      this.stopPing();
      if (!wasIntentional) {
        this.callbacks?.onDisconnected(code, code === 4001 ? "Room sudah dimulai atau penuh." : undefined);
      }
    });

    this.startPing();
  }

  private startPing(): void {
    this.stopPing();
    if (typeof window === "undefined") return;
    const sendProbe = () => {
      if (!this.room) return;
      this.room.send(NET_MSG.PING, { type: NET_MSG.PING, sentAt: performance.now() });
    };
    sendProbe();
    this.pingTimer = window.setInterval(sendProbe, 2500);
  }

  private stopPing(): void {
    if (this.pingTimer !== null && typeof window !== "undefined") {
      window.clearInterval(this.pingTimer);
    }
    this.pingTimer = null;
  }

  public sendInput(msg: PlayerInputMessage): void {
    if (!this.room) return;
    this.room.send(NET_MSG.PLAYER_INPUT, msg);
  }

  public sendReady(ready?: boolean): void {
    if (!this.room) return;
    this.room.send(NET_MSG.READY, { type: NET_MSG.READY, ready });
  }

  public sendSelectVehicle(vehicleId: VehicleId): void {
    if (!this.room) return;
    this.room.send(NET_MSG.SELECT_VEHICLE, { type: NET_MSG.SELECT_VEHICLE, vehicleId });
  }

  public sendToggleBots(enabled: boolean): void {
    if (!this.room) return;
    this.room.send(NET_MSG.TOGGLE_BOTS, { type: NET_MSG.TOGGLE_BOTS, enabled });
  }

  public async leave(silent = false): Promise<void> {
    this.stopPing();
    const active = this.room;
    this.room = null;
    if (!active) return;
    this.intentionalLeave = silent;
    try {
      await active.leave(true);
    } catch {
      // Ignore already-closed sockets
    }
  }
}

export const multiplayerClient = new MultiplayerClient();
