import { Howl, Howler } from "howler";
import type { ServerRaceEvent, VehicleId } from "@rumble-rush/shared";
import { inputManager } from "@/game/engine/InputManager";
import {
  simulationRuntime,
  type GameEvent,
  type RuntimePhase,
} from "@/game/engine/SimulationRuntime";
import {
  ALL_SFX_IDS,
  AUDIO_SAMPLE_RATE,
  encodeMonoWav,
  synthesizeBgmSamples,
  synthesizeSfxSamples,
  type BgmTrackId,
  type SfxId,
} from "./proceduralAudioBuffers";

export interface AudioSettings {
  muted: boolean;
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  muted: false,
  musicVolume: 0.45,
  sfxVolume: 0.78,
};

interface ContinuousSynthGraph {
  ctx: AudioContext;
  masterGain: GainNode;
  engineOscA: OscillatorNode;
  engineOscB: OscillatorNode;
  engineFilter: BiquadFilterNode;
  engineGain: GainNode;
  turboOsc: OscillatorNode;
  turboGain: GainNode;
  driftSource: AudioBufferSourceNode;
  driftFilter: BiquadFilterNode;
  driftGain: GainNode;
}

const VEHICLE_PITCH_MULT: Record<VehicleId, number> = {
  "vx-01-striker": 1.0,
  "rs-04-viper": 1.16,
  "mk-07-titan": 0.82,
};

function bytesToBlobUrl(wavBytes: Uint8Array): string {
  const copy = new Uint8Array(wavBytes.byteLength);
  copy.set(wavBytes);
  return URL.createObjectURL(new Blob([copy.buffer], { type: "audio/wav" }));
}

/**
 * Unified Howler.js + WebAudio arcade combat racing audio engine:
 *  - Plays seamless procedural synthwave Menu & Race BGM via Howler.js with smooth crossfades
 *  - Plays 19 distinct combat/racing/UI sound effects via Howler.js pools
 *  - Drives a real-time velocity- & gear-reactive 6-speed engine hum, turbo spool whine, & drift tire screech
 *  - Handles Android Chrome / Safari autoplay gesture unlock and background-tab auto-mute cleanly
 */
export class AudioEngine {
  private settings: AudioSettings = { ...DEFAULT_AUDIO_SETTINGS };
  private unlocked = false;
  private initialized = false;
  private tabHidden = false;
  private activePhase: RuntimePhase = "menu";
  private activeBgm: BgmTrackId | null = null;
  private warningCooldown = 0;

  private readonly sfxMap = new Map<SfxId, Howl>();
  private readonly bgmMap = new Map<BgmTrackId, Howl>();
  private readonly blobUrls: string[] = [];
  private synth: ContinuousSynthGraph | null = null;

  /**
   * Attaches browser first-gesture audio unlock & background-tab visibility listeners.
   */
  public attach(win: Window): () => void {
    const handleUnlock = () => {
      this.unlock();
    };
    const handleVisibility = () => {
      this.tabHidden = document.hidden;
      this.applyMuteState();
    };
    const handlePageHide = () => {
      this.tabHidden = true;
      this.applyMuteState();
    };
    const handlePageShow = () => {
      this.tabHidden = document.hidden;
      this.applyMuteState();
    };

    win.addEventListener("pointerdown", handleUnlock, { passive: true });
    win.addEventListener("touchstart", handleUnlock, { passive: true });
    win.addEventListener("keydown", handleUnlock, { passive: true });
    document.addEventListener("visibilitychange", handleVisibility);
    win.addEventListener("pagehide", handlePageHide);
    win.addEventListener("pageshow", handlePageShow);

    return () => {
      win.removeEventListener("pointerdown", handleUnlock);
      win.removeEventListener("touchstart", handleUnlock);
      win.removeEventListener("keydown", handleUnlock);
      document.removeEventListener("visibilitychange", handleVisibility);
      win.removeEventListener("pagehide", handlePageHide);
      win.removeEventListener("pageshow", handlePageShow);
    };
  }

