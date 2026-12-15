import { describe, expect, it } from "vitest";
import { Client } from "colyseus.js";
import { NET_MSG, type LobbyStateMessage, type RaceSnapshot } from "@rumble-rush/shared";
import {
  computeReconciliationCorrection,
  sampleInterpolatedPose,
  type TimedPose,
} from "@rumble-rush/game-logic";
import { ServerRaceSimulation } from "../src/simulation/ServerRaceSimulation";
import { createRumbleRushServer } from "../src/app";

describe("ServerRaceSimulation (authoritative 30 Hz)", () => {
  it("enforces 2-player minimum before countdown and reassigns host when host leaves", () => {
    const sim = new ServerRaceSimulation();
    expect(sim.addHuman("p1", "ALPHA", "vx-01-striker")).toBe(true);
    expect(sim.hostSessionId).toBe("p1");
    expect(sim.setReady("p1", true)).toBe(true);
    expect(sim.canStartCountdown()).toBe(false);

    expect(sim.addHuman("p2", "BRAVO", "rs-04-viper")).toBe(true);
    expect(sim.canStartCountdown()).toBe(false);
    expect(sim.setReady("p2", true)).toBe(true);
    expect(sim.canStartCountdown()).toBe(true);

    // Host leaving promotes p2 cleanly
    expect(sim.removeHuman("p1")).toBe(true);
    expect(sim.hostSessionId).toBe("p2");
    expect(sim.canStartCountdown()).toBe(false);
  });

  it("backfills empty grid slots with AI bots up to 8 when enabled by host", () => {
    const sim = new ServerRaceSimulation();
    sim.addHuman("p1", "ALPHA", "vx-01-striker");
    sim.addHuman("p2", "BRAVO", "mk-07-titan");
    // Non-host cannot toggle bots
    expect(sim.setFillBots("p2", true)).toBe(false);
    expect(sim.setFillBots("p1", true)).toBe(true);

    sim.setReady("p1", true);
    sim.setReady("p2", true);
    const startEvents = sim.startCountdown();
    expect(startEvents[0]).toEqual({ type: "COUNTDOWN_TICK", value: 3 });
    expect(sim.raceState).toBe("countdown");
    expect(sim.getTotalCount()).toBe(8);
    expect(sim.getHumanCount()).toBe(2);
    expect(sim.canAcceptHuman()).toBe(false);
  });

  it("ignores stale input sequences, advances countdown to racing, and moves racers forward", () => {
    const sim = new ServerRaceSimulation();
    sim.addHuman("p1", "ALPHA", "vx-01-striker");
    sim.addHuman("p2", "BRAVO", "vx-01-striker");
    sim.setReady("p1", true);
    sim.setReady("p2", true);
    sim.startCountdown();

    const initialSnap = sim.getSnapshot();
    const p1StartZ = initialSnap.players.find((p) => p.sessionId === "p1")!.position[2];

    // Advance 3.1s at 30 Hz (93 ticks)
    for (let i = 0; i < 95; i++) {
      sim.step(1 / 30);
    }
    expect(sim.raceState).toBe("racing");

    expect(
      sim.queueInput("p1", {
        type: "PLAYER_INPUT",
        sequence: 5,
        tick: 95,
        throttle: 1,
        steering: 0,
        brake: false,
        boost: true,
        drift: false,
      }),
    ).toBe(true);
    // Out-of-order stale sequence is rejected
    expect(
      sim.queueInput("p1", {
        type: "PLAYER_INPUT",
        sequence: 3,
        tick: 96,
        throttle: -1,
        steering: 0,
        brake: true,
        boost: false,
        drift: false,
      }),
    ).toBe(false);

    for (let i = 0; i < 30; i++) {
      sim.step(1 / 30);
    }
    const afterSnap = sim.getSnapshot();
    const p1After = afterSnap.players.find((p) => p.sessionId === "p1")!;
    const p2After = afterSnap.players.find((p) => p.sessionId === "p2")!;
    expect(p1After.position[2]).toBeLessThan(p1StartZ - 10);
    expect(p1After.speed).toBeGreaterThan(15);
    expect(p2After.speed).toBeLessThan(0.5);
    expect(p1After.lastProcessedSeq).toBe(5);
  });
});

