import { create } from "zustand";
import {
  DEFAULT_MOBILE_CONTROLS,
  DEFAULT_TEST_VEHICLE,
  type AiDifficulty,
  type CameraMode,
  type GyroPermissionState,
  type HudTelemetry,
  type LobbyStateMessage,
  type MenuMode,
  type MobileControlMode,
  type MobileControlSettings,
  type OnlineConnectionStatus,
  type QualityPreset,
  type RaceSummary,
  type SoloMode,
  type TrackPersonalBest,
  type VehicleId,
} from "@rumble-rush/shared";
import { clamp } from "@rumble-rush/game-logic";
import {
  simulationRuntime,
  type RemoteRosterEntry,
  type RuntimePhase,
} from "@/game/engine/SimulationRuntime";
import { inputManager } from "@/game/engine/InputManager";
import { gyroController } from "@/game/engine/GyroController";
import {
  audioEngine,
  DEFAULT_AUDIO_SETTINGS,
  type AudioSettings,
} from "@/game/audio/AudioEngine";
import { multiplayerClient } from "@/multiplayer/MultiplayerClient";

export type AppPhase = RuntimePhase;

export interface BannerFlash {
  id: number;
  title: string;
  subtitle?: string;
  tone: "cyan" | "amber" | "emerald" | "rose";
}

const CAMERA_ORDER: readonly CameraMode[] = ["chase", "near", "hood"];
const MOBILE_SETTINGS_KEY = "rumble-rush:settings:mobile:v1";
const AUDIO_SETTINGS_KEY = "rumble-rush:settings:audio:v1";
const PROFILE_NAME_KEY = "rumble-rush:profile:name:v1";
let flashSeq = 1;

function loadAudioSettings(): AudioSettings {
  if (typeof window === "undefined") return { ...DEFAULT_AUDIO_SETTINGS };
  try {
    const raw = window.localStorage.getItem(AUDIO_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_AUDIO_SETTINGS };
    const p = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      muted: Boolean(p.muted),
      musicVolume:
        typeof p.musicVolume === "number"
          ? clamp(p.musicVolume, 0, 1)
          : DEFAULT_AUDIO_SETTINGS.musicVolume,
      sfxVolume:
        typeof p.sfxVolume === "number"
          ? clamp(p.sfxVolume, 0, 1)
          : DEFAULT_AUDIO_SETTINGS.sfxVolume,
    };
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}

function saveAudioSettings(settings: AudioSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AUDIO_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

function loadProfileName(): string {
  if (typeof window === "undefined") return "RACER";
  try {
    const raw = window.localStorage.getItem(PROFILE_NAME_KEY)?.trim();
    if (raw) return raw.slice(0, 18);
  } catch {
    // Ignore storage errors
  }
  return "RACER";
}

function saveProfileName(name: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PROFILE_NAME_KEY, name.slice(0, 18));
  } catch {
    // Ignore storage errors
  }
}

function loadMobileSettings(): MobileControlSettings {
  if (typeof window === "undefined") return { ...DEFAULT_MOBILE_CONTROLS };
  try {
    const raw = window.localStorage.getItem(MOBILE_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_MOBILE_CONTROLS };
    const p = JSON.parse(raw) as Partial<MobileControlSettings>;
    const mode: MobileControlMode =
      p.steeringMode === "joystick" || p.steeringMode === "gyro" || p.steeringMode === "buttons"
        ? p.steeringMode
        : DEFAULT_MOBILE_CONTROLS.steeringMode;
    return {
      steeringMode: mode,
      gyroSensitivity:
        typeof p.gyroSensitivity === "number"
          ? clamp(p.gyroSensitivity, 0.5, 2.0)
          : DEFAULT_MOBILE_CONTROLS.gyroSensitivity,
      gyroDeadzoneDeg:
        typeof p.gyroDeadzoneDeg === "number"
          ? clamp(p.gyroDeadzoneDeg, 0, 12)
          : DEFAULT_MOBILE_CONTROLS.gyroDeadzoneDeg,
      gyroInvert: Boolean(p.gyroInvert),
      autoAccelerate: Boolean(p.autoAccelerate),
      alwaysShowTouchControls: Boolean(p.alwaysShowTouchControls),
    };
  } catch {
    return { ...DEFAULT_MOBILE_CONTROLS };
  }
}

