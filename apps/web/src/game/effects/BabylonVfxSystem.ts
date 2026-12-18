import {
  Color3,
  Constants,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  StandardMaterial,
  Vector3,
  type Camera,
  type Scene,
} from "@babylonjs/core";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import type { VfxTexturePack } from "./vfxTextures";

interface SoftParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  sizeStart: number;
  sizeEnd: number;
  gravity: number;
  r: number;
  g: number;
  b: number;
  alphaMax: number;
  rot: number;
  rotSpeed: number;
}

interface SkidMark {
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  length: number;
  age: number;
  life: number;
}

const MAX_SMOKE = 180;
const MAX_SPARKS = 180;
const MAX_SKIDS = 160;
const ZERO_MATRIX = Matrix.Scaling(0, 0, 0);

function makeEmptyParticle(): SoftParticle {
  return {
    active: false,
    x: 0,
    y: -100,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    life: 1,
    sizeStart: 0.4,
    sizeEnd: 1.2,
    gravity: 0,
    r: 1,
    g: 1,
    b: 1,
    alphaMax: 0.5,
    rot: 0,
    rotSpeed: 0,
  };
}

/**
 * Smooth Babylon.js ThinInstanced VFX pool:
 *  - Soft rotating radial drift/wreck smoke clouds
 *  - Velocity-stretched additive hot-core sparks & explosions
 *  - Feathered dual-rib tire rubber skid marks along the asphalt
 * Zero per-frame heap allocations; 3 total draw calls.
 */
export class BabylonVfxSystem {
  private readonly smokePool: SoftParticle[] = Array.from({ length: MAX_SMOKE }, makeEmptyParticle);
  private readonly sparkPool: SoftParticle[] = Array.from({ length: MAX_SPARKS }, makeEmptyParticle);
  private readonly skids: SkidMark[] = Array.from({ length: MAX_SKIDS }, () => ({
    active: false,
    x: 0,
    y: -100,
    z: 0,
    yaw: 0,
    length: 1,
    age: 0,
    life: 4,
  }));

  private smokeCursor = 0;
  private sparkCursor = 0;
  private skidCursor = 0;
  private driftAccum = 0;
  private boostAccum = 0;
  private skidAccum = 0;
  private wreckAccum = 0;
  private missileAccum = 0;
  private rng = 20260419;

  private readonly smokeMesh: Mesh;
  private readonly sparkMesh: Mesh;
  private readonly skidMesh: Mesh;
  private readonly smokeMats = new Float32Array(MAX_SMOKE * 16);
  private readonly smokeCols = new Float32Array(MAX_SMOKE * 4);
  private readonly sparkMats = new Float32Array(MAX_SPARKS * 16);
  private readonly sparkCols = new Float32Array(MAX_SPARKS * 4);
  private readonly skidMats = new Float32Array(MAX_SKIDS * 16);
  private readonly skidCols = new Float32Array(MAX_SKIDS * 4);

  private readonly unsubscribeEvents: () => void;

  // Scratch math objects
  private readonly camRight = new Vector3();
  private readonly camUp = new Vector3();
  private readonly camForward = new Vector3();
  private readonly mScratch = new Matrix();
  private readonly qScratch = new Quaternion();
  private readonly vScale = new Vector3();
  private readonly vPos = new Vector3();