describe("snapshot interpolation & client reconciliation", () => {
  it("interpolates XZ linearly and wraps yaw along the shortest arc across +/-PI", () => {
    const a: TimedPose = {
      timeMs: 100,
      x: 0,
      y: 0,
      z: 0,
      yaw: Math.PI - 0.2,
      speed: 20,
      steerVisual: 0,
      isBoosting: false,
      isDrifting: false,
      isWrecked: false,
      isInvulnerable: false,
      durability: 100,
      lap: 1,
      racePosition: 1,
    };
    const b: TimedPose = {
      ...a,
      timeMs: 200,
      x: 10,
      z: -20,
      yaw: -Math.PI + 0.2,
      speed: 40,
    };
    const mid = sampleInterpolatedPose([a, b], 150)!;
    expect(mid.x).toBeCloseTo(5, 4);
    expect(mid.z).toBeCloseTo(-10, 4);
    expect(mid.speed).toBeCloseTo(30, 4);
    expect(Math.abs(Math.abs(mid.yaw) - Math.PI)).toBeLessThan(0.01);

    // Bounded extrapolation caps at maxExtrapolationMs (120ms)
    const late = sampleInterpolatedPose([a, b], 500, 100)!;
    expect(late.x).toBeCloseTo(20, 4);
    expect(late.z).toBeCloseTo(-40, 4);
  });

  it("chooses none, blend, or snap based on positional drift error", () => {
    expect(computeReconciliationCorrection(0, 0, 0.2, 0.1).mode).toBe("none");
    const blend = computeReconciliationCorrection(0, 0, 2.0, 0, 0.25);
    expect(blend.mode).toBe("blend");
    expect(blend.x).toBeCloseTo(0.5, 4);
    const snap = computeReconciliationCorrection(0, 0, 10, -4);
    expect(snap.mode).toBe("snap");
    expect(snap.x).toBe(10);
    expect(snap.z).toBe(-4);
  });
});

describe("Colyseus RaceRoom live integration", () => {
  it("matches 2 clients via Quick Match, starts countdown when both ready, and syncs snapshots", async () => {
    const server = createRumbleRushServer();
    await server.listen(0, "127.0.0.1");
    const addr = server.httpServer.address();
    if (!addr || typeof addr === "string") {
      await server.shutdown();
      throw new Error("Expected numeric bound port");
    }
    const baseHttp = `http://127.0.0.1:${addr.port}`;
    const baseWs = `ws://127.0.0.1:${addr.port}`;

    try {
      const healthRes = await fetch(`${baseHttp}/health`);
      expect(healthRes.status).toBe(200);
      const health = (await healthRes.json()) as { status: string; maxPlayers: number };
      expect(health.status).toBe("ok");
      expect(health.maxPlayers).toBe(8);

      const c1 = new Client(baseWs);
      const c2 = new Client(baseWs);
      const r1 = await c1.joinOrCreate("race", { name: "PILOT1", vehicleId: "vx-01-striker" });
      const r2 = await c2.joinOrCreate("race", { name: "PILOT2", vehicleId: "rs-04-viper" });
      expect(r1.roomId).toBe(r2.roomId);

      const snapshots: RaceSnapshot[] = [];
      let latestLobby: LobbyStateMessage | null = null;
      r1.onMessage(NET_MSG.RACE_SNAPSHOT, (snap: RaceSnapshot) => snapshots.push(snap));
      r1.onMessage(NET_MSG.LOBBY_STATE, (lobby: LobbyStateMessage) => {
        latestLobby = lobby;
      });

      r1.send(NET_MSG.READY, { type: NET_MSG.READY, ready: true });
      await new Promise((res) => setTimeout(res, 120));
      expect((latestLobby as LobbyStateMessage | null)?.raceState ?? "waiting").toBe("waiting");

      r2.send(NET_MSG.READY, { type: NET_MSG.READY, ready: true });
      await new Promise((res) => setTimeout(res, 220));

      const countdownSnap = snapshots.find(
        (s) => s.raceState === "countdown" || s.raceState === "racing",
      );
      expect(countdownSnap).toBeDefined();
      expect(countdownSnap!.players).toHaveLength(2);

      // Room should now be locked in /rooms endpoint
      const roomsRes = await fetch(`${baseHttp}/rooms`);
      const roomsJson = (await roomsRes.json()) as { rooms: Array<{ roomId: string; locked: boolean }> };
      expect(roomsJson.rooms.find((r) => r.roomId === r1.roomId)?.locked).toBe(true);

      await r1.leave(true);
      await r2.leave(true);
    } finally {
      await server.shutdown();
    }
  }, 15000);
});
