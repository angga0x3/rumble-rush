import {
  AI_ROSTER,
  RACE_CONFIG,
  getVehicleById,
  type LobbyPlayerInfo,
  type LobbyStateMessage,
  type PlayerSnapshot,
  type Quat,
  type RaceSnapshot,
  type RaceState,
  type RacerStanding,
  type ServerRaceEvent,
  type ValidatedPlayerInput,
  type VehicleId,
  type VehicleStats,
} from "@rumble-rush/shared";
import {
  computeAiControlInput,
  computeArcadeVehicleStep,
  computeRaceProgressScore,
  computeWallImpactDamage,
  evaluateCheckpointProgress,
  getNeonCanyonTrack,
  projectOntoTrack,
  rankRacers,
  resolveVehiclePairCollision,
  type CollidableVehicle,
  type ControlInput,
  type GeneratedTrack,
  type NearbyRacer,
  type RacerProgressEntry,
} from "@rumble-rush/game-logic";

const COUNTDOWN_SECONDS = 3;
const WRECK_DURATION_S = 2.4;
const INVULN_DURATION_S = 2.4;
const FINISH_GRACE_MS = 15000;

const HUMAN_ACCENT_PALETTE = [
  "#ff8c1a",
  "#00e5ff",
  "#facc15",
  "#34d399",
  "#fb7185",
  "#38bdf8",
  "#a3e635",
  "#f97316",
] as const;

interface ServerRacer {
  sessionId: string;
  name: string;
  vehicleId: VehicleId;
  stats: VehicleStats;
  scaledStats: VehicleStats;
  accentColor: string;
  isBot: boolean;
  ready: boolean;
  slotIndex: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  forwardSpeed: number;
  steerVisual: number;
  boost: number;
  durability: number;
  maxDurability: number;
  driftCharge: number;
  miniTurboRemaining: number;
  padBoostRemaining: number;
  isBoosting: boolean;
  isDrifting: boolean;
  wreckTimer: number;
  invulnerableTimer: number;
  damageCooldown: number;
  wrecks: number;
  takedowns: number;
  lap: number;
  checkpointIndex: number;
  progressRatio: number;
  sampleIndex: number;
  racePosition: number;
  currentLapMs: number;
  bestLapMs: number | null;
  finished: boolean;
  finishTimeMs: number | null;
  lastProcessedSeq: number;
  latestInput: ControlInput;
  aiSkill: number;
  aiPreferredLane: number;
  aiAggression: number;
  aiPhaseSeed: number;
  padCooldowns: Map<string, number>;
}

function yawToQuat(yaw: number): Quat {
  const half = yaw * 0.5;
  return [0, Math.sin(half), 0, Math.cos(half)];
}

/**
 * Authoritative server-side race simulation running at 30 Hz inside a Colyseus RaceRoom.
 * Pure Node/TypeScript (zero DOM/Three.js dependencies) sharing physics, track splines,
 * checkpoints, collisions, AI drivers, and standings math from `@rumble-rush/game-logic`.
 */
export class ServerRaceSimulation {
  public readonly track: GeneratedTrack = getNeonCanyonTrack();
  public readonly maxPlayers: number = RACE_CONFIG.maxPlayers;
  public readonly minPlayers: number = RACE_CONFIG.minPlayers;
  public readonly totalLaps: number = RACE_CONFIG.laps;

  public raceState: RaceState = "waiting";
  public tick = 0;
  public raceTimeMs = 0;
  public countdownRemaining = COUNTDOWN_SECONDS;
  public countdownValue = COUNTDOWN_SECONDS;
  public fillBots = false;
  public hostSessionId = "";

  private readonly racers = new Map<string, ServerRacer>();
  private clockSeconds = 0;
  private firstHumanFinishMs: number | null = null;
  private accentCursor = 0;

  private readonly collidables: CollidableVehicle[] = [];
  private readonly nearbyScratch: NearbyRacer[] = [];
  private readonly progressScratch: RacerProgressEntry[] = [];

  public getHumanCount(): number {
    let count = 0;
    for (const r of this.racers.values()) {
      if (!r.isBot) count += 1;
    }
    return count;
  }

  public getTotalCount(): number {
    return this.racers.size;
  }

  public canAcceptHuman(): boolean {
    return this.raceState === "waiting" && this.getHumanCount() < this.maxPlayers;
  }

