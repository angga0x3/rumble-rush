import {
  Color3,
  Effect,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  ShaderMaterial,
  StandardMaterial,
  TransformNode,
  Vector3,
  type Scene,
} from "@babylonjs/core";
import { distanceToTrackCenterline, type GeneratedTrack } from "@rumble-rush/game-logic";
import type { AppPhase } from "@/stores/useGameStore";
import { createTrackTexturePack, type TrackTexturePack } from "./proceduralTextures";
import {
  buildClosedProfileRibbon,
  buildCurvedRampMeshes,
  buildDesertDuneMesh,
  buildNaturalArchMesh,
  buildSmoothBoulderMesh,
  buildSmoothMesaMesh,
  buildSmoothVisualSamples,
  buildTracksideArchMeshes,
  type ProfilePoint,
} from "./trackGeometry";

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface MesaSpec {
  x: number;
  z: number;
  radius: number;
  height: number;
  rotY: number;
  variant: 0 | 1 | 2;
  tint: string;
}

interface BoulderSpec {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  tint: string;
}

const SKY_SHADER_NAME = "rumbleDesertDuskSky";

function ensureSkyShadersRegistered(): void {
  if (Effect.ShadersStore[`${SKY_SHADER_NAME}VertexShader`]) return;
  Effect.ShadersStore[`${SKY_SHADER_NAME}VertexShader`] = `
    precision highp float;
    attribute vec3 position;
    uniform mat4 world;
    uniform mat4 worldViewProjection;
    varying vec3 vWorldPos;
    void main() {
      vec4 wp = world * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = worldViewProjection * vec4(position, 1.0);
    }
  `;
  Effect.ShadersStore[`${SKY_SHADER_NAME}FragmentShader`] = `
    precision highp float;
    uniform vec3 uZenith;
    uniform vec3 uMid;
    uniform vec3 uWarm;
    uniform vec3 uHorizon;
    uniform vec3 uGlow;
    varying vec3 vWorldPos;

    void main() {
      vec3 dir = normalize(vWorldPos - vec3(120.0, 0.0, 0.0));
      float h = clamp(dir.y, 0.0, 1.0);
      vec3 col = mix(uHorizon, uWarm, smoothstep(0.01, 0.14, h));
      col = mix(col, uMid, smoothstep(0.11, 0.42, h));
      col = mix(col, uZenith, smoothstep(0.36, 0.88, h));

      vec3 sunDir = normalize(vec3(0.22, 0.21, -0.95));
      float sunDot = max(dot(dir, sunDir), 0.0);

      if (dir.y > 0.03) {
        vec2 uv = dir.xz / (dir.y + 0.26);
        float w1 = sin(uv.x * 1.5 + sin(uv.y * 1.15) * 0.85) * 0.5 + 0.5;
        float w2 = cos(uv.y * 2.2 - uv.x * 0.75) * 0.5 + 0.5;
        float cloudMask = smoothstep(0.50, 0.84, w1 * 0.6 + w2 * 0.4)
          * smoothstep(0.03, 0.16, dir.y)
          * smoothstep(0.78, 0.22, dir.y);
        vec3 cloudCol = mix(vec3(0.98, 0.68, 0.50), vec3(1.0, 0.93, 0.78), pow(sunDot, 2.0));
        col = mix(col, cloudCol, cloudMask * 0.48);
      }

      col += uGlow * pow(sunDot, 9.0) * 0.45;
      col += vec3(1.0, 0.97, 0.88) * smoothstep(0.9958, 0.999, sunDot) * 1.25;
      gl_FragColor = vec4(col, 1.0);
    }
  `;
}