  constructor(private readonly scene: Scene, vfxTextures: VfxTexturePack) {
    // 1. Soft rotating smoke cloud pool
    this.smokeMesh = MeshBuilder.CreatePlane("vfxSmokeMaster", { size: 1 }, scene);
    this.smokeMesh.isPickable = false;
    this.smokeMesh.alwaysSelectAsActiveMesh = true;
    this.smokeMesh.hasVertexAlpha = true;
    const smokeMat = new StandardMaterial("vfxSmokeMat", scene);
    smokeMat.diffuseTexture = vfxTextures.softSmoke;
    smokeMat.emissiveTexture = vfxTextures.softSmoke;
    smokeMat.emissiveColor = new Color3(0.75, 0.72, 0.68);
    smokeMat.useAlphaFromDiffuseTexture = true;
    smokeMat.disableLighting = true;
    smokeMat.disableDepthWrite = true;
    smokeMat.backFaceCulling = false;
    this.smokeMesh.material = smokeMat;

    // 2. Additive velocity-stretched spark streak pool
    this.sparkMesh = MeshBuilder.CreatePlane("vfxSparkMaster", { size: 1 }, scene);
    this.sparkMesh.isPickable = false;
    this.sparkMesh.alwaysSelectAsActiveMesh = true;
    this.sparkMesh.hasVertexAlpha = true;
    const sparkMat = new StandardMaterial("vfxSparkMat", scene);
    sparkMat.diffuseTexture = vfxTextures.glowSpark;
    sparkMat.emissiveTexture = vfxTextures.glowSpark;
    sparkMat.emissiveColor = Color3.White();
    sparkMat.useAlphaFromDiffuseTexture = true;
    sparkMat.alphaMode = Constants.ALPHA_ADD;
    sparkMat.disableLighting = true;
    sparkMat.disableDepthWrite = true;
    sparkMat.backFaceCulling = false;
    this.sparkMesh.material = sparkMat;

    // 3. Feathered tire rubber skid marks
    this.skidMesh = MeshBuilder.CreateGround("vfxSkidMaster", { width: 1, height: 1 }, scene);
    this.skidMesh.isPickable = false;
    this.skidMesh.alwaysSelectAsActiveMesh = true;
    this.skidMesh.hasVertexAlpha = true;
    const skidMat = new StandardMaterial("vfxSkidMat", scene);
    skidMat.diffuseTexture = vfxTextures.featheredSkid;
    skidMat.useAlphaFromDiffuseTexture = true;
    skidMat.disableLighting = true;
    skidMat.disableDepthWrite = true;
    skidMat.zOffset = -2;
    this.skidMesh.material = skidMat;

    // Initialize thin instance buffers hidden
    for (let i = 0; i < MAX_SMOKE; i++) ZERO_MATRIX.copyToArray(this.smokeMats, i * 16);
    for (let i = 0; i < MAX_SPARKS; i++) ZERO_MATRIX.copyToArray(this.sparkMats, i * 16);
    for (let i = 0; i < MAX_SKIDS; i++) ZERO_MATRIX.copyToArray(this.skidMats, i * 16);

    this.smokeMesh.thinInstanceSetBuffer("matrix", this.smokeMats, 16, false);
    this.smokeMesh.thinInstanceSetBuffer("color", this.smokeCols, 4, false);
    this.sparkMesh.thinInstanceSetBuffer("matrix", this.sparkMats, 16, false);
    this.sparkMesh.thinInstanceSetBuffer("color", this.sparkCols, 4, false);
    this.skidMesh.thinInstanceSetBuffer("matrix", this.skidMats, 16, false);
    this.skidMesh.thinInstanceSetBuffer("color", this.skidCols, 4, false);

    this.unsubscribeEvents = simulationRuntime.subscribeEvents((event) => {
      if (event.type === "WALL_IMPACT") {
        const [ex, ey, ez] = event.position;
        const count = Math.min(18, Math.round(7 + event.intensity * 10));
        for (let i = 0; i < count; i++) {
          const ang = this.rand() * Math.PI * 2;
          const spd = 4 + this.rand() * 11;
          this.spawn(
            "spark",
            ex + (this.rand() - 0.5) * 0.9,
            ey + 0.55 + this.rand() * 0.4,
            ez + (this.rand() - 0.5) * 0.9,
            Math.cos(ang) * spd,
            3 + this.rand() * 7,
            Math.sin(ang) * spd,
            0.24 + this.rand() * 0.2,
            0.42,
            0.09,
            -22,
            this.rand() > 0.35 ? "#ffae00" : "#ffffff",
            0.95,
          );
        }
      } else if (event.type === "VEHICLE_COLLISION") {
        const [ex, ey, ez] = event.position;
        const count = Math.min(14, Math.round(6 + event.intensity * 8));
        for (let i = 0; i < count; i++) {
          const ang = this.rand() * Math.PI * 2;
          const spd = 3.5 + this.rand() * 9;
          this.spawn(
            "spark",
            ex + (this.rand() - 0.5) * 0.8,
            ey + 0.65 + this.rand() * 0.4,
            ez + (this.rand() - 0.5) * 0.8,
            Math.cos(ang) * spd,
            3.5 + this.rand() * 8,
            Math.sin(ang) * spd,
            0.22 + this.rand() * 0.18,
            0.38,
            0.08,
            -24,
            this.rand() > 0.3 ? "#ffffff" : "#ffbe0b",
            0.95,
          );
        }
      } else if (event.type === "RACER_WRECKED") {
        const [ex, ey, ez] = event.position;
        for (let i = 0; i < 16; i++) {
          const ang = this.rand() * Math.PI * 2;
          const spd = 4 + this.rand() * 14;
          this.spawn(
            "spark",
            ex + (this.rand() - 0.5) * 1.2,
            ey + 0.6 + this.rand() * 0.6,
            ez + (this.rand() - 0.5) * 1.6,
            Math.cos(ang) * spd,
            5 + this.rand() * 12,
            Math.sin(ang) * spd,
            0.36 + this.rand() * 0.28,
            0.78,
            0.22,
            -16,
            this.rand() > 0.4 ? "#ff6b1a" : "#fef08a",
            1.0,
          );
        }
        for (let i = 0; i < 14; i++) {
          const ang = this.rand() * Math.PI * 2;
          const spd = 2.5 + this.rand() * 9;
          this.spawn(
            "smoke",
            ex + (this.rand() - 0.5) * 1.4,
            ey + 0.6 + this.rand() * 0.7,
            ez + (this.rand() - 0.5) * 1.6,
            Math.cos(ang) * spd,
            2.4 + this.rand() * 6,
            Math.sin(ang) * spd,
            0.78 + this.rand() * 0.42,
            1.1,
            3.4,
            1.4,
            i < 5 ? "#ff7b1a" : "#272b34",
            0.74,
          );
        }
      } else if (event.type === "MINI_TURBO" || event.type === "BOOST_PAD") {
        const [ex, ey, ez] = event.position;
        const yaw = simulationRuntime.vehicle.yaw;
        const backX = Math.sin(yaw);
        const backZ = Math.cos(yaw);
        const col = event.type === "MINI_TURBO" && event.tier === 1 ? "#ffae00" : "#00f0ff";
        for (let i = 0; i < 16; i++) {
          this.spawn(
            "spark",
            ex + backX * 2.3 + (this.rand() - 0.5) * 1.0,
            ey + 0.42 + (this.rand() - 0.5) * 0.25,
            ez + backZ * 2.3 + (this.rand() - 0.5) * 1.0,
            backX * (13 + this.rand() * 16) + (this.rand() - 0.5) * 4,
            0.8 + this.rand() * 2.6,
            backZ * (13 + this.rand() * 16) + (this.rand() - 0.5) * 4,
            0.24 + this.rand() * 0.16,
            0.44,
            0.1,
            -3,
            col,
            0.95,
          );
        }
      } else if (event.type === "PICKUP_COLLECTED") {
        const [ex, ey, ez] = event.position;
        for (let i = 0; i < 16; i++) {
          const ang = (i / 16) * Math.PI * 2;
          const spd = 4.5 + this.rand() * 7.5;
          this.spawn(
            "spark",
            ex,
            ey + 1.1,
            ez,
            Math.cos(ang) * spd,
            4 + this.rand() * 6,
            Math.sin(ang) * spd,
            0.34 + this.rand() * 0.18,
            0.46,
            0.1,
            -5,
            i % 2 === 0 ? "#00e5ff" : "#ffbe0b",
            0.95,
          );
        }
      } else if (event.type === "WEAPON_USED" && event.weapon === "nitro") {
        const [ex, ey, ez] = event.position;
        const backX = Math.sin(event.yaw);
        const backZ = Math.cos(event.yaw);
        for (let i = 0; i < 20; i++) {
          this.spawn(
            "spark",
            ex + backX * 2.4 + (this.rand() - 0.5) * 1.2,
            ey + 0.5 + (this.rand() - 0.5) * 0.3,
            ez + backZ * 2.4 + (this.rand() - 0.5) * 1.2,
            backX * (16 + this.rand() * 18) + (this.rand() - 0.5) * 5,
            1.2 + this.rand() * 3,
            backZ * (16 + this.rand() * 18) + (this.rand() - 0.5) * 5,
            0.28 + this.rand() * 0.18,
            0.52,
            0.12,
            -2,
            i % 3 === 0 ? "#ffffff" : "#00f0ff",
            0.95,
          );
        }
      } else if (event.type === "WEAPON_HIT") {
        const [ex, ey, ez] = event.position;
        const colA = event.blockedByShield ? "#34d399" : "#ff6b1a";
        const colB = event.blockedByShield ? "#38bdf8" : "#fef08a";
        for (let i = 0; i < 20; i++) {
          const ang = this.rand() * Math.PI * 2;
          const spd = 4 + this.rand() * 14;
          this.spawn(
            "spark",
            ex + (this.rand() - 0.5) * 1.0,
            ey + 0.75 + this.rand() * 0.5,
            ez + (this.rand() - 0.5) * 1.0,
            Math.cos(ang) * spd,
            4 + this.rand() * 10,
            Math.sin(ang) * spd,
            0.34 + this.rand() * 0.24,
            0.66,
            0.16,
            -14,
            i % 2 === 0 ? colA : colB,
            0.98,
          );
        }
        if (!event.blockedByShield) {
          for (let i = 0; i < 10; i++) {
            const ang = this.rand() * Math.PI * 2;
            const spd = 2 + this.rand() * 7;
            this.spawn(
              "smoke",
              ex + (this.rand() - 0.5) * 1.1,
              ey + 0.65,
              ez + (this.rand() - 0.5) * 1.1,
              Math.cos(ang) * spd,
              2.2 + this.rand() * 4.5,
              Math.sin(ang) * spd,
              0.68 + this.rand() * 0.35,
              0.95,
              2.9,
              1.6,
              i < 4 ? "#ff8c1a" : "#3a3f4a",
              0.68,
            );
          }
        }
      } else if (event.type === "LANDING") {
        const [ex, ey, ez] = event.position;
        for (let i = 0; i < 10; i++) {
          const ang = (i / 10) * Math.PI * 2 + this.rand() * 0.3;
          this.spawn(
            "smoke",
            ex + Math.cos(ang) * 1.0,
            ey + 0.25,
            ez + Math.sin(ang) * 1.0,
            Math.cos(ang) * 5.2,
            1.1 + this.rand() * 1.4,
            Math.sin(ang) * 5.2,
            0.46 + this.rand() * 0.22,
            0.75,
            2.1,
            -0.5,
            "#d9a074",
            0.48,
          );
        }
      }
    });
  }

