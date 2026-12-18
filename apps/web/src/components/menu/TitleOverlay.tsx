"use client";

import { useState } from "react";
import {
  Globe,
  Loader2,
  LogIn,
  Play,
  SlidersHorizontal,
  Timer,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  VEHICLE_CATALOG,
  getVehicleById,
  type AiDifficulty,
  type MenuMode,
} from "@rumble-rush/shared";
import { formatOrdinal, formatRaceTime } from "@rumble-rush/game-logic";
import { useGameStore } from "@/stores/useGameStore";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";

const MODE_OPTIONS: ReadonlyArray<{ id: MenuMode; label: string; icon: typeof Users }> = [
  { id: "race", label: "Race · AI", icon: Users },
  { id: "time-trial", label: "Time Trial", icon: Timer },
  { id: "online", label: "Online", icon: Globe },
];

const DIFFICULTY_OPTIONS: ReadonlyArray<{ id: AiDifficulty; label: string }> = [
  { id: "easy", label: "Easy" },
  { id: "medium", label: "Medium" },
  { id: "hard", label: "Hard" },
];

function StatBar({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-8 font-mono text-[10px] tracking-wider text-slate-400">{label}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800/90">
        <div
          className="h-full bg-[#ff8c1a] transition-[width] duration-200"
          style={{ width: `${value}%` }}
        />
      </div>
      <span className="w-6 text-right font-mono text-[10px] tabular-nums text-slate-300">
        {value}
      </span>
    </div>
  );
}

/**
 * Full-bleed translucent title overlay with mode/difficulty/online matchmaking controls
 * and live 3-vehicle showcase floating over Neon Canyon.
 */