  public updateSettings(next: AudioSettings): void {
    this.settings = {
      muted: Boolean(next.muted),
      musicVolume: Math.max(0, Math.min(1, next.musicVolume)),
      sfxVolume: Math.max(0, Math.min(1, next.sfxVolume)),
    };
    this.applyMuteState();
    this.syncActiveBgmVolume();
  }

  /**
   * Must be triggered on first user gesture to satisfy desktop & mobile autoplay policies.
   */
  public unlock(): void {
    if (typeof window === "undefined") return;
    if (!this.initialized) {
      this.initBuffersAndHowls();
    }
    this.unlocked = true;
    const ctx = Howler.ctx;
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    if (!this.synth && ctx) {
      this.initContinuousSynth(ctx);
    }
    this.applyMuteState();
    this.syncBgmForPhase(this.activePhase);
  }

  private initBuffersAndHowls(): void {
    this.initialized = true;
    try {
      // Build 2 seamless synthwave BGM Howl tracks
      for (const trackId of ["menu", "race"] as const) {
        const wav = encodeMonoWav(synthesizeBgmSamples(trackId, AUDIO_SAMPLE_RATE), AUDIO_SAMPLE_RATE);
        const url = bytesToBlobUrl(wav);
        this.blobUrls.push(url);
        const howl = new Howl({
          src: [url],
          format: ["wav"],
          loop: true,
          volume: 0,
          preload: true,
        });
        this.bgmMap.set(trackId, howl);
      }

      // Build 19 procedural arcade SFX Howl pools
      for (const sfxId of ALL_SFX_IDS) {
        const wav = encodeMonoWav(synthesizeSfxSamples(sfxId, AUDIO_SAMPLE_RATE), AUDIO_SAMPLE_RATE);
        const url = bytesToBlobUrl(wav);
        this.blobUrls.push(url);
        const howl = new Howl({
          src: [url],
          format: ["wav"],
          loop: false,
          volume: this.settings.sfxVolume,
          preload: true,
        });
        this.sfxMap.set(sfxId, howl);
      }
    } catch (err) {
      console.warn("[AudioEngine] Failed to initialize procedural audio:", err);
    }
  }

  private initContinuousSynth(ctx: AudioContext): void {
    try {
      const masterGain = ctx.createGain();
      masterGain.gain.value = 0;
      masterGain.connect(ctx.destination);

      // Twin-oscillator arcade racing engine routed through warm dynamic lowpass filter
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = "lowpass";
      engineFilter.frequency.value = 220;
      engineFilter.Q.value = 2.4;

      const engineGain = ctx.createGain();
      engineGain.gain.value = 0;

      const engineOscA = ctx.createOscillator();
      engineOscA.type = "sawtooth";
      engineOscA.frequency.value = 55;

      const engineOscB = ctx.createOscillator();
      engineOscB.type = "triangle";
      engineOscB.frequency.value = 110;

      engineOscA.connect(engineFilter);
      engineOscB.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(masterGain);

      // Smooth turbocharger spool whine
      const turboOsc = ctx.createOscillator();
      turboOsc.type = "sine";
      turboOsc.frequency.value = 620;
      const turboGain = ctx.createGain();
      turboGain.gain.value = 0;
      turboOsc.connect(turboGain);
      turboGain.connect(masterGain);

      // Bandpass-filtered continuous white noise for drift tire screech
      const noiseLen = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
      const ch = noiseBuf.getChannelData(0);
      let seed = 55123;
      for (let i = 0; i < noiseLen; i++) {
        seed = (seed * 16807) % 2147483647;
        ch[i] = ((seed - 1) / 2147483646) * 2 - 1;
      }
      const driftSource = ctx.createBufferSource();
      driftSource.buffer = noiseBuf;
      driftSource.loop = true;

      const driftFilter = ctx.createBiquadFilter();
      driftFilter.type = "bandpass";
      driftFilter.frequency.value = 1550;
      driftFilter.Q.value = 4.5;

      const driftGain = ctx.createGain();
      driftGain.gain.value = 0;

      driftSource.connect(driftFilter);
      driftFilter.connect(driftGain);
      driftGain.connect(masterGain);

      engineOscA.start();
      engineOscB.start();
      turboOsc.start();
      driftSource.start();

      this.synth = {
        ctx,
        masterGain,
        engineOscA,
        engineOscB,
        engineFilter,
        engineGain,
        turboOsc,
        turboGain,
        driftSource,
        driftFilter,
        driftGain,
      };
    } catch (err) {
      console.warn("[AudioEngine] Continuous synth unavailable:", err);
    }
  }

