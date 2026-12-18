import { describe, expect, it } from "vitest";
import {
  AI_ROSTER,
  COMBAT_CONFIG,
  ClientMessageSchema,
  DEFAULT_TEST_VEHICLE,
  RACE_CONFIG,
  VEHICLE_CATALOG,
  WEAPONS,
  WEAPON_TYPES,
  getVehicleById,
} from "@rumble-rush/shared";
import {
  AI_DIFFICULTY_SCALE,
  advanceCheckpointByIndex,
  checkCircleHit,
  computeAiControlInput,
  computeArcadeGear,
  computeArcadeVehicleStep,
  computeGyroSteering,
  computeJoystickAxis,
  computeRaceProgressScore,
  computeWallImpactDamage,
  decideAiWeaponUse,
  distanceToTrackCenterline,
  evaluateCheckpointProgress,
  extractRawTiltDeg,
  findMissileLockTarget,
  formatOrdinal,
  formatRaceTime,
  getNeonCanyonTrack,
  projectOntoTrack,
  rankRacers,
  resolveVehiclePairCollision,
  rollPickupWeapon,
  sanitizeControlInput,
  smoothControlAxis,
  stepHomingMissile,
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

  it("ramps steering and throttle smoothly with fast counter-steer and crisp centering", () => {
    const dt = 1 / 60;
    const opts = { riseRate: 6.4, returnRate: 10.5, reverseRate: 13.0 };

    // Turning in from 0 -> 1 ramps progressively rather than snapping instantly
    const rise1 = smoothControlAxis(0, 1, dt, opts);
    expect(rise1).toBeGreaterThan(0);
    expect(rise1).toBeLessThan(0.2);

    // Returning to center (1 -> 0) moves faster per tick than initial turn-in
    const retDelta = 1 - smoothControlAxis(1, 0, dt, opts);
    expect(retDelta).toBeGreaterThan(rise1);

    // Counter-steering (+0.8 -> -1) moves faster per tick than return-to-center
    const revDelta = 0.8 - smoothControlAxis(0.8, -1, dt, opts);
    expect(revDelta).toBeGreaterThan(retDelta);

    // Clean snap when close to target with zero overshoot
    expect(smoothControlAxis(0.98, 1, dt, opts)).toBe(1);
    expect(smoothControlAxis(0.05, 0, dt, opts)).toBe(0);
  });

  it("applies progressive non-linear steering and smooth torque taper near top speed", () => {
    const halfSteer = computeArcadeVehicleStep({
      vx: 0,
      vy: 0,
      vz: -25,
      yaw: 0,
      boost: 100,
      isGrounded: true,
      input: { throttle: 1, steering: 0.5, drift: false, boost: false },
      stats: DEFAULT_TEST_VEHICLE,
      dt: 1 / 60,
    });
    const fullSteer = computeArcadeVehicleStep({
      vx: 0,
      vy: 0,
      vz: -25,
      yaw: 0,
      boost: 100,
      isGrounded: true,
      input: { throttle: 1, steering: 1, drift: false, boost: false },
      stats: DEFAULT_TEST_VEHICLE,
      dt: 1 / 60,
    });
    // Non-linear steering curve provides finer precision near center while keeping full bite at lock
    expect(Math.abs(halfSteer.yawVelocity)).toBeLessThan(Math.abs(fullSteer.yawVelocity) * 0.5);
    expect(Math.abs(halfSteer.yawVelocity)).toBeGreaterThan(Math.abs(fullSteer.yawVelocity) * 0.3);

    // Progressive torque: stronger pull off the line, smooth taper near top speed
    const lowSpeedStep = computeArcadeVehicleStep({
      vx: 0,
      vy: 0,
      vz: -5,
      yaw: 0,
      boost: 100,
      isGrounded: true,
      input: { throttle: 1, steering: 0, drift: false, boost: false },
      stats: DEFAULT_TEST_VEHICLE,
      dt: 1 / 60,
    });
    const highSpeedStart = DEFAULT_TEST_VEHICLE.topSpeedMs - 4;
    const highSpeedStep = computeArcadeVehicleStep({
      vx: 0,
      vy: 0,
      vz: -highSpeedStart,
      yaw: 0,
      boost: 100,
      isGrounded: true,
      input: { throttle: 1, steering: 0, drift: false, boost: false },
      stats: DEFAULT_TEST_VEHICLE,
      dt: 1 / 60,
    });
    const lowAccel = lowSpeedStep.forwardSpeed - 5;
    const highAccel = highSpeedStep.forwardSpeed - highSpeedStart;
    expect(highAccel).toBeGreaterThan(0);
    expect(lowAccel).toBeGreaterThan(highAccel);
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

describe("vehicle collision & damage", () => {
  it("ignores distant and wrecked vehicles", () => {
    const farA = {
      id: "a",
      x: 0,
      z: 0,
      yaw: 0,
      vx: 20,
      vz: 0,
      mass: 1150,
      isWrecked: false,
      isInvulnerable: false,
    };
    const farB = { ...farA, id: "b", x: 10, vx: 0 };
    expect(resolveVehiclePairCollision(farA, farB)).toBeNull();

    const wreckedB = { ...farA, id: "b", x: 1.2, vx: 0, isWrecked: true };
    expect(resolveVehiclePairCollision({ ...farA }, wreckedB)).toBeNull();
  });

  it("separates overlapping cars, bounces velocities, and scales ram damage by mass", () => {
    const titan = {
      id: "titan",
      x: 0,
      z: 0,
      yaw: 0,
      vx: 22,
      vz: 0,
      mass: getVehicleById("mk-07-titan").mass,
      isWrecked: false,
      isInvulnerable: false,
    };
    const viper = {
      id: "viper",
      x: 1.5,
      z: 0,
      yaw: 0,
      vx: 0,
      vz: 0,
      mass: getVehicleById("rs-04-viper").mass,
      isWrecked: false,
      isInvulnerable: false,
    };

    const outcome = resolveVehiclePairCollision(titan, viper);
    expect(outcome).not.toBeNull();
    expect(viper.x - titan.x).toBeGreaterThanOrEqual(2.1);
    expect(viper.vx).toBeGreaterThan(0);
    expect(titan.vx).toBeLessThan(22);
    expect(outcome!.closingSpeed).toBeCloseTo(22, 4);
    expect(outcome!.damageToB).toBeGreaterThan(outcome!.damageToA);
    expect(outcome!.damageToA).toBeGreaterThan(0);
  });

  it("deals zero ram damage to invulnerable vehicles while still separating them", () => {
    const shielded = {
      id: "a",
      x: 0,
      z: 0,
      yaw: 0,
      vx: 25,
      vz: 0,
      mass: 1150,
      isWrecked: false,
      isInvulnerable: true,
    };
    const rival = {
      id: "b",
      x: 1.4,
      z: 0,
      yaw: 0,
      vx: 0,
      vz: 0,
      mass: 1150,
      isWrecked: false,
      isInvulnerable: false,
    };

    const outcome = resolveVehiclePairCollision(shielded, rival);
    expect(outcome).not.toBeNull();
    expect(outcome!.damageToA).toBe(0);
    expect(outcome!.damageToB).toBeGreaterThan(0);
    expect(rival.x - shielded.x).toBeGreaterThanOrEqual(2.1);
  });

  it("applies wall impact damage only at high speed and softens it for heavier armor", () => {
    expect(computeWallImpactDamage(10, 1150)).toBe(0);
    expect(computeWallImpactDamage(17.9, 980)).toBe(0);

    const viperDmg = computeWallImpactDamage(45, getVehicleById("rs-04-viper").mass);
    const titanDmg = computeWallImpactDamage(45, getVehicleById("mk-07-titan").mass);
    expect(viperDmg).toBeGreaterThan(titanDmg);
    expect(titanDmg).toBeGreaterThan(0);
  });
});

describe("race standings, start-line wrap guard & ordinals", () => {
  it("guards against start-line wrap-around on checkpoint 0", () => {
    const behindStart = computeRaceProgressScore({
      id: "grid-p5",
      lap: 1,
      checkpointIndex: 0,
      checkpointCount: 10,
      progressRatio: 0.98,
      totalLength: 1200,
      finished: false,
      finishTimeMs: null,
    });
    const aheadStart = computeRaceProgressScore({
      id: "leader",
      lap: 1,
      checkpointIndex: 0,
      checkpointCount: 10,
      progressRatio: 0.05,
      totalLength: 1200,
      finished: false,
      finishTimeMs: null,
    });
    expect(behindStart).toBeLessThan(0);
    expect(behindStart).toBeLessThan(aheadStart);
  });

  it("ranks all 8 interpolated starting grid slots strictly from 1st to 8th (player slot 4 = 5th)", () => {
    const track = getNeonCanyonTrack();
    const entries = track.startingGrid.map((slot) => {
      const proj = projectOntoTrack(track, slot.position[0], slot.position[2], slot.yaw);
      return {
        id: `slot-${slot.slot}`,
        lap: 1,
        checkpointIndex: 0,
        checkpointCount: track.checkpoints.length,
        progressRatio: proj.progressRatio,
        totalLength: track.totalLength,
        finished: false,
        finishTimeMs: null,
      };
    });
    const ranks = rankRacers(entries);
    for (let slot = 0; slot < 8; slot++) {
      expect(ranks.get(`slot-${slot}`)).toBe(slot + 1);
    }
  });

  it("ranks finished racers ahead of unfinished racers ordered by finish time", () => {
    const ranks = rankRacers([
      {
        id: "late-lap3",
        lap: 3,
        checkpointIndex: 9,
        checkpointCount: 10,
        progressRatio: 0.99,
        totalLength: 1200,
        finished: false,
        finishTimeMs: null,
      },
      {
        id: "fin-second",
        lap: 3,
        checkpointIndex: 0,
        checkpointCount: 10,
        progressRatio: 0.01,
        totalLength: 1200,
        finished: true,
        finishTimeMs: 91200,
      },
      {
        id: "fin-first",
        lap: 3,
        checkpointIndex: 0,
        checkpointCount: 10,
        progressRatio: 0.0,
        totalLength: 1200,
        finished: true,
        finishTimeMs: 89500,
      },
      {
        id: "grid-start",
        lap: 1,
        checkpointIndex: 0,
        checkpointCount: 10,
        progressRatio: 0.97,
        totalLength: 1200,
        finished: false,
        finishTimeMs: null,
      },
    ]);

    expect(ranks.get("fin-first")).toBe(1);
    expect(ranks.get("fin-second")).toBe(2);
    expect(ranks.get("late-lap3")).toBe(3);
    expect(ranks.get("grid-start")).toBe(4);
  });

  it("formats ordinal race positions cleanly", () => {
    expect(formatOrdinal(1)).toBe("1ST");
    expect(formatOrdinal(2)).toBe("2ND");
    expect(formatOrdinal(3)).toBe("3RD");
    expect(formatOrdinal(4)).toBe("4TH");
    expect(formatOrdinal(8)).toBe("8TH");
    expect(formatOrdinal(11)).toBe("11TH");
    expect(formatOrdinal(12)).toBe("12TH");
    expect(formatOrdinal(13)).toBe("13TH");
    expect(formatOrdinal(21)).toBe("21ST");
  });
});

describe("AI roster & spline-following driver", () => {
  it("defines 7 unique AI rivals for an 8-car grid", () => {
    expect(AI_ROSTER).toHaveLength(RACE_CONFIG.maxPlayers - 1);
    expect(new Set(AI_ROSTER.map((r) => r.id)).size).toBe(7);
    expect(new Set(AI_ROSTER.map((r) => r.name)).size).toBe(7);
  });

  it("steers into an upcoming bend, avoids a rival ahead, and scales pace by difficulty", () => {
    const track = getNeonCanyonTrack();
    const n = track.samples.length;

    // Locate a sample whose look-ahead point sits clearly to the right of its tangent
    let bendIdx = 0;
    for (let i = 0; i < n; i++) {
      const curr = track.samples[i]!;
      const next = track.samples[(i + 1) % n]!;
      const ahead = track.samples[(i + 5) % n]!;
      const yaw = Math.atan2(-(next.position[0] - curr.position[0]), -(next.position[2] - curr.position[2]));
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      const localRight = (ahead.position[0] - curr.position[0]) * rx + (ahead.position[2] - curr.position[2]) * rz;
      if (localRight > 3) {
        bendIdx = i;
        break;
      }
    }

    const curr = track.samples[bendIdx]!;
    const next = track.samples[(bendIdx + 1) % n]!;
    const yaw = Math.atan2(-(next.position[0] - curr.position[0]), -(next.position[2] - curr.position[2]));

    const baseParams = {
      track,
      selfId: "ai-test",
      sampleIndex: bendIdx,
      x: curr.position[0],
      z: curr.position[2],
      yaw,
      speedMs: 25,
      boost: 100,
      preferredLane: 0,
      skill: 1,
      difficulty: "medium" as const,
      aggression: 0.7,
      gapToPlayerMeters: 0,
      nearbyRacers: [] as const,
      laneWave: 0,
    };

    const rightTurn = computeAiControlInput(baseParams);
    expect(rightTurn.input.steering).toBeGreaterThan(0);

    // Rival slightly ahead on the right nudges steering leftward on a straight
    const s0 = track.samples[0]!;
    const s1 = track.samples[1]!;
    const sYaw = Math.atan2(-(s1.position[0] - s0.position[0]), -(s1.position[2] - s0.position[2]));
    const fx = -Math.sin(sYaw);
    const fz = -Math.cos(sYaw);
    const rx = Math.cos(sYaw);
    const rz = -Math.sin(sYaw);

    const straightClear = computeAiControlInput({
      ...baseParams,
      sampleIndex: 0,
      x: s0.position[0],
      z: s0.position[2],
      yaw: sYaw,
      nearbyRacers: [],
    });
    const straightBlockedRight = computeAiControlInput({
      ...baseParams,
      sampleIndex: 0,
      x: s0.position[0],
      z: s0.position[2],
      yaw: sYaw,
      nearbyRacers: [
        {
          id: "player",
          x: s0.position[0] + fx * 10 + rx * 0.5,
          z: s0.position[2] + fz * 10 + rz * 0.5,
          isWrecked: false,
        },
      ],
    });
    expect(straightBlockedRight.input.steering).toBeLessThan(straightClear.input.steering);

    // Difficulty scaling strictly increases paceMultiplier
    const easy = computeAiControlInput({ ...baseParams, difficulty: "easy" });
    const medium = computeAiControlInput({ ...baseParams, difficulty: "medium" });
    const hard = computeAiControlInput({ ...baseParams, difficulty: "hard" });
    expect(easy.paceMultiplier).toBeCloseTo(AI_DIFFICULTY_SCALE.easy, 4);
    expect(medium.paceMultiplier).toBeCloseTo(AI_DIFFICULTY_SCALE.medium, 4);
    expect(hard.paceMultiplier).toBeCloseTo(AI_DIFFICULTY_SCALE.hard, 4);
    expect(hard.paceMultiplier).toBeGreaterThan(medium.paceMultiplier);
    expect(medium.paceMultiplier).toBeGreaterThan(easy.paceMultiplier);
  });
});

describe("combat pickups, missile lock-on, homing & AI weapon decisions", () => {
  it("rolls valid weapons weighted by race position (more defensive in 1st, offensive in 8th)", () => {
    const counts = (pos: number) => {
      const tally: Record<string, number> = { missile: 0, mine: 0, nitro: 0, shield: 0 };
      for (let i = 0; i < 1000; i++) {
        const w = rollPickupWeapon(pos, 8, i / 1000);
        expect(WEAPON_TYPES).toContain(w);
        tally[w] = (tally[w] ?? 0) + 1;
      }
      return tally;
    };

    const leader = counts(1);
    const trailer = counts(8);
    expect(leader.mine! + leader.shield!).toBeGreaterThan(trailer.mine! + trailer.shield!);
    expect(trailer.missile! + trailer.nitro!).toBeGreaterThan(leader.missile! + leader.nitro!);
  });

  it("locks onto the closest aligned non-wrecked target ahead within range and cone", () => {
    const candidates = [
      { id: "self", name: "YOU", x: 0, z: 0, yaw: 0, isWrecked: false, hasShield: false, isInvulnerable: false },
      { id: "behind", name: "BACK", x: 0, z: 25, yaw: 0, isWrecked: false, hasShield: false, isInvulnerable: false },
      { id: "wrecked", name: "KO", x: 0, z: -20, yaw: 0, isWrecked: true, hasShield: false, isInvulnerable: false },
      { id: "far", name: "FAR", x: 0, z: -(WEAPONS.missile.maxRange + 15), yaw: 0, isWrecked: false, hasShield: false, isInvulnerable: false },
      { id: "wide", name: "WIDE", x: 40, z: -5, yaw: 0, isWrecked: false, hasShield: false, isInvulnerable: false },
      { id: "mid", name: "SORA", x: 2, z: -42, yaw: 0, isWrecked: false, hasShield: false, isInvulnerable: false },
      { id: "farther", name: "NOVA", x: 0, z: -78, yaw: 0, isWrecked: false, hasShield: false, isInvulnerable: false },
    ];

    const locked = findMissileLockTarget("self", 0, 0, 0, candidates);
    expect(locked).not.toBeNull();
    expect(locked!.id).toBe("mid");
    expect(locked!.name).toBe("SORA");
    expect(locked!.distance).toBeCloseTo(Math.hypot(2, 42), 3);
  });

  it("steers a homing missile toward its target, advances forward, and expires after duration", () => {
    const targetRight = {
      id: "ai-kairo",
      name: "KAIRO",
      x: 20,
      z: -30,
      yaw: 0,
      isWrecked: false,
      hasShield: false,
      isInvulnerable: false,
    };

    const step1 = stepHomingMissile({ x: 0, z: 0, yaw: 0, age: 0 }, targetRight, 0.1);
    // Turning right decreases yaw in Three.js -Z forward convention
    expect(step1.yaw).toBeLessThan(0);
    expect(step1.z).toBeLessThan(0);
    expect(Math.hypot(step1.x, step1.z)).toBeCloseTo(COMBAT_CONFIG.missileSpeedMs * 0.1, 3);
    expect(step1.expired).toBe(false);

    const expired = stepHomingMissile(
      { x: 0, z: 0, yaw: 0, age: WEAPONS.missile.duration - 0.01 },
      null,
      0.05,
    );
    expect(expired.expired).toBe(true);
    expect(checkCircleHit(0, 0, 1.5, 1.5, 2.5)).toBe(true);
    expect(checkCircleHit(0, 0, 5, 0, 2.5)).toBe(false);
  });

  it("triggers AI weapons tactically for incoming missiles, close chasers, and locked targets", () => {
    const base = {
      difficulty: "hard" as const,
      aggression: 0.9,
      selfId: "ai-1",
      x: 0,
      z: 0,
      yaw: 0,
      hpRatio: 1,
      hasIncomingMissile: false,
      maxCurvatureAhead: 0.002,
      lockedTarget: null,
      candidates: [],
      random01: 0.01,
      dt: 0.1,
    };

    expect(decideAiWeaponUse({ ...base, weapon: "shield", hasIncomingMissile: true })).toBe(true);
    expect(decideAiWeaponUse({ ...base, weapon: "shield", hasIncomingMissile: false })).toBe(false);
    expect(
      decideAiWeaponUse({
        ...base,
        weapon: "missile",
        lockedTarget: { id: "player", name: "YOU", distance: 35, angleRad: 0.05 },
      }),
    ).toBe(true);
    expect(decideAiWeaponUse({ ...base, weapon: "missile", lockedTarget: null })).toBe(false);
    expect(
      decideAiWeaponUse({
        ...base,
        weapon: "mine",
        candidates: [
          {
            id: "player",
            name: "YOU",
            x: 1,
            z: 12,
            yaw: 0,
            isWrecked: false,
            hasShield: false,
            isInvulnerable: false,
          },
        ],
      }),
    ).toBe(true);
    expect(decideAiWeaponUse({ ...base, weapon: "nitro", maxCurvatureAhead: 0.02 })).toBe(false);
    expect(decideAiWeaponUse({ ...base, weapon: "nitro", maxCurvatureAhead: 0.002 })).toBe(true);
  });
});
