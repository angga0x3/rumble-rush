"use client";

import { useEffect, useRef, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { computeJoystickAxis } from "@rumble-rush/game-logic";
import { inputManager } from "@/game/engine/InputManager";

const PAD_SIZE = 128;
const KNOB_SIZE = 54;
const MAX_RADIUS = (PAD_SIZE - KNOB_SIZE) * 0.5;

/**
 * Analog virtual steering joystick for touchscreens.
 * Moves the knob via direct DOM transforms and writes straight to `inputManager`
 * so dragging triggers zero React re-renders.
 */
export function VirtualJoystick() {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);
  const activePointerRef = useRef<number | null>(null);

  const resetKnob = () => {
    activePointerRef.current = null;
    inputManager.setAnalogSteering(0, false);
    if (knobRef.current) {
      knobRef.current.style.transform = "translate3d(0px, 0px, 0px)";
      knobRef.current.style.backgroundColor = "rgba(241, 245, 249, 0.9)";
    }
  };

  useEffect(() => {
    return () => {
      inputManager.setAnalogSteering(0, false);
    };
  }, []);

  const updateFromPointer = (clientX: number, clientY: number) => {
    const base = baseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const out = computeJoystickAxis(clientX - cx, clientY - cy, MAX_RADIUS, 0.08);
    inputManager.setAnalogSteering(out.x, true);

    if (knobRef.current) {
      // Keep vertical visual travel subtle so it reads clearly as a racing steering stick
      const visualY = out.knobY * 0.28;
      knobRef.current.style.transform = `translate3d(${out.knobX.toFixed(1)}px, ${visualY.toFixed(
        1,
      )}px, 0px)`;
      knobRef.current.style.backgroundColor =
        Math.abs(out.x) > 0.12 ? "#ff8c1a" : "rgba(241, 245, 249, 0.95)";
    }
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (activePointerRef.current !== null) return;
    e.preventDefault();
    activePointerRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (activePointerRef.current !== e.pointerId) return;
    e.preventDefault();
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (activePointerRef.current !== e.pointerId) return;
    e.preventDefault();
    resetKnob();
  };

  return (
    <div
      ref={baseRef}
      id="touch-joystick"
      role="slider"
      aria-label="Joystick kemudi analog"
      aria-valuemin={-100}
      aria-valuemax={100}
      aria-valuenow={0}
      tabIndex={-1}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onLostPointerCapture={resetKnob}
      style={{ width: PAD_SIZE, height: PAD_SIZE }}
      className="relative flex touch-none select-none items-center justify-center rounded-full bg-[#0c141d]/75 backdrop-blur-md"
    >
      {/* Subtle horizontal rail track */}
      <div className="pointer-events-none absolute inset-x-4 h-1 rounded-full bg-slate-700/80" />
      <div className="pointer-events-none absolute h-3.5 w-0.5 rounded-full bg-slate-500/70" />
      <ChevronLeft className="pointer-events-none absolute left-2.5 h-4 w-4 text-slate-400/80" />
      <ChevronRight className="pointer-events-none absolute right-2.5 h-4 w-4 text-slate-400/80" />

      {/* Movable thumb knob */}
      <div
        ref={knobRef}
        id="touch-joystick-knob"
        style={{
          width: KNOB_SIZE,
          height: KNOB_SIZE,
          backgroundColor: "rgba(241, 245, 249, 0.9)",
        }}
        className="pointer-events-none rounded-full shadow-lg will-change-transform"
      />
    </div>
  );
}