  private applyMuteState(): void {
    const silent = this.settings.muted || this.tabHidden;
    Howler.mute(silent);
    if (this.synth) {
      const now = this.synth.ctx.currentTime;
      const target = silent ? 0 : this.settings.sfxVolume;
      this.synth.masterGain.gain.setTargetAtTime(target, now, 0.04);
    }
  }

  private targetBgmVolume(phase: RuntimePhase): number {
    if (this.settings.muted || this.tabHidden) return 0;
    const base = this.settings.musicVolume;
    if (phase === "finished") return base * 0.45;
    if (phase === "countdown") return base * 0.72;
    return base;
  }

  private syncActiveBgmVolume(): void {
    if (!this.activeBgm) return;
    const howl = this.bgmMap.get(this.activeBgm);
    if (howl && howl.playing()) {
      howl.volume(this.targetBgmVolume(this.activePhase));
    }
  }

  public setPhase(phase: RuntimePhase): void {
    this.activePhase = phase;
    this.syncBgmForPhase(phase);
  }

  private syncBgmForPhase(phase: RuntimePhase): void {
    if (!this.unlocked) return;
    const desired: BgmTrackId =
      phase === "menu" || phase === "lobby" ? "menu" : "race";
    const targetVol = this.targetBgmVolume(phase);

    if (this.activeBgm !== desired) {
      if (this.activeBgm) {
        const prev = this.bgmMap.get(this.activeBgm);
        if (prev && prev.playing()) {
          prev.fade(prev.volume(), 0, 380);
          window.setTimeout(() => {
            if (this.activeBgm !== desired) return;
            prev.stop();
          }, 420);
        }
      }
      this.activeBgm = desired;
      const next = this.bgmMap.get(desired);
      if (next) {
        if (!next.playing()) {
          next.volume(0);
          next.play();
        }
        next.fade(next.volume(), targetVol, 550);
      }
    } else {
      const current = this.bgmMap.get(desired);
      if (current) {
        if (!current.playing()) {
          current.volume(0);
          current.play();
        }
        current.fade(current.volume(), targetVol, 350);
      }
    }
  }

  public playSfx(id: SfxId, opts: { volume?: number; rate?: number } = {}): void {
    if (!this.unlocked || this.settings.muted || this.tabHidden) return;
    if (this.settings.sfxVolume <= 0.001) return;
    const howl = this.sfxMap.get(id);
    if (!howl) return;
    const soundId = howl.play();
    const vol = Math.max(0, Math.min(1, (opts.volume ?? 1) * this.settings.sfxVolume));
    howl.volume(vol, soundId);
    if (opts.rate !== undefined) {
      howl.rate(opts.rate, soundId);
    }
  }

  public playUiClick(): void {
    this.unlock();
    this.playSfx("ui_click", { volume: 0.45, rate: 0.96 + Math.random() * 0.08 });
  }