function generateCanyonEnvironment(track: GeneratedTrack) {
  const rand = createSeededRandom(20261215);
  const tints = ["#f8d5c2", "#e8b39a", "#ffdcc4", "#d99d84", "#f0c2a8"];
  const halfRoad = track.roadWidth * 0.5;

  const mesas: MesaSpec[] = [];
  let attempts = 0;
  while (mesas.length < 40 && attempts < 1200) {
    attempts++;
    const x = -190 + rand() * 680;
    const z = -430 + rand() * 880;
    const radius = 16 + rand() * 30;
    const clearance = distanceToTrackCenterline(track, x, z);
    if (clearance < halfRoad + radius + 24) continue;

    let overlaps = false;
    for (const m of mesas) {
      if (Math.hypot(m.x - x, m.z - z) < (m.radius + radius) * 0.74) {
        overlaps = true;
        break;
      }
    }
    if (overlaps) continue;

    mesas.push({
      x,
      z,
      radius,
      height: 16 + rand() * 36,
      rotY: rand() * Math.PI * 2,
      variant: (mesas.length % 3) as 0 | 1 | 2,
      tint: tints[Math.floor(rand() * tints.length)]!,
    });
  }

  const rimCount = 20;
  for (let i = 0; i < rimCount; i++) {
    const angle = (i / rimCount) * Math.PI * 2 + (rand() - 0.5) * 0.12;
    const dist = 540 + rand() * 140;
    const radius = 82 + rand() * 68;
    mesas.push({
      x: 120 + Math.cos(angle) * dist,
      z: 10 + Math.sin(angle) * dist,
      radius,
      height: 68 + rand() * 76,
      rotY: rand() * Math.PI * 2,
      variant: (i % 3) as 0 | 1 | 2,
      tint: tints[i % 3]!,
    });
  }

  const boulders: BoulderSpec[] = [];
  attempts = 0;
  while (boulders.length < 60 && attempts < 1400) {
    attempts++;
    const x = -140 + rand() * 580;
    const z = -340 + rand() * 720;
    const scale = 1.2 + rand() * 3.1;
    const clearance = distanceToTrackCenterline(track, x, z);
    if (clearance < halfRoad + scale + 7.5) continue;
    boulders.push({
      x,
      y: scale * 0.25,
      z,
      sx: scale * (0.9 + rand() * 0.6),
      sy: scale * (0.55 + rand() * 0.45),
      sz: scale * (0.85 + rand() * 0.6),
      rotX: (rand() - 0.5) * 0.35,
      rotY: rand() * Math.PI * 2,
      rotZ: (rand() - 0.5) * 0.35,
      tint: tints[Math.floor(rand() * tints.length)]!,
    });
  }

  return { mesas, boulders };
}

/**
 * Smooth Babylon.js Neon Canyon environment:
 *  - 360-station Catmull-Rom asphalt road, beveled curbs, curved concrete barriers & blooming neon tubes
 *  - Corridor-dense zero-clipping desert dunes, ThinInstanced smooth sandstone mesas, boulders & gooseneck lamps
 *  - Monumental curved catenary canyon arches, tubular Start Gantry with reactive countdown lights & checkpoint gates
 */
export class BabylonNeonCanyon {
  public readonly root: TransformNode;
  public readonly textures: TrackTexturePack;

  private readonly gantryLightMats: StandardMaterial[] = [];
  private readonly checkpointNeonMats = new Map<number, StandardMaterial>();
  private lastNextCp = -1;
  private lastPhase: AppPhase | "" = "";
  private lastCountdown = -1;

  constructor(private readonly track: GeneratedTrack, private readonly scene: Scene) {
    this.root = new TransformNode("neonCanyonRoot", scene);
    this.textures = createTrackTexturePack(scene);

    this.buildSkyDome();
    this.buildDunesAndRoad();
    this.buildTrackFeatures();
    this.buildCanyonScenery();
  }

  private buildSkyDome(): void {
    ensureSkyShadersRegistered();
    const sky = MeshBuilder.CreateSphere(
      "desertDuskSky",
      { diameter: 2240, segments: 24, sideOrientation: Mesh.BACKSIDE },
      this.scene,
    );
    sky.position.set(120, 0, 0);
    sky.isPickable = false;
    sky.infiniteDistance = false;
    sky.applyFog = false;

    const skyMat = new ShaderMaterial(
      "desertDuskSkyMat",
      this.scene,
      { vertex: SKY_SHADER_NAME, fragment: SKY_SHADER_NAME },
      {
        attributes: ["position"],
        uniforms: ["world", "worldViewProjection", "uZenith", "uMid", "uWarm", "uHorizon", "uGlow"],
      },
    );
    skyMat.backFaceCulling = false;
    skyMat.disableDepthWrite = true;
    skyMat.setColor3("uZenith", Color3.FromHexString("#0f2c4c"));
    skyMat.setColor3("uMid", Color3.FromHexString("#2b6488"));
    skyMat.setColor3("uWarm", Color3.FromHexString("#e07c58"));
    skyMat.setColor3("uHorizon", Color3.FromHexString("#f7a965"));
    skyMat.setColor3("uGlow", Color3.FromHexString("#ffe3ad"));
    sky.material = skyMat;
    sky.parent = this.root;
  }

