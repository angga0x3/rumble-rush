"use client";

import type { PointerEvent, ReactNode } from "react";
import { ChevronLeft, ChevronRight, Eye, Flame } from "lucide-react";
import { WEAPONS } from "@rumble-rush/shared";
import { inputManager } from "@/game/engine/InputManager";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import { useShowTouchControls } from "@/hooks/useShowTouchControls";
import { useGameStore } from "@/stores/useGameStore";
import { VirtualJoystick } from "./VirtualJoystick";
import { GyroIndicator } from "./GyroIndicator";
import { WEAPON_ICONS } from "./WeaponSlot";

type Channel =
  | "throttleUp"
  | "throttleDown"
  | "steerLeft"
  | "steerRight"
  | "drift"
  | "boost"
  | "lookBack";

interface TouchPadProps {
  id: string;
  channel: Channel;
  label: string;
  className: string;
  children: ReactNode;
}

function TouchPad({ id, channel, label, className, children }: TouchPadProps) {
  const press = (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    inputManager.setTouch(channel, true);
  };
  const release = (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    inputManager.setTouch(channel, false);
  };

  return (
    <button
      id={id}
      type="button"
      aria-label={label}
      onPointerDown={press}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={() => inputManager.setTouch(channel, false)}
      className={`touch-none select-none active:scale-95 ${className}`}
    >
      {children}
    </button>
  );
}

/**
 * Responsive touch controls for phones, landscape devices, and wide tablets.
 * Supports three selectable steering modes (buttons, analog joystick, gyroscope),
 * optional auto-accelerate, and a dedicated Race-mode weapon trigger button.
 */
export function TouchControls() {
  const showTouch = useShowTouchControls();
  const soloMode = useGameStore((s) => s.soloMode);
  const isOnline = useGameStore((s) => s.isOnline);
  const mobileControls = useGameStore((s) => s.mobileControls);
  const weapon = useGameStore((s) => s.telemetry.weapon);
  const cooldown = useGameStore((s) => s.telemetry.weaponCooldown);
  const lockedTargetName = useGameStore((s) => s.telemetry.lockedTargetName);
  const isWrecked = useGameStore((s) => s.telemetry.isWrecked);

  if (!showTouch) {
    return null;
  }

  const weaponCfg = weapon ? WEAPONS[weapon] : null;
  const WeaponIcon = weapon ? WEAPON_ICONS[weapon] : null;
  const weaponReady = Boolean(weaponCfg && cooldown <= 0 && !isWrecked);

  return (
    <div
      id="touch-controls-root"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between p-4 sm:p-6"
    >
      {/* Left-hand steering module */}
      <div className="pointer-events-auto flex items-end">
        {mobileControls.steeringMode === "joystick" ? (
          <VirtualJoystick />
        ) : mobileControls.steeringMode === "gyro" ? (
          <GyroIndicator />
        ) : (
          <div className="flex items-center gap-3">
            <TouchPad
              id="touch-steer-left"
              channel="steerLeft"
              label="Belok kiri"
              className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#0c141d]/75 text-slate-100 backdrop-blur-md"
            >
              <ChevronLeft className="h-8 w-8" />
            </TouchPad>
            <TouchPad
              id="touch-steer-right"
              channel="steerRight"
              label="Belok kanan"
              className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#0c141d]/75 text-slate-100 backdrop-blur-md"
            >
              <ChevronRight className="h-8 w-8" />
            </TouchPad>
          </div>
        )}
      </div>

      {/* Right-hand pedals + drift / boost / weapon fire / mobile rear-view */}
      <div className="pointer-events-auto flex flex-col items-end gap-2.5">
        {soloMode === "race" && !isOnline && (
          <button
            id="touch-fire"
            type="button"
            disabled={!weaponReady}
            aria-label={weaponCfg ? `Tembak ${weaponCfg.label}` : "Slot senjata kosong"}
            onPointerDown={(e) => {
              e.preventDefault();
              simulationRuntime.usePlayerWeapon();
            }}
            className={`flex h-12 w-[136px] touch-none select-none items-center justify-center gap-2 rounded-xl px-3 font-display text-xs font-bold italic uppercase tracking-wider backdrop-blur-md transition active:scale-95 ${
              weaponReady
                ? "bg-[#0c141d]/90 text-white"
                : "bg-[#0c141d]/65 text-slate-500"
            }`}
            style={{
              boxShadow:
                weaponCfg && weaponReady
                  ? `inset 0 0 0 1.5px ${weaponCfg.color}`
                  : "inset 0 0 0 1px rgba(148,163,184,0.22)",
            }}
          >
            {weaponCfg && WeaponIcon ? (
              <>
                <WeaponIcon className="h-4 w-4 shrink-0" style={{ color: weaponCfg.color }} />
                <span className="truncate">
                  {cooldown > 0 ? `${cooldown.toFixed(1)}S` : weaponCfg.shortLabel}
                </span>
                {weapon === "missile" && lockedTargetName && (
                  <span className="h-2 w-2 shrink-0 rounded-full bg-rose-500" aria-hidden="true" />
                )}
              </>
            ) : (
              <span className="font-mono text-[10px] not-italic tracking-[0.18em]">
                {cooldown > 0 ? `CD ${cooldown.toFixed(1)}S` : "FIRE · EMPTY"}
              </span>
            )}
          </button>
        )}
        <div className="flex items-center gap-2">
          <TouchPad
            id="touch-look-back"
            channel="lookBack"
            label="Spion belakang"
            className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#0c141d]/75 text-slate-200 backdrop-blur-md sm:hidden"
          >
            <Eye className="h-4 w-4" />
          </TouchPad>
          <TouchPad
            id="touch-drift"
            channel="drift"
            label="Drift"
            className="flex h-12 w-16 items-center justify-center rounded-xl bg-[#0c141d]/75 font-mono text-xs font-semibold tracking-wider text-slate-200 backdrop-blur-md"
          >
            DRIFT
          </TouchPad>
          <TouchPad
            id="touch-boost"
            channel="boost"
            label="Nitro boost"
            className="flex h-12 w-16 items-center justify-center gap-1 rounded-xl bg-[#00e5ff]/85 font-mono text-xs font-bold tracking-wider text-[#08131d]"
          >
            <Flame className="h-4 w-4" />
            NOS
          </TouchPad>
        </div>
        <div className="flex items-center gap-2.5">
          <TouchPad
            id="touch-brake"
            channel="throttleDown"
            label="Rem atau mundur"
            className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#0c141d]/75 font-mono text-xs font-semibold tracking-wider text-rose-300 backdrop-blur-md"
          >
            REM
          </TouchPad>
          <TouchPad
            id="touch-gas"
            channel="throttleUp"
            label={mobileControls.autoAccelerate ? "Gas (Auto aktif)" : "Gas"}
            className={`flex h-20 w-20 items-center justify-center rounded-2xl font-display text-base font-bold italic tracking-wider ${
              mobileControls.autoAccelerate
                ? "bg-emerald-400/90 text-[#052014]"
                : "bg-[#ff8c1a] text-[#140d05]"
            }`}
          >
            {mobileControls.autoAccelerate ? "AUTO" : "GAS"}
          </TouchPad>
        </div>
      </div>
    </div>
  );
}
