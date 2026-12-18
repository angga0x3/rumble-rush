import { describe, expect, it } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import { PHYSICS_CONFIG } from "@rumble-rush/shared";
import { getNeonCanyonTrack } from "@rumble-rush/game-logic";
import {
  PLAYER_COLLIDER_BEVEL,
  computeRampColliderSpec,
} from "../src/game/physics/rampColliderSpec";

function yawToQuat(yaw: number) {
  const half = yaw * 0.5;
  return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
}

describe("Neon Canyon Rapier jump ramp launch physics", () => {
  it("climbs and launches cleanly over both Neon Canyon ramps without snagging at the ramp entry", async () => {
    await RAPIER.init();
    const track = getNeonCanyonTrack();
    expect(track.ramps.length).toBeGreaterThanOrEqual(2);

    for (const ramp of track.ramps) {
      for (const launchSpeedMs of [20, 45, 65]) {
        const world = new RAPIER.World({ x: 0, y: PHYSICS_CONFIG.gravity, z: 0 });
        world.timestep = PHYSICS_CONFIG.fixedTimeStep;

        const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
        world.createCollider(
          RAPIER.ColliderDesc.cuboid(1200, 1, 1200).setTranslation(120, -1, 10).setFriction(0),
          ground,
        );

        const spec = computeRampColliderSpec(ramp);
        const rampBody = world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed()
            .setTranslation(ramp.position[0], ramp.position[1], ramp.position[2])
            .setRotation(yawToQuat(ramp.yaw)),
        );
        world.createCollider(
          RAPIER.ColliderDesc.cuboid(spec.halfWidth, spec.halfThickness, spec.halfLength)
            .setTranslation(0, spec.localOffsetY, spec.localOffsetZ)
            .setRotation(spec.pitchQuat)
            .setFriction(0)
            .setRestitution(0),
          rampBody,
        );

        // Place vehicle 16 m before the ramp center along the ramp's incoming forward vector
        const fx = -Math.sin(ramp.yaw);
        const fz = -Math.cos(ramp.yaw);
        const startX = ramp.position[0] - fx * 16;
        const startZ = ramp.position[2] - fz * 16;

        const car = world.createRigidBody(
          RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(startX, 0.08, startZ)
            .setRotation(yawToQuat(ramp.yaw))
            .enabledRotations(false, true, false)
            .setCcdEnabled(true),
        );
        world.createCollider(
          RAPIER.ColliderDesc.roundCuboid(
            1.1 - PLAYER_COLLIDER_BEVEL,
            0.56 - PLAYER_COLLIDER_BEVEL,
            2.38 - PLAYER_COLLIDER_BEVEL,
            PLAYER_COLLIDER_BEVEL,
          )
            .setTranslation(0, 0.58, 0)
            .setFriction(0)
            .setMass(1200),
          car,
        );
        car.setLinvel({ x: fx * launchSpeedMs, y: 0, z: fz * launchSpeedMs }, true);

        let maxY = 0;
        let minForwardSpeed = launchSpeedMs;
        let passedRampCenter = false;

        for (let step = 0; step < 120; step++) {
          world.step();
          const t = car.translation();
          const v = car.linvel();
          const forwardSpd = v.x * fx + v.z * fz;
          const alongRamp = (t.x - ramp.position[0]) * fx + (t.z - ramp.position[2]) * fz;

          maxY = Math.max(maxY, t.y);
          if (alongRamp > -12 && alongRamp < 10) {
            minForwardSpeed = Math.min(minForwardSpeed, forwardSpd);
          }
          if (alongRamp > 8) {
            passedRampCenter = true;
          }
        }

        world.free();

        expect(passedRampCenter, `${ramp.id} @ ${launchSpeedMs}m/s should clear the ramp`).toBe(true);
        expect(maxY, `${ramp.id} @ ${launchSpeedMs}m/s should gain smooth launch height`).toBeGreaterThan(1.65);
        expect(
          minForwardSpeed,
          `${ramp.id} @ ${launchSpeedMs}m/s must not crash/stall at ramp entry`,
        ).toBeGreaterThan(launchSpeedMs * 0.72);
      }
    }
  });
});
