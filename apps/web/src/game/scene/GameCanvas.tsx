"use client";

import { Component, Suspense, useEffect, type ErrorInfo, type ReactNode } from "react";
import { Canvas } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import { Physics } from "@react-three/rapier";
import * as THREE from "three";
import { PHYSICS_CONFIG, WEAPONS } from "@rumble-rush/shared";
import { formatRaceTime } from "@rumble-rush/game-logic";
import { inputManager } from "@/game/engine/InputManager";
import { gyroController } from "@/game/engine/GyroController";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import { NeonCanyonScene } from "@/game/tracks/NeonCanyonScene";
import { TestVehicle } from "@/game/vehicles/TestVehicle";
import { AiRacers } from "@/game/vehicles/AiRacers";
import { RemoteRacers } from "@/game/vehicles/RemoteRacers";
import { CombatArena } from "@/game/combat/CombatArena";
import { VehicleVfx } from "@/game/effects/VehicleVfx";
import { ThirdPersonCamera } from "@/game/camera/ThirdPersonCamera";
import { multiplayerClient } from "@/multiplayer/MultiplayerClient";
import { useGameStore } from "@/stores/useGameStore";

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class CanvasErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { hasError: false, message: "" };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || "WebGL initialization failed." };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[GameCanvas] Runtime error:", error, info.componentStack);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center bg-[#0d1822] px-6 text-center text-slate-100">
          <p className="font-mono text-xs uppercase tracking-[0.25em] text-amber-400">
            WebGL Renderer Unavailable
          </p>
          <p className="mt-2 max-w-md text-sm text-slate-300">{this.state.message}</p>
        </div>
      );
    }
    return this.props.children;
  }
}