function saveMobileSettings(settings: MobileControlSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MOBILE_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore private mode / storage quota errors
  }
}

function syncEngineMobileSettings(settings: MobileControlSettings): void {
  inputManager.setAutoAccelerate(settings.autoAccelerate);
  if (settings.steeringMode !== "joystick") {
    inputManager.setAnalogSteering(0, false);
  }
  gyroController.updateSettings(settings);
}

interface GameStoreState {
  phase: AppPhase;
  menuMode: MenuMode;
  soloMode: SoloMode;
  isOnline: boolean;
  onlineStatus: OnlineConnectionStatus;
  onlineError: string | null;
  onlineSessionId: string | null;
  lobbyState: LobbyStateMessage | null;
  remoteRoster: RemoteRosterEntry[];
  pingMs: number | null;
  playerName: string;
  difficulty: AiDifficulty;
  selectedVehicleId: VehicleId;
  cameraMode: CameraMode;
  quality: QualityPreset;
  mobileControls: MobileControlSettings;
  audioSettings: AudioSettings;
  gyroPermission: GyroPermissionState;
  showPhysicsDebug: boolean;
  showChecklistDrawer: boolean;
  isSceneReady: boolean;
  damageFlashActive: boolean;
  countdownBanner: string | null;
  bannerFlash: BannerFlash | null;
  personalBest: TrackPersonalBest;
  raceSummary: RaceSummary | null;
  telemetry: HudTelemetry;

  hydrateRecords: () => void;
  setMenuMode: (mode: MenuMode) => void;
  setSoloMode: (mode: SoloMode) => void;
  setPlayerName: (name: string) => void;
  setDifficulty: (difficulty: AiDifficulty) => void;
  selectVehicle: (id: VehicleId) => void;
  startRace: () => void;
  restartRace: () => void;
  joinQuickMatch: () => Promise<void>;
  joinRoomByCode: (roomId: string) => Promise<void>;
  toggleOnlineReady: () => void;
  toggleOnlineBots: (enabled: boolean) => void;
  leaveOnlineRoom: () => Promise<void>;
  setOnlineLobbyState: (lobby: LobbyStateMessage, sessionId: string) => void;
  setRemoteRoster: (roster: RemoteRosterEntry[]) => void;
  setPingMs: (rttMs: number | null) => void;
  handleOnlineDisconnected: (message?: string) => void;
  returnToMenu: () => void;
  toggleMenu: () => void;
  setPhase: (phase: AppPhase) => void;
  setDamageFlashActive: (active: boolean) => void;
  setCountdownBanner: (label: string | null) => void;
  pushBannerFlash: (title: string, tone: BannerFlash["tone"], subtitle?: string) => void;
  clearBannerFlash: (id: number) => void;
  setRaceSummary: (summary: RaceSummary | null) => void;
  cycleCameraMode: () => void;
  setQuality: (quality: QualityPreset) => void;
  updateMobileControls: (partial: Partial<MobileControlSettings>) => void;
  updateAudioSettings: (partial: Partial<AudioSettings>) => void;
  toggleAudioMute: () => void;
  setMobileSteeringMode: (mode: MobileControlMode) => Promise<void>;
  enableGyroPermission: () => Promise<void>;
  calibrateGyro: () => void;
  togglePhysicsDebug: () => void;
  toggleChecklistDrawer: () => void;
  setSceneReady: (ready: boolean) => void;
  setTelemetry: (telemetry: HudTelemetry) => void;
  requestRespawn: () => void;
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  phase: "menu",
  menuMode: "race",
  soloMode: "race",
  isOnline: false,
  onlineStatus: "idle",
  onlineError: null,
  onlineSessionId: null,
  lobbyState: null,
  remoteRoster: [],
  pingMs: null,
  playerName: "RACER",
  difficulty: "medium",
  selectedVehicleId: DEFAULT_TEST_VEHICLE.id,
  cameraMode: "chase",
  quality: "high",
  mobileControls: { ...DEFAULT_MOBILE_CONTROLS },
  audioSettings: { ...DEFAULT_AUDIO_SETTINGS },
  gyroPermission: "idle",
  showPhysicsDebug: false,
  showChecklistDrawer: false,
  isSceneReady: false,
  damageFlashActive: false,
  countdownBanner: null,
  bannerFlash: null,
  personalBest: { bestRaceMs: null, bestLapMs: null, bestPosition: null, bestVehicleId: null },
  raceSummary: null,
  telemetry: simulationRuntime.getHudSnapshot(),

