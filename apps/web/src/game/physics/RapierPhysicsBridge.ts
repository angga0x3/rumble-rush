import RAPIER from "@dimforge/rapier3d-compat";
import {
  Color3,
  Color4,
  MeshBuilder,
  Vector3,
  type LinesMesh,
  type Scene,
} from "@babylonjs/core";
import {
  AI_ROSTER,
  PHYSICS_CONFIG,
  getVehicleById,
  type VehicleId,
} from "@rumble-rush/shared";
import type { GeneratedTrack } from "@rumble-rush/game-logic";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import {
  PLAYER_COLLIDER_BEVEL,
  computeRampColliderSpec,
} from "./rampColliderSpec";

let rapierInitPromise: Promise<void> | null = null;

function ensureRapierInitialized(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init();
  }
  return rapierInitPromise;
}

function yawToQuat(yaw: number): { x: number; y: number; z: number; w: number } {
  const half = yaw * 0.5;
  return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
}

function quatToYaw(q: { x: number; y: number; z: number; w: number }): number {
  const siny = 2 * (q.w * q.y + q.x * q.z);
  const cosy = 1 - 2 * (q.y * q.y + q.x * q.x);
  return Math.atan2(siny, cosy);
}

/**
 * Direct `@dimforge/rapier3d-compat` physics world bridge driving fixed-timestep
 * 60 Hz lockstep simulation alongside Babylon.js rendering:
 *  - Solid ground + sloped jump ramps + curved circuit barrier walls
 *  - Physical sensor cuboids for checkpoints & boost pads
 *  - Dynamic player RigidBody with CCD, downward raycast ground detection, & wall-impact events
 *  - Kinematic AI sensor colliders & optional live wireframe PHY debug renderer
 */
export class RapierPhysicsBridge {
  private world: RAPIER.World | null = null;
  private eventQueue: RAPIER.EventQueue | null = null;
  private playerBody: RAPIER.RigidBody | null = null;
  private playerCollider: RAPIER.Collider | null = null;
  private aiBodies: RAPIER.RigidBody[] = [];
  private ray: RAPIER.Ray | null = null;

  private readonly barrierHandles = new Set<number>();
  private readonly checkpointHandles = new Map<number, number>();
  private readonly boostPadHandles = new Map<number, string>();

  private accumulator = 0;
  private readonly prevPose = { x: 0, y: 0, z: 0, yaw: 0 };
  private readonly currPose = { x: 0, y: 0, z: 0, yaw: 0 };
  private currentVehicleId: VehicleId;
  private debugMesh: LinesMesh | null = null;
  private disposed = false;

  constructor(private readonly track: GeneratedTrack, initialVehicleId: VehicleId) {
    this.currentVehicleId = initialVehicleId;
  }

  public async init(): Promise<void> {
    await ensureRapierInitialized();
    if (this.disposed) return;

    const world = new RAPIER.World({ x: 0, y: PHYSICS_CONFIG.gravity, z: 0 });
    world.timestep = PHYSICS_CONFIG.fixedTimeStep;
    this.world = world;
    this.eventQueue = new RAPIER.EventQueue(true);
    this.ray = new RAPIER.Ray({ x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 });

    // 1. Solid ground & jump ramps
    const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const groundCol = RAPIER.ColliderDesc.cuboid(1200, 1, 1200)
      .setTranslation(120, -1, 10)
      .setFriction(0)
      .setRestitution(0);
    world.createCollider(groundCol, groundBody);

    for (const ramp of this.track.ramps) {
      const spec = computeRampColliderSpec(ramp);
      const rampBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed()
          .setTranslation(ramp.position[0], ramp.position[1], ramp.position[2])
          .setRotation(yawToQuat(ramp.yaw)),
      );
      const rampCol = RAPIER.ColliderDesc.cuboid(
        spec.halfWidth,
        spec.halfThickness,
        spec.halfLength,
      )
        .setTranslation(0, spec.localOffsetY, spec.localOffsetZ)
        .setRotation(spec.pitchQuat)
        .setFriction(0)
        .setRestitution(0);
      world.createCollider(rampCol, rampBody);
    }