  private allocateSlotIndex(): number {
    const used = new Set<number>();
    for (const r of this.racers.values()) {
      used.add(r.slotIndex);
    }
    for (let i = 0; i < this.maxPlayers; i++) {
      if (!used.has(i)) return i;
    }
    return this.racers.size;
  }

  private placeOnGrid(racer: ServerRacer, slotIndex: number): void {
    const slot = this.track.startingGrid[slotIndex % this.track.startingGrid.length]!;
    const proj = projectOntoTrack(this.track, slot.position[0], slot.position[2], slot.yaw);
    racer.slotIndex = slotIndex;
    racer.x = slot.position[0];
    racer.y = 0.08;
    racer.z = slot.position[2];
    racer.yaw = slot.yaw;
    racer.vx = 0;
    racer.vz = 0;
    racer.forwardSpeed = 0;
    racer.steerVisual = 0;
    racer.boost = 100;
    racer.durability = racer.stats.maxDurability;
    racer.maxDurability = racer.stats.maxDurability;
    racer.driftCharge = 0;
    racer.miniTurboRemaining = 0;
    racer.padBoostRemaining = 0;
    racer.isBoosting = false;
    racer.isDrifting = false;
    racer.wreckTimer = 0;
    racer.invulnerableTimer = 0;
    racer.damageCooldown = 0;
    racer.wrecks = 0;
    racer.takedowns = 0;
    racer.lap = 1;
    racer.checkpointIndex = 0;
    racer.progressRatio = proj.progressRatio;
    racer.sampleIndex = proj.sampleIndex;
    racer.racePosition = slotIndex + 1;
    racer.currentLapMs = 0;
    racer.bestLapMs = null;
    racer.finished = false;
    racer.finishTimeMs = null;
    racer.padCooldowns.clear();
  }

  public addHuman(sessionId: string, rawName?: string, vehicleId: VehicleId = "vx-01-striker"): boolean {
    if (!this.canAcceptHuman() || this.racers.has(sessionId)) return false;

    const cleanName = (rawName ?? "").trim().replace(/[^\w\s-]/g, "").slice(0, 18) || `RACER-${sessionId.slice(0, 4).toUpperCase()}`;
    const stats = getVehicleById(vehicleId);
    const slotIndex = this.allocateSlotIndex();
    const accentColor = HUMAN_ACCENT_PALETTE[this.accentCursor++ % HUMAN_ACCENT_PALETTE.length]!;

    const racer: ServerRacer = {
      sessionId,
      name: cleanName.toUpperCase(),
      vehicleId: stats.id,
      stats,
      scaledStats: { ...stats },
      accentColor,
      isBot: false,
      ready: false,
      slotIndex,
      x: 0,
      y: 0.08,
      z: 0,
      yaw: 0,
      vx: 0,
      vz: 0,
      forwardSpeed: 0,
      steerVisual: 0,
      boost: 100,
      durability: stats.maxDurability,
      maxDurability: stats.maxDurability,
      driftCharge: 0,
      miniTurboRemaining: 0,
      padBoostRemaining: 0,
      isBoosting: false,
      isDrifting: false,
      wreckTimer: 0,
      invulnerableTimer: 0,
      damageCooldown: 0,
      wrecks: 0,
      takedowns: 0,
      lap: 1,
      checkpointIndex: 0,
      progressRatio: 0.98,
      sampleIndex: 0,
      racePosition: slotIndex + 1,
      currentLapMs: 0,
      bestLapMs: null,
      finished: false,
      finishTimeMs: null,
      lastProcessedSeq: 0,
      latestInput: { throttle: 0, steering: 0, drift: false, boost: false, lookBack: false },
      aiSkill: 1,
      aiPreferredLane: 0,
      aiAggression: 0.7,
      aiPhaseSeed: 1,
      padCooldowns: new Map(),
    };
    this.placeOnGrid(racer, slotIndex);
    this.racers.set(sessionId, racer);

    if (!this.hostSessionId || !this.racers.has(this.hostSessionId)) {
      this.hostSessionId = sessionId;
    }
    this.updateStandings();
    return true;
  }