  private buildDunesAndRoad(): void {
    const hw = this.track.roadWidth * 0.5;
    const denseSamples = buildSmoothVisualSamples(this.track.samples, this.track.totalLength, 2);

    // 1. Corridor-dense zero-clipping desert dunes (matte StandardMaterial, zero PBR overdraw)
    const dunes = buildDesertDuneMesh(this.track, this.scene);
    dunes.position.set(120, -0.22, 10);
    dunes.receiveShadows = true;
    const sandMat = new StandardMaterial("desertSandMat", this.scene);
    sandMat.diffuseTexture = this.textures.sand;
    sandMat.specularColor = Color3.Black();
    dunes.material = sandMat;
    dunes.parent = this.root;

    // 2. Smooth 360-segment cambered asphalt road
    const roadProfile: ProfilePoint[] = [
      { offset: -hw, y: 0.015, u: 0 },
      { offset: 0, y: 0.028, u: 0.5 },
      { offset: hw, y: 0.015, u: 1 },
    ];
    const road = buildClosedProfileRibbon(
      "trackAsphaltRoad",
      denseSamples,
      this.track.totalLength,
      roadProfile,
      16,
      this.scene,
    );
    road.receiveShadows = true;
    road.alwaysSelectAsActiveMesh = true;
    const roadMat = new StandardMaterial("trackAsphaltMat", this.scene);
    roadMat.diffuseTexture = this.textures.asphaltMap;
    roadMat.bumpTexture = this.textures.asphaltBump;
    roadMat.bumpTexture.level = 0.28;
    roadMat.specularColor = new Color3(0.18, 0.17, 0.16);
    roadMat.specularPower = 36;
    road.material = roadMat;
    road.parent = this.root;

    // 3. Beveled red-white apex rumble curbs
    const leftCurbProfile: ProfilePoint[] = [
      { offset: -hw - 1.56, y: 0.03, u: 0 },
      { offset: -hw - 1.25, y: 0.088, u: 0.3 },
      { offset: -hw - 0.32, y: 0.068, u: 0.78 },
      { offset: -hw + 0.02, y: 0.016, u: 1 },
    ];
    const rightCurbProfile: ProfilePoint[] = [
      { offset: hw - 0.02, y: 0.016, u: 0 },
      { offset: hw + 0.32, y: 0.068, u: 0.22 },
      { offset: hw + 1.25, y: 0.088, u: 0.7 },
      { offset: hw + 1.56, y: 0.03, u: 1 },
    ];
    const curbMat = new StandardMaterial("trackCurbMat", this.scene);
    curbMat.diffuseTexture = this.textures.curb;
    curbMat.specularColor = new Color3(0.15, 0.15, 0.15);
    curbMat.specularPower = 24;

    const leftCurb = buildClosedProfileRibbon(
      "trackLeftCurb",
      denseSamples,
      this.track.totalLength,
      leftCurbProfile,
      7.5,
      this.scene,
    );
    const rightCurb = buildClosedProfileRibbon(
      "trackRightCurb",
      denseSamples,
      this.track.totalLength,
      rightCurbProfile,
      7.5,
      this.scene,
    );
    leftCurb.material = curbMat;
    rightCurb.material = curbMat;
    leftCurb.receiveShadows = true;
    rightCurb.receiveShadows = true;
    leftCurb.alwaysSelectAsActiveMesh = true;
    rightCurb.alwaysSelectAsActiveMesh = true;
    leftCurb.parent = this.root;
    rightCurb.parent = this.root;

    // 4. Unified smooth curved Jersey/tech concrete barriers
    const makeBarrierProfile = (side: -1 | 1): ProfilePoint[] => {
      const pts: Array<[number, number, number]> = [
        [hw + 1.48, -0.22, 0],
        [hw + 1.62, 0.54, 0.24],
        [hw + 1.78, 1.22, 0.48],
        [hw + 2.28, 1.22, 0.68],
        [hw + 2.66, -0.28, 1],
      ];
      if (side === -1) {
        return [...pts].reverse().map(([off, y, u]) => ({ offset: -off, y, u: 1 - u }));
      }
      return pts.map(([off, y, u]) => ({ offset: off, y, u }));
    };
    const barrierMat = new StandardMaterial("trackBarrierMat", this.scene);
    barrierMat.diffuseTexture = this.textures.barrier;
    barrierMat.specularColor = new Color3(0.32, 0.36, 0.42);
    barrierMat.specularPower = 48;
    barrierMat.backFaceCulling = false;

    const leftBarrier = buildClosedProfileRibbon(
      "trackLeftBarrier",
      denseSamples,
      this.track.totalLength,
      makeBarrierProfile(-1),
      18,
      this.scene,
    );
    const rightBarrier = buildClosedProfileRibbon(
      "trackRightBarrier",
      denseSamples,
      this.track.totalLength,
      makeBarrierProfile(1),
      18,
      this.scene,
    );
    leftBarrier.material = barrierMat;
    rightBarrier.material = barrierMat;
    leftBarrier.receiveShadows = true;
    rightBarrier.receiveShadows = true;
    leftBarrier.alwaysSelectAsActiveMesh = true;
    rightBarrier.alwaysSelectAsActiveMesh = true;
    leftBarrier.parent = this.root;
    rightBarrier.parent = this.root;

    // 5. Smooth cylindrical glowing neon guardrail tubes (blooms cleanly in GlowLayer!)
    const makeNeonTubeProfile = (side: -1 | 1): ProfilePoint[] => {
      const cx = side * (hw + 1.62);
      const cy = 0.96;
      const r = 0.095;
      const segs = 6;
      const out: ProfilePoint[] = [];
      for (let k = 0; k <= segs; k++) {
        const a = (k / segs) * Math.PI * 2;
        out.push({ offset: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, u: k / segs });
      }
      return out;
    };

    const cyanNeonMat = new StandardMaterial("leftNeonRailMat", this.scene);
    cyanNeonMat.diffuseColor = Color3.FromHexString("#00e5ff");
    cyanNeonMat.emissiveColor = Color3.FromHexString("#00e5ff");
    cyanNeonMat.disableLighting = true;

    const amberNeonMat = new StandardMaterial("rightNeonRailMat", this.scene);
    amberNeonMat.diffuseColor = Color3.FromHexString("#ff9f1c");
    amberNeonMat.emissiveColor = Color3.FromHexString("#ff9f1c");
    amberNeonMat.disableLighting = true;

    const leftNeon = buildClosedProfileRibbon(
      "trackLeftNeonTube",
      denseSamples,
      this.track.totalLength,
      makeNeonTubeProfile(-1),
      16,
      this.scene,
      true,
    );
    const rightNeon = buildClosedProfileRibbon(
      "trackRightNeonTube",
      denseSamples,
      this.track.totalLength,
      makeNeonTubeProfile(1),
      16,
      this.scene,
      true,
    );
    leftNeon.material = cyanNeonMat;
    rightNeon.material = amberNeonMat;
    leftNeon.alwaysSelectAsActiveMesh = true;
    rightNeon.alwaysSelectAsActiveMesh = true;
    leftNeon.parent = this.root;
    rightNeon.parent = this.root;
  }

