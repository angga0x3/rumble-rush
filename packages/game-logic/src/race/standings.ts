import { clamp } from "../vehicle/vehicleController";

export interface RacerProgressEntry {
  id: string;
  lap: number;
  checkpointIndex: number;
  checkpointCount: number;
  progressRatio: number;
  totalLength: number;
  finished: boolean;
  finishTimeMs: number | null;
}

/**
 * Computes a monotonic race distance score in meters for live position sorting.
 * Clamps within the active checkpoint sector so reversing across the start line
 * cannot wrap around and jump into 1st place.
 */
export function computeRaceProgressScore(entry: RacerProgressEntry): number {
  const { lap, checkpointIndex, checkpointCount, progressRatio, totalLength } = entry;
  if (checkpointCount <= 0) return lap * totalLength;

  let ratio = progressRatio;
  // Starting behind the finish line on CP 0 gives ratio near 0.98 -> treat as slightly negative
  if (checkpointIndex === 0 && ratio > 0.75) {
    ratio -= 1;
  } else {
    const sectorSize = 1 / checkpointCount;
    const minRatio = Math.max(-0.08, checkpointIndex * sectorSize - sectorSize * 0.45);
    const maxRatio = Math.min(1.02, (checkpointIndex + 1) * sectorSize + sectorSize * 0.35);
    ratio = clamp(ratio, minRatio, maxRatio);
  }

  return (lap - 1 + ratio) * totalLength;
}

/**
 * Sorts racers from 1st to Nth place. Finished racers always place ahead of
 * unfinished racers, ordered by ascending finish time.
 */
export function rankRacers(entries: readonly RacerProgressEntry[]): Map<string, number> {
  const scored = entries.map((entry) => ({
    id: entry.id,
    finished: entry.finished,
    finishTimeMs: entry.finishTimeMs ?? Number.POSITIVE_INFINITY,
    score: computeRaceProgressScore(entry),
  }));

  scored.sort((a, b) => {
    if (a.finished && b.finished) {
      return a.finishTimeMs - b.finishTimeMs || a.id.localeCompare(b.id);
    }
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    return b.score - a.score || a.id.localeCompare(b.id);
  });

  const positions = new Map<string, number>();
  scored.forEach((item, idx) => {
    positions.set(item.id, idx + 1);
  });
  return positions;
}

export function formatOrdinal(position: number): string {
  const p = Math.max(1, Math.floor(position));
  const mod100 = p % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${p}TH`;
  switch (p % 10) {
    case 1:
      return `${p}ST`;
    case 2:
      return `${p}ND`;
    case 3:
      return `${p}RD`;
    default:
      return `${p}TH`;
  }
}
