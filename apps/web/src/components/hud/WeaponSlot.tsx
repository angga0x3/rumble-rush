"use client";

import { Bomb, Crosshair, Shield, Zap } from "lucide-react";
import { WEAPONS, type WeaponType } from "@rumble-rush/shared";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import { useGameStore } from "@/stores/useGameStore";

export const WEAPON_ICONS: Record<WeaponType, typeof Crosshair> = {
  missile: Crosshair,
  mine: Bomb,
  nitro: Zap,
  shield: Shield,
};

/**
 * Compact desktop weapon slot card anchored beside the speedometer in Race mode.
 * Shows the held power-up, cooldown progress, active Shield/Surge timers,
 * and live missile target lock-on indicator.
 */
export function WeaponSlot() {
  const soloMode = useGameStore((s) => s.soloMode);
  const isOnline = useGameStore((s) => s.isOnline);
  const phase = useGameStore((s) => s.phase);
  const weapon = useGameStore((s) => s.telemetry.weapon);
  const cooldown = useGameStore((s) => s.telemetry.weaponCooldown);
  const cooldownMax = useGameStore((s) => s.telemetry.weaponCooldownMax);
  const shieldRemaining = useGameStore((s) => s.telemetry.shieldRemaining);
  const nitroSurgeRemaining = useGameStore((s) => s.telemetry.nitroSurgeRemaining);
  const lockedTargetName = useGameStore((s) => s.telemetry.lockedTargetName);
  const lockedTargetDistance = useGameStore((s) => s.telemetry.lockedTargetDistance);
  const isWrecked = useGameStore((s) => s.telemetry.isWrecked);

  if (isOnline || soloMode !== "race" || (phase !== "racing" && phase !== "countdown")) return null;

  const cfg = weapon ? WEAPONS[weapon] : null;
  const Icon = weapon ? WEAPON_ICONS[weapon] : null;
  const ready = Boolean(cfg && cooldown <= 0 && !isWrecked && phase === "racing");
  const cooldownPct =
    cooldown > 0 && cooldownMax > 0 ? Math.min(100, (cooldown / cooldownMax) * 100) : 0;

  return (
    <div className="pointer-events-none flex flex-col items-end gap-1.5">
      {weapon === "missile" && lockedTargetName && (
        <div
          id="hud-lock-target"
          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-950/90 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-rose-200 ring-1 ring-rose-500/75 backdrop-blur-md"
        >
          <Crosshair className="h-3 w-3 text-rose-400" />
          <span>
            LOCK {lockedTargetName} · {lockedTargetDistance}M
          </span>
        </div>
      )}

      {(shieldRemaining > 0 || nitroSurgeRemaining > 0) && (
        <div className="flex items-center gap-1.5">
          {shieldRemaining > 0 && (
            <div
              id="hud-shield-timer"
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-950/85 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-300 ring-1 ring-emerald-400/60 backdrop-blur-md tabular-nums"
            >
              <Shield className="h-3 w-3" />
              <span>{shieldRemaining.toFixed(1)}S</span>
            </div>
          )}
          {nitroSurgeRemaining > 0 && (
            <div
              id="hud-surge-timer"
              className="inline-flex items-center gap-1 rounded-lg bg-cyan-950/85 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-[#00e5ff] ring-1 ring-[#00e5ff]/60 backdrop-blur-md tabular-nums"
            >
              <Zap className="h-3 w-3" />
              <span>{nitroSurgeRemaining.toFixed(1)}S</span>
            </div>
          )}
        </div>
      )}

      <button
        id="btn-use-weapon"
        type="button"
        disabled={!ready}
        onClick={() => {
          simulationRuntime.usePlayerWeapon();
        }}
        aria-label={cfg ? `Gunakan ${cfg.label} (E)` : "Slot senjata kosong"}
        className={`pointer-events-auto relative flex h-[88px] w-28 flex-col items-center justify-center overflow-hidden rounded-xl backdrop-blur-md transition ${
          ready
            ? "cursor-pointer bg-[#0c141d]/88 text-white hover:scale-[1.03] active:scale-[0.97]"
            : "cursor-default bg-[#0c141d]/70 text-slate-400"
        }`}
        style={
          cfg
            ? {
                boxShadow: ready ? `inset 0 0 0 1.5px ${cfg.color}` : "inset 0 0 0 1px rgba(148,163,184,0.25)",
              }
            : { boxShadow: "inset 0 0 0 1px rgba(148,163,184,0.2)" }
        }
      >
        {cooldownPct > 0 && (
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 bg-slate-950/75 transition-[height] duration-75"
            style={{ height: `${cooldownPct}%` }}
          />
        )}

        <div className="relative z-10 flex flex-col items-center gap-1">
          {cfg && Icon ? (
            <>
              <Icon className="h-7 w-7" style={{ color: cfg.color }} />
              <span
                id="hud-weapon-label"
                className="font-display text-xs font-bold italic uppercase tracking-wider text-white"
              >
                {cfg.shortLabel}
              </span>
              <span className="font-mono text-[9px] tracking-[0.18em] text-slate-300 tabular-nums">
                {cooldown > 0 ? `${cooldown.toFixed(1)}S` : "KEY E"}
              </span>
            </>
          ) : (
            <>
              <div className="h-6 w-6 rounded-md border border-dashed border-slate-600" />
              <span
                id="hud-weapon-label"
                className="font-mono text-[10px] uppercase tracking-[0.18em] text-slate-500"
              >
                {cooldown > 0 ? `${cooldown.toFixed(1)}S` : "EMPTY"}
              </span>
            </>
          )}
        </div>
      </button>
    </div>
  );
}
