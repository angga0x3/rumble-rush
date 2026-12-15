"use client";

import { Flag, Home, RotateCcw, Trophy } from "lucide-react";
import { getVehicleById } from "@rumble-rush/shared";
import { formatRaceTime } from "@rumble-rush/game-logic";
import { useGameStore } from "@/stores/useGameStore";

/**
 * Post-race summary screen shown upon completing 3 laps in Neon Canyon Time Trial.
 */
export function ResultsOverlay() {
  const phase = useGameStore((s) => s.phase);
  const summary = useGameStore((s) => s.raceSummary);
  const restartRace = useGameStore((s) => s.restartRace);
  const returnToMenu = useGameStore((s) => s.returnToMenu);

  if (phase !== "finished" || !summary) return null;

  const vehicle = getVehicleById(summary.vehicleId);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#091520]/70 p-6 backdrop-blur-sm">
      <section
        aria-label="Hasil Balapan"
        className="w-full max-w-md rounded-2xl bg-[#0c141d]/95 p-7 text-slate-100 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <div className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.24em] text-amber-300">
            <Flag className="h-4 w-4" />
            <span>Neon Canyon · Finish</span>
          </div>
          {summary.isNewBestRace && (
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              <Trophy className="h-3 w-3" />
              Rekor Baru
            </span>
          )}
        </div>

        <h2 className="mt-2 font-display text-5xl leading-none font-bold italic tabular-nums text-white">
          {formatRaceTime(summary.totalTimeMs)}
        </h2>
        <p className="mt-1.5 font-mono text-xs text-slate-400">
          {vehicle.name} · Best Lap{" "}
          <span className="text-emerald-300">{formatRaceTime(summary.bestLapMs)}</span>
        </p>

        <ol className="mt-6 space-y-2">
          {summary.lapTimesMs.map((ms, idx) => {
            const isFastest = ms === summary.bestLapMs;
            return (
              <li
                key={`lap-${idx}`}
                className="flex items-center justify-between rounded-xl bg-slate-900/80 px-4 py-2.5 font-mono text-sm tabular-nums"
              >
                <span className="text-slate-400">Lap {idx + 1}</span>
                <span className={isFastest ? "font-bold text-emerald-300" : "text-slate-100"}>
                  {formatRaceTime(ms)}
                </span>
              </li>
            );
          })}
        </ol>

        <div className="mt-7 flex items-center gap-3">
          <button
            id="btn-race-again"
            type="button"
            onClick={restartRace}
            className="inline-flex h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#ff8c1a] font-display text-base font-bold italic uppercase tracking-wider text-[#140d05] transition hover:bg-[#ffa03d]"
          >
            <RotateCcw className="h-4 w-4" />
            Balapan Lagi
          </button>
          <button
            id="btn-results-menu"
            type="button"
            onClick={returnToMenu}
            className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-slate-800 px-5 font-sans text-sm font-medium text-slate-100 transition hover:bg-slate-700"
          >
            <Home className="h-4 w-4" />
            Menu
          </button>
        </div>
      </section>
    </div>
  );
}
