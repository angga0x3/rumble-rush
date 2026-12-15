"use client";

import type { PointerEvent, ReactNode } from "react";
import { ChevronLeft, ChevronRight, Eye, Flame } from "lucide-react";
import { inputManager } from "@/game/engine/InputManager";
import { useShowTouchControls } from "@/hooks/useShowTouchControls";
import { useGameStore } from "@/stores/useGameStore";
import { VirtualJoystick } from "./VirtualJoystick";
import { GyroIndicator } from "./GyroIndicator";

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
 * Supports three selectable steering modes (buttons, analog joystick, gyroscope)
 * and optional auto-accelerate without triggering per-frame React re-renders.
 */
export function TouchControls() {
  const showTouch = useShowTouchControls();
  const mobileControls = useGameStore((s) => s.mobileControls);

  if (!showTouch) {
    return null;
  }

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

      {/* Right-hand pedals + drift / boost / mobile rear-view */}
      <div className="pointer-events-auto flex flex-col items-end gap-2.5">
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