function SceneWorld() {
  const showPhysicsDebug = useGameStore((s) => s.showPhysicsDebug);

  return (
    <>
      <Environment resolution={64} frames={1}>
        <Lightformer
          form="rect"
          intensity={2.1}
          color="#ffd4a0"
          position={[0, 7, -24]}
          scale={[48, 14, 1]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="ring"
          intensity={1.2}
          color="#6ad0e6"
          position={[0, 16, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={28}
        />
        <Lightformer
          form="rect"
          intensity={0.95}
          color="#bce4f2"
          position={[18, 6, 20]}
          scale={[26, 8, 1]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={0.85}
          color="#ffaa6b"
          position={[-20, 4, -8]}
          scale={[24, 6, 1]}
          target={[0, 0, 0]}
        />
      </Environment>

      <Physics
        gravity={[0, PHYSICS_CONFIG.gravity, 0]}
        timeStep={PHYSICS_CONFIG.fixedTimeStep}
        debug={showPhysicsDebug}
      >
        <NeonCanyonScene />
        <TestVehicle />
        <AiRacers />
      </Physics>

      <RemoteRacers />
      <CombatArena />
      <VehicleVfx />
      <ThirdPersonCamera />
    </>
  );
}

/**
 * Root 3D viewport component wrapping React Three Fiber, Drei, Rapier 3D, and pooled VFX.
 * Bridges the standalone `inputManager`, `simulationRuntime`, and Colyseus `multiplayerClient`.
 */
export function GameCanvas() {
  const phase = useGameStore((s) => s.phase);
  const quality = useGameStore((s) => s.quality);

  useEffect(() => {
    const timers = new Set<number>();
    const schedule = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
    };

    const flash = (
      title: string,
      tone: "cyan" | "amber" | "emerald" | "rose",
      subtitle?: string,
      ms = 1100,
    ) => {
      const store = useGameStore.getState();
      store.pushBannerFlash(title, tone, subtitle);
      const currentId = useGameStore.getState().bannerFlash?.id;
      if (currentId !== undefined) {
        schedule(() => useGameStore.getState().clearBannerFlash(currentId), ms);
      }
    };

    let onlineLapTimes: number[] = [];

    useGameStore.getState().hydrateRecords();

    inputManager.setHandlers({
      onRespawnCheckpoint: () => {
        if (!simulationRuntime.isOnline) {
          simulationRuntime.requestRespawnAtCheckpoint();
        }
      },
      onRestartRace: () => {
        if (!useGameStore.getState().isOnline) {
          useGameStore.getState().restartRace();
        }
      },
      onCycleCamera: () => useGameStore.getState().cycleCameraMode(),
      onToggleDebug: () => useGameStore.getState().togglePhysicsDebug(),
      onToggleMenu: () => useGameStore.getState().toggleMenu(),
      onUseWeapon: () => {
        if (!simulationRuntime.isOnline) {
          simulationRuntime.usePlayerWeapon();
        }
      },
    });
    const detachInput = inputManager.attach(window);
    const unsubHud = simulationRuntime.subscribeHud((snapshot) => {
      useGameStore.getState().setTelemetry(snapshot);
    });

    simulationRuntime.setOnlineInputSender((msg) => {
      multiplayerClient.sendInput(msg);
    });

    multiplayerClient.setCallbacks({
      onLobbyState: (lobby, sessionId) => {
        if (lobby.raceState === "countdown") {
          onlineLapTimes = [];
        }
        useGameStore.getState().setOnlineLobbyState(lobby, sessionId);
      },
      onSnapshot: (snapshot, sessionId, receivedAtMs) => {
        const res = simulationRuntime.applyOnlineSnapshot(snapshot, sessionId, receivedAtMs);
        if (res.rosterChanged) {
          useGameStore.getState().setRemoteRoster(res.roster);
        }
        const store = useGameStore.getState();
        if (store.isOnline && snapshot.raceState === "countdown" && store.phase !== "countdown") {
          store.setPhase("countdown");
        } else if (store.isOnline && snapshot.raceState === "racing" && store.phase !== "racing") {
          store.setPhase("racing");
        }
      },
      onRaceEvent: (ev, sessionId) => {
        const store = useGameStore.getState();
        switch (ev.type) {
          case "COUNTDOWN_TICK":
            if (ev.value > 0) {
              store.setPhase("countdown");
              store.setCountdownBanner(String(ev.value));
            } else {
              store.setCountdownBanner("GO!");
              schedule(() => useGameStore.getState().setCountdownBanner(null), 850);
            }
            break;
          case "RACE_START":
            store.setPhase("racing");
            break;
          case "CHECKPOINT":
            if (ev.sessionId === sessionId) {
              flash(
                `CP ${String(ev.index).padStart(2, "0")}/${String(ev.total).padStart(2, "0")}`,
                "cyan",
                formatRaceTime(ev.lapTimeMs),
                950,
              );
            }
            break;
          case "LAP_COMPLETE":
            if (ev.sessionId === sessionId) {
              onlineLapTimes = [...onlineLapTimes, ev.lapTimeMs];
              const nextLap = ev.completedLap + 1;
              if (ev.completedLap < simulationRuntime.totalLaps) {
                flash(
                  nextLap === simulationRuntime.totalLaps
                    ? "FINAL LAP!"
                    : `LAP ${nextLap}/${simulationRuntime.totalLaps}`,
                  ev.isBest ? "emerald" : "amber",
                  `Lap ${ev.completedLap}: ${formatRaceTime(ev.lapTimeMs)}`,
                  1900,
                );
              }
            }
            break;
          case "BOOST_PAD":
            if (ev.sessionId === sessionId) {
              flash("BOOST PAD", "cyan", undefined, 650);
            }
            break;
          case "RACE_FINISH": {
            const standings = ev.standings.map((row) => ({
              ...row,
              isPlayer: row.id === sessionId,
            }));
            const me = standings.find((r) => r.isPlayer);
            const totalTimeMs = me?.finishTimeMs ?? ev.totalTimeMs;
            const bestLapMs =
              onlineLapTimes.length > 0 ? Math.min(...onlineLapTimes) : totalTimeMs;
            store.setRaceSummary({
              trackId: simulationRuntime.track.id,
              soloMode: "race",
              isOnline: true,
              difficulty: "medium",
              vehicleId: store.selectedVehicleId,
              finalPosition: me?.position ?? standings.length,
              totalRacers: standings.length,
              totalTimeMs,
              bestLapMs,
              lapTimesMs: onlineLapTimes,
              wrecks: me?.wrecks ?? 0,
              hitsLanded: 0,
              takedowns: me?.takedowns ?? 0,
              standings,
              isNewBestRace: false,
              isNewBestLap: false,
              finishedAtIso: new Date().toISOString(),
            });
            store.setPhase("finished");
            break;
          }
          case "ROOM_NOTICE":
            flash("INFO ROOM", "amber", ev.message, 1500);
            break;
          default:
            break;
        }
      },
      onPing: (rttMs) => {
        useGameStore.getState().setPingMs(rttMs);
      },
      onDisconnected: (_code, reason) => {
        useGameStore.getState().handleOnlineDisconnected(reason);
      },
    });

    const unsubEvents = simulationRuntime.subscribeEvents((event) => {
      const store = useGameStore.getState();
      switch (event.type) {
        case "COUNTDOWN_TICK":
          if (event.value > 0) {
            store.setCountdownBanner(String(event.value));
          } else {
            store.setCountdownBanner("GO!");
            schedule(() => useGameStore.getState().setCountdownBanner(null), 850);
          }
          break;
        case "RACE_START":
          store.setPhase("racing");
          break;
        case "CHECKPOINT":
          flash(
            `CP ${String(event.index).padStart(2, "0")}/${String(event.total).padStart(2, "0")}`,
            "cyan",
            formatRaceTime(event.lapTimeMs),
            950,
          );
          break;
        case "LAP_COMPLETE": {
          const nextLap = event.completedLap + 1;
          const isFinal = nextLap === simulationRuntime.totalLaps;
          if (event.completedLap < simulationRuntime.totalLaps) {
            flash(
              isFinal ? "FINAL LAP!" : `LAP ${nextLap}/${simulationRuntime.totalLaps}`,
              event.isBest ? "emerald" : "amber",
              `Lap ${event.completedLap}: ${formatRaceTime(event.lapTimeMs)}`,
              1900,
            );
          }
          break;
        }
        case "BOOST_PAD":
          flash("BOOST PAD", "cyan", undefined, 650);
          break;
        case "MINI_TURBO":
          flash(
            event.tier === 2 ? "SUPER TURBO!" : "MINI TURBO",
            event.tier === 2 ? "cyan" : "amber",
            undefined,
            700,
          );
          break;
        case "PICKUP_COLLECTED":
          if (event.isPlayer) {
            const cfg = WEAPONS[event.weapon];
            const tone =
              event.weapon === "missile"
                ? "rose"
                : event.weapon === "mine"
                  ? "amber"
                  : event.weapon === "shield"
                    ? "emerald"
                    : "cyan";
            flash(cfg.label.toUpperCase(), tone, "Tekan E / FIRE", 1050);
          }
          break;
        case "WEAPON_USED":
          if (event.isPlayer) {
            if (event.weapon === "nitro") {
              flash("NITRO SURGE!", "cyan", "3.0s Overdrive", 900);
            } else if (event.weapon === "shield") {
              flash("AEGIS SHIELD", "emerald", "Proteksi 5.0s", 900);
            }
          }
          break;
        case "WEAPON_HIT":
          if (event.victimIsPlayer) {
            if (event.blockedByShield) {
              flash(
                "SHIELD BLOCKED!",
                "emerald",
                `${event.weapon === "missile" ? "Misil" : "Ranjau"} ${event.attackerName}`,
                1100,
              );
            } else {
              store.setDamageFlashActive(true);
              schedule(() => useGameStore.getState().setDamageFlashActive(false), 320);
              flash(
                event.weapon === "missile" ? "KENA MISIL!" : "KENA RANJAU!",
                "rose",
                `Dari ${event.attackerName}`,
                1150,
              );
            }
          } else if (event.attackerIsPlayer) {
            flash(
              event.blockedByShield ? "DITANGKIS!" : "TARGET HIT!",
              event.blockedByShield ? "amber" : "cyan",
              event.victimName,
              1000,
            );
          }
          break;
        case "PLAYER_DAMAGED":
          store.setDamageFlashActive(true);
          schedule(() => useGameStore.getState().setDamageFlashActive(false), 260);
          break;
        case "RACER_WRECKED":
          if (event.isPlayer) {
            flash("KENDARAAN HANCUR", "rose", "Respawn otomatis...", 2100);
          } else if (event.byPlayer) {
            flash("TAKEDOWN!", "amber", `${event.name} K.O.`, 1400);
          }
          break;
        case "RACE_FINISH":
          store.setRaceSummary(event.summary);
          store.setPhase("finished");
          break;
        default:
          break;
      }
    });

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      detachInput();
      gyroController.detach();
      simulationRuntime.setOnlineInputSender(null);
      multiplayerClient.setCallbacks(null);
      unsubHud();
      unsubEvents();
    };
  }, []);

  useEffect(() => {
    inputManager.setEnabled(phase === "racing" || phase === "countdown");
  }, [phase]);

  const dpr: [number, number] = quality === "high" ? [1, 2] : quality === "medium" ? [1, 1.5] : [1, 1];

  return (
    <CanvasErrorBoundary>
      <div className="fixed inset-0 h-dvh w-screen overflow-hidden bg-[#0c2436]">
        <Canvas
          shadows={quality !== "low"}
          dpr={dpr}
          camera={{ position: [5, 2.2, 16], fov: 44, near: 0.5, far: 1600 }}
          gl={{
            antialias: quality !== "low",
            powerPreference: "high-performance",
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.06,
          }}
          aria-label="Rumble Rush 3D Neon Canyon Viewport"
        >
          <Suspense fallback={null}>
            <SceneWorld />
          </Suspense>
        </Canvas>
      </div>
    </CanvasErrorBoundary>
  );
}