    // 2. Circuit perimeter barriers
    const halfRoad = this.track.roadWidth * 0.5;
    const wallOffset = halfRoad + 2.05;
    const n = this.track.samples.length;
    const step = 2;
    for (let i = 0; i < n; i += step) {
      const s0 = this.track.samples[i]!;
      const s1 = this.track.samples[(i + step) % n]!;
      for (const side of [-1, 1] as const) {
        const x0 = s0.position[0] + s0.right[0] * wallOffset * side;
        const z0 = s0.position[2] + s0.right[1] * wallOffset * side;
        const x1 = s1.position[0] + s1.right[0] * wallOffset * side;
        const z1 = s1.position[2] + s1.right[1] * wallOffset * side;
        const dx = x1 - x0;
        const dz = z1 - z0;
        const segLen = Math.hypot(dx, dz);
        const yaw = Math.atan2(-dx, -dz);
        const body = world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed()
            .setTranslation((x0 + x1) * 0.5, 1.3, (z0 + z1) * 0.5)
            .setRotation(yawToQuat(yaw)),
        );
        const col = world.createCollider(
          RAPIER.ColliderDesc.cuboid(0.5, 1.5, segLen * 0.5 + 0.45)
            .setFriction(0)
            .setRestitution(0.22),
          body,
        );
        this.barrierHandles.add(col.handle);
      }
    }

    // 3. Checkpoint & boost pad sensor volumes
    for (const cp of this.track.checkpoints) {
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed()
          .setTranslation(cp.position[0], 3.2, cp.position[2])
          .setRotation(yawToQuat(cp.yaw)),
      );
      const col = world.createCollider(
        RAPIER.ColliderDesc.cuboid(cp.width * 0.56, 4.2, 1.6).setSensor(true),
        body,
      );
      this.checkpointHandles.set(col.handle, cp.index);
    }

    for (const pad of this.track.boostPads) {
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed()
          .setTranslation(pad.position[0], 0.9, pad.position[2])
          .setRotation(yawToQuat(pad.yaw)),
      );
      const col = world.createCollider(
        RAPIER.ColliderDesc.cuboid(pad.width * 0.54, 1.4, pad.length * 0.52).setSensor(true),
        body,
      );
      this.boostPadHandles.set(col.handle, pad.id);
    }

    // 4. Dynamic player vehicle body
    const spawn = simulationRuntime.getMenuSpawnTransform();
    const playerDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawn.position[0], spawn.position[1], spawn.position[2])
      .setRotation(yawToQuat(spawn.yaw))
      .enabledRotations(false, true, false)
      .setLinearDamping(0.18)
      .setAngularDamping(4.5)
      .setCcdEnabled(true);
    this.playerBody = world.createRigidBody(playerDesc);
    this.attachPlayerCollider(this.currentVehicleId);
    this.prevPose.x = spawn.position[0];
    this.prevPose.y = spawn.position[1];
    this.prevPose.z = spawn.position[2];
    this.prevPose.yaw = spawn.yaw;
    this.currPose.x = spawn.position[0];
    this.currPose.y = spawn.position[1];
    this.currPose.z = spawn.position[2];
    this.currPose.yaw = spawn.yaw;
    simulationRuntime.updateRenderInterpolation(1, this.prevPose, this.currPose);

    // 5. Kinematic AI sensor bodies (for PHY debug wireframe visibility)
    this.aiBodies = AI_ROSTER.map((profile) => {
      const isHeavy = profile.vehicleId === "mk-07-titan";
      const aiBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -60, 0),
      );
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(isHeavy ? 1.18 : 1.1, 0.56, 2.38)
          .setTranslation(0, 0.58, 0)
          .setSensor(true),
        aiBody,
      );
      return aiBody;
    });
  }

  private attachPlayerCollider(vehicleId: VehicleId): void {
    const world = this.world;
    const body = this.playerBody;
    if (!world || !body) return;
    if (this.playerCollider) {
      world.removeCollider(this.playerCollider, true);
      this.playerCollider = null;
    }
    const stats = getVehicleById(vehicleId);
    const isHeavy = vehicleId === "mk-07-titan";
    const halfW = isHeavy ? 1.18 : 1.1;
    // Rounded skid-bevel collider glides smoothly onto jump ramps and slides cleanly along barriers
    const desc = RAPIER.ColliderDesc.roundCuboid(
      halfW - PLAYER_COLLIDER_BEVEL,
      0.56 - PLAYER_COLLIDER_BEVEL,
      2.38 - PLAYER_COLLIDER_BEVEL,
      PLAYER_COLLIDER_BEVEL,
    )
      .setTranslation(0, 0.58, 0)
      .setFriction(0)
      .setRestitution(0.22)
      .setMass(stats.mass)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    this.playerCollider = world.createCollider(desc, body);
  }

  public setVehicleClass(vehicleId: VehicleId): void {
    if (vehicleId === this.currentVehicleId) return;
    this.currentVehicleId = vehicleId;
    this.attachPlayerCollider(vehicleId);
  }

  /**
   * Advances the fixed-timestep 60 Hz Rapier + SimulationRuntime lockstep and
   * updates sub-step render interpolation poses for high-refresh (90/120Hz) displays.
   */
  public update(deltaSeconds: number): void {
    const world = this.world;
    const body = this.playerBody;
    const queue = this.eventQueue;
    if (!world || !body || !queue) return;

    this.applyPendingTeleport(body);
    this.accumulator = Math.min(
      this.accumulator + Math.min(deltaSeconds, 0.1),
      PHYSICS_CONFIG.fixedTimeStep * 4,
    );

    let subSteps = 0;
    while (this.accumulator >= PHYSICS_CONFIG.fixedTimeStep && subSteps < 4) {
      this.stepSingle(world, body, queue);
      this.accumulator -= PHYSICS_CONFIG.fixedTimeStep;
      subSteps++;
    }

    // Consume any teleport queued by the final physics substep (e.g. post-wreck respawn)
    this.applyPendingTeleport(body);

    const alpha = this.accumulator / PHYSICS_CONFIG.fixedTimeStep;
    simulationRuntime.updateRenderInterpolation(alpha, this.prevPose, this.currPose);
  }

  private applyPendingTeleport(body: RAPIER.RigidBody): boolean {
    const teleport = simulationRuntime.consumeTeleport();
    if (!teleport) return false;
    body.setTranslation(
      { x: teleport.position[0], y: teleport.position[1], z: teleport.position[2] },
      true,
    );
    body.setRotation(yawToQuat(teleport.yaw), true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.prevPose.x = teleport.position[0];
    this.prevPose.y = teleport.position[1];
    this.prevPose.z = teleport.position[2];
    this.prevPose.yaw = teleport.yaw;
    this.currPose.x = teleport.position[0];
    this.currPose.y = teleport.position[1];
    this.currPose.z = teleport.position[2];
    this.currPose.yaw = teleport.yaw;
    return true;
  }

  private stepSingle(
    world: RAPIER.World,
    body: RAPIER.RigidBody,
    queue: RAPIER.EventQueue,
  ): void {
    const teleported = this.applyPendingTeleport(body);
    if (!teleported) {
      this.prevPose.x = this.currPose.x;
      this.prevPose.y = this.currPose.y;
      this.prevPose.z = this.currPose.z;
      this.prevPose.yaw = this.currPose.yaw;
    }

    const t = body.translation();
    const r = body.rotation();
    const v = body.linvel();

    let isGrounded = t.y <= 0.28;
    const ray = this.ray;
    if (ray) {
      ray.origin.x = t.x;
      ray.origin.y = t.y + 0.65;
      ray.origin.z = t.z;
      const hit = world.castRay(
        ray,
        1.15,
        true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        undefined,
        undefined,
        body,
      );
      if (hit !== null) {
        isGrounded = true;
      }
    }

    const step = simulationRuntime.stepVehicle(
      {
        x: t.x,
        y: t.y,
        z: t.z,
        vx: v.x,
        vy: v.y,
        vz: v.z,
        yaw: quatToYaw(r),
        isGrounded,
      },
      PHYSICS_CONFIG.fixedTimeStep,
    );

    if (step.correctedX !== null && step.correctedZ !== null) {
      body.setTranslation({ x: step.correctedX, y: t.y, z: step.correctedZ }, true);
    }
    body.setLinvel({ x: step.vx, y: step.vy, z: step.vz }, true);
    body.setAngvel({ x: 0, y: step.yawVelocity, z: 0 }, true);

    // Sync AI kinematic sensor bodies for PHY wireframe debug
    const showAi = !simulationRuntime.isOnline && simulationRuntime.soloMode === "race";
    for (let i = 0; i < this.aiBodies.length; i++) {
      const aiBody = this.aiBodies[i]!;
      const ai = showAi ? simulationRuntime.opponents[i] : undefined;
      if (ai) {
        aiBody.setNextKinematicTranslation({ x: ai.position[0], y: ai.position[1], z: ai.position[2] });
        aiBody.setNextKinematicRotation(yawToQuat(ai.yaw));
      } else {
        aiBody.setNextKinematicTranslation({ x: 0, y: -60, z: 0 });
      }
    }

    world.step(queue);

    // Capture post-step pose so render interpolation spans [prevPose -> currPose] with zero tick lag
    const postT = body.translation();
    const postYaw = quatToYaw(body.rotation());
    this.currPose.x = postT.x;
    this.currPose.y = postT.y;
    this.currPose.z = postT.z;
    this.currPose.yaw = postYaw;
    if (teleported) {
      this.prevPose.x = postT.x;
      this.prevPose.y = postT.y;
      this.prevPose.z = postT.z;
      this.prevPose.yaw = postYaw;
    }
    simulationRuntime.vehicle.position[0] = postT.x;
    simulationRuntime.vehicle.position[1] = postT.y;
    simulationRuntime.vehicle.position[2] = postT.z;
    simulationRuntime.vehicle.yaw = postYaw;

    // Process wall impacts & sensor crossings
    const playerHandle = this.playerCollider?.handle;
    if (playerHandle !== undefined) {
      queue.drainCollisionEvents((h1, h2, started) => {
        if (!started) return;
        const other = h1 === playerHandle ? h2 : h2 === playerHandle ? h1 : null;
        if (other === null) return;

        if (this.barrierHandles.has(other)) {
          const speed = Math.hypot(simulationRuntime.vehicle.vx, simulationRuntime.vehicle.vz);
          simulationRuntime.onWallImpact(speed);
          return;
        }
        const cpIdx = this.checkpointHandles.get(other);
        if (cpIdx !== undefined) {
          simulationRuntime.onCheckpointSensor(cpIdx);
          return;
        }
        const padId = this.boostPadHandles.get(other);
        if (padId !== undefined) {
          simulationRuntime.onBoostPadSensor(padId);
        }
      });
    }
  }

  /**
   * Renders live Rapier collider wireframes in Babylon.js when PHY debug mode is toggled on.
   */
  public updateDebugWireframe(scene: Scene, enabled: boolean): void {
    if (!enabled || !this.world) {
      if (this.debugMesh) {
        this.debugMesh.dispose();
        this.debugMesh = null;
      }
      return;
    }

    const buffers = this.world.debugRender();
    const verts = buffers.vertices;
    const cols = buffers.colors;
    const lines: Vector3[][] = [];
    const colors: Color4[][] = [];
    for (let i = 0; i < verts.length; i += 6) {
      lines.push([
        new Vector3(verts[i]!, verts[i + 1]!, verts[i + 2]!),
        new Vector3(verts[i + 3]!, verts[i + 4]!, verts[i + 5]!),
      ]);
      const ci = (i / 3) * 4;
      colors.push([
        new Color4(cols[ci] ?? 0, cols[ci + 1] ?? 1, cols[ci + 2] ?? 1, 0.85),
        new Color4(cols[ci + 4] ?? 0, cols[ci + 5] ?? 1, cols[ci + 6] ?? 1, 0.85),
      ]);
    }

    if (this.debugMesh) {
      this.debugMesh.dispose();
      this.debugMesh = null;
    }
    if (lines.length > 0) {
      const mesh = MeshBuilder.CreateLineSystem(
        "rapierDebugLines",
        { lines, colors, updatable: false },
        scene,
      );
      mesh.isPickable = false;
      mesh.color = Color3.White();
      this.debugMesh = mesh;
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.debugMesh) {
      this.debugMesh.dispose();
      this.debugMesh = null;
    }
    if (this.eventQueue) {
      this.eventQueue.free();
      this.eventQueue = null;
    }
    if (this.world) {
      this.world.free();
      this.world = null;
    }
    this.playerBody = null;
    this.playerCollider = null;
    this.aiBodies = [];
    this.ray = null;
  }
}