  public removeHuman(sessionId: string): boolean {
    const existing = this.racers.get(sessionId);
    if (!existing || existing.isBot) return false;
    this.racers.delete(sessionId);

    if (this.hostSessionId === sessionId) {
      const nextHost = Array.from(this.racers.values()).find((r) => !r.isBot);
      this.hostSessionId = nextHost ? nextHost.sessionId : "";
    }
    if (this.raceState === "waiting") {
      // Compact grid slots cleanly
      let slot = 0;
      for (const r of this.racers.values()) {
        if (!r.isBot) this.placeOnGrid(r, slot++);
      }
    }
    this.updateStandings();
    return true;
  }

  public setVehicle(sessionId: string, vehicleId: VehicleId): boolean {
    if (this.raceState !== "waiting") return false;
    const racer = this.racers.get(sessionId);
    if (!racer || racer.isBot) return false;
    const stats = getVehicleById(vehicleId);
    racer.vehicleId = stats.id;
    racer.stats = stats;
    racer.scaledStats = { ...stats };
    racer.durability = stats.maxDurability;
    racer.maxDurability = stats.maxDurability;
    return true;
  }

  public setReady(sessionId: string, ready?: boolean): boolean {
    if (this.raceState !== "waiting") return false;
    const racer = this.racers.get(sessionId);
    if (!racer || racer.isBot) return false;
    racer.ready = ready === undefined ? !racer.ready : ready;
    return true;
  }

  public setFillBots(sessionId: string, enabled: boolean): boolean {
    if (this.raceState !== "waiting" || sessionId !== this.hostSessionId) return false;
    this.fillBots = enabled;
    return true;
  }

  /**
   * Blueprint rule: multiplayer never starts with only 1 player (minimum 2 humans, all ready).
   */
  public canStartCountdown(): boolean {
    if (this.raceState !== "waiting") return false;
    const humans = Array.from(this.racers.values()).filter((r) => !r.isBot);
    if (humans.length < this.minPlayers) return false;
    return humans.every((h) => h.ready);
  }

  public startCountdown(): ServerRaceEvent[] {
    if (this.raceState !== "waiting") return [];
    this.raceState = "countdown";
    this.countdownRemaining = COUNTDOWN_SECONDS;
    this.countdownValue = COUNTDOWN_SECONDS;
    this.raceTimeMs = 0;
    this.firstHumanFinishMs = null;

    // Remove any leftover bots then optionally backfill empty slots up to 8
    for (const [id, r] of this.racers.entries()) {
      if (r.isBot) this.racers.delete(id);
    }

    const humans = Array.from(this.racers.values());
    humans.forEach((h, idx) => this.placeOnGrid(h, idx));

    if (this.fillBots) {
      let botIdx = 0;
      while (this.racers.size < this.maxPlayers && botIdx < AI_ROSTER.length) {
        const profile = AI_ROSTER[botIdx++]!;
        const stats = getVehicleById(profile.vehicleId);
        const slotIndex = this.racers.size;
        const bot: ServerRacer = {
          sessionId: profile.id,
          name: profile.name,
          vehicleId: stats.id,
          stats,
          scaledStats: { ...stats },
          accentColor: profile.livery.accent,
          isBot: true,
          ready: true,
          slotIndex,
          x: 0,
          y: 0.08,
          z: 0,
          yaw: 0,
          vx: 0,
          vz: 0,
          forwardSpeed: 0,
          steerVisual: 0,
          boost: 100,
          durability: stats.maxDurability,
          maxDurability: stats.maxDurability,
          driftCharge: 0,
          miniTurboRemaining: 0,
          padBoostRemaining: 0,
          isBoosting: false,
          isDrifting: false,
          wreckTimer: 0,
          invulnerableTimer: 0,
          damageCooldown: 0,
          wrecks: 0,
          takedowns: 0,
          lap: 1,
          checkpointIndex: 0,
          progressRatio: 0.96,
          sampleIndex: 0,
          racePosition: slotIndex + 1,
          currentLapMs: 0,
          bestLapMs: null,
          finished: false,
          finishTimeMs: null,
          lastProcessedSeq: 0,
          latestInput: { throttle: 0, steering: 0, drift: false, boost: false, lookBack: false },
          aiSkill: profile.skill,
          aiPreferredLane: profile.preferredLane,
          aiAggression: profile.aggression,
          aiPhaseSeed: botIdx * 1.73,
          padCooldowns: new Map(),
        };
        this.placeOnGrid(bot, slotIndex);
        this.racers.set(bot.sessionId, bot);
      }
    }

    this.updateStandings();
    return [{ type: "COUNTDOWN_TICK", value: COUNTDOWN_SECONDS }];
  }