  private buildTrackFeatures(): void {
    const props = buildTracksideArchMeshes(this.track.roadWidth, this.scene);

    // 1. Animated turbo boost pads
    const boostMat = new StandardMaterial("boostPadMat", this.scene);
    boostMat.diffuseTexture = this.textures.boostPad;
    boostMat.emissiveTexture = this.textures.boostPad;
    boostMat.emissiveColor = Color3.FromHexString("#00e5ff");
    boostMat.specularColor = Color3.Black();
    boostMat.zOffset = -2;

    for (const pad of this.track.boostPads) {
      const m = MeshBuilder.CreateGround(
        `boostPad_${pad.id}`,
        { width: pad.width, height: pad.length },
        this.scene,
      );
      m.position.set(pad.position[0], 0.06, pad.position[2]);
      m.rotation.y = pad.yaw;
      m.material = boostMat;
      m.isPickable = false;
      m.parent = this.root;
    }

    // 2. Smooth concave jump ramps + glowing side rails
    const rampDeckMat = new StandardMaterial("rampDeckMat", this.scene);
    rampDeckMat.diffuseTexture = this.textures.ramp;
    rampDeckMat.specularColor = new Color3(0.35, 0.35, 0.4);
    rampDeckMat.specularPower = 48;

    const rampRailMat = new StandardMaterial("rampRailMat", this.scene);
    rampRailMat.emissiveColor = Color3.FromHexString("#00e5ff");
    rampRailMat.disableLighting = true;

    for (const ramp of this.track.ramps) {
      const holder = new TransformNode(`ramp_${ramp.id}`, this.scene);
      holder.position.set(ramp.position[0], 0.03, ramp.position[2]);
      holder.rotation.y = ramp.yaw;
      holder.parent = this.root;

      const { deck, rails } = buildCurvedRampMeshes(
        `rampMesh_${ramp.id}`,
        ramp.width,
        ramp.length,
        ramp.height,
        this.scene,
      );
      deck.material = rampDeckMat;
      deck.receiveShadows = true;
      deck.parent = holder;
      rails.material = rampRailMat;
      rails.parent = holder;
    }

    // 3. Circular starting grid rings
    const gridRingMat = new StandardMaterial("gridRingMat", this.scene);
    gridRingMat.emissiveColor = Color3.FromHexString("#f8fafc");
    gridRingMat.alpha = 0.36;
    gridRingMat.disableLighting = true;

    for (const slot of this.track.startingGrid) {
      const ring = MeshBuilder.CreateTorus(
        `gridSlot_${slot.slot}`,
        { diameter: 3.0, thickness: 0.14, tessellation: 28 },
        this.scene,
      );
      ring.position.set(slot.position[0], 0.05, slot.position[2]);
      ring.scaling.y = 0.08;
      ring.material = gridRingMat;
      ring.isPickable = false;
      ring.parent = this.root;
    }

    // 4. Circular glowing pickup floor pads
    const padRingMat = new StandardMaterial("pickupFloorRingMat", this.scene);
    padRingMat.emissiveColor = Color3.FromHexString("#00e5ff");
    padRingMat.alpha = 0.65;
    padRingMat.disableLighting = true;

    for (const pad of this.track.pickupPads) {
      const ring = MeshBuilder.CreateTorus(
        `pickupPadFloor_${pad.id}`,
        { diameter: 2.04, thickness: 0.18, tessellation: 24 },
        this.scene,
      );
      ring.position.set(pad.position[0], 0.06, pad.position[2]);
      ring.scaling.y = 0.08;
      ring.material = padRingMat;
      ring.isPickable = false;
      ring.parent = this.root;
    }

    // 5. Sleek curved Start / Finish Gantry
    const finishCp = this.track.checkpoints[0]!;
    const gantryNode = new TransformNode("startFinishGantry", this.scene);
    gantryNode.position.set(finishCp.position[0], finishCp.position[1], finishCp.position[2]);
    gantryNode.rotation.y = finishCp.yaw;
    gantryNode.parent = this.root;

    const checkerMat = new StandardMaterial("finishCheckerMat", this.scene);
    checkerMat.diffuseTexture = this.textures.checker;
    checkerMat.specularColor = new Color3(0.15, 0.15, 0.15);
    checkerMat.zOffset = -2;
    const checkerPlane = MeshBuilder.CreateGround(
      "finishCheckerStrip",
      { width: this.track.roadWidth - 0.8, height: 3.8 },
      this.scene,
    );
    checkerPlane.position.y = 0.055;
    checkerPlane.material = checkerMat;
    checkerPlane.isPickable = false;
    checkerPlane.parent = gantryNode;

    const darkMetalMat = new StandardMaterial("gantryMetalMat", this.scene);
    darkMetalMat.diffuseColor = Color3.FromHexString("#18212d");
    darkMetalMat.specularColor = new Color3(0.45, 0.52, 0.6);
    darkMetalMat.specularPower = 64;

    const gantryTrimMat = new StandardMaterial("gantryTrimMat", this.scene);
    gantryTrimMat.emissiveColor = Color3.FromHexString("#00e5ff");
    gantryTrimMat.disableLighting = true;

    props.gantryArch.material = darkMetalMat;
    props.gantryArch.parent = gantryNode;
    props.gantryTrim.material = gantryTrimMat;
    props.gantryTrim.parent = gantryNode;

    props.gantryBannerShell.position.set(0, 11.45, 0);
    props.gantryBannerShell.material = darkMetalMat;
    props.gantryBannerShell.parent = gantryNode;

    const bannerMat = new StandardMaterial("gantryBannerMat", this.scene);
    bannerMat.diffuseTexture = this.textures.gantryBanner;
    bannerMat.emissiveTexture = this.textures.gantryBanner;
    bannerMat.emissiveColor = new Color3(0.78, 0.78, 0.78);
    bannerMat.specularColor = Color3.Black();

    const bannerFront = MeshBuilder.CreatePlane("gantryBannerFront", { width: 20.6, height: 2.0 }, this.scene);
    bannerFront.position.set(0, 11.45, 1.06);
    bannerFront.material = bannerMat;
    bannerFront.isPickable = false;
    bannerFront.parent = gantryNode;

    const bannerBack = MeshBuilder.CreatePlane("gantryBannerBack", { width: 20.6, height: 2.0 }, this.scene);
    bannerBack.position.set(0, 11.45, -1.06);
    bannerBack.rotation.y = Math.PI;
    bannerBack.material = bannerMat;
    bannerBack.isPickable = false;
    bannerBack.parent = gantryNode;

    // 5 rounded countdown signal pods
    const podMat = new StandardMaterial("countdownPodMat", this.scene);
    podMat.diffuseColor = Color3.FromHexString("#121821");
    podMat.specularColor = new Color3(0.4, 0.45, 0.52);

    const lightOffsets = [-3.4, -1.7, 0, 1.7, 3.4];
    for (let i = 0; i < lightOffsets.length; i++) {
      const lx = lightOffsets[i]!;
      const pod = MeshBuilder.CreateCylinder(
        `gantryPod_${i}`,
        { diameter: 0.84, height: 1.9, tessellation: 14 },
        this.scene,
      );
      pod.position.set(lx, 9.85, 0);
      pod.rotation.x = Math.PI / 2;
      pod.material = podMat;
      pod.isPickable = false;
      pod.parent = gantryNode;

      const bulbMat = new StandardMaterial(`gantryBulbMat_${i}`, this.scene);
      bulbMat.emissiveColor = Color3.FromHexString("#00e5ff");
      bulbMat.disableLighting = true;
      this.gantryLightMats.push(bulbMat);

      for (const zSide of [-0.97, 0.97]) {
        const lens = MeshBuilder.CreateCylinder(
          `gantryLens_${i}_${zSide > 0 ? "f" : "b"}`,
          { diameter: 0.62, height: 0.08, tessellation: 14 },
          this.scene,
        );
        lens.position.set(lx, 9.85, zSide);
        lens.rotation.x = Math.PI / 2;
        lens.material = bulbMat;
        lens.isPickable = false;
        lens.parent = gantryNode;
      }
    }

    // 6. Smooth parabolic tubular checkpoint arches (1..9)
    const cpFrameMat = new StandardMaterial("cpFrameMat", this.scene);
    cpFrameMat.diffuseColor = Color3.FromHexString("#1d2734");
    cpFrameMat.specularColor = new Color3(0.35, 0.42, 0.5);

    for (const cp of this.track.checkpoints.slice(1)) {
      const cpNode = new TransformNode(`cpGate_${cp.index}`, this.scene);
      cpNode.position.set(cp.position[0], cp.position[1], cp.position[2]);
      cpNode.rotation.y = cp.yaw;
      cpNode.parent = this.root;

      const frame = MeshBuilder.CreateTube(
        `cpFrame_${cp.index}`,
        { path: props.cpFramePath, radius: 0.28, tessellation: 10, cap: Mesh.CAP_ALL },
        this.scene,
      );
      frame.material = cpFrameMat;
      frame.isPickable = false;
      frame.parent = cpNode;

      const neonMat = new StandardMaterial(`cpNeonMat_${cp.index}`, this.scene);
      neonMat.emissiveColor = Color3.FromHexString("#ff9f1c");
      neonMat.disableLighting = true;
      this.checkpointNeonMats.set(cp.index, neonMat);

      const neon = MeshBuilder.CreateTube(
        `cpNeon_${cp.index}`,
        { path: props.cpNeonPath, radius: 0.14, tessellation: 8, cap: Mesh.CAP_ALL },
        this.scene,
      );
      neon.material = neonMat;
      neon.isPickable = false;
      neon.parent = cpNode;
    }

    // 7. Rounded corner warning chevron signs
    const postMat = new StandardMaterial("turnSignPostMat", this.scene);
    postMat.diffuseColor = Color3.FromHexString("#252f3d");
    const boardMat = new StandardMaterial("turnSignBoardMat", this.scene);
    boardMat.diffuseColor = Color3.FromHexString("#141a22");

    const chevronMatR = new StandardMaterial("turnChevronMatR", this.scene);
    chevronMatR.diffuseTexture = this.textures.chevronRight;
    chevronMatR.emissiveTexture = this.textures.chevronRight;
    chevronMatR.emissiveColor = Color3.FromHexString("#ff9f1c");
    chevronMatR.useAlphaFromDiffuseTexture = true;
    chevronMatR.backFaceCulling = false;

    const chevronMatL = new StandardMaterial("turnChevronMatL", this.scene);
    chevronMatL.diffuseTexture = this.textures.chevronLeft;
    chevronMatL.emissiveTexture = this.textures.chevronLeft;
    chevronMatL.emissiveColor = Color3.FromHexString("#ff9f1c");
    chevronMatL.useAlphaFromDiffuseTexture = true;
    chevronMatL.backFaceCulling = false;

    for (const sign of this.track.turnSigns) {
      const sNode = new TransformNode(`turnSign_${sign.id}`, this.scene);
      sNode.position.set(sign.position[0], sign.position[1], sign.position[2]);
      sNode.rotation.y = sign.yaw;
      sNode.parent = this.root;

      const post = MeshBuilder.CreateCylinder(
        `turnSignPost_${sign.id}`,
        { diameterTop: 0.2, diameterBottom: 0.28, height: 2.65, tessellation: 10 },
        this.scene,
      );
      post.position.y = 1.32;
      post.material = postMat;
      post.isPickable = false;
      post.parent = sNode;

      const face = MeshBuilder.CreatePlane(
        `turnSignFace_${sign.id}`,
        { width: 3.25, height: 1.62 },
        this.scene,
      );
      face.position.set(0, 2.35, 0.12);
      face.material = sign.direction > 0 ? chevronMatR : chevronMatL;
      face.isPickable = false;
      face.parent = sNode;
    }

    // 8. Instanced curved gooseneck trackside lamp pylons (2 draw calls total via ThinInstance!)
    const pylonSamples = this.track.samples.filter((_, idx) => idx % 9 === 0);
    const poleMat = new StandardMaterial("lampPoleMat", this.scene);
    poleMat.diffuseColor = Color3.FromHexString("#1e2734");
    poleMat.specularColor = new Color3(0.4, 0.45, 0.52);

    const lampHeadMat = new StandardMaterial("lampHeadMat", this.scene);
    lampHeadMat.emissiveColor = Color3.FromHexString("#ffae42");
    lampHeadMat.disableLighting = true;

    const lampHeadMaster = MeshBuilder.CreateCapsule(
      "lampHeadMaster",
      { radius: 0.18, height: 1.26, tessellation: 8, subdivisions: 2 },
      this.scene,
    );
    lampHeadMaster.isPickable = false;

    props.lampPole.material = poleMat;
    props.lampPole.alwaysSelectAsActiveMesh = true;
    props.lampPole.parent = this.root;

    lampHeadMaster.material = lampHeadMat;
    lampHeadMaster.alwaysSelectAsActiveMesh = true;
    lampHeadMaster.parent = this.root;

    const poleMats = new Float32Array(pylonSamples.length * 16);
    const headMats = new Float32Array(pylonSamples.length * 16);
    const oneScale = Vector3.One();
    const headScale = new Vector3(1, 0.45, 0.72);
    const localHead = new Vector3(1.88, 9.38, 0);
    const mScratch = new Matrix();
    const qScratch = new Quaternion();
    const headRotQ = Quaternion.RotationAxis(new Vector3(0, 0, 1), Math.PI / 2);

    pylonSamples.forEach((s, i) => {
      const px = s.position[0] - s.right[0] * (this.track.roadWidth * 0.5 + 3.05);
      const pz = s.position[2] - s.right[1] * (this.track.roadWidth * 0.5 + 3.05);
      Quaternion.RotationAxisToRef(Vector3.Up(), s.yaw, qScratch);
      Matrix.ComposeToRef(oneScale, qScratch, new Vector3(px, -0.25, pz), mScratch);
      mScratch.copyToArray(poleMats, i * 16);

      const rotHead = localHead.applyRotationQuaternion(qScratch);
      const headQ = qScratch.multiply(headRotQ);
      Matrix.ComposeToRef(
        headScale,
        headQ,
        new Vector3(px + rotHead.x, -0.25 + rotHead.y, pz + rotHead.z),
        mScratch,
      );
      mScratch.copyToArray(headMats, i * 16);
    });
    props.lampPole.thinInstanceSetBuffer("matrix", poleMats, 16, true);
    lampHeadMaster.thinInstanceSetBuffer("matrix", headMats, 16, true);
  }