  private rand(): number {
    this.rng = (this.rng * 16807) % 2147483647;
    return (this.rng - 1) / 2147483646;
  }

  private spawn(
    kind: "smoke" | "spark",
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    sizeStart: number,
    sizeEnd: number,
    gravity: number,
    hex: string,
    alphaMax = 0.6,
  ): void {
    const c = Color3.FromHexString(hex);
    const pool = kind === "smoke" ? this.smokePool : this.sparkPool;
    const idx =
      kind === "smoke"
        ? (this.smokeCursor = (this.smokeCursor + 1) % MAX_SMOKE)
        : (this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS);
    const p = pool[idx]!;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.age = 0;
    p.life = life;
    p.sizeStart = sizeStart;
    p.sizeEnd = sizeEnd;
    p.gravity = gravity;
    p.r = c.r;
    p.g = c.g;
    p.b = c.b;
    p.alphaMax = alphaMax;
    p.rot = this.rand() * Math.PI * 2;
    p.rotSpeed = (this.rand() - 0.5) * 3.0;
  }

  private spawnSkid(x: number, y: number, z: number, yaw: number, length: number): void {
    this.skidCursor = (this.skidCursor + 1) % MAX_SKIDS;
    const s = this.skids[this.skidCursor]!;
    s.active = true;
    s.x = x;
    s.y = y;
    s.z = z;
    s.yaw = yaw;
    s.length = Math.max(0.55, Math.min(2.4, length));
    s.age = 0;
    s.life = 5.5;
  }