  public queueInput(sessionId: string, msg: ValidatedPlayerInput): boolean {
    const racer = this.racers.get(sessionId);
    if (!racer || racer.isBot) return false;
    if (msg.sequence < racer.lastProcessedSeq) return false;
    racer.lastProcessedSeq = msg.sequence;
    racer.latestInput = {
      throttle: msg.brake && msg.throttle >= 0 ? -0.85 : msg.throttle,
      steering: msg.steering,
      drift: msg.drift ?? false,
      boost: msg.boost,
      lookBack: false,
    };
    return true;
  }

  private applyDamage(racer: ServerRacer, amount: number, attacker?: ServerRacer): void {
    if (this.raceState !== "racing" || amount <= 0) return;
    if (racer.wreckTimer > 0 || racer.invulnerableTimer > 0 || racer.damageCooldown > 0) return;
    racer.damageCooldown = 0.32;
    racer.durability = Math.max(0, racer.durability - amount);
    if (racer.durability <= 0) {
      racer.wreckTimer = WRECK_DURATION_S;
      racer.isBoosting = false;
      racer.isDrifting = false;
      racer.driftCharge = 0;
      racer.wrecks += 1;
      if (attacker && attacker.sessionId !== racer.sessionId) {
        attacker.takedowns += 1;
      }
    }
  }

  private updateStandings(): void {
    this.progressScratch.length = 0;
    const totalLength = this.track.totalLength;
    const checkpointCount = this.track.checkpoints.length;

    for (const r of this.racers.values()) {
      this.progressScratch.push({
        id: r.sessionId,
        lap: r.lap,
        checkpointIndex: r.checkpointIndex,
        checkpointCount,
        progressRatio: r.progressRatio,
        totalLength,
        finished: r.finished,
        finishTimeMs: r.finishTimeMs,
      });
    }

    const ranking = rankRacers(this.progressScratch);
    for (const r of this.racers.values()) {
      r.racePosition = ranking.get(r.sessionId) ?? this.racers.size;
    }
  }

  private buildFinalStandings(): RacerStanding[] {
    this.updateStandings();
    const totalRaceMeters = this.totalLaps * this.track.totalLength;
    const nowMs = Math.round(this.raceTimeMs);
    const list: RacerStanding[] = [];

    for (const r of this.racers.values()) {
      let finishMs = r.finishTimeMs;
      let estimated = false;
      if (finishMs === null) {
        const covered = Math.max(
          0,
          computeRaceProgressScore({
            id: r.sessionId,
            lap: r.lap,
            checkpointIndex: r.checkpointIndex,
            checkpointCount: this.track.checkpoints.length,
            progressRatio: r.progressRatio,
            totalLength: this.track.totalLength,
            finished: false,
            finishTimeMs: null,
          }),
        );
        const remaining = Math.max(5, totalRaceMeters - covered);
        const avgSpeed = Math.max(24, r.stats.topSpeedMs * 0.85 * r.aiSkill);
        finishMs = Math.round(nowMs + (remaining / avgSpeed) * 1000);
        estimated = true;
      }
      list.push({
        id: r.sessionId,
        name: r.name,
        vehicleId: r.vehicleId,
        isPlayer: false,
        position: r.racePosition,
        finishTimeMs: finishMs,
        estimated,
        lap: r.lap,
        wrecks: r.wrecks,
        takedowns: r.takedowns,
        accentColor: r.accentColor,
      });
    }

    list.sort((a, b) => a.position - b.position);
    return list;
  }