export function TitleOverlay() {
  const phase = useGameStore((s) => s.phase);
  const menuMode = useGameStore((s) => s.menuMode);
  const difficulty = useGameStore((s) => s.difficulty);
  const playerName = useGameStore((s) => s.playerName);
  const onlineStatus = useGameStore((s) => s.onlineStatus);
  const onlineError = useGameStore((s) => s.onlineError);
  const selectedVehicleId = useGameStore((s) => s.selectedVehicleId);
  const personalBest = useGameStore((s) => s.personalBest);
  const audioSettings = useGameStore((s) => s.audioSettings);
  const setMenuMode = useGameStore((s) => s.setMenuMode);
  const setDifficulty = useGameStore((s) => s.setDifficulty);
  const setPlayerName = useGameStore((s) => s.setPlayerName);
  const selectVehicle = useGameStore((s) => s.selectVehicle);
  const startRace = useGameStore((s) => s.startRace);
  const joinRoomByCode = useGameStore((s) => s.joinRoomByCode);
  const toggleAudioMute = useGameStore((s) => s.toggleAudioMute);
  const toggleChecklistDrawer = useGameStore((s) => s.toggleChecklistDrawer);

  const [roomCode, setRoomCode] = useState("");

  if (phase !== "menu") return null;

  const activeVehicle = getVehicleById(selectedVehicleId);
  const trackLengthKm = (simulationRuntime.track.totalLength / 1000).toFixed(2);
  const hasRecord = personalBest.bestRaceMs !== null || personalBest.bestPosition !== null;
  const isConnecting = onlineStatus === "connecting";

  return (
    <main className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between bg-gradient-to-r from-[#091520]/88 via-[#091520]/42 to-transparent p-5 sm:p-8 lg:px-12 lg:py-8">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-[11px] font-medium uppercase tracking-[0.24em] text-amber-200/90 sm:text-xs">
          Babylon.js · Combat Racing Online
        </p>
        <div className="pointer-events-auto flex items-center gap-2">
          {hasRecord && (
            <div className="inline-flex items-center gap-2 rounded-lg bg-[#0c141d]/75 px-3 py-1.5 font-mono text-xs text-emerald-300 backdrop-blur-md">
              <Trophy className="h-3.5 w-3.5" />
              <span>
                {personalBest.bestPosition !== null
                  ? `Best ${formatOrdinal(personalBest.bestPosition)}`
                  : null}
                {personalBest.bestPosition !== null && personalBest.bestRaceMs !== null ? " · " : null}
                {personalBest.bestRaceMs !== null
                  ? `PB ${formatRaceTime(personalBest.bestRaceMs)}`
                  : null}
              </span>
            </div>
          )}
          <button
            id="btn-menu-audio"
            type="button"
            onClick={toggleAudioMute}
            aria-pressed={audioSettings.muted}
            title={audioSettings.muted ? "Aktifkan musik & SFX" : "Bisukan musik & SFX"}
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 font-mono text-[11px] font-semibold backdrop-blur-md transition ${
              audioSettings.muted
                ? "bg-rose-950/80 text-rose-300 hover:bg-rose-900/80"
                : "bg-[#0c141d]/75 text-slate-200 hover:bg-[#162230]"
            }`}
          >
            {audioSettings.muted ? (
              <VolumeX className="h-3.5 w-3.5" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 text-[#00e5ff]" />
            )}
            <span className="hidden sm:inline">{audioSettings.muted ? "MUTE" : "AUDIO"}</span>
          </button>
        </div>
      </header>

      <section className="my-auto max-w-md py-2">
        <div className="mb-2 h-1 w-14 bg-[#ff8c1a]" aria-hidden="true" />
        <h1 className="font-display text-5xl leading-[0.9] font-bold italic uppercase tracking-tight text-white sm:text-6xl lg:text-[68px]">
          Rumble Rush
        </h1>
        <p className="mt-2 text-sm leading-snug text-slate-200/90">
          {menuMode === "online" ? (
            <>
              Masuk room <span className="font-semibold text-white">multiplayer 2–8 pemain</span>{" "}
              berbasis Colyseus authoritative server di{" "}
              <span className="font-semibold text-white">Neon Canyon</span>.
            </>
          ) : (
            <>
              Hadapi <span className="font-semibold text-white">7 lawan AI</span> dengan{" "}
              <span className="font-semibold text-white">Missile, Mine, Nitro &amp; Shield</span>,
              atau kejar rekor time trial di{" "}
              <span className="font-semibold text-white">Neon Canyon</span>.
            </>
          )}
        </p>

        {/* Mode & contextual difficulty / online controls */}
        <div className="pointer-events-auto mt-3.5 space-y-2">
          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Pilih mode balapan">
            {MODE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = menuMode === opt.id;
              return (
                <button
                  key={opt.id}
                  id={`btn-mode-${opt.id}`}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setMenuMode(opt.id)}
                  className={`inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 font-mono text-[11px] font-semibold transition sm:text-xs ${
                    active
                      ? opt.id === "online"
                        ? "bg-[#00e5ff] text-[#05151f]"
                        : "bg-[#ff8c1a] text-[#140d05]"
                      : "bg-[#0c141d]/75 text-slate-200 backdrop-blur-md hover:bg-[#162230]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>

          {menuMode === "race" && (
            <div
              className="grid grid-cols-3 gap-1.5"
              role="radiogroup"
              aria-label="Tingkat kesulitan AI"
            >
              {DIFFICULTY_OPTIONS.map((opt) => {
                const active = difficulty === opt.id;
                return (
                  <button
                    key={opt.id}
                    id={`btn-diff-${opt.id}`}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setDifficulty(opt.id)}
                    className={`h-8 cursor-pointer rounded-lg font-mono text-[11px] font-semibold uppercase tracking-wider transition ${
                      active
                        ? "bg-slate-100 text-[#0c141d]"
                        : "bg-[#0c141d]/70 text-slate-300 backdrop-blur-md hover:bg-[#162230]"
                    }`}
                  >
                    AI {opt.label}
                  </button>
                );
              })}
            </div>
          )}

          {menuMode === "online" && (
            <div className="space-y-1.5 rounded-xl bg-[#0c141d]/78 p-2.5 backdrop-blur-md">
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="font-mono text-[9px] uppercase tracking-wider text-slate-400">
                    Nama Pembalap
                  </span>
                  <input
                    id="input-player-name"
                    type="text"
                    maxLength={18}
                    value={playerName}
                    onChange={(e) => setPlayerName(e.target.value)}
                    placeholder="RACER"
                    className="mt-0.5 h-8 w-full rounded-lg bg-slate-900/90 px-2.5 font-mono text-xs font-semibold uppercase text-white outline-none ring-1 ring-slate-700/80 focus:ring-[#00e5ff]"
                  />
                </label>
                <label className="block">
                  <span className="font-mono text-[9px] uppercase tracking-wider text-slate-400">
                    Kode Room (Opsional)
                  </span>
                  <div className="mt-0.5 flex gap-1">
                    <input
                      id="input-room-code"
                      type="text"
                      maxLength={24}
                      value={roomCode}
                      onChange={(e) => setRoomCode(e.target.value)}
                      placeholder="abc123..."
                      className="h-8 min-w-0 flex-1 rounded-lg bg-slate-900/90 px-2 font-mono text-xs text-white outline-none ring-1 ring-slate-700/80 focus:ring-[#00e5ff]"
                    />
                    <button
                      id="btn-join-room"
                      type="button"
                      disabled={isConnecting || !roomCode.trim()}
                      onClick={() => void joinRoomByCode(roomCode)}
                      title="Gabung room dengan kode"
                      className="inline-flex h-8 cursor-pointer items-center justify-center rounded-lg bg-slate-800 px-2 text-slate-100 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <LogIn className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </label>
              </div>
              {onlineError && (
                <p id="online-error-msg" className="font-mono text-[10px] leading-snug text-rose-300">
                  {onlineError}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Live 3-vehicle selector */}
        <div className="pointer-events-auto mt-3">
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Pilih kendaraan">
            {VEHICLE_CATALOG.map((v) => {
              const selected = v.id === selectedVehicleId;
              return (
                <button
                  key={v.id}
                  id={`btn-vehicle-${v.id}`}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => selectVehicle(v.id)}
                  className={`cursor-pointer rounded-xl px-3 py-2 text-left transition ${
                    selected
                      ? "bg-slate-100 text-[#0c141d]"
                      : "bg-[#0c141d]/75 text-slate-200 backdrop-blur-md hover:bg-[#162230]"
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: v.livery.primary }}
                    />
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: v.livery.accent }}
                    />
                  </div>
                  <p className="mt-1 truncate font-display text-sm font-bold italic uppercase">
                    {v.name}
                  </p>
                  <p
                    className={`truncate font-mono text-[10px] ${
                      selected ? "text-slate-600" : "text-slate-400"
                    }`}
                  >
                    {v.archetype}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="mt-2 space-y-1 rounded-xl bg-[#0c141d]/72 px-4 py-2.5 backdrop-blur-md">
            <StatBar label="SPD" value={activeVehicle.ratings.speed} />
            <StatBar label="ACC" value={activeVehicle.ratings.accel} />
            <StatBar label="HND" value={activeVehicle.ratings.handling} />
            <StatBar label="ARM" value={activeVehicle.ratings.armor} />
          </div>
        </div>

        <div className="pointer-events-auto mt-3.5 flex flex-wrap items-center gap-2.5">
          <button
            id="btn-start-drive"
            type="button"
            disabled={isConnecting}
            onClick={startRace}
            className={`inline-flex h-12 cursor-pointer items-center gap-2.5 rounded-xl px-6 font-display text-lg font-bold italic uppercase tracking-wider transition active:scale-[0.98] disabled:cursor-wait disabled:opacity-70 ${
              menuMode === "online"
                ? "bg-[#00e5ff] text-[#05151f] hover:bg-[#38ecff]"
                : "bg-[#ff8c1a] text-[#140d05] hover:bg-[#ffa03d]"
            }`}
          >
            {isConnecting ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : menuMode === "online" ? (
              <Globe className="h-5 w-5" />
            ) : (
              <Play className="h-5 w-5 fill-current" />
            )}
            {menuMode === "online"
              ? isConnecting
                ? "Menghubungkan..."
                : "Quick Match"
              : "Mulai Balapan"}
          </button>

          <button
            id="btn-sprint-status"
            type="button"
            onClick={toggleChecklistDrawer}
            className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-xl bg-[#0c141d]/75 px-4 font-sans text-sm font-medium text-slate-100 backdrop-blur-md transition hover:bg-[#162230]"
          >
            <SlidersHorizontal className="h-4 w-4 text-slate-300" />
            Kontrol &amp; Pengaturan
          </button>
        </div>
      </section>

      <footer className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-[10px] uppercase tracking-[0.18em] text-slate-300/85 sm:text-[11px]">
        <span>
          {menuMode === "online"
            ? "2–8 Pemain · Colyseus"
            : menuMode === "race"
              ? "8 Mobil · Combat"
              : "Time Trial · Solo"}
        </span>
        <span>{activeVehicle.name}</span>
        <span>Neon Canyon · {trackLengthKm} km</span>
        <span>
          {menuMode === "online"
            ? "30 Hz Server · 20 Hz Sync"
            : menuMode === "race"
              ? "3 Laps · 6 Pickup Zones"
              : "3 Laps · 4 Boost Pads"}
        </span>
      </footer>
    </main>
  );
}