  public handleGameEvent(event: GameEvent): void {
    switch (event.type) {
      case "COUNTDOWN_TICK":
        if (event.value > 0) {
          this.playSfx("countdown_beep", { volume: 0.8, rate: 0.96 + (3 - event.value) * 0.04 });
        } else {
          this.playSfx("countdown_go", { volume: 0.92 });
        }
        break;
      case "CHECKPOINT":
        this.playSfx("checkpoint", { volume: 0.58 });
        break;
      case "LAP_COMPLETE":
        this.playSfx("lap_complete", {
          volume: 0.85,
          rate: event.isBest ? 1.08 : 1.0,
        });
        break;
      case "RACE_FINISH":
        this.playSfx("race_finish", { volume: 0.95 });
        break;
      case "BOOST_PAD":
        this.playSfx("boost_pad", { volume: 0.78 });
        break;
      case "MINI_TURBO":
        this.playSfx("mini_turbo", {
          volume: 0.76,
          rate: event.tier === 2 ? 1.18 : 0.96,
        });
        break;
      case "PICKUP_COLLECTED":
        if (event.isPlayer) {
          this.playSfx("pickup", { volume: 0.75 });
        }
        break;
      case "WEAPON_USED": {
        const vol = event.isPlayer ? 0.85 : 0.34;
        if (event.weapon === "missile") this.playSfx("missile_fire", { volume: vol });
        else if (event.weapon === "mine") this.playSfx("mine_drop", { volume: vol });
        else if (event.weapon === "nitro") this.playSfx("nitro_surge", { volume: vol });
        else if (event.weapon === "shield") this.playSfx("shield_on", { volume: vol });
        break;
      }
      case "WEAPON_HIT": {
        const important = event.victimIsPlayer || event.attackerIsPlayer;
        if (!important) break;
        if (event.blockedByShield) {
          this.playSfx("shield_block", { volume: event.victimIsPlayer ? 0.9 : 0.65 });
        } else {
          this.playSfx("explosion", {
            volume: event.victimIsPlayer ? 0.95 : 0.7,
            rate: event.weapon === "mine" ? 0.88 : 1.04,
          });
        }
        break;
      }
      case "WALL_IMPACT":
        if (event.isPlayer) {
          this.playSfx("wall_hit", {
            volume: 0.38 + Math.min(0.52, event.intensity * 0.55),
            rate: 0.9 + Math.random() * 0.2,
          });
        }
        break;
      case "VEHICLE_COLLISION":
        if (event.involvesPlayer) {
          this.playSfx("car_bump", {
            volume: 0.4 + Math.min(0.48, event.intensity * 0.5),
            rate: 0.92 + Math.random() * 0.16,
          });
        }
        break;
      case "RACER_WRECKED":
        if (event.isPlayer || event.byPlayer) {
          this.playSfx("explosion", { volume: event.isPlayer ? 1.0 : 0.75, rate: 0.82 });
        }
        break;
      case "LANDING":
        this.playSfx("landing", {
          volume: Math.min(0.85, 0.35 + (event.speed / 24) * 0.5),
        });
        break;
      default:
        break;
    }
  }

  public handleOnlineRaceEvent(ev: ServerRaceEvent, sessionId: string): void {
    switch (ev.type) {
      case "COUNTDOWN_TICK":
        if (ev.value > 0) {
          this.playSfx("countdown_beep", { volume: 0.8, rate: 0.96 + (3 - ev.value) * 0.04 });
        } else {
          this.playSfx("countdown_go", { volume: 0.92 });
        }
        break;
      case "CHECKPOINT":
        if (ev.sessionId === sessionId) this.playSfx("checkpoint", { volume: 0.58 });
        break;
      case "LAP_COMPLETE":
        if (ev.sessionId === sessionId) {
          this.playSfx("lap_complete", { volume: 0.85, rate: ev.isBest ? 1.08 : 1.0 });
        }
        break;
      case "BOOST_PAD":
        if (ev.sessionId === sessionId) this.playSfx("boost_pad", { volume: 0.78 });
        break;
      case "RACE_FINISH":
        this.playSfx("race_finish", { volume: 0.95 });
        break;
      default:
        break;
    }
  }