  public update(deltaSeconds: number, camera: Camera): void {
    const dt = Math.min(deltaSeconds, 0.05);
    const veh = simulationRuntime.vehicle;
    const phase = simulationRuntime.phase;

    if (phase === "racing" || phase === "finished") {
      const [vx, vy, vz] = veh.renderPosition;
      const yaw = veh.renderYaw;
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      const backX = Math.sin(yaw);
      const backZ = Math.cos(yaw);

      // 1. Drift tire smoke, mini-turbo sparks, & feathered rubber skid marks
      if (veh.isGrounded && veh.isDrifting && Math.abs(veh.forwardSpeed) > 10) {
        this.driftAccum += dt;
        while (this.driftAccum >= 0.03) {
          this.driftAccum -= 0.03;
          for (const side of [-1, 1] as const) {
            const wx = vx + rightX * (side * 1.06) + backX * 1.38;
            const wz = vz + rightZ * (side * 1.06) + backZ * 1.38;
            this.spawn(
              "smoke",
              wx,
              vy + 0.22,
              wz,
              backX * 2.5 + (this.rand() - 0.5) * 1.8,
              0.9 + this.rand() * 1.3,
              backZ * 2.5 + (this.rand() - 0.5) * 1.8,
              0.46 + this.rand() * 0.24,
              0.45,
              1.65,
              0.45,
              veh.driftTier >= 2 ? "#c7f2ff" : "#e2d4c5",
              0.46,
            );
            if (veh.driftTier >= 1) {
              const sparkCol = veh.driftTier === 2 ? "#00f0ff" : "#ffae00";
              this.spawn(
                "spark",
                wx,
                vy + 0.16,
                wz,
                backX * (6 + this.rand() * 8) + rightX * (side * 2.4 + (this.rand() - 0.5) * 2),
                2.2 + this.rand() * 3.8,
                backZ * (6 + this.rand() * 8) + rightZ * (side * 2.4 + (this.rand() - 0.5) * 2),
                0.2 + this.rand() * 0.14,
                0.32,
                0.08,
                -18,
                sparkCol,
                0.95,
              );
            }
          }
        }

        this.skidAccum += dt;
        if (this.skidAccum >= 0.035) {
          this.skidAccum = 0;
          const speed = Math.hypot(veh.vx, veh.vz);
          const travelYaw = Math.atan2(-veh.vx, -veh.vz);
          const len = speed * 0.046;
          for (const side of [-1, 1] as const) {
            this.spawnSkid(
              vx + rightX * (side * 1.06) + backX * 1.38,
              0.045,
              vz + rightZ * (side * 1.06) + backZ * 1.38,
              travelYaw,
              len,
            );
          }
        }
      } else {
        this.driftAccum = 0;
        this.skidAccum = 0;
      }

      // 2. Nitro boost exhaust plasma sparks
      if (veh.isBoosting) {
        this.boostAccum += dt;
        while (this.boostAccum >= 0.028) {
          this.boostAccum -= 0.028;
          const col =
            veh.padBoostRemaining > 0 || veh.driftTier === 2
              ? "#00f0ff"
              : simulationRuntime.stats.livery.emissive;
          for (const side of [-1, 1] as const) {
            this.spawn(
              "spark",
              vx + rightX * (side * 0.42) + backX * 2.42,
              vy + 0.48 + (this.rand() - 0.5) * 0.12,
              vz + rightZ * (side * 0.42) + backZ * 2.42,
              backX * (10 + this.rand() * 11) + (this.rand() - 0.5) * 1.6,
              0.35 + this.rand() * 1.1,
              backZ * (10 + this.rand() * 11) + (this.rand() - 0.5) * 1.6,
              0.18 + this.rand() * 0.1,
              0.36,
              0.08,
              -1.5,
              col,
              0.92,
            );
          }
        }
      } else {
        this.boostAccum = 0;
      }

      // 3. Wreck smoke plumes
      this.wreckAccum += dt;
      if (this.wreckAccum >= 0.075) {
        this.wreckAccum = 0;
        if (veh.wreckTimer > 0) {
          this.spawn(
            "smoke",
            vx + (this.rand() - 0.5) * 0.9,
            vy + 0.72,
            vz + (this.rand() - 0.5) * 0.9,
            (this.rand() - 0.5) * 2.2,
            2.6 + this.rand() * 2.2,
            (this.rand() - 0.5) * 2.2,
            0.75 + this.rand() * 0.35,
            0.85,
            2.35,
            1.4,
            this.rand() > 0.3 ? "#2b303a" : "#ff6b1a",
            0.66,
          );
        }
        for (let i = 0; i < simulationRuntime.opponents.length; i++) {
          const ai = simulationRuntime.opponents[i]!;
          if (ai.wreckTimer > 0) {
            this.spawn(
              "smoke",
              ai.position[0] + (this.rand() - 0.5) * 0.9,
              ai.position[1] + 0.72,
              ai.position[2] + (this.rand() - 0.5) * 0.9,
              (this.rand() - 0.5) * 2.2,
              2.6 + this.rand() * 2.2,
              (this.rand() - 0.5) * 2.2,
              0.72 + this.rand() * 0.3,
              0.8,
              2.25,
              1.4,
              this.rand() > 0.35 ? "#2b303a" : "#ff6b1a",
              0.64,
            );
          }
        }
      }

      // 4. Homing missile trails
      this.missileAccum += dt;
      if (this.missileAccum >= 0.028) {
        this.missileAccum = 0;
        for (let i = 0; i < simulationRuntime.missiles.length; i++) {
          const m = simulationRuntime.missiles[i]!;
          if (!m.active) continue;
          const mbx = Math.sin(m.yaw);
          const mbz = Math.cos(m.yaw);
          this.spawn(
            "smoke",
            m.x + mbx * 1.15,
            1.02,
            m.z + mbz * 1.15,
            mbx * 3 + (this.rand() - 0.5) * 1.4,
            0.4 + this.rand() * 0.8,
            mbz * 3 + (this.rand() - 0.5) * 1.4,
            0.34 + this.rand() * 0.14,
            0.46,
            1.35,
            0.6,
            "#f5e9dc",
            0.46,
          );
          this.spawn(
            "spark",
            m.x + mbx * 1.05,
            1.02,
            m.z + mbz * 1.05,
            mbx * 8 + (this.rand() - 0.5) * 2,
            (this.rand() - 0.5) * 1.4,
            mbz * 8 + (this.rand() - 0.5) * 2,
            0.16,
            0.34,
            0.08,
            -2,
            "#ffae00",
            0.94,
          );
        }
      }
    }

    // Extract camera basis vectors for smooth CPU-billboarded ThinInstances
    const camMat = camera.getWorldMatrix();
    const mArr = camMat.m;
    this.camRight.set(mArr[0]!, mArr[1]!, mArr[2]!).normalize();
    this.camUp.set(mArr[4]!, mArr[5]!, mArr[6]!).normalize();
    this.camForward.set(mArr[8]!, mArr[9]!, mArr[10]!).normalize();

    // Update smoke ThinInstances
    for (let i = 0; i < MAX_SMOKE; i++) {
      const p = this.smokePool[i]!;
      if (!p.active) {
        ZERO_MATRIX.copyToArray(this.smokeMats, i * 16);
        this.smokeCols[i * 4 + 3] = 0;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        ZERO_MATRIX.copyToArray(this.smokeMats, i * 16);
        this.smokeCols[i * 4 + 3] = 0;
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.14, p.y + p.vy * dt);
      p.z += p.vz * dt;
      p.vx *= 1 - 1.5 * dt;
      p.vz *= 1 - 1.5 * dt;
      p.rot += p.rotSpeed * dt;

      const t = p.age / p.life;
      const size = p.sizeStart + (p.sizeEnd - p.sizeStart) * Math.sqrt(t);
      const fadeIn = Math.min(1, t / 0.14);
      const fadeOut = (1 - t) * (1 - t);
      const alpha = p.alphaMax * fadeIn * fadeOut;

      const cosR = Math.cos(p.rot) * size;
      const sinR = Math.sin(p.rot) * size;
      const rx = this.camRight.x * cosR - this.camUp.x * sinR;
      const ry = this.camRight.y * cosR - this.camUp.y * sinR;
      const rz = this.camRight.z * cosR - this.camUp.z * sinR;
      const ux = this.camRight.x * sinR + this.camUp.x * cosR;
      const uy = this.camRight.y * sinR + this.camUp.y * cosR;
      const uz = this.camRight.z * sinR + this.camUp.z * cosR;

      const o = i * 16;
      this.smokeMats[o + 0] = rx;
      this.smokeMats[o + 1] = ry;
      this.smokeMats[o + 2] = rz;
      this.smokeMats[o + 3] = 0;
      this.smokeMats[o + 4] = ux;
      this.smokeMats[o + 5] = uy;
      this.smokeMats[o + 6] = uz;
      this.smokeMats[o + 7] = 0;
      this.smokeMats[o + 8] = this.camForward.x;
      this.smokeMats[o + 9] = this.camForward.y;
      this.smokeMats[o + 10] = this.camForward.z;
      this.smokeMats[o + 11] = 0;
      this.smokeMats[o + 12] = p.x;
      this.smokeMats[o + 13] = p.y;
      this.smokeMats[o + 14] = p.z;
      this.smokeMats[o + 15] = 1;

      this.smokeCols[i * 4] = p.r;
      this.smokeCols[i * 4 + 1] = p.g;
      this.smokeCols[i * 4 + 2] = p.b;
      this.smokeCols[i * 4 + 3] = alpha;
    }
    this.smokeMesh.thinInstanceBufferUpdated("matrix");
    this.smokeMesh.thinInstanceBufferUpdated("color");

    // Update velocity-stretched additive spark ThinInstances
    for (let i = 0; i < MAX_SPARKS; i++) {
      const p = this.sparkPool[i]!;
      if (!p.active) {
        ZERO_MATRIX.copyToArray(this.sparkMats, i * 16);
        this.sparkCols[i * 4 + 3] = 0;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        ZERO_MATRIX.copyToArray(this.sparkMats, i * 16);
        this.sparkCols[i * 4 + 3] = 0;
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.08, p.y + p.vy * dt);
      p.z += p.vz * dt;
      p.vx *= 1 - 0.9 * dt;
      p.vz *= 1 - 0.9 * dt;

      const t = p.age / p.life;
      const baseSize = p.sizeStart + (p.sizeEnd - p.sizeStart) * t;
      const vxProj = p.vx * this.camRight.x + p.vy * this.camRight.y + p.vz * this.camRight.z;
      const vyProj = p.vx * this.camUp.x + p.vy * this.camUp.y + p.vz * this.camUp.z;
      const projLen = Math.hypot(vxProj, vyProj);
      const streak = Math.min(3.8, 1 + projLen * 0.12);
      const dx = projLen > 0.05 ? vxProj / projLen : 0;
      const dy = projLen > 0.05 ? vyProj / projLen : 1;

      // Align local +Y along screen velocity (dx, dy) and local +X perpendicular
      const sx = baseSize * 0.56;
      const sy = baseSize * streak;
      const rx = (this.camRight.x * dy - this.camUp.x * dx) * sx;
      const ry = (this.camRight.y * dy - this.camUp.y * dx) * sx;
      const rz = (this.camRight.z * dy - this.camUp.z * dx) * sx;
      const ux = (this.camRight.x * dx + this.camUp.x * dy) * sy;
      const uy = (this.camRight.y * dx + this.camUp.y * dy) * sy;
      const uz = (this.camRight.z * dx + this.camUp.z * dy) * sy;

      const o = i * 16;
      this.sparkMats[o + 0] = rx;
      this.sparkMats[o + 1] = ry;
      this.sparkMats[o + 2] = rz;
      this.sparkMats[o + 3] = 0;
      this.sparkMats[o + 4] = ux;
      this.sparkMats[o + 5] = uy;
      this.sparkMats[o + 6] = uz;
      this.sparkMats[o + 7] = 0;
      this.sparkMats[o + 8] = this.camForward.x;
      this.sparkMats[o + 9] = this.camForward.y;
      this.sparkMats[o + 10] = this.camForward.z;
      this.sparkMats[o + 11] = 0;
      this.sparkMats[o + 12] = p.x;
      this.sparkMats[o + 13] = p.y;
      this.sparkMats[o + 14] = p.z;
      this.sparkMats[o + 15] = 1;

      this.sparkCols[i * 4] = p.r;
      this.sparkCols[i * 4 + 1] = p.g;
      this.sparkCols[i * 4 + 2] = p.b;
      this.sparkCols[i * 4 + 3] = p.alphaMax * (1 - t);
    }
    this.sparkMesh.thinInstanceBufferUpdated("matrix");
    this.sparkMesh.thinInstanceBufferUpdated("color");

    // Update feathered tire skid ThinInstances
    for (let i = 0; i < MAX_SKIDS; i++) {
      const s = this.skids[i]!;
      if (!s.active) {
        ZERO_MATRIX.copyToArray(this.skidMats, i * 16);
        this.skidCols[i * 4 + 3] = 0;
        continue;
      }
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        ZERO_MATRIX.copyToArray(this.skidMats, i * 16);
        this.skidCols[i * 4 + 3] = 0;
        continue;
      }
      const fade = Math.max(0, 1 - s.age / s.life);
      this.vScale.set(0.36, 1, s.length);
      this.vPos.set(s.x, s.y, s.z);
      Quaternion.RotationAxisToRef(Vector3.Up(), s.yaw, this.qScratch);
      Matrix.ComposeToRef(this.vScale, this.qScratch, this.vPos, this.mScratch);
      this.mScratch.copyToArray(this.skidMats, i * 16);
      this.skidCols[i * 4] = 0.08;
      this.skidCols[i * 4 + 1] = 0.09;
      this.skidCols[i * 4 + 2] = 0.11;
      this.skidCols[i * 4 + 3] = 0.45 * fade;
    }
    this.skidMesh.thinInstanceBufferUpdated("matrix");
    this.skidMesh.thinInstanceBufferUpdated("color");
  }

  public dispose(): void {
    this.unsubscribeEvents();
    this.smokeMesh.dispose(false, true);
    this.sparkMesh.dispose(false, true);
    this.skidMesh.dispose(false, true);
  }
}
