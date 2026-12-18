"use client";

import dynamic from "next/dynamic";
import { useGameStore } from "@/stores/useGameStore";
import { TitleOverlay } from "@/components/menu/TitleOverlay";
import { LobbyOverlay } from "@/components/lobby/LobbyOverlay";
import { SprintDrawer } from "@/components/menu/SprintDrawer";
import { GameHud } from "@/components/hud/GameHud";
import { ResultsOverlay } from "@/components/results/ResultsOverlay";

const GameCanvas = dynamic(
  () => import("@/game/scene/GameCanvas").then((mod) => mod.GameCanvas),
  { ssr: false },
);

/**
 * Top-level client shell coordinating the client-only WebGL/Rapier viewport
 * with the title overlay, online lobby, live arcade HUD, results screen, and settings drawer.
 */
export function RumbleRushApp() {
  const isSceneReady = useGameStore((s) => s.isSceneReady);

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-[#0c2436]">
      <GameCanvas />

      {!isSceneReady && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-[#0c2436] text-slate-100">
          <div className="h-1 w-16 overflow-hidden rounded-full bg-slate-800">
            <div className="h-full w-1/2 animate-pulse bg-[#ff8c1a]" />
          </div>
          <p className="mt-4 font-mono text-xs uppercase tracking-[0.28em] text-slate-300">
            Memuat Neon Canyon &middot; Babylon.js &amp; Rapier 3D
          </p>
        </div>
      )}

      <TitleOverlay />
      <LobbyOverlay />
      <GameHud />
      <ResultsOverlay />
      <SprintDrawer />
    </div>
  );
}