  /**
   * Smoothly modulates continuous 6-speed arcade engine pitch, turbo spool whine,
   * drift tire screech, and incoming-missile radar alert each render frame.
   */
  public updateContinuous(deltaSeconds: number, phase: RuntimePhase, vehicleId: VehicleId): void {
    const dt = Math.min(deltaSeconds, 0.05);

    if (this.warningCooldown > 0) {
      this.warningCooldown = Math.max(0, this.warningCooldown - dt);
    }
    if (phase === "racing" && simulationRuntime.incomingMissileWarning && this.warningCooldown <= 0) {
      this.playSfx("missile_warning", { volume: 0.62 });
      this.warningCooldown = 0.44;
    }

    const s = this.synth;
    if (!s || !this.unlocked) return;

    const now = s.ctx.currentTime;
    const silent = this.settings.muted || this.tabHidden || this.settings.sfxVolume <= 0.001;
    const isDriving = phase === "racing" || phase === "countdown";
    const veh = simulationRuntime.vehicle;

    if (silent || !isDriving || veh.wreckTimer > 0) {
      s.engineGain.gain.setTargetAtTime(0, now, 0.08);
      s.turboGain.gain.setTargetAtTime(0, now, 0.08);
      s.driftGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    const pitchMult = VEHICLE_PITCH_MULT[vehicleId] ?? 1.0;
    const speedKmh = Math.abs(veh.forwardSpeed) * 3.6;
    const rawInput = inputManager.sample();

    // Simulated 6-speed gear RPM sawtooth curve so engine sounds exhilarating as gears shift
    const gearThresholds = [0, 40, 78, 118, 160, 205, 290];
    let gearIdx = 0;
    for (let i = 1; i < gearThresholds.length - 1; i++) {
      if (speedKmh >= gearThresholds[i]!) gearIdx = i;
    }
    const low = gearThresholds[gearIdx]!;
    const high = gearThresholds[gearIdx + 1]!;
    const gearNorm = Math.max(0, Math.min(1, (speedKmh - low) / Math.max(1, high - low)));

    const countdownRev = phase === "countdown" && rawInput.throttle > 0.1 ? 0.52 * rawInput.throttle : 0;
    const rpmNorm = Math.min(1.18, 0.22 + gearNorm * 0.68 + (gearIdx / 6) * 0.25 + countdownRev + (veh.isBoosting ? 0.16 : 0));

    const baseHz = (48 + rpmNorm * 118) * pitchMult;
    s.engineOscA.frequency.setTargetAtTime(baseHz, now, 0.035);
    s.engineOscB.frequency.setTargetAtTime(baseHz * 2.01, now, 0.035);
    s.engineFilter.frequency.setTargetAtTime(190 + rpmNorm * 980, now, 0.045);

    const engVol = phase === "countdown" ? 0.075 + countdownRev * 0.08 : 0.085 + Math.min(0.085, rpmNorm * 0.075);
    s.engineGain.gain.setTargetAtTime(engVol, now, 0.05);

    // Turbo whine rises smoothly during nitro / mini-turbo / boost pad surge
    const boostActive = veh.isBoosting && phase === "racing";
    s.turboOsc.frequency.setTargetAtTime(boostActive ? 1280 + rpmNorm * 460 : 540, now, 0.08);
    s.turboGain.gain.setTargetAtTime(boostActive ? 0.045 : 0, now, 0.06);

    // Drift tire screech swells smoothly with grounded drift & lateral speed
    const drifting = phase === "racing" && veh.isGrounded && veh.isDrifting && Math.abs(veh.forwardSpeed) > 10;
    const driftIntensity = drifting ? Math.min(1, 0.35 + Math.abs(veh.lateralSpeed) / 14 + veh.driftCharge * 0.45) : 0;
    s.driftFilter.frequency.setTargetAtTime(1400 + driftIntensity * 580, now, 0.05);
    s.driftGain.gain.setTargetAtTime(driftIntensity * 0.075, now, 0.05);
  }

  public dispose(): void {
    this.sfxMap.forEach((h) => h.unload());
    this.sfxMap.clear();
    this.bgmMap.forEach((h) => h.unload());
    this.bgmMap.clear();
    for (const url of this.blobUrls) {
      URL.revokeObjectURL(url);
    }
    this.blobUrls.length = 0;
    if (this.synth) {
      try {
        this.synth.engineOscA.stop();
        this.synth.engineOscB.stop();
        this.synth.turboOsc.stop();
        this.synth.driftSource.stop();
        this.synth.masterGain.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
      this.synth = null;
    }
    this.activeBgm = null;
    this.initialized = false;
    this.unlocked = false;
  }
}

export const audioEngine = new AudioEngine();
