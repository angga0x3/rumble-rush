import { describe, expect, it } from "vitest";
import {
  ClientMessageSchema,
  DEFAULT_TEST_VEHICLE,
  RACE_CONFIG,
  VEHICLE_CATALOG,
  WEAPONS,
  getVehicleById,
} from "@rumble-rush/shared";
import {
  advanceCheckpointByIndex,
  computeArcadeGear,
  computeArcadeVehicleStep,
  computeGyroSteering,
  computeJoystickAxis,
  distanceToTrackCenterline,
  evaluateCheckpointProgress,
  extractRawTiltDeg,
  formatRaceTime,
  getNeonCanyonTrack,
  projectOntoTrack,
  sanitizeControlInput,
} from "../src";

describe("shared configuration & protocol", () => {
  it("defines all four combat weapons, three vehicles, and race config defaults", () => {
    expect(Object.keys(WEAPONS).sort()).toEqual(["mine", "missile", "nitro", "shield"]);
    expect(VEHICLE_CATALOG.map((v) => v.id)).toEqual([
      "vx-01-striker",
      "rs-04-viper",
      "mk-07-titan",
    ]);
    expect(getVehicleById("rs-04-viper").topSpeedMs).toBeGreaterThan(
      getVehicleById("mk-07-titan").topSpeedMs,
    );
    expect(RACE_CONFIG.maxPlayers).toBe(8);
    expect(RACE_CONFIG.laps).toBe(3);
    expect(RACE_CONFIG.trackId).toBe("neon-canyon");
  });

  it("validates client input messages and rejects out-of-range throttle", () => {
    const valid = ClientMessageSchema.safeParse({
      type: "PLAYER_INPUT",
      sequence: 1,
      tick: 1,
      throttle: 0.75,
      steering: -0.5,
      brake: false,
      boost: true,
    });
    expect(valid.success).toBe(true);

    const invalid = ClientMessageSchema.safeParse({
      type: "PLAYER_INPUT",
      sequence: 1,
      tick: 1,
      throttle: 5,
      steering: 0,
      brake: false,
      boost: false,
    });
    expect(invalid.success).toBe(false);
  });
});

describe("Neon Canyon procedural track", () => {
  it("generates an arc-length closed circuit with checkpoints, boost pads, arches, and turn signs", () => {
    const track = getNeonCanyonTrack();
    expect(track.id).toBe("neon-canyon");
    expect(track.samples.length).toBe(180);
    expect(track.checkpoints.length).toBe(10);
    expect(track.checkpoints[0]?.isFinishLine).toBe(true);
    expect(track.startingGrid.length).toBe(8);
    expect(track.ramps.length).toBe(2);
    expect(track.boostPads.length).toBe(4);
    expect(track.arches.length).toBe(2);
    expect(track.turnSigns.length).toBeGreaterThan(8);
    expect(track.pickupPads.length).toBe(18);
    expect(track.totalLength).toBeGreaterThan(900);
    expect(track.totalLength).toBeLessThan(1600);

    for (const slot of track.startingGrid) {
      expect(distanceToTrackCenterline(track, slot.position[0], slot.position[2])).toBeLessThan(
        track.roadWidth * 0.4,
      );
    }
    for (const pad of track.boostPads) {
      expect(distanceToTrackCenterline(track, pad.position[0], pad.position[2])).toBeLessThan(
        track.roadWidth * 0.4,
      );
    }
  });

  it("projects vehicle pose accurately for forward and wrong-way alignment", () => {
    const track = getNeonCanyonTrack();
    const finish = track.checkpoints[0]!;
    const forward = projectOntoTrack(track, finish.position[0], finish.position[2], finish.yaw);
    expect(forward.alignment).toBeGreaterThan(0.9);
    expect(forward.lateralDistance).toBeLessThan(2);

    const backwards = projectOntoTrack(
      track,
      finish.position[0],
      finish.position[2],
      finish.yaw + Math.PI,
    );
    expect(backwards.alignment).toBeLessThan(-0.9);
  });
});