  public step(rawDt: number, serverTimeMs = Date.now()): ServerRaceEvent[] {
    const dt = Math.min(Math.max(rawDt, 0.001), 0.1);
    const events: ServerRaceEvent[] = [];
    this.clockSeconds += dt;
    this.tick += 1;

    if (this.raceState === "waiting" || this.raceState === "finished") {
      return events;
    }

    if (this.raceState === "countdown") {
      this.countdownRemaining -= dt;
      const nextInt = Math.max(0, Math.ceil(this.countdownRemaining));
      if (nextInt !== this.countdownValue && nextInt > 0) {
        this.countdownValue = nextInt;
        events.push({ type: "COUNTDOWN_TICK", value: nextInt });
      }
      if (this.countdownRemaining <= 0) {
        this.raceState = "racing";
        this.countdownValue = 0;
        events.push({ type: "COUNTDOWN_TICK", value: 0 });
        events.push({ type: "RACE_START", serverTimeMs });
      }
      return events;
    }

    // Active racing simulation
    const dtMs = dt * 1000;
    this.raceTimeMs += dtMs;
    const halfRoad = this.track.roadWidth * 0.5;
    const maxLateral = halfRoad - 1.25;

    // Prepare nearby scratch list for AI backfill bots
    this.nearbyScratch.length = 0;
    let leaderHumanScore = 0;
    for (const r of this.racers.values()) {
      this.nearbyScratch.push({
        id: r.sessionId,
        x: r.x,
        z: r.z,
        isWrecked: r.wreckTimer > 0,
      });
      if (!r.isBot) {
        const sc = computeRaceProgressScore({
          id: r.sessionId,
          lap: r.lap,
          checkpointIndex: r.checkpointIndex,
          checkpointCount: this.track.checkpoints.length,
          progressRatio: r.progressRatio,
          totalLength: this.track.totalLength,
          finished: r.finished,
          finishTimeMs: r.finishTimeMs,
        });
        if (sc > leaderHumanScore) leaderHumanScore = sc;
      }
    }

    for (const r of this.racers.values()) {
      if (r.invulnerableTimer > 0) r.invulnerableTimer = Math.max(0, r.invulnerableTimer - dt);
      if (r.damageCooldown > 0) r.damageCooldown = Math.max(0, r.damageCooldown - dt);

      if (r.wreckTimer > 0) {
        r.wreckTimer = Math.max(0, r.wreckTimer - dt);
        r.vx *= Math.exp(-3.5 * dt);
        r.vz *= Math.exp(-3.5 * dt);
        r.x += r.vx * dt;
        r.z += r.vz * dt;
        r.forwardSpeed = Math.hypot(r.vx, r.vz);
        if (r.wreckTimer <= 0) {
          const cp = this.track.checkpoints[r.checkpointIndex] ?? this.track.checkpoints[0]!;
          r.x = cp.position[0];
          r.z = cp.position[2];
          r.yaw = cp.yaw;
          r.vx = 0;
          r.vz = 0;
          r.forwardSpeed = 0;
          r.durability = r.maxDurability;
          r.invulnerableTimer = INVULN_DURATION_S;
        }
        continue;
      }

      if (!r.finished) {
        r.currentLapMs += dtMs;
      }

      let control: ControlInput = r.finished
        ? { throttle: 0.25, steering: 0, drift: false, boost: false }
        : r.latestInput;
      let activeStats = r.stats;

      if (r.isBot) {
        const aiScore = computeRaceProgressScore({
          id: r.sessionId,
          lap: r.lap,
          checkpointIndex: r.checkpointIndex,
          checkpointCount: this.track.checkpoints.length,
          progressRatio: r.progressRatio,
          totalLength: this.track.totalLength,
          finished: r.finished,
          finishTimeMs: r.finishTimeMs,
        });
        const decision = computeAiControlInput({
          track: this.track,
          selfId: r.sessionId,
          sampleIndex: r.sampleIndex,
          x: r.x,
          z: r.z,
          yaw: r.yaw,
          speedMs: Math.hypot(r.vx, r.vz),
          boost: r.boost,
          preferredLane: r.aiPreferredLane,
          skill: r.aiSkill,
          difficulty: "medium",
          aggression: r.aiAggression,
          gapToPlayerMeters: aiScore - leaderHumanScore,
          nearbyRacers: this.nearbyScratch,
          laneWave: Math.sin(this.clockSeconds * 0.45 + r.aiPhaseSeed) * 1.4,
        });
        control = decision.input;
        const pace = r.finished ? decision.paceMultiplier * 0.6 : decision.paceMultiplier;
        r.scaledStats.topSpeedMs = r.stats.topSpeedMs * pace;
        r.scaledStats.boostTopSpeedMs = r.stats.boostTopSpeedMs * pace;
        r.scaledStats.acceleration = r.stats.acceleration * (0.85 + 0.15 * pace);
        activeStats = r.scaledStats;
      }

      const step = computeArcadeVehicleStep({
        vx: r.vx,
        vy: 0,
        vz: r.vz,
        yaw: r.yaw,
        boost: r.boost,
        driftCharge: r.driftCharge,
        miniTurboRemaining: r.miniTurboRemaining,
        padBoostRemaining: r.padBoostRemaining,
        isGrounded: true,
        input: control,
        stats: activeStats,
        dt,
      });

      r.vx = step.vx;
      r.vz = step.vz;
      r.yaw += step.yawVelocity * dt;
      r.x += r.vx * dt;
      r.z += r.vz * dt;
      r.forwardSpeed = step.forwardSpeed;
      r.boost = step.boost;
      r.driftCharge = step.driftCharge;
      r.miniTurboRemaining = step.miniTurboRemaining;
      r.padBoostRemaining = step.padBoostRemaining;
      r.isBoosting = step.isBoosting;
      r.isDrifting = step.isDrifting;
      r.steerVisual += (-control.steering * 0.42 - r.steerVisual) * (1 - Math.exp(-12 * dt));

      // Authoritative barrier containment
      const proj = projectOntoTrack(this.track, r.x, r.z, r.yaw);
      if (Math.abs(proj.signedLateralDistance) > maxLateral) {
        const s = this.track.samples[proj.sampleIndex]!;
        const side = Math.sign(proj.signedLateralDistance);
        r.x = s.position[0] + s.right[0] * side * maxLateral;
        r.z = s.position[2] + s.right[1] * side * maxLateral;
        const outward = r.vx * s.right[0] * side + r.vz * s.right[1] * side;
        if (outward > 0) {
          r.vx -= s.right[0] * side * outward * 1.15;
          r.vz -= s.right[1] * side * outward * 1.15;
          if (outward > 11) {
            this.applyDamage(r, computeWallImpactDamage(outward * 1.5, r.stats.mass));
          }
        }
      }
      r.sampleIndex = proj.sampleIndex;
      r.progressRatio = proj.progressRatio;

      // Authoritative boost pads
      for (const pad of this.track.boostPads) {
        const dx = r.x - pad.position[0];
        const dz = r.z - pad.position[2];
        if (dx * dx + dz * dz < 16) {
          const last = r.padCooldowns.get(pad.id) ?? -10;
          if (this.clockSeconds - last > 1.2) {
            r.padCooldowns.set(pad.id, this.clockSeconds);
            r.padBoostRemaining = 1.05;
            r.boost = Math.min(100, r.boost + 18);
            if (!r.isBot) {
              events.push({
                type: "BOOST_PAD",
                sessionId: r.sessionId,
                padId: pad.id,
                position: [r.x, r.y, r.z],
              });
            }
          }
        }
      }

      // Authoritative sequential checkpoints & lap finish
      if (!r.finished) {
        const cpProg = evaluateCheckpointProgress(
          [r.x, r.y, r.z],
          this.track.checkpoints,
          r.checkpointIndex,
          r.lap,
        );
        if (cpProg.crossedCheckpoint) {
          r.checkpointIndex = cpProg.checkpointIndex;
          if (cpProg.completedLap) {
            const completedLap = r.lap;
            const lapTime = Math.round(r.currentLapMs);
            const isBest = r.bestLapMs === null || lapTime < r.bestLapMs;
            if (isBest) r.bestLapMs = lapTime;
            r.currentLapMs = 0;

            if (!r.isBot) {
              events.push({
                type: "LAP_COMPLETE",
                sessionId: r.sessionId,
                completedLap,
                lapTimeMs: lapTime,
                isBest,
              });
            }

            if (completedLap >= this.totalLaps) {
              r.finished = true;
              r.finishTimeMs = Math.round(this.raceTimeMs);
              if (!r.isBot && this.firstHumanFinishMs === null) {
                this.firstHumanFinishMs = this.raceTimeMs;
              }
            } else {
              r.lap = cpProg.lap;
            }
          } else if (!r.isBot) {
            events.push({
              type: "CHECKPOINT",
              sessionId: r.sessionId,
              index: cpProg.checkpointIndex,
              total: this.track.checkpoints.length,
              lapTimeMs: Math.round(r.currentLapMs),
            });
          }
        }
      }
    }

    // Authoritative pairwise capsule collisions
    const racerList = Array.from(this.racers.values());
    this.collidables.length = 0;
    for (const r of racerList) {
      this.collidables.push({
        id: r.sessionId,
        x: r.x,
        z: r.z,
        yaw: r.yaw,
        vx: r.vx,
        vz: r.vz,
        mass: r.stats.mass,
        isWrecked: r.wreckTimer > 0,
        isInvulnerable: r.invulnerableTimer > 0,
      });
    }
    for (let i = 0; i < racerList.length - 1; i++) {
      for (let j = i + 1; j < racerList.length; j++) {
        const hit = resolveVehiclePairCollision(this.collidables[i]!, this.collidables[j]!);
        if (!hit) continue;
        const rA = racerList[i]!;
        const rB = racerList[j]!;
        if (hit.damageToA > 0) this.applyDamage(rA, hit.damageToA, rB);
        if (hit.damageToB > 0) this.applyDamage(rB, hit.damageToB, rA);
      }
    }
    for (let i = 0; i < racerList.length; i++) {
      const r = racerList[i]!;
      const c = this.collidables[i]!;
      r.x = c.x;
      r.z = c.z;
      r.vx = c.vx;
      r.vz = c.vz;
    }

    this.updateStandings();

    // Finish the race once all humans complete 3 laps or grace timer expires after first finisher
    const humans = racerList.filter((r) => !r.isBot);
    const allHumansDone = humans.length > 0 && humans.every((h) => h.finished);
    const graceExpired =
      this.firstHumanFinishMs !== null && this.raceTimeMs - this.firstHumanFinishMs >= FINISH_GRACE_MS;

    if (allHumansDone || graceExpired) {
      this.raceState = "finished";
      events.push({
        type: "RACE_FINISH",
        standings: this.buildFinalStandings(),
        totalTimeMs: Math.round(this.raceTimeMs),
      });
    }

    return events;
  }

