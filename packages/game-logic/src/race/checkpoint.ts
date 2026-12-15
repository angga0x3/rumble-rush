import type { Vec3 } from "@rumble-rush/shared";
import type { TrackCheckpoint } from "../track/neonCanyonTrack";

export interface CheckpointProgress {
  checkpointIndex: number;
  lap: number;
  crossedCheckpoint: boolean;
  completedLap: boolean;
}

/**
 * Validates and applies a checkpoint sensor hit strictly in sequence.
 * Used directly by Rapier sensor colliders on the client and validation on the server.
 */
export function advanceCheckpointByIndex(
  hitIndex: number,
  checkpointCount: number,
  currentIndex: number,
  currentLap: number,
): CheckpointProgress {
  if (checkpointCount <= 0) {
    return {
      checkpointIndex: currentIndex,
      lap: currentLap,
      crossedCheckpoint: false,
      completedLap: false,
    };
  }

  const expectedNext = (currentIndex + 1) % checkpointCount;
  if (hitIndex === expectedNext) {
    const completedLap = expectedNext === 0;
    return {
      checkpointIndex: expectedNext,
      lap: completedLap ? currentLap + 1 : currentLap,
      crossedCheckpoint: true,
      completedLap,
    };
  }

  return {
    checkpointIndex: currentIndex,
    lap: currentLap,
    crossedCheckpoint: false,
    completedLap: false,
  };
}

/**
 * Pure geometric fallback check whether a vehicle entered the next ordered checkpoint gate.
 * Kept alongside Rapier sensors so headless server ticks and high-speed substeps stay reliable.
 */
export function evaluateCheckpointProgress(
  position: Vec3,
  checkpoints: readonly TrackCheckpoint[],
  currentIndex: number,
  currentLap: number,
): CheckpointProgress {
  if (checkpoints.length === 0) {
    return {
      checkpointIndex: currentIndex,
      lap: currentLap,
      crossedCheckpoint: false,
      completedLap: false,
    };
  }

  const nextIndex = (currentIndex + 1) % checkpoints.length;
  const target = checkpoints[nextIndex]!;
  const dx = position[0] - target.position[0];
  const dz = position[2] - target.position[2];

  const forwardX = -Math.sin(target.yaw);
  const forwardZ = -Math.cos(target.yaw);
  const rightX = Math.cos(target.yaw);
  const rightZ = -Math.sin(target.yaw);

  const along = dx * forwardX + dz * forwardZ;
  const across = Math.abs(dx * rightX + dz * rightZ);

  if (Math.abs(along) <= 8 && across <= target.width * 0.62) {
    return advanceCheckpointByIndex(nextIndex, checkpoints.length, currentIndex, currentLap);
  }

  return {
    checkpointIndex: currentIndex,
    lap: currentLap,
    crossedCheckpoint: false,
    completedLap: false,
  };
}

/**
 * Formats a millisecond duration as `MM:SS.mmm` for race and lap timers.
 */
export function formatRaceTime(ms: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(ms) ? ms : 0));
  const minutes = Math.floor(safe / 60000);
  const seconds = Math.floor((safe % 60000) / 1000);
  const millis = safe % 1000;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(
    millis,
  ).padStart(3, "0")}`;
}
