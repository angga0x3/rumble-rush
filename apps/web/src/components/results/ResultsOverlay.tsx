"use client";

import { Flag, Home, RotateCcw, Trophy } from "lucide-react";
import { getVehicleById } from "@rumble-rush/shared";
import { formatOrdinal, formatRaceTime } from "@rumble-rush/game-logic";
import { useGameStore } from "@/stores/useGameStore";

const DIFFICULTY_LABELS = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
} as const;

/**
 * Post-race summary screen showing P1-P8 standings and podium rank in Race mode,
 * or 3-lap split breakdown in Time Trial mode.
 */
export function ResultsOverlay() {
  const phase = useGameStore((s) => s.phase);
  const summary = useGameStore((s) => s.raceSummary);
  const restartRace = useGameStore((s) => s.restartRace);
  const returnToMenu = useGameStore((s) => s.returnToMenu);

  if (phase !== "finished" || !summary) return null;

  const vehicle = getVehicleById(summary.vehicleId);
  const isRace = summary.soloMode === "race";
  const podiumColor =
    summary.finalPosition === 1
      ? "text-[#facc15]"
      : summary.finalPosition === 2
        ? "text-slate-200"
        : summary.finalPosition === 3
          ? "text-amber-500"
          : "text-white";

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#091520]/70 p-4 backdrop-blur-sm sm:p-6">
      <section
        aria-label="Hasil Balapan"
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-[#0c141d]/95 p-6 text-slate-100 shadow-2xl sm:p-7"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.22em] text-amber-300 sm:text-xs">
            <Flag className="h-4 w-4" />
            <span>
              {summary.isOnline
                ? "Neon Canyon · Online Race"
                : isRace
                  ? `Neon Canyon · Race (${DIFFICULTY_LABELS[summary.difficulty]})`
                  : "Neon Canyon · Time Trial"}
            </span>
          </div>
          {summary.isNewBestRace && (
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              <Trophy className="h-3 w-3" />
              Rekor Baru
            </span>
          )}
        </div>

        {isRace ? (
          <>
            <h2
              id="results-position"
              className={`mt-2 font-display text-5xl leading-none font-bold italic uppercase tracking-tight ${podiumColor}`}
            >
              {formatOrdinal(summary.finalPosition)} PLACE
            </h2>
            <p className="mt-1.5 font-mono text-xs text-slate-400">
              <span className="text-slate-100">{formatRaceTime(summary.totalTimeMs)}</span> ·{" "}
              {vehicle.name} · Best{" "}
              <span className="text-emerald-300">{formatRaceTime(summary.bestLapMs)}</span> ·{" "}
              {summary.takedowns} K.O. · {summary.hitsLanded} Hit · {summary.wrecks} Wreck
            </p>

            <ol className="mt-4 space-y-1.5" aria-label="Klasemen akhir balapan">
              {summary.standings.map((row) => {
                const rowVehicle = getVehicleById(row.vehicleId).name.split(" ")[0] ?? row.vehicleId;
                const timeLabel =
                  row.finishTimeMs !== null
                    ? `${row.estimated ? "~" : ""}${formatRaceTime(row.finishTimeMs)}`
                    : "DNF";
                return (
                  <li
                    key={row.id}
                    className={`flex items-center justify-between gap-3 rounded-lg px-3 py-2 font-mono text-xs tabular-nums ${
                      row.isPlayer
                        ? "bg-[#ff8c1a]/20 text-white ring-1 ring-[#ff8c1a]/60"
                        : "bg-slate-900/75 text-slate-200"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`w-6 font-display text-sm font-bold italic ${
                          row.position === 1
                            ? "text-[#facc15]"
                            : row.position === 2
                              ? "text-slate-200"
                              : row.position === 3
                                ? "text-amber-500"
                                : "text-slate-400"
                        }`}
                      >
                        P{row.position}
                      </span>
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: row.accentColor }}
                      />
                      <span className="truncate font-semibold">
                        {row.name}
                        {row.isPlayer ? " (Kamu)" : ""}
                      </span>
                      <span className="hidden text-[10px] text-slate-400 sm:inline">
                        {rowVehicle}
                      </span>
                      {row.takedowns > 0 && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                          {row.takedowns} K.O.
                        </span>
                      )}
                    </div>
                    <span className={row.estimated ? "text-slate-400" : "font-semibold"}>
                      {timeLabel}
                    </span>
                  </li>
                );
              })}
            </ol>

            {summary.lapTimesMs.length > 0 && (
              <div className="mt-3 grid grid-cols-3 gap-2">
                {summary.lapTimesMs.map((ms, idx) => {
                  const isFastest = ms === summary.bestLapMs;
                  return (
                    <div
                      key={`lap-${idx}`}
                      className="rounded-lg bg-slate-900/65 px-2.5 py-2 text-center font-mono text-[11px] tabular-nums"
                    >
                      <p className="text-[10px] text-slate-400">Lap {idx + 1}</p>
                      <p className={isFastest ? "font-bold text-emerald-300" : "text-slate-200"}>
                        {formatRaceTime(ms)}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <>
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
          </>
        )}

        <div className="mt-6 flex items-center gap-3">
          <button
            id="btn-race-again"
            type="button"
            onClick={restartRace}
            className="inline-flex h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#ff8c1a] font-display text-base font-bold italic uppercase tracking-wider text-[#140d05] transition hover:bg-[#ffa03d]"
          >
            <RotateCcw className="h-4 w-4" />
            {summary.isOnline ? "Quick Match Lagi" : "Balapan Lagi"}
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
