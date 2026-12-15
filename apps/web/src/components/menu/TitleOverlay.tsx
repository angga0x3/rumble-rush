"use client";

import { Play, SlidersHorizontal, Trophy } from "lucide-react";
import { VEHICLE_CATALOG, getVehicleById } from "@rumble-rush/shared";
import { formatRaceTime } from "@rumble-rush/game-logic";
import { useGameStore } from "@/stores/useGameStore";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";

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
 * Full-bleed translucent title overlay with live 3-vehicle selector floating over Neon Canyon.
 */
export function TitleOverlay() {
  const phase = useGameStore((s) => s.phase);
  const selectedVehicleId = useGameStore((s) => s.selectedVehicleId);
  const personalBest = useGameStore((s) => s.personalBest);
  const selectVehicle = useGameStore((s) => s.selectVehicle);
  const startRace = useGameStore((s) => s.startRace);
  const toggleChecklistDrawer = useGameStore((s) => s.toggleChecklistDrawer);

  if (phase !== "menu") return null;

  const activeVehicle = getVehicleById(selectedVehicleId);
  const trackLengthKm = (simulationRuntime.track.totalLength / 1000).toFixed(2);

  return (
    <main className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between bg-gradient-to-r from-[#091520]/88 via-[#091520]/38 to-transparent p-6 sm:p-10 lg:p-14">
      <header className="flex items-center justify-between">
        <p className="font-mono text-xs font-medium uppercase tracking-[0.26em] text-amber-200/90">
          Sprint 2 · 3D Racing Engine
        </p>
        {personalBest.bestRaceMs !== null && (
          <div className="inline-flex items-center gap-2 rounded-lg bg-[#0c141d]/75 px-3 py-1.5 font-mono text-xs text-emerald-300 backdrop-blur-md">
            <Trophy className="h-3.5 w-3.5" />
            <span>PB {formatRaceTime(personalBest.bestRaceMs)}</span>
          </div>
        )}
      </header>

      <section className="max-w-md">
        <div className="mb-3 h-1 w-14 bg-[#ff8c1a]" aria-hidden="true" />
        <h1 className="font-display text-5xl leading-[0.92] font-bold italic uppercase tracking-tight text-white sm:text-7xl">
          Rumble Rush
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-200/90 sm:text-base">
          Pilih kendaraan dan uji <span className="font-semibold text-white">drift mini-turbo</span>,
          boost pad, serta time trial 3 lap di <span className="font-semibold text-white">Neon Canyon</span>.
        </p>

        {/* Live 3-vehicle selector */}
        <div className="pointer-events-auto mt-6">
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
                  className={`cursor-pointer rounded-xl px-3 py-2.5 text-left transition ${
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
                  <p className="mt-1.5 truncate font-display text-sm font-bold italic uppercase">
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

          <div className="mt-3 space-y-1.5 rounded-xl bg-[#0c141d]/72 px-4 py-3 backdrop-blur-md">
            <StatBar label="SPD" value={activeVehicle.ratings.speed} />
            <StatBar label="ACC" value={activeVehicle.ratings.accel} />
            <StatBar label="HND" value={activeVehicle.ratings.handling} />
            <StatBar label="ARM" value={activeVehicle.ratings.armor} />
          </div>
        </div>

        <div className="pointer-events-auto mt-6 flex flex-wrap items-center gap-3">
          <button
            id="btn-start-drive"
            type="button"
            onClick={startRace}
            className="inline-flex h-13 cursor-pointer items-center gap-2.5 rounded-xl bg-[#ff8c1a] px-7 font-display text-lg font-bold italic uppercase tracking-wider text-[#140d05] transition hover:bg-[#ffa03d] active:scale-[0.98]"
          >
            <Play className="h-5 w-5 fill-current" />
            Mulai Balapan
          </button>

          <button
            id="btn-sprint-status"
            type="button"
            onClick={toggleChecklistDrawer}
            className="inline-flex h-13 cursor-pointer items-center gap-2 rounded-xl bg-[#0c141d]/75 px-5 font-sans text-sm font-medium text-slate-100 backdrop-blur-md transition hover:bg-[#162230]"
          >
            <SlidersHorizontal className="h-4 w-4 text-slate-300" />
            Kontrol &amp; Pengaturan
          </button>
        </div>
      </section>

      <footer className="flex flex-wrap items-center gap-x-6 gap-y-1.5 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-300/85">
        <span>{activeVehicle.name}</span>
        <span>Neon Canyon · {trackLengthKm} km</span>
        <span>3 Laps · 4 Boost Pads</span>
        <span>WASD / Space / Touch</span>
      </footer>
    </main>
  );
}