  private buildCanyonScenery(): void {
    const env = generateCanyonEnvironment(this.track);

    // Matte sandstone material (fast StandardMaterial, specularColor = Black, zero PBR overhead)
    const sandstoneMat = new StandardMaterial("canyonSandstoneMat", this.scene);
    sandstoneMat.diffuseTexture = this.textures.sandstoneMap;
    sandstoneMat.specularColor = Color3.Black();

    const archMat = new StandardMaterial("canyonArchMat", this.scene);
    archMat.diffuseTexture = this.textures.sandstoneMap;
    archMat.bumpTexture = this.textures.sandstoneBump;
    archMat.bumpTexture.level = 0.28;
    archMat.specularColor = Color3.Black();

    // 1. Monumental smooth curved natural sandstone arches
    for (const arch of this.track.arches) {
      const mesh = buildNaturalArchMesh(`naturalArch_${arch.id}`, arch.span, arch.height, this.scene);
      mesh.position.set(arch.position[0], -0.4, arch.position[2]);
      mesh.rotation.y = arch.yaw;
      mesh.material = archMat;
      mesh.receiveShadows = true;
      mesh.parent = this.root;
    }

    // 2. Smooth sandstone canyon mesas & distant rim peaks (3 ThinInstance draw calls!)
    const grouped: [MesaSpec[], MesaSpec[], MesaSpec[]] = [[], [], []];
    for (const m of env.mesas) grouped[m.variant].push(m);

    const mScratch = new Matrix();
    const qScratch = new Quaternion();

    grouped.forEach((list, variant) => {
      if (list.length === 0) return;
      const master = buildSmoothMesaMesh(`canyonMesaMaster_${variant}`, variant, this.scene);
      master.material = sandstoneMat;
      master.alwaysSelectAsActiveMesh = true;
      master.parent = this.root;

      const matBuf = new Float32Array(list.length * 16);
      const colBuf = new Float32Array(list.length * 4);
      list.forEach((m, i) => {
        Quaternion.RotationAxisToRef(Vector3.Up(), m.rotY, qScratch);
        Matrix.ComposeToRef(
          new Vector3(m.radius, m.height, m.radius),
          qScratch,
          new Vector3(m.x, -0.8, m.z),
          mScratch,
        );
        mScratch.copyToArray(matBuf, i * 16);
        const c = Color3.FromHexString(m.tint);
        colBuf[i * 4] = c.r;
        colBuf[i * 4 + 1] = c.g;
        colBuf[i * 4 + 2] = c.b;
        colBuf[i * 4 + 3] = 1;
      });
      master.thinInstanceSetBuffer("matrix", matBuf, 16, true);
      master.thinInstanceSetBuffer("color", colBuf, 4, true);
    });

    // 3. Smooth wind-rounded desert boulders (1 ThinInstance draw call!)
    if (env.boulders.length > 0) {
      const boulderMaster = buildSmoothBoulderMesh("canyonBoulderMaster", this.scene);
      boulderMaster.material = sandstoneMat;
      boulderMaster.alwaysSelectAsActiveMesh = true;
      boulderMaster.parent = this.root;

      const matBuf = new Float32Array(env.boulders.length * 16);
      const colBuf = new Float32Array(env.boulders.length * 4);
      env.boulders.forEach((b, i) => {
        Quaternion.RotationYawPitchRollToRef(b.rotY, b.rotX, b.rotZ, qScratch);
        Matrix.ComposeToRef(
          new Vector3(b.sx, b.sy, b.sz),
          qScratch,
          new Vector3(b.x, b.y - 0.25, b.z),
          mScratch,
        );
        mScratch.copyToArray(matBuf, i * 16);
        const c = Color3.FromHexString(b.tint);
        colBuf[i * 4] = c.r;
        colBuf[i * 4 + 1] = c.g;
        colBuf[i * 4 + 2] = c.b;
        colBuf[i * 4 + 3] = 1;
      });
      boulderMaster.thinInstanceSetBuffer("matrix", matBuf, 16, true);
      boulderMaster.thinInstanceSetBuffer("color", colBuf, 4, true);
    }
  }

