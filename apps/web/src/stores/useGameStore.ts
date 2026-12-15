import { create } from "zustand";
import {
  DEFAULT_MOBILE_CONTROLS,
  DEFAULT_TEST_VEHICLE,
  type AiDifficulty,
  type CameraMode,
  type GyroPermissionState,
  type HudTelemetry,
  type MobileControlMode,
  type MobileControlSettings,
  type QualityPreset,
  type RaceSummary,
  type SoloMode,
  type TrackPersonalBest,
  type VehicleId,
} from "@rumble-rush/shared";
import { clamp } from "@rumble-rush/game-logic";
import { simulationRuntime, type RuntimePhase } from "@/game/engine/SimulationRuntime";
import { inputManager } from "@/game/engine/InputManager";
import { gyroController } from "@/game/engine/GyroController";

export type AppPhase = RuntimePhase;

export interface BannerFlash {
  id: number;
  title: string;
  subtitle?: string;
  tone: "cyan" | "amber" | "emerald" | "rose";
}

const CAMERA_ORDER: readonly CameraMode[] = ["chase", "near", "hood"];
const MOBILE_SETTINGS_KEY = "rumble-rush:settings:mobile:v1";
let flashSeq = 1;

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
  soloMode: SoloMode;
  difficulty: AiDifficulty;
  selectedVehicleId: VehicleId;
  cameraMode: CameraMode;
  quality: QualityPreset;
  mobileControls: MobileControlSettings;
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
  setSoloMode: (mode: SoloMode) => void;
  setDifficulty: (difficulty: AiDifficulty) => void;
  selectVehicle: (id: VehicleId) => void;
  startRace: () => void;
  restartRace: () => void;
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
  soloMode: "race",
  difficulty: "medium",
  selectedVehicleId: DEFAULT_TEST_VEHICLE.id,
  cameraMode: "chase",
  quality: "high",
  mobileControls: { ...DEFAULT_MOBILE_CONTROLS },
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
    let initialGyro: GyroPermissionState = "idle";
    if (!gyroController.isSupported() || !gyroController.isSecureContext()) {
      initialGyro = "unsupported";
    } else if (savedMobile.steeringMode === "gyro" && !gyroController.requiresExplicitPermission()) {
      void gyroController.requestAndEnable().then((status) => {
        set({ gyroPermission: status });
      });
    }
    syncEngineMobileSettings(savedMobile);
    set({ personalBest: record, mobileControls: savedMobile, gyroPermission: initialGyro });
  },
  setSoloMode: (soloMode) => {
    simulationRuntime.setSoloMode(soloMode);
    set({ soloMode, telemetry: simulationRuntime.getHudSnapshot() });
  },
  setDifficulty: (difficulty) => {
    simulationRuntime.setDifficulty(difficulty);
    set({ difficulty });
  },
  selectVehicle: (id) => {
    simulationRuntime.setVehicle(id);
    set({ selectedVehicleId: id });
  },
  startRace: () => {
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
  restartRace: () => {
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
  returnToMenu: () => {
    simulationRuntime.returnToMenu();
    set({ phase: "menu", countdownBanner: null, bannerFlash: null, damageFlashActive: false });
  },
  toggleMenu: () =>
    set((state) => {
      if (state.phase === "racing" || state.phase === "countdown") {
        simulationRuntime.returnToMenu();
        return {
          phase: "menu",
          countdownBanner: null,
          bannerFlash: null,
          damageFlashActive: false,
          showChecklistDrawer: false,
        };
      }
      if (state.phase === "menu") {
        simulationRuntime.beginRaceCountdown();
        return {
          phase: "countdown",
          showChecklistDrawer: false,
          damageFlashActive: false,
          raceSummary: null,
          countdownBanner: "3",
          telemetry: simulationRuntime.getHudSnapshot(),
        };
      }
      return state;
    }),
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
  cycleCameraMode: () =>
    set((state) => {
      const idx = CAMERA_ORDER.indexOf(state.cameraMode);
      const next = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length] ?? "chase";
      return { cameraMode: next };
    }),
  setQuality: (quality) => set({ quality }),
  updateMobileControls: (partial) => {
    const next: MobileControlSettings = { ...get().mobileControls, ...partial };
    saveMobileSettings(next);
    syncEngineMobileSettings(next);
    set({ mobileControls: next });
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
    simulationRuntime.requestRespawnAtCheckpoint();
  },
}));