describe("arcade vehicle controller", () => {
  it("clamps non-finite and excessive inputs", () => {
    expect(
      sanitizeControlInput({ throttle: 99, steering: -5, drift: true, boost: false }),
    ).toEqual({ throttle: 1, steering: -1, drift: true, boost: false, lookBack: false });
    expect(
      sanitizeControlInput({
        throttle: Number.NaN,
        steering: Infinity,
        drift: false,
        boost: false,
        lookBack: true,
      }),
    ).toEqual({ throttle: 0, steering: 0, drift: false, boost: false, lookBack: true });
  });

  it("accelerates along -Z when yaw=0 and respects top speed, boost cap, and smooth bleed-off", () => {
    let vx = 0;
    let vz = 0;
    let boost = 100;
    for (let i = 0; i < 300; i++) {
      const res = computeArcadeVehicleStep({
        vx,
        vy: 0,
        vz,
        yaw: 0,
        boost,
        isGrounded: true,
        input: { throttle: 1, steering: 0, drift: false, boost: false },
        stats: DEFAULT_TEST_VEHICLE,
        dt: 1 / 60,
      });
      vx = res.vx;
      vz = res.vz;
      boost = res.boost;
    }
    expect(vz).toBeLessThan(-(DEFAULT_TEST_VEHICLE.topSpeedMs - 1));
    expect(Math.abs(vz)).toBeLessThanOrEqual(DEFAULT_TEST_VEHICLE.topSpeedMs + 0.01);

    const boosted = computeArcadeVehicleStep({
      vx,
      vy: 0,
      vz,
      yaw: 0,
      boost: 50,
      isGrounded: true,
      input: { throttle: 1, steering: 0, drift: false, boost: true },
      stats: DEFAULT_TEST_VEHICLE,
      dt: 0.5,
    });
    expect(boosted.isBoosting).toBe(true);
    expect(boosted.boost).toBeLessThan(50);
    expect(boosted.forwardSpeed).toBe(DEFAULT_TEST_VEHICLE.boostTopSpeedMs);

    const afterBoost = computeArcadeVehicleStep({
      vx: boosted.vx,
      vy: 0,
      vz: boosted.vz,
      yaw: 0,
      boost: boosted.boost,
      isGrounded: true,
      input: { throttle: 1, steering: 0, drift: false, boost: false },
      stats: DEFAULT_TEST_VEHICLE,
      dt: 0.25,
    });
    expect(afterBoost.forwardSpeed).toBeLessThan(DEFAULT_TEST_VEHICLE.boostTopSpeedMs);
    expect(afterBoost.forwardSpeed).toBeGreaterThan(DEFAULT_TEST_VEHICLE.topSpeedMs);
  });

  it("builds 2-tier drift mini-turbo charge and releases a speed burst on exit", () => {
    let vx = 0;
    let vz = -42;
    let driftCharge = 0;
    let boost = 40;
    let reachedTier1 = false;
    let reachedTier2 = false;

    for (let i = 0; i < 150; i++) {
      const res = computeArcadeVehicleStep({
        vx,
        vy: 0,
        vz,
        yaw: 0,
        boost,
        driftCharge,
        isGrounded: true,
        input: { throttle: 1, steering: 1, drift: true, boost: false },
        stats: DEFAULT_TEST_VEHICLE,
        dt: 1 / 60,
      });
      vx = res.vx;
      vz = res.vz;
      driftCharge = res.driftCharge;
      boost = res.boost;
      if (res.driftTier === 1) reachedTier1 = true;
      if (res.driftTier === 2) reachedTier2 = true;
    }

    expect(reachedTier1).toBe(true);
    expect(reachedTier2).toBe(true);

    const release = computeArcadeVehicleStep({
      vx,
      vy: 0,
      vz,
      yaw: 0,
      boost,
      driftCharge,
      isGrounded: true,
      input: { throttle: 1, steering: 0, drift: false, boost: false },
      stats: DEFAULT_TEST_VEHICLE,
      dt: 1 / 60,
    });
    expect(release.releasedMiniTurboTier).toBe(2);
    expect(release.miniTurboRemaining).toBeGreaterThan(1);
    expect(release.driftCharge).toBe(0);
    expect(release.forwardSpeed).toBeGreaterThan(DEFAULT_TEST_VEHICLE.topSpeedMs);
  });

  it("turns right (negative yawVelocity) when steering > 0 moving forward", () => {
    const res = computeArcadeVehicleStep({
      vx: 0,
      vy: 0,
      vz: -20,
      yaw: 0,
      boost: 100,
      isGrounded: true,
      input: { throttle: 1, steering: 1, drift: false, boost: false },
      stats: DEFAULT_TEST_VEHICLE,
      dt: 1 / 60,
    });
    expect(res.yawVelocity).toBeLessThan(0);
  });

  it("maps forward speed to 6-speed arcade gears", () => {
    expect(computeArcadeGear(-10)).toBe("R");
    expect(computeArcadeGear(0)).toBe("N");
    expect(computeArcadeGear(25)).toBe("1");
    expect(computeArcadeGear(170)).toBe("5");
    expect(computeArcadeGear(230)).toBe("6");
  });
});