  /**
   * Animates scrolling boost pads and updates Start Gantry lights + active Checkpoint Arch glow.
   */
  public update(deltaSeconds: number, phase: AppPhase, countdownValue: number, activeCheckpoint: number): void {
    this.textures.boostPad.vOffset = (this.textures.boostPad.vOffset - Math.min(deltaSeconds, 0.05) * 2.2) % 1;

    // Update Start Gantry countdown signal bulbs only when phase/countdown changes
    if (phase !== this.lastPhase || countdownValue !== this.lastCountdown) {
      this.lastPhase = phase;
      this.lastCountdown = countdownValue;
      for (let idx = 0; idx < this.gantryLightMats.length; idx++) {
        const mat = this.gantryLightMats[idx]!;
        if (phase === "countdown") {
          const litCount = countdownValue >= 3 ? 2 : countdownValue === 2 ? 4 : 5;
          mat.emissiveColor = Color3.FromHexString(idx < litCount ? "#ef4444" : "#1f2937");
        } else if (phase === "menu" || phase === "lobby") {
          mat.emissiveColor = Color3.FromHexString(idx % 2 === 0 ? "#00e5ff" : "#ff9f1c");
        } else {
          mat.emissiveColor = Color3.FromHexString("#22c55e");
        }
      }
    }

    // Highlight next target checkpoint arch in cyan
    const nextCp = (activeCheckpoint + 1) % this.track.checkpoints.length;
    if (nextCp !== this.lastNextCp) {
      this.lastNextCp = nextCp;
      this.checkpointNeonMats.forEach((mat, cpIdx) => {
        mat.emissiveColor = Color3.FromHexString(cpIdx === nextCp ? "#00e5ff" : "#ff9f1c");
      });
    }
  }

  public dispose(): void {
    this.root.dispose(false, true);
    this.textures.dispose();
  }
}