  hydrateRecords: () => {
    const record = simulationRuntime.hydrateRecords();
    const savedMobile = loadMobileSettings();
    const savedAudio = loadAudioSettings();
    const savedName = loadProfileName();
    let initialGyro: GyroPermissionState = "idle";
    if (!gyroController.isSupported() || !gyroController.isSecureContext()) {
      initialGyro = "unsupported";
    } else if (savedMobile.steeringMode === "gyro" && !gyroController.requiresExplicitPermission()) {
      void gyroController.requestAndEnable().then((status) => {
        set({ gyroPermission: status });
      });
    }
    syncEngineMobileSettings(savedMobile);
    audioEngine.updateSettings(savedAudio);
    set({
      personalBest: record,
      mobileControls: savedMobile,
      audioSettings: savedAudio,
      playerName: savedName,
      gyroPermission: initialGyro,
    });
  },
  setMenuMode: (menuMode) => {
    audioEngine.playUiClick();
    if (menuMode === "race" || menuMode === "time-trial") {
      simulationRuntime.setSoloMode(menuMode);
      set({
        menuMode,
        soloMode: menuMode,
        onlineError: null,
        telemetry: simulationRuntime.getHudSnapshot(),
      });
    } else {
      set({ menuMode, onlineError: null });
    }
  },
  setSoloMode: (soloMode) => {
    simulationRuntime.setSoloMode(soloMode);
    set({ soloMode, menuMode: soloMode, telemetry: simulationRuntime.getHudSnapshot() });
  },
  setPlayerName: (raw) => {
    const cleaned = raw.slice(0, 18);
    saveProfileName(cleaned);
    set({ playerName: cleaned });
  },
  setDifficulty: (difficulty) => {
    audioEngine.playUiClick();
    simulationRuntime.setDifficulty(difficulty);
    set({ difficulty });
  },
  selectVehicle: (id) => {
    audioEngine.playUiClick();
    simulationRuntime.setVehicle(id);
    if (get().isOnline && get().phase === "lobby") {
      multiplayerClient.sendSelectVehicle(id);
    }
    set({ selectedVehicleId: id });
  },
  startRace: () => {
    if (get().menuMode === "online") {
      void get().joinQuickMatch();
      return;
    }
    if (get().isOnline) {
      void multiplayerClient.leave(true);
      simulationRuntime.exitOnlineMode();
    }
    simulationRuntime.beginRaceCountdown();
    set({
      phase: "countdown",
      isOnline: false,
      lobbyState: null,
      remoteRoster: [],
      showChecklistDrawer: false,
      damageFlashActive: false,
      raceSummary: null,
      bannerFlash: null,
      countdownBanner: "3",
      telemetry: simulationRuntime.getHudSnapshot(),
    });
  },
  restartRace: () => {
    if (get().isOnline) {
      void get().leaveOnlineRoom().then(() => get().joinQuickMatch());
      return;
    }
    simulationRuntime.beginRaceCountdown();
    set({
      phase: "countdown",
      showChecklistDrawer: false,
      damageFlashActive: false,
      raceSummary: null,
      bannerFlash: null,
      countdownBanner: "3",
      telemetry: simulationRuntime.getHudSnapshot(),
    });
  },
  joinQuickMatch: async () => {
    const { playerName, selectedVehicleId } = get();
    set({ onlineStatus: "connecting", onlineError: null, raceSummary: null });
    try {
      const { sessionId } = await multiplayerClient.quickMatch(playerName, selectedVehicleId);
      simulationRuntime.enterOnlineLobby(sessionId);
      set({
        isOnline: true,
        phase: "lobby",
        onlineStatus: "connected",
        onlineSessionId: sessionId,
        onlineError: null,
        remoteRoster: [],
        showChecklistDrawer: false,
        damageFlashActive: false,
        countdownBanner: null,
        bannerFlash: null,
        telemetry: simulationRuntime.getHudSnapshot(),
      });
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? `Gagal terhubung ke server multiplayer: ${err.message}`
          : "Gagal terhubung ke server multiplayer. Pastikan server port 2567 aktif.";
      set({ onlineStatus: "error", onlineError: msg, isOnline: false });
    }
  },
  joinRoomByCode: async (roomId) => {
    const { playerName, selectedVehicleId } = get();
    set({ onlineStatus: "connecting", onlineError: null, raceSummary: null });
    try {
      const { sessionId } = await multiplayerClient.joinByRoomId(
        roomId,
        playerName,
        selectedVehicleId,
      );
      simulationRuntime.enterOnlineLobby(sessionId);
      set({
        isOnline: true,
        phase: "lobby",
        onlineStatus: "connected",
        onlineSessionId: sessionId,
        onlineError: null,
        remoteRoster: [],
        showChecklistDrawer: false,
        damageFlashActive: false,
        countdownBanner: null,
        bannerFlash: null,
        telemetry: simulationRuntime.getHudSnapshot(),
      });
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? `Tidak bisa masuk room: ${err.message}`
          : "Kode room tidak ditemukan atau sudah dimulai.";
      set({ onlineStatus: "error", onlineError: msg, isOnline: false });
    }
  },
  toggleOnlineReady: () => {
    multiplayerClient.sendReady();
  },
  toggleOnlineBots: (enabled) => {
    multiplayerClient.sendToggleBots(enabled);
  },
  leaveOnlineRoom: async () => {
    await multiplayerClient.leave(true);
    simulationRuntime.exitOnlineMode();
    set({
      phase: "menu",
      isOnline: false,
      onlineStatus: "idle",
      onlineSessionId: null,
      onlineError: null,
      lobbyState: null,
      remoteRoster: [],
      pingMs: null,
      countdownBanner: null,
      bannerFlash: null,
      damageFlashActive: false,
      raceSummary: null,
    });
  },
  setOnlineLobbyState: (lobbyState, sessionId) => {
    const nextPhase =
      lobbyState.raceState === "waiting"
        ? "lobby"
        : lobbyState.raceState === "countdown"
          ? "countdown"
          : lobbyState.raceState === "racing"
            ? "racing"
            : "finished";
    set((state) => ({
      lobbyState,
      onlineSessionId: sessionId,
      phase: state.isOnline ? nextPhase : state.phase,
    }));
  },
  setRemoteRoster: (remoteRoster) => set({ remoteRoster }),
  setPingMs: (pingMs) => set({ pingMs }),
  handleOnlineDisconnected: (message) => {
    simulationRuntime.exitOnlineMode();
    set({
      phase: "menu",
      menuMode: "online",
      isOnline: false,
      onlineStatus: message ? "error" : "idle",
      onlineError: message ?? "Koneksi ke room multiplayer terputus.",
      onlineSessionId: null,
      lobbyState: null,
      remoteRoster: [],
      pingMs: null,
      countdownBanner: null,
      bannerFlash: null,
      damageFlashActive: false,
    });
  },
  returnToMenu: () => {
    if (get().isOnline) {
      void get().leaveOnlineRoom();
      return;
    }
    simulationRuntime.returnToMenu();
    set({ phase: "menu", countdownBanner: null, bannerFlash: null, damageFlashActive: false });
  },
  toggleMenu: () => {
    const state = get();
    if (state.isOnline) {
      if (state.phase === "racing" || state.phase === "countdown" || state.phase === "lobby") {
        void state.leaveOnlineRoom();
      }
      return;
    }
    if (state.phase === "racing" || state.phase === "countdown") {
      simulationRuntime.returnToMenu();
      set({
        phase: "menu",
        countdownBanner: null,
        bannerFlash: null,
        damageFlashActive: false,
        showChecklistDrawer: false,
      });
    } else if (state.phase === "menu") {
      state.startRace();
    }
  },
  setPhase: (phase) => set({ phase }),
  setDamageFlashActive: (damageFlashActive) => set({ damageFlashActive }),
  setCountdownBanner: (countdownBanner) => set({ countdownBanner }),
  pushBannerFlash: (title, tone, subtitle) => {
    const id = flashSeq++;
    set({ bannerFlash: { id, title, subtitle, tone } });
  },
  clearBannerFlash: (id) =>
    set((state) => (state.bannerFlash?.id === id ? { bannerFlash: null } : state)),
  setRaceSummary: (raceSummary) =>
    set({
      raceSummary,
      personalBest: simulationRuntime.personalBest,
    }),
  cycleCameraMode: () => {
    audioEngine.playUiClick();
    set((state) => {
      const idx = CAMERA_ORDER.indexOf(state.cameraMode);
      const next = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length] ?? "chase";
      return { cameraMode: next };
    });
  },
  setQuality: (quality) => set({ quality }),
  updateMobileControls: (partial) => {
    const next: MobileControlSettings = { ...get().mobileControls, ...partial };
    saveMobileSettings(next);
    syncEngineMobileSettings(next);
    set({ mobileControls: next });
  },
  updateAudioSettings: (partial) => {
    const next: AudioSettings = { ...get().audioSettings, ...partial };
    saveAudioSettings(next);
    audioEngine.unlock();
    audioEngine.updateSettings(next);
    set({ audioSettings: next });
  },
  toggleAudioMute: () => {
    const prev = get().audioSettings;
    const next: AudioSettings = { ...prev, muted: !prev.muted };
    saveAudioSettings(next);
    audioEngine.unlock();
    audioEngine.updateSettings(next);
    if (!next.muted) {
      audioEngine.playUiClick();
    }
    set({ audioSettings: next });
  },
  setMobileSteeringMode: async (mode) => {
    const next: MobileControlSettings = { ...get().mobileControls, steeringMode: mode };
    saveMobileSettings(next);
    set({ mobileControls: next });
    if (mode === "gyro") {
      gyroController.updateSettings(next);
      const status = await gyroController.requestAndEnable();
      set({ gyroPermission: status });
    } else {
      syncEngineMobileSettings(next);
    }
  },
  enableGyroPermission: async () => {
    const status = await gyroController.requestAndEnable();
    set({ gyroPermission: status });
  },
  calibrateGyro: () => {
    gyroController.calibrate();
    get().pushBannerFlash("GYRO DIKALIBRASI", "emerald", "Posisi netral disimpan");
    const id = get().bannerFlash?.id;
    if (id !== undefined && typeof window !== "undefined") {
      window.setTimeout(() => get().clearBannerFlash(id), 900);
    }
  },
  togglePhysicsDebug: () => set((state) => ({ showPhysicsDebug: !state.showPhysicsDebug })),
  toggleChecklistDrawer: () =>
    set((state) => ({ showChecklistDrawer: !state.showChecklistDrawer })),
  setSceneReady: (isSceneReady) => set({ isSceneReady }),
  setTelemetry: (telemetry) => set({ telemetry }),
  requestRespawn: () => {
    if (!get().isOnline) {
      simulationRuntime.requestRespawnAtCheckpoint();
    }
  },
}));