  public getLobbyState(roomId: string): LobbyStateMessage {
    const players: LobbyPlayerInfo[] = Array.from(this.racers.values())
      .sort((a, b) => a.slotIndex - b.slotIndex)
      .map((r) => ({
        sessionId: r.sessionId,
        name: r.name,
        vehicleId: r.vehicleId,
        ready: r.ready,
        isHost: r.sessionId === this.hostSessionId,
        isBot: r.isBot,
        slotIndex: r.slotIndex,
        accentColor: r.accentColor,
      }));

    return {
      type: "LOBBY_STATE",
      roomId,
      raceState: this.raceState,
      trackId: this.track.id,
      maxPlayers: this.maxPlayers,
      minPlayers: this.minPlayers,
      hostSessionId: this.hostSessionId,
      fillBots: this.fillBots,
      players,
    };
  }

  public getSnapshot(serverTimeMs = Date.now()): RaceSnapshot {
    const players: PlayerSnapshot[] = [];
    for (const r of this.racers.values()) {
      players.push({
        sessionId: r.sessionId,
        name: r.name,
        vehicleId: r.vehicleId,
        isBot: r.isBot,
        accentColor: r.accentColor,
        position: [r.x, r.y, r.z],
        rotation: yawToQuat(r.yaw),
        yaw: r.yaw,
        vx: r.vx,
        vz: r.vz,
        speed: Math.hypot(r.vx, r.vz),
        steerVisual: r.steerVisual,
        isBoosting: r.isBoosting,
        isDrifting: r.isDrifting,
        isWrecked: r.wreckTimer > 0,
        isInvulnerable: r.invulnerableTimer > 0,
        lap: r.lap,
        checkpoint: r.checkpointIndex,
        durability: Math.round(r.durability),
        maxDurability: r.maxDurability,
        boost: Math.round(r.boost),
        weapon: null,
        racePosition: r.racePosition,
        finished: r.finished,
        lastProcessedSeq: r.lastProcessedSeq,
      });
    }
    return {
      tick: this.tick,
      serverTimeMs,
      raceTimeMs: Math.round(this.raceTimeMs),
      raceState: this.raceState,
      countdownValue: this.countdownValue,
      players,
    };
  }
}
