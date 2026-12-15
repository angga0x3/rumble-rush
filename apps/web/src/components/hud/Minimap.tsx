"use client";

import { useMemo } from "react";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import { useGameStore } from "@/stores/useGameStore";

const SIZE = 128;
const PAD = 14;

/**
 * Compact SVG circuit minimap generated directly from the shared Neon Canyon spline,
 * showing the finish line, turbo boost pads, next active checkpoint, AI rivals, and player arrow.
 */
export function Minimap() {
  const position = useGameStore((s) => s.telemetry.position);
  const headingRad = useGameStore((s) => s.telemetry.headingRad);
  const checkpointIndex = useGameStore((s) => s.telemetry.checkpointIndex);
  const opponents = useGameStore((s) => s.telemetry.opponents);

  const track = simulationRuntime.track;

  const projected = useMemo(() => {
    const { minX, maxX, minZ, maxZ } = track.bounds;
    const spanX = Math.max(maxX - minX, 1);
    const spanZ = Math.max(maxZ - minZ, 1);
    const scale = (SIZE - PAD * 2) / Math.max(spanX, spanZ);
    const offsetX = (SIZE - spanX * scale) * 0.5;
    const offsetY = (SIZE - spanZ * scale) * 0.5;

    const toSvg = (x: number, z: number): [number, number] => [
      offsetX + (x - minX) * scale,
      offsetY + (z - minZ) * scale,
    ];

    const pathPoints = track.samples
      .filter((_, idx) => idx % 2 === 0)
      .map((s) => {
        const [sx, sy] = toSvg(s.position[0], s.position[2]);
        return `${sx.toFixed(1)},${sy.toFixed(1)}`;
      })
      .join(" ");

    const finish = track.checkpoints[0]!;
    const finishSvg = toSvg(finish.position[0], finish.position[2]);
    const cpSvgs = track.checkpoints.map((cp) => toSvg(cp.position[0], cp.position[2]));
    const padSvgs = track.boostPads.map((p) => ({
      id: p.id,
      pt: toSvg(p.position[0], p.position[2]),
    }));

    return { pathPoints, finishSvg, cpSvgs, padSvgs, toSvg };
  }, [track]);

  const [carX, carY] = projected.toSvg(position[0], position[2]);
  const nextCpIdx = (checkpointIndex + 1) % track.checkpoints.length;
  const nextCp = projected.cpSvgs[nextCpIdx] ?? projected.finishSvg;
  const carDeg = (-headingRad * 180) / Math.PI;

  return (
    <div
      className="relative flex h-32 w-32 items-center justify-center rounded-xl bg-[#0c141d]/75 backdrop-blur-md"
      aria-label="Neon Canyon Minimap"
    >
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="overflow-visible">
        <polygon
          points={projected.pathPoints}
          fill="none"
          stroke="rgba(15, 23, 32, 0.9)"
          strokeWidth={8}
          strokeLinejoin="round"
        />
        <polygon
          points={projected.pathPoints}
          fill="none"
          stroke="rgba(226, 232, 240, 0.45)"
          strokeWidth={4.5}
          strokeLinejoin="round"
        />
        {projected.padSvgs.map((p) => (
          <circle key={p.id} cx={p.pt[0]} cy={p.pt[1]} r={2} fill="#38f2ff" opacity={0.75} />
        ))}
        <circle cx={projected.finishSvg[0]} cy={projected.finishSvg[1]} r={3} fill="#ff9f1c" />
        <circle cx={nextCp[0]} cy={nextCp[1]} r={3.8} fill="#00e5ff" />
        {opponents.map((rival) => {
          const [ox, oy] = projected.toSvg(rival.x, rival.z);
          return (
            <circle
              key={rival.id}
              data-testid={`minimap-rival-${rival.id}`}
              cx={ox}
              cy={oy}
              r={2.8}
              fill={rival.color}
              opacity={rival.isWrecked ? 0.35 : 0.95}
              stroke="#0c141d"
              strokeWidth={0.8}
            />
          );
        })}
        <g transform={`translate(${carX.toFixed(1)}, ${carY.toFixed(1)}) rotate(${carDeg.toFixed(1)})`}>
          <polygon points="0,-6 4.5,5 0,2.5 -4.5,5" fill="#ffffff" />
        </g>
      </svg>
    </div>
  );
}
