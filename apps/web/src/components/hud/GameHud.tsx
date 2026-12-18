"use client";

import {
  AlertTriangle,
  Bug,
  Camera,
  Crosshair,
  Eye,
  Menu,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import { formatOrdinal, formatRaceTime } from "@rumble-rush/game-logic";
import { inputManager } from "@/game/engine/InputManager";
import { useShowTouchControls } from "@/hooks/useShowTouchControls";
import { useGameStore } from "@/stores/useGameStore";
import { Minimap } from "./Minimap";
import { TouchControls } from "./TouchControls";
import { WeaponSlot } from "./WeaponSlot";

const CAMERA_LABELS = {
  chase: "CHASE",
  near: "CLOSE",
  hood: "HOOD",
} as const;

const DIFFICULTY_LABELS = {
  easy: "Easy",
  medium: "Med",
  hard: "Hard",
} as const;

const FLASH_TONES = {
  cyan: "text-[#00e5ff]",
  amber: "text-[#ffae00]",
  emerald: "text-emerald-300",
  rose: "text-rose-400",
} as const;

/**
 * Edge-anchored arcade racing HUD reading throttled 20 Hz telemetry from Zustand.
 * Displays countdown, live race position, durability bar, race/lap timers,
 * checkpoint splits, wrong-way warning, drift mini-turbo charge bar, and boost/damage vignettes.
 */
export function GameHud() {
  const showTouch = useShowTouchControls();
  const phase = useGameStore((s) => s.phase);
  const soloMode = useGameStore((s) => s.soloMode);
  const isOnline = useGameStore((s) => s.isOnline);
  const pingMs = useGameStore((s) => s.pingMs);
  const difficulty = useGameStore((s) => s.difficulty);
  const damageFlashActive = useGameStore((s) => s.damageFlashActive);
  const cameraMode = useGameStore((s) => s.cameraMode);
  const audioSettings = useGameStore((s) => s.audioSettings);
  const showPhysicsDebug = useGameStore((s) => s.showPhysicsDebug);
  const countdownBanner = useGameStore((s) => s.countdownBanner);
  const bannerFlash = useGameStore((s) => s.bannerFlash);
  const telemetry = useGameStore((s) => s.telemetry);
  const cycleCameraMode = useGameStore((s) => s.cycleCameraMode);
  const toggleAudioMute = useGameStore((s) => s.toggleAudioMute);
  const togglePhysicsDebug = useGameStore((s) => s.togglePhysicsDebug);
  const toggleChecklistDrawer = useGameStore((s) => s.toggleChecklistDrawer);
  const requestRespawn = useGameStore((s) => s.requestRespawn);
  const returnToMenu = useGameStore((s) => s.returnToMenu);

  if (phase !== "racing" && phase !== "countdown") return null;

  const isRace = soloMode === "race" || isOnline;

  const statusTag = telemetry.isWrecked
    ? { text: "WRECKED", cls: "text-rose-400" }
    : telemetry.miniTurboRemaining > 0
      ? { text: "TURBO", cls: "text-[#00f0ff]" }
      : telemetry.isBoosting
        ? { text: "NITRO", cls: "text-[#00e5ff]" }
        : !telemetry.isGrounded
          ? { text: "AIRBORNE", cls: "text-amber-300" }
          : telemetry.isDrifting
            ? {
                text: telemetry.driftTier === 2 ? "DRIFT MAX" : telemetry.driftTier === 1 ? "DRIFT T1" : "DRIFT",
                cls: telemetry.driftTier === 2 ? "text-[#00f0ff]" : "text-[#ffae00]",
              }
            : null;

  const driftPercent = Math.round(telemetry.driftCharge * 100);
  const driftBarColor =
    telemetry.driftTier === 2
      ? "bg-[#00f0ff]"
      : telemetry.driftTier === 1
        ? "bg-[#ffae00]"
        : "bg-slate-400";

  const maxHp = Math.max(1, telemetry.maxDurability);
  const currentHp = Math.max(0, Math.round(telemetry.durability));
  const hpPercent = Math.max(0, Math.min(100, Math.round((telemetry.durability / maxHp) * 100)));
  const hpBarColor =
    hpPercent > 55 ? "bg-emerald-400" : hpPercent >= 30 ? "bg-amber-400" : "bg-rose-500";
  const positionColor =
    telemetry.racePosition === 1
      ? "text-yellow-300"
      : telemetry.racePosition === 2
        ? "text-slate-100"
        : telemetry.racePosition === 3
          ? "text-amber-400"
          : "text-white";

  return (
    <>
      {/* Subtle radial emerald edge vignette while Aegis Shield is active */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-[4] transition-opacity duration-200 ${
          telemetry.shieldRemaining > 0 ? "opacity-100" : "opacity-0"
        }`}
        style={{
          background:
            "radial-gradient(circle at center, transparent 58%, rgba(16, 185, 129, 0.24) 100%)",
        }}
      />

      {/* Subtle radial speed-edge vignette while boosting */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-[5] transition-opacity duration-200 ${
          telemetry.isBoosting ? "opacity-100" : "opacity-0"
        }`}
        style={{
          background:
            "radial-gradient(circle at center, transparent 58%, rgba(0, 229, 255, 0.2) 100%)",
        }}
      />

      {/* Crimson edge vignette on impact damage or while wrecked */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-[6] transition-opacity duration-150 ${
          damageFlashActive || telemetry.isWrecked ? "opacity-100" : "opacity-0"
        }`}
        style={{
          background:
            "radial-gradient(circle at center, transparent 54%, rgba(244, 63, 94, 0.34) 100%)",
        }}
      />

      <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-6">
        {/* Top bar */}
        <div className="flex items-start justify-between gap-2 sm:gap-4">
          <div className="flex flex-col items-start gap-2">
            <div className="flex items-start gap-3">
              <div className="hidden sm:block">
                <Minimap />
              </div>
              <div className="rounded-xl bg-[#0c141d]/78 px-2.5 py-2 backdrop-blur-md sm:px-3.5 sm:py-2.5">
                <p className="whitespace-nowrap font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-slate-400 sm:tracking-[0.2em]">
                  Neon Canyon
                  <span className="hidden sm:inline">
                    {isOnline
                      ? ` · Online${pingMs !== null ? ` · ${pingMs}ms` : ""}`
                      : isRace
                        ? ` · Race · ${DIFFICULTY_LABELS[difficulty]}`
                        : " · Time Trial"}
                  </span>
                </p>
                <div className="mt-1 flex items-baseline gap-2.5 font-mono text-xs tabular-nums text-slate-100 sm:gap-3.5 sm:text-sm">
                  {isRace && (
                    <span className="inline-flex items-baseline border-r border-slate-700/80 pr-2.5 sm:pr-3">
                      <span
                        id="hud-position"
                        className={`font-display text-xl leading-none font-bold italic sm:text-2xl ${positionColor}`}
                      >
                        {formatOrdinal(telemetry.racePosition)}
                      </span>
                      <span className="ml-0.5 text-[10px] text-slate-400 sm:text-[11px]">
                        /{telemetry.totalRacers}
                      </span>
                    </span>
                  )}
                  <span className="whitespace-nowrap">
                    <span className="text-[10px] text-slate-400 sm:text-[11px]">LAP </span>
                    <span id="hud-lap" className="font-bold">
                      {String(telemetry.lap).padStart(2, "0")}/
                      {String(telemetry.totalLaps).padStart(2, "0")}
                    </span>
                  </span>
                  <span className={isRace ? "hidden whitespace-nowrap sm:inline" : "whitespace-nowrap"}>
                    <span className="text-[10px] text-slate-400 sm:text-[11px]">CP </span>
                    <span id="hud-checkpoint" className="font-bold text-[#00e5ff]">
                      {String(telemetry.checkpointIndex).padStart(2, "0")}/
                      {String(telemetry.checkpointCount).padStart(2, "0")}
                    </span>
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-2.5 font-mono text-xs tabular-nums sm:mt-1.5 sm:gap-3">
                  <span id="hud-timer" className="font-semibold text-white">
                    {formatRaceTime(telemetry.raceTimeMs)}
                  </span>
                  {isRace && (
                    <span className="text-[10px] text-[#00e5ff] sm:hidden">
                      CP {String(telemetry.checkpointIndex).padStart(2, "0")}/
                      {String(telemetry.checkpointCount).padStart(2, "0")}
                    </span>
                  )}
                  {telemetry.bestLapMs !== null && (
                    <span className="hidden text-[11px] text-emerald-300 sm:inline">
                      BEST {formatRaceTime(telemetry.bestLapMs)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {showTouch && isRace && (
              <div className="flex flex-wrap items-center gap-1.5">
                {telemetry.weapon === "missile" && telemetry.lockedTargetName && (
                  <span
                    id="hud-lock-target-mobile"
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-950/90 px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-rose-200 ring-1 ring-rose-500/75"
                  >
                    <Crosshair className="h-3 w-3 text-rose-400" />
                    {telemetry.lockedTargetName} {telemetry.lockedTargetDistance}M
                  </span>
                )}
                {telemetry.shieldRemaining > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-950/85 px-2 py-1 font-mono text-[10px] font-bold uppercase text-emerald-300 ring-1 ring-emerald-400/60 tabular-nums">
                    <Shield className="h-3 w-3" />
                    {telemetry.shieldRemaining.toFixed(1)}S
                  </span>
                )}
                {telemetry.nitroSurgeRemaining > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-cyan-950/85 px-2 py-1 font-mono text-[10px] font-bold uppercase text-[#00e5ff] ring-1 ring-[#00e5ff]/60 tabular-nums">
                    <Zap className="h-3 w-3" />
                    {telemetry.nitroSurgeRemaining.toFixed(1)}S
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2">
            <button
              id="btn-look-back"
              type="button"
              title="Lihat belakang (B)"
              aria-label="Lihat belakang"
              onPointerDown={() => inputManager.setTouch("lookBack", true)}
              onPointerUp={() => inputManager.setTouch("lookBack", false)}
              onPointerLeave={() => inputManager.setTouch("lookBack", false)}
              onPointerCancel={() => inputManager.setTouch("lookBack", false)}
              className="hidden h-10 items-center justify-center rounded-lg bg-[#0c141d]/75 px-2.5 text-slate-200 backdrop-blur-md transition hover:bg-[#162230] sm:flex"
            >
              <Eye className="h-3.5 w-3.5" />
            </button>
            <button
              id="btn-cycle-camera"
              type="button"
              onClick={cycleCameraMode}
              title="Ganti kamera (C)"
              className="flex h-10 items-center gap-1.5 rounded-lg bg-[#0c141d]/75 px-2.5 font-mono text-xs font-medium text-slate-100 backdrop-blur-md transition hover:bg-[#162230] sm:px-3"
            >
              <Camera className="h-3.5 w-3.5 text-slate-300" />
              <span className="hidden sm:inline">{CAMERA_LABELS[cameraMode]}</span>
            </button>
            <button
              id="btn-toggle-debug"
              type="button"
              onClick={togglePhysicsDebug}
              aria-pressed={showPhysicsDebug}
              title="Toggle wireframe Rapier physics (P)"
              className={`hidden h-10 items-center gap-1.5 rounded-lg px-3 font-mono text-xs font-medium backdrop-blur-md transition sm:flex ${
                showPhysicsDebug
                  ? "bg-[#ff8c1a] text-[#140d05]"
                  : "bg-[#0c141d]/75 text-slate-100 hover:bg-[#162230]"
              }`}
            >
              <Bug className="h-3.5 w-3.5" />
              <span>PHY</span>
            </button>
            <button
              id="btn-hud-audio"
              type="button"
              onClick={toggleAudioMute}
              aria-pressed={audioSettings.muted}
              title={audioSettings.muted ? "Aktifkan audio" : "Bisukan audio"}
              aria-label={audioSettings.muted ? "Aktifkan audio" : "Bisukan audio"}
              className={`flex h-10 items-center justify-center rounded-lg px-2.5 backdrop-blur-md transition sm:px-3 ${
                audioSettings.muted
                  ? "bg-rose-950/80 text-rose-300 hover:bg-rose-900/80"
                  : "bg-[#0c141d]/75 text-slate-100 hover:bg-[#162230]"
              }`}
            >
              {audioSettings.muted ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              id="btn-hud-settings"
              type="button"
              onClick={toggleChecklistDrawer}
              title="Pengaturan audio, kontrol & grafis"
              aria-label="Pengaturan audio, kontrol dan grafis"
              className="flex h-10 items-center justify-center rounded-lg bg-[#0c141d]/75 px-2.5 text-slate-100 backdrop-blur-md transition hover:bg-[#162230] sm:px-3"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
            <button
              id="btn-respawn"
              type="button"
              onClick={requestRespawn}
              title="Reset ke checkpoint terakhir (R) · Shift+R ulang race"
              aria-label="Reset ke checkpoint terakhir"
              className="flex h-10 items-center justify-center rounded-lg bg-[#0c141d]/75 px-2.5 text-slate-100 backdrop-blur-md transition hover:bg-[#162230] sm:px-3"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              id="btn-open-menu"
              type="button"
              onClick={returnToMenu}
              title="Menu (Esc)"
              aria-label="Kembali ke menu"
              className="flex h-10 items-center justify-center rounded-lg bg-[#0c141d]/75 px-2.5 text-slate-100 backdrop-blur-md transition hover:bg-[#162230] sm:px-3"
            >
              <Menu className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Center non-blocking banners: Countdown / Incoming Missile / Split Flash / Wrong Way */}
        <div className="pointer-events-none flex flex-col items-center justify-center gap-2 text-center">
          {countdownBanner && (
            <div
              id="hud-countdown"
              className={`font-display text-8xl leading-none font-bold italic uppercase tracking-tight drop-shadow-[0_8px_28px_rgba(0,0,0,0.65)] sm:text-9xl ${
                countdownBanner === "GO!" ? "text-emerald-400" : "text-white"
              }`}
            >
              {countdownBanner}
            </div>
          )}

          {!countdownBanner && telemetry.incomingMissileWarning && (
            <div
              id="hud-incoming-missile"
              className="inline-flex items-center gap-2 rounded-xl bg-rose-600/95 px-4 py-1.5 font-display text-lg font-bold italic uppercase tracking-wider text-white shadow-lg ring-1 ring-rose-300/70"
            >
              <Crosshair className="h-5 w-5" />
              Misil Mendekat!
            </div>
          )}

          {!countdownBanner && telemetry.isWrongWay && (
            <div
              id="hud-wrong-way"
              className="inline-flex items-center gap-2.5 rounded-xl bg-rose-600/90 px-5 py-2.5 font-display text-2xl font-bold italic uppercase tracking-wider text-white shadow-lg"
            >
              <AlertTriangle className="h-6 w-6" />
              Arah Salah
            </div>
          )}

          {!countdownBanner && !telemetry.isWrongWay && bannerFlash && (
            <div
              id="hud-flash"
              className="rounded-xl bg-[#0c141d]/72 px-5 py-2 backdrop-blur-md"
            >
              <p
                className={`font-display text-2xl leading-tight font-bold italic uppercase tracking-wider sm:text-3xl ${
                  FLASH_TONES[bannerFlash.tone]
                }`}
              >
                {bannerFlash.title}
              </p>
              {bannerFlash.subtitle && (
                <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-200">
                  {bannerFlash.subtitle}
                </p>
              )}
            </div>
          )}

          {!countdownBanner && telemetry.isWrecked && (
            <div
              id="hud-wrecked"
              className="rounded-xl bg-rose-950/85 px-4 py-1.5 font-mono text-xs font-bold uppercase tracking-[0.2em] text-rose-200 ring-1 ring-rose-500/60 backdrop-blur-md"
            >
              Respawn {Math.max(1, Math.ceil(telemetry.wreckTimer))}s
            </div>
          )}
        </div>

        {/* Bottom bar */}
        <div className="flex items-end justify-between gap-4">
          {!showTouch && (
            <div className="hidden items-center gap-4 rounded-xl bg-[#0c141d]/65 px-4 py-2 font-mono text-[11px] text-slate-300 backdrop-blur-md lg:flex">
              <span>
                <kbd className="font-semibold text-white">WASD</kbd> Kemudi
              </span>
              <span>
                <kbd className="font-semibold text-white">SHIFT</kbd> Nitro
              </span>
              <span>
                <kbd className="font-semibold text-white">SPACE</kbd> Drift
              </span>
              {isRace && !isOnline && (
                <span>
                  <kbd className="font-semibold text-[#ffae00]">E</kbd> Senjata
                </span>
              )}
              <span>
                <kbd className="font-semibold text-white">B</kbd> Spion
              </span>
              <span>
                <kbd className="font-semibold text-white">C</kbd> Kamera
              </span>
              <span>
                <kbd className="font-semibold text-white">R</kbd> Reset
              </span>
            </div>
          )}

          <div className={showTouch ? "" : "ml-auto flex items-end gap-3"}>
            {!showTouch && <WeaponSlot />}
            <div
              className={`rounded-xl bg-[#0c141d]/80 backdrop-blur-md ${
                showTouch
                  ? "fixed top-16 right-4 w-40 px-3 py-2 sm:top-[68px] sm:right-6 sm:w-44 [@media(max-height:520px)_and_(min-width:600px)]:top-[60px] [@media(max-height:520px)_and_(min-width:600px)]:right-[178px] [@media(max-height:520px)_and_(min-width:600px)]:w-40"
                  : "w-60 px-4 py-3"
              }`}
            >
              <div className="flex items-end justify-between">
                <div className="flex items-baseline gap-1.5">
                  <span
                    id="hud-speed"
                    className={`font-display leading-none font-bold italic tabular-nums tracking-tight text-white ${
                      showTouch ? "text-3xl" : "text-6xl"
                    }`}
                  >
                    {telemetry.speedKmh}
                  </span>
                  <span className="font-mono text-[9px] font-semibold tracking-[0.18em] text-slate-400 lg:text-[10px]">
                    KM/H
                  </span>
                </div>
                <div className="flex flex-col items-end">
                  {statusTag && (
                    <span
                      className={`font-mono text-[9px] font-bold tracking-[0.18em] lg:text-[10px] ${statusTag.cls}`}
                    >
                      {statusTag.text}
                    </span>
                  )}
                  <span
                    id="hud-gear"
                    className="font-display text-xl leading-none font-bold italic text-[#ff9f1c] lg:text-2xl"
                  >
                    {telemetry.gear}
                  </span>
                </div>
              </div>

              {/* Vehicle durability (HP) gauge in Race mode */}
              {isRace && (
                <div className="mt-2 lg:mt-2.5">
                  <div className="mb-1 flex items-center justify-between font-mono text-[9px] tracking-[0.18em] text-slate-400 lg:text-[10px]">
                    <span>HP</span>
                    <span id="hud-hp" className="tabular-nums text-slate-200">
                      {currentHp}/{maxHp}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90 lg:h-2">
                    <div
                      className={`h-full transition-[width,background-color] duration-150 ${hpBarColor}`}
                      style={{ width: `${hpPercent}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Nitro boost gauge */}
              <div className="mt-2 lg:mt-2.5">
                <div className="mb-1 flex items-center justify-between font-mono text-[9px] tracking-[0.18em] text-slate-400 lg:text-[10px]">
                  <span>NITRO</span>
                  <span id="hud-boost" className="tabular-nums text-slate-200">
                    {telemetry.boost}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90 lg:h-2">
                  <div
                    className={`h-full transition-[width] duration-75 ${
                      telemetry.isBoosting ? "bg-[#00e5ff]" : "bg-[#ff8c1a]"
                    }`}
                    style={{ width: `${telemetry.boost}%` }}
                  />
                </div>
              </div>

              {/* Contextual 2-tier drift mini-turbo charge gauge */}
              {driftPercent > 2 && (
                <div className="mt-1.5 lg:mt-2">
                  <div className="h-1 w-full overflow-hidden rounded-full bg-slate-800/90">
                    <div
                      className={`h-full transition-[width] duration-75 ${driftBarColor}`}
                      style={{ width: `${driftPercent}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {phase === "racing" && <TouchControls />}
    </>
  );
}
