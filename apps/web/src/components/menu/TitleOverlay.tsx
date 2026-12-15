"use client";

import { Play, SlidersHorizontal, Timer, Trophy, Users } from "lucide-react";
import {
  VEHICLE_CATALOG,
  getVehicleById,
  type AiDifficulty,
  type SoloMode,
} from "@rumble-rush/shared";
import { formatOrdinal, formatRaceTime } from "@rumble-rush/game-logic";
import { useGameStore } from "@/stores/useGameStore";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";

const MODE_OPTIONS: ReadonlyArray<{ id: SoloMode; label: string; icon: typeof Users }> = [
  { id: "race", label: "Race · 8 Mobil", icon: Users },
  { id: "time-trial", label: "Time Trial", icon: Timer },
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
 * Full-bleed translucent title overlay with mode/difficulty selectors and live 3-vehicle
 * showcase floating over Neon Canyon.
 */
export function TitleOverlay() {
  const phase = useGameStore((s) => s.phase);
  const soloMode = useGameStore((s) => s.soloMode);
  const difficulty = useGameStore((s) => s.difficulty);
  const selectedVehicleId = useGameStore((s) => s.selectedVehicleId);
  const personalBest = useGameStore((s) => s.personalBest);
  const setSoloMode = useGameStore((s) => s.setSoloMode);
  const setDifficulty = useGameStore((s) => s.setDifficulty);
  const selectVehicle = useGameStore((s) => s.selectVehicle);
  const startRace = useGameStore((s) => s.startRace);
  const toggleChecklistDrawer = useGameStore((s) => s.toggleChecklistDrawer);

  if (phase !== "menu") return null;

  const activeVehicle = getVehicleById(selectedVehicleId);
  const trackLengthKm = (simulationRuntime.track.totalLength / 1000).toFixed(2);
  const hasRecord = personalBest.bestRaceMs !== null || personalBest.bestPosition !== null;

  return (
    <main className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between bg-gradient-to-r from-[#091520]/88 via-[#091520]/40 to-transparent p-5 sm:p-8 lg:px-12 lg:py-9">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-[11px] font-medium uppercase tracking-[0.24em] text-amber-200/90 sm:text-xs">
          Sprint 4 · Combat System
        </p>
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
      </header>

      <section className="my-auto max-w-md py-3">
        <div className="mb-2.5 h-1 w-14 bg-[#ff8c1a]" aria-hidden="true" />
        <h1 className="font-display text-5xl leading-[0.9] font-bold italic uppercase tracking-tight text-white sm:text-6xl lg:text-7xl">
          Rumble Rush
        </h1>
        <p className="mt-2.5 text-sm leading-snug text-slate-200/90 sm:text-[15px]">
          Hadapi <span className="font-semibold text-white">7 lawan AI</span> dengan{" "}
          <span className="font-semibold text-white">Missile, Mine, Nitro &amp; Shield</span>, atau
          kejar rekor time trial 3 lap di <span className="font-semibold text-white">Neon Canyon</span>.
        </p>

        {/* Mode & AI difficulty controls */}
        <div className="pointer-events-auto mt-4 space-y-2">
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Pilih mode balapan">
            {MODE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = soloMode === opt.id;
              return (
                <button
                  key={opt.id}
                  id={`btn-mode-${opt.id}`}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setSoloMode(opt.id)}
                  className={`inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl px-3 font-mono text-xs font-semibold transition ${
                    active
                      ? "bg-[#ff8c1a] text-[#140d05]"
                      : "bg-[#0c141d]/75 text-slate-200 backdrop-blur-md hover:bg-[#162230]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          {soloMode === "race" && (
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
        </div>

        {/* Live 3-vehicle selector */}
        <div className="pointer-events-auto mt-3.5">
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

          <div className="mt-2.5 space-y-1.5 rounded-xl bg-[#0c141d]/72 px-4 py-2.5 backdrop-blur-md">
            <StatBar label="SPD" value={activeVehicle.ratings.speed} />
            <StatBar label="ACC" value={activeVehicle.ratings.accel} />
            <StatBar label="HND" value={activeVehicle.ratings.handling} />
            <StatBar label="ARM" value={activeVehicle.ratings.armor} />
          </div>
        </div>

        <div className="pointer-events-auto mt-4 flex flex-wrap items-center gap-2.5">
          <button
            id="btn-start-drive"
            type="button"
            onClick={startRace}
            className="inline-flex h-12 cursor-pointer items-center gap-2.5 rounded-xl bg-[#ff8c1a] px-6 font-display text-lg font-bold italic uppercase tracking-wider text-[#140d05] transition hover:bg-[#ffa03d] active:scale-[0.98]"
          >
            <Play className="h-5 w-5 fill-current" />
            Mulai Balapan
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
        <span>{soloMode === "race" ? "8 Mobil · Combat" : "Time Trial · Solo"}</span>
        <span>{activeVehicle.name}</span>
        <span>Neon Canyon · {trackLengthKm} km</span>
        <span>{soloMode === "race" ? "3 Laps · 6 Pickup Zones" : "3 Laps · 4 Boost Pads"}</span>
      </footer>
    </main>
  );
}
