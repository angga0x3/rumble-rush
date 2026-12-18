"use client";

import {
  Check,
  Compass,
  Gamepad2,
  MoveHorizontal,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  SPRINT_1_CHECKLIST,
  SPRINT_2_CHECKLIST,
  SPRINT_3_CHECKLIST,
  SPRINT_4_CHECKLIST,
  SPRINT_5_CHECKLIST,
  type MobileControlMode,
  type QualityPreset,
} from "@rumble-rush/shared";
import { useGameStore } from "@/stores/useGameStore";

const QUALITY_OPTIONS: ReadonlyArray<{ id: QualityPreset; label: string }> = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
];

const STEERING_OPTIONS: ReadonlyArray<{
  id: MobileControlMode;
  label: string;
  icon: typeof MoveHorizontal;
}> = [
  { id: "buttons", label: "Tombol", icon: MoveHorizontal },
  { id: "joystick", label: "Joystick", icon: Gamepad2 },
  { id: "gyro", label: "Gyro", icon: Compass },
];

export function SprintDrawer() {
  const open = useGameStore((s) => s.showChecklistDrawer);
  const toggle = useGameStore((s) => s.toggleChecklistDrawer);
  const quality = useGameStore((s) => s.quality);
  const setQuality = useGameStore((s) => s.setQuality);
  const mobileControls = useGameStore((s) => s.mobileControls);
  const audioSettings = useGameStore((s) => s.audioSettings);
  const gyroPermission = useGameStore((s) => s.gyroPermission);
  const updateMobileControls = useGameStore((s) => s.updateMobileControls);
  const updateAudioSettings = useGameStore((s) => s.updateAudioSettings);
  const toggleAudioMute = useGameStore((s) => s.toggleAudioMute);
  const setMobileSteeringMode = useGameStore((s) => s.setMobileSteeringMode);
  const enableGyroPermission = useGameStore((s) => s.enableGyroPermission);
  const calibrateGyro = useGameStore((s) => s.calibrateGyro);
  const showPhysicsDebug = useGameStore((s) => s.showPhysicsDebug);
  const togglePhysicsDebug = useGameStore((s) => s.togglePhysicsDebug);

  if (!open) return null;

  const s1Done = SPRINT_1_CHECKLIST.filter((i) => i.completed).length;
  const s2Done = SPRINT_2_CHECKLIST.filter((i) => i.completed).length;
  const s3Done = SPRINT_3_CHECKLIST.filter((i) => i.completed).length;
  const s4Done = SPRINT_4_CHECKLIST.filter((i) => i.completed).length;
  const s5Done = SPRINT_5_CHECKLIST.filter((i) => i.completed).length;
  const prevDone = s1Done + s2Done + s3Done + s4Done;
  const prevTotal =
    SPRINT_1_CHECKLIST.length +
    SPRINT_2_CHECKLIST.length +
    SPRINT_3_CHECKLIST.length +
    SPRINT_4_CHECKLIST.length;

  const gyroStatusLabel =
    gyroPermission === "granted"
      ? { text: "Aktif", cls: "text-emerald-300" }
      : gyroPermission === "denied"
        ? { text: "Izin ditolak", cls: "text-rose-300" }
        : gyroPermission === "unsupported"
          ? { text: "Butuh HTTPS / sensor", cls: "text-amber-300" }
          : { text: "Menunggu izin", cls: "text-slate-300" };

  return (
    <aside
      aria-label="Status Sprint, Audio, Kontrol Mobile, dan Pengaturan Grafis"
      className="fixed inset-y-0 right-0 z-30 flex w-full max-w-sm flex-col bg-[#0c141d]/95 p-6 text-slate-100 backdrop-blur-xl"
    >
      <div className="flex items-center justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400">
            Sprint 5 ({s5Done}/{SPRINT_5_CHECKLIST.length}) · S1–S4 ({prevDone}/{prevTotal})
          </p>
          <h2 className="mt-0.5 font-display text-2xl font-bold italic uppercase text-white">
            Pengaturan &amp; Status
          </h2>
        </div>
        <button
          id="btn-close-drawer"
          type="button"
          onClick={toggle}
          aria-label="Tutup panel"
          className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg bg-slate-800/80 text-slate-200 transition hover:bg-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-5 flex-1 space-y-6 overflow-y-auto pr-1">
        {/* Audio & Backsound Section */}
        <section>
          <div className="flex items-center justify-between">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#00e5ff]">
              Audio &amp; Backsound
            </p>
            <button
              id="btn-drawer-audio-mute"
              type="button"
              onClick={toggleAudioMute}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[10px] font-semibold uppercase transition ${
                audioSettings.muted
                  ? "bg-rose-950/90 text-rose-300"
                  : "bg-slate-800 text-emerald-300 hover:bg-slate-700"
              }`}
            >
              {audioSettings.muted ? (
                <>
                  <VolumeX className="h-3 w-3" />
                  <span>Bisukan Aktif</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-3 w-3" />
                  <span>Audio Aktif</span>
                </>
              )}
            </button>
          </div>

          <div className="mt-2.5 space-y-3 rounded-xl bg-slate-900/75 p-3.5">
            <label className="block">
              <div className="mb-1 flex justify-between font-mono text-[11px] text-slate-300">
                <span>Musik / Backsound</span>
                <span className="tabular-nums">{Math.round(audioSettings.musicVolume * 100)}%</span>
              </div>
              <input
                id="rng-music-volume"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioSettings.musicVolume}
                onChange={(e) =>
                  updateAudioSettings({
                    musicVolume: Number.parseFloat(e.target.value),
                    muted: false,
                  })
                }
                className="w-full accent-[#00e5ff]"
              />
            </label>

            <label className="block">
              <div className="mb-1 flex justify-between font-mono text-[11px] text-slate-300">
                <span>Efek Suara &amp; Mesin (SFX)</span>
                <span className="tabular-nums">{Math.round(audioSettings.sfxVolume * 100)}%</span>
              </div>
              <input
                id="rng-sfx-volume"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioSettings.sfxVolume}
                onChange={(e) =>
                  updateAudioSettings({
                    sfxVolume: Number.parseFloat(e.target.value),
                    muted: false,
                  })
                }
                className="w-full accent-[#ff8c1a]"
              />
            </label>
          </div>
        </section>

        {/* Mobile Controls Section */}
        <section>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-amber-300">
            Kontrol Mobile
          </p>
          <div className="mt-2.5 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Mode kemudi mobile">
            {STEERING_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = mobileControls.steeringMode === opt.id;
              return (
                <button
                  key={opt.id}
                  id={`btn-ctrl-${opt.id}`}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => void setMobileSteeringMode(opt.id)}
                  className={`flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg font-mono text-xs font-semibold transition ${
                    active
                      ? "bg-[#ff8c1a] text-[#140d05]"
                      : "bg-slate-800/75 text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          {mobileControls.steeringMode === "gyro" && (
            <div className="mt-3 space-y-3 rounded-xl bg-slate-900/75 p-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono uppercase tracking-wider text-slate-400">Sensor</span>
                <span id="drawer-gyro-status" className={`font-mono font-semibold ${gyroStatusLabel.cls}`}>
                  {gyroStatusLabel.text}
                </span>
              </div>

              <label className="block">
                <div className="mb-1 flex justify-between font-mono text-[11px] text-slate-300">
                  <span>Sensitivitas</span>
                  <span className="tabular-nums">{mobileControls.gyroSensitivity.toFixed(1)}×</span>
                </div>
                <input
                  id="rng-gyro-sensitivity"
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.1}
                  value={mobileControls.gyroSensitivity}
                  onChange={(e) =>
                    updateMobileControls({ gyroSensitivity: Number.parseFloat(e.target.value) })
                  }
                  className="w-full accent-[#00e5ff]"
                />
              </label>

              <label className="block">
                <div className="mb-1 flex justify-between font-mono text-[11px] text-slate-300">
                  <span>Deadzone</span>
                  <span className="tabular-nums">{mobileControls.gyroDeadzoneDeg}°</span>
                </div>
                <input
                  id="rng-gyro-deadzone"
                  type="range"
                  min={0}
                  max={12}
                  step={1}
                  value={mobileControls.gyroDeadzoneDeg}
                  onChange={(e) =>
                    updateMobileControls({ gyroDeadzoneDeg: Number.parseInt(e.target.value, 10) })
                  }
                  className="w-full accent-[#00e5ff]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between text-xs text-slate-200">
                <span>Balik arah kemudi (invert)</span>
                <input
                  id="chk-gyro-invert"
                  type="checkbox"
                  checked={mobileControls.gyroInvert}
                  onChange={(e) => updateMobileControls({ gyroInvert: e.target.checked })}
                  className="h-4 w-4 accent-[#00e5ff]"
                />
              </label>

              <div className="flex items-center gap-2 pt-0.5">
                {gyroPermission === "granted" ? (
                  <button
                    id="btn-drawer-calibrate-gyro"
                    type="button"
                    onClick={calibrateGyro}
                    className="inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-slate-800 font-mono text-xs font-medium text-slate-100 transition hover:bg-slate-700"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Kalibrasi Posisi
                  </button>
                ) : (
                  <button
                    id="btn-drawer-enable-gyro"
                    type="button"
                    disabled={gyroPermission === "unsupported"}
                    onClick={() => void enableGyroPermission()}
                    className="inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#00e5ff] font-mono text-xs font-bold text-[#08131d] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Compass className="h-3.5 w-3.5" />
                    Aktifkan Gyroscope
                  </button>
                )}
              </div>
              <p className="text-[11px] leading-snug text-slate-400">
                Otomatis menyesuaikan orientasi portrait/landscape. Pada perangkat mobile, sensor memerlukan koneksi HTTPS.
              </p>
            </div>
          )}

          <div className="mt-3 space-y-2">
            <label className="flex cursor-pointer items-center justify-between rounded-lg bg-slate-800/50 px-3.5 py-2.5 text-sm text-slate-200">
              <span>Auto-Gas</span>
              <input
                id="chk-auto-accel"
                type="checkbox"
                checked={mobileControls.autoAccelerate}
                onChange={(e) => updateMobileControls({ autoAccelerate: e.target.checked })}
                className="h-4 w-4 accent-[#ff8c1a]"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between rounded-lg bg-slate-800/50 px-3.5 py-2.5 text-sm text-slate-200">
              <span>Selalu tampilkan kontrol sentuh</span>
              <input
                id="chk-always-touch"
                type="checkbox"
                checked={mobileControls.alwaysShowTouchControls}
                onChange={(e) => updateMobileControls({ alwaysShowTouchControls: e.target.checked })}
                className="h-4 w-4 accent-[#ff8c1a]"
              />
            </label>
          </div>
        </section>

        {/* Graphics Section */}
        <section>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
            Kualitas Render
          </p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {QUALITY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                id={`btn-quality-${opt.id}`}
                type="button"
                onClick={() => setQuality(opt.id)}
                className={`h-9 cursor-pointer rounded-lg font-mono text-xs font-semibold uppercase transition ${
                  quality === opt.id
                    ? "bg-[#ff8c1a] text-[#140d05]"
                    : "bg-slate-800/75 text-slate-300 hover:bg-slate-800"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <label className="mt-3 flex cursor-pointer items-center justify-between rounded-lg bg-slate-800/50 px-3.5 py-2.5 text-sm text-slate-200">
            <span>Rapier physics wireframe</span>
            <input
              id="chk-physics-debug"
              type="checkbox"
              checked={showPhysicsDebug}
              onChange={togglePhysicsDebug}
              className="h-4 w-4 accent-[#ff8c1a]"
            />
          </label>
        </section>

        {/* Sprint Checklists */}
        <section>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-amber-300">
            Sprint 5 — Online Infrastructure
          </p>
          <ul className="mt-2.5 space-y-2">
            {SPRINT_5_CHECKLIST.map((item) => (
              <li
                key={item.id}
                className="flex items-center gap-3 rounded-lg bg-slate-900/70 px-3 py-2 text-sm text-slate-200"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300">
                  <Check className="h-3.5 w-3.5" />
                </span>
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
            Sprint 4 — Combat System
          </p>
          <ul className="mt-2.5 space-y-1.5">
            {SPRINT_4_CHECKLIST.map((item) => (
              <li
                key={item.id}
                className="flex items-center gap-3 rounded-lg bg-slate-900/50 px-3 py-1.5 text-xs text-slate-300"
              >
                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
            Sprint 3 — Gameplay Systems
          </p>
          <ul className="mt-2.5 space-y-1.5">
            {SPRINT_3_CHECKLIST.map((item) => (
              <li
                key={item.id}
                className="flex items-center gap-3 rounded-lg bg-slate-900/50 px-3 py-1.5 text-xs text-slate-300"
              >
                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
            Sprint 2 — 3D Racing Engine
          </p>
          <ul className="mt-2.5 space-y-1.5">
            {SPRINT_2_CHECKLIST.map((item) => (
              <li
                key={item.id}
                className="flex items-center gap-3 rounded-lg bg-slate-900/50 px-3 py-1.5 text-xs text-slate-300"
              >
                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
            Sprint 1 — Foundation
          </p>
          <ul className="mt-2.5 space-y-1.5">
            {SPRINT_1_CHECKLIST.map((item) => (
              <li
                key={item.id}
                className="flex items-center gap-3 rounded-lg bg-slate-900/50 px-3 py-1.5 text-xs text-slate-300"
              >
                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </aside>
  );
}