describe("sequential checkpoint progression & timer formatting", () => {
  it("validates sensor indices strictly in sequence", () => {
    expect(advanceCheckpointByIndex(2, 10, 0, 1).crossedCheckpoint).toBe(false);
    const hit1 = advanceCheckpointByIndex(1, 10, 0, 1);
    expect(hit1.crossedCheckpoint).toBe(true);
    expect(hit1.checkpointIndex).toBe(1);
    expect(hit1.completedLap).toBe(false);

    const wrap = advanceCheckpointByIndex(0, 10, 9, 2);
    expect(wrap.completedLap).toBe(true);
    expect(wrap.lap).toBe(3);
  });

  it("advances geometrically only in sequence and increments lap on finish line", () => {
    const track = getNeonCanyonTrack();
    const cp1 = track.checkpoints[1]!;
    const cp3 = track.checkpoints[3]!;
    const cp0 = track.checkpoints[0]!;

    const skipped = evaluateCheckpointProgress(cp3.position, track.checkpoints, 0, 1);
    expect(skipped.crossedCheckpoint).toBe(false);
    expect(skipped.checkpointIndex).toBe(0);

    const hit1 = evaluateCheckpointProgress(cp1.position, track.checkpoints, 0, 1);
    expect(hit1.crossedCheckpoint).toBe(true);
    expect(hit1.checkpointIndex).toBe(1);

    const finish = evaluateCheckpointProgress(
      cp0.position,
      track.checkpoints,
      track.checkpoints.length - 1,
      1,
    );
    expect(finish.completedLap).toBe(true);
    expect(finish.lap).toBe(2);
  });

  it("formats race durations cleanly as MM:SS.mmm", () => {
    expect(formatRaceTime(0)).toBe("00:00.000");
    expect(formatRaceTime(-50)).toBe("00:00.000");
    expect(formatRaceTime(83456)).toBe("01:23.456");
  });
});

describe("mobile analog joystick & gyroscope steering", () => {
  it("extracts raw tilt axis across portrait and landscape screen orientations", () => {
    expect(extractRawTiltDeg(10, 15, 0)).toBe(15);
    expect(extractRawTiltDeg(10, 15, 180)).toBe(-15);
    expect(extractRawTiltDeg(18, -5, 90)).toBe(18);
    expect(extractRawTiltDeg(18, -5, 270)).toBe(-18);
    expect(extractRawTiltDeg(18, -5, -90)).toBe(-18);
  });

  it("applies deadzone, calibration offset, sensitivity, clamping, and invert to gyro steering", () => {
    // Inside 4-degree deadzone returns 0
    expect(
      computeGyroSteering({ beta: 0, gamma: 3.5, screenAngle: 0, deadzoneDeg: 4 }),
    ).toBe(0);

    // Calibrated neutral offset at +10 deg treats +10 as straight and +38 as full lock right (+1)
    expect(
      computeGyroSteering({ beta: 0, gamma: 10, screenAngle: 0, neutralDeg: 10, deadzoneDeg: 3 }),
    ).toBe(0);
    expect(
      computeGyroSteering({ beta: 0, gamma: 38, screenAngle: 0, neutralDeg: 10, sensitivity: 1 }),
    ).toBe(1);

    // Higher sensitivity reaches full lock with smaller tilt
    const highSens = computeGyroSteering({
      beta: 14,
      gamma: 0,
      screenAngle: 90,
      sensitivity: 2.0,
      deadzoneDeg: 2,
    });
    expect(highSens).toBe(1);

    // Invert flips steering sign
    const normal = computeGyroSteering({ beta: 0, gamma: 15, screenAngle: 0 });
    const inverted = computeGyroSteering({ beta: 0, gamma: 15, screenAngle: 0, invert: true });
    expect(inverted).toBeCloseTo(-normal, 6);
    expect(inverted).toBeLessThan(0);
  });

  it("clamps virtual joystick knob radially and remaps center deadzone", () => {
    const inside = computeJoystickAxis(2, 0, 50, 0.1);
    expect(inside.x).toBe(0);
    expect(inside.knobX).toBe(2);

    const farRight = computeJoystickAxis(200, 0, 40, 0.08);
    expect(farRight.x).toBe(1);
    expect(farRight.knobX).toBe(40);
    expect(farRight.knobY).toBe(0);

    const diagonal = computeJoystickAxis(100, 100, 40, 0.08);
    expect(Math.hypot(diagonal.knobX, diagonal.knobY)).toBeCloseTo(40, 4);
    expect(diagonal.x).toBeGreaterThan(0.65);
    expect(diagonal.x).toBeLessThan(0.75);
  });
});
