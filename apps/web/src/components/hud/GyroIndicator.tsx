"use client";

import { useEffect, useRef } from "react";
import { Compass, RotateCcw } from "lucide-react";
import { gyroController } from "@/game/engine/GyroController";
import { useGameStore } from "@/stores/useGameStore";

/**
 * Compact live tilt-steering indicator and quick-calibrate trigger for Gyroscope mode.
 * Animates the bar directly inside requestAnimationFrame with zero React re-renders.
 */
export function GyroIndicator() {
  const permission = useGameStore((s) => s.gyroPermission);
  const enableGyroPermission = useGameStore((s) => s.enableGyroPermission);
  const calibrateGyro = useGameStore((s) => s.calibrateGyro);
  const setMobileSteeringMode = useGameStore((s) => s.setMobileSteeringMode);
  const needleRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (permission !== "granted") return;
    let rafId = 0;
    const tick = () => {
      const steer = gyroController.getCurrentSteering();
      if (needleRef.current) {
        // Map [-1, 1] across a 96px bar (+/- 48px)
        const px = steer * 48;
        needleRef.current.style.transform = `translate3d(${px.toFixed(1)}px, 0px, 0px)`;
        needleRef.current.style.backgroundColor =
          Math.abs(steer) > 0.08 ? "#00e5ff" : "#f8fafc";
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [permission]);

  if (permission === "granted") {
    return (
      <div
        id="touch-gyro-indicator"
        className="flex items-center gap-2 rounded-2xl bg-[#0c141d]/75 px-3 py-2.5 backdrop-blur-md"
      >
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-300">
            <Compass className="h-3.5 w-3.5 text-[#00e5ff]" />
            <span>Gyro</span>
          </div>
          <div className="relative flex h-2 w-28 items-center justify-center rounded-full bg-slate-800">
            <div className="h-3 w-0.5 rounded-full bg-slate-500" />
            <div
              ref={needleRef}
              id="touch-gyro-needle"
              className="absolute h-3 w-3 rounded-full bg-white will-change-transform"
            />
          </div>
        </div>
        <button
          id="btn-gyro-calibrate"
          type="button"
          onClick={calibrateGyro}
          title="Kalibrasi posisi tengah gyro"
          aria-label="Kalibrasi gyroscope"
          className="flex h-10 w-10 touch-none items-center justify-center rounded-xl bg-slate-800/90 text-slate-200 active:scale-95"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div
      id="touch-gyro-prompt"
      className="flex flex-col gap-2 rounded-2xl bg-[#0c141d]/82 px-3.5 py-2.5 backdrop-blur-md"
    >
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-amber-300">
        {permission === "denied"
          ? "Izin gyro ditolak"
          : permission === "unsupported"
            ? "Butuh HTTPS / sensor gyro"
            : "Aktifkan sensor gyro"}
      </p>
      <div className="flex items-center gap-2">
        {permission !== "unsupported" && (
          <button
            id="btn-gyro-enable"
            type="button"
            onClick={() => void enableGyroPermission()}
            className="h-9 touch-none rounded-lg bg-[#00e5ff] px-3 font-mono text-[11px] font-bold uppercase text-[#08131d]"
          >
            Aktifkan
          </button>
        )}
        <button
          id="btn-gyro-fallback"
          type="button"
          onClick={() => void setMobileSteeringMode("buttons")}
          className="h-9 touch-none rounded-lg bg-slate-800 px-3 font-mono text-[11px] font-medium text-slate-200"
        >
          Tombol
        </button>
      </div>
    </div>
  );
}
