import {
  Color3,
  Constants,
  Effect,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  ShaderMaterial,
  StandardMaterial,
  TransformNode,
  Vector3,
  type Camera,
  type Scene,
} from "@babylonjs/core";
import { COMBAT_CONFIG } from "@rumble-rush/shared";
import { simulationRuntime } from "@/game/engine/SimulationRuntime";
import type { VfxTexturePack } from "@/game/effects/vfxTextures";

const MINE_RING_SHADER = "rumbleMineHazardRing";

function ensureMineShaderRegistered(): void {
  if (Effect.ShadersStore[`${MINE_RING_SHADER}VertexShader`]) return;
  Effect.ShadersStore[`${MINE_RING_SHADER}VertexShader`] = `
    precision highp float;
    attribute vec3 position;
    attribute vec2 uv;
    uniform mat4 worldViewProjection;
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = worldViewProjection * vec4(position, 1.0);
    }
  `;
  Effect.ShadersStore[`${MINE_RING_SHADER}FragmentShader`] = `
    precision highp float;
    uniform float uTime;
    uniform vec3 uColor;
    uniform vec3 uAccent;
    varying vec2 vUv;
    void main() {
      float d = length(vUv - 0.5) * 2.0;
      if (d > 1.0) discard;
      float outerRing = smoothstep(0.76, 0.88, d) * smoothstep(1.0, 0.9, d);
      float pulseR = fract(uTime * 1.15);
      float wave = smoothstep(0.14, 0.0, abs(d - pulseR)) * (1.0 - pulseR);
      float innerGlow = (1.0 - smoothstep(0.15, 0.72, d)) * 0.22;
      vec3 col = mix(uColor, uAccent, wave * 0.65);
      float alpha = clamp(outerRing * 0.85 + wave * 0.7 + innerGlow, 0.0, 0.9);
      gl_FragColor = vec4(col, alpha);
    }
  `;
}

function buildMissileMeshGroup(
  idx: number,
  bodyMat: PBRMaterial,
  collarMat: StandardMaterial,
  finMat: StandardMaterial,
  plumeMat: StandardMaterial,
  scene: Scene,
): TransformNode {
  const root = new TransformNode(`missile_${idx}`, scene);

  const missileProfile = [
    new Vector3(0.002, 1.32, 0),
    new Vector3(0.07, 1.18, 0),
    new Vector3(0.135, 0.96, 0),
    new Vector3(0.165, 0.72, 0),
    new Vector3(0.175, 0.35, 0),
    new Vector3(0.175, -0.58, 0),
    new Vector3(0.15, -0.82, 0),
    new Vector3(0.11, -0.88, 0),
  ];
  const body = MeshBuilder.CreateLathe(
    `missileBody_${idx}`,
    { shape: missileProfile, tessellation: 14, sideOrientation: Mesh.DOUBLESIDE },
    scene,
  );
  body.rotation.x = -Math.PI / 2;
  body.material = bodyMat;
  body.isPickable = false;
  body.parent = root;

  const collar = MeshBuilder.CreateTorus(
    `missileCollar_${idx}`,
    { diameter: 0.34, thickness: 0.05, tessellation: 14 },
    scene,
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.z = -0.78;
  collar.material = collarMat;
  collar.isPickable = false;
  collar.parent = root;

  for (let f = 0; f < 4; f++) {
    const fin = MeshBuilder.CreateBox(
      `missileFin_${idx}_${f}`,
      { width: 0.036, height: 0.34, depth: 0.36 },
      scene,
    );
    const ang = (f * Math.PI) / 2;
    fin.position.set(Math.sin(ang) * 0.2, Math.cos(ang) * 0.2, 0.56);
    fin.rotation.z = -ang;
    fin.material = finMat;
    fin.isPickable = false;
    fin.parent = root;
  }

  const plumeProfile: Vector3[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const r = 0.15 * Math.pow(1 - t, 0.75) * (0.4 + 0.6 * Math.sin(t * Math.PI * 0.75 + 0.35));
    plumeProfile.push(new Vector3(Math.max(0.002, r), t * 0.95, 0));
  }
  const plume = MeshBuilder.CreateLathe(
    `missilePlume_${idx}`,
    { shape: plumeProfile, tessellation: 10, sideOrientation: Mesh.DOUBLESIDE },
    scene,
  );
  plume.rotation.x = Math.PI / 2;
  plume.position.z = 0.88;
  plume.material = plumeMat;
  plume.isPickable = false;
  plume.parent = root;

  root.setEnabled(false);
  return root;
}

interface PickupVisual {
  root: TransformNode;
  ringA: Mesh;
  ringB: Mesh;
  scale: number;
}

interface MineVisual {
  root: TransformNode;
  ring: Mesh;
}

/**
 * Renders all Sprint 4 3D combat entities directly from `simulationRuntime` mutable pools:
 *  - 18 smooth holographic gyro-ring pickup orbs (blooms in GlowLayer)
 *  - 12 pooled aerodynamic ogive homing missiles + volumetric plasma plumes
 *  - 24 pooled domed Pulse Mines + custom GLSL radial pulse hazard ring shader
 *  - Smooth 3D circular precision missile lock-on reticle
 */
export class BabylonCombatArena {
  public readonly root: TransformNode;
  private readonly pickups: PickupVisual[] = [];
  private readonly missiles: TransformNode[] = [];
  private readonly mines: MineVisual[] = [];
  private readonly minePulseMat: ShaderMaterial;
  private readonly reticle: TransformNode;
  private readonly reticleRing: TransformNode;

  constructor(private readonly scene: Scene, vfxTextures: VfxTexturePack) {
    ensureMineShaderRegistered();
    this.root = new TransformNode("combatArenaRoot", scene);

    // 1. Holographic gyro-ring pickup orbs
    const coreMat = new StandardMaterial("pickupCoreMat", scene);
    coreMat.emissiveColor = Color3.FromHexString("#ffbe0b");
    coreMat.disableLighting = true;

    const ringAMat = new StandardMaterial("pickupRingAMat", scene);
    ringAMat.emissiveColor = Color3.FromHexString("#00e5ff");
    ringAMat.disableLighting = true;

    const ringBMat = new StandardMaterial("pickupRingBMat", scene);
    ringBMat.emissiveColor = Color3.FromHexString("#7df9ff");
    ringBMat.disableLighting = true;

    const haloMat = new StandardMaterial("pickupHaloMat", scene);
    haloMat.diffuseTexture = vfxTextures.glowSpark;
    haloMat.emissiveTexture = vfxTextures.glowSpark;
    haloMat.emissiveColor = Color3.FromHexString("#00e5ff");
    haloMat.useAlphaFromDiffuseTexture = true;
    haloMat.alpha = 0.35;
    haloMat.alphaMode = Constants.ALPHA_ADD;
    haloMat.disableLighting = true;
    haloMat.disableDepthWrite = true;
    haloMat.backFaceCulling = false;

    for (let i = 0; i < simulationRuntime.pickups.length; i++) {
      const p = simulationRuntime.pickups[i]!;
      const group = new TransformNode(`pickupOrb_${i}`, scene);
      group.position.set(p.position[0], 1.28, p.position[2]);
      group.parent = this.root;

      const core = MeshBuilder.CreateSphere(`pickupCore_${i}`, { diameter: 0.76, segments: 12 }, scene);
      core.material = coreMat;
      core.isPickable = false;
      core.parent = group;

      const ringA = MeshBuilder.CreateTorus(
        `pickupRingA_${i}`,
        { diameter: 1.48, thickness: 0.1, tessellation: 20 },
        scene,
      );
      ringA.material = ringAMat;
      ringA.isPickable = false;
      ringA.parent = group;

      const ringB = MeshBuilder.CreateTorus(
        `pickupRingB_${i}`,
        { diameter: 1.12, thickness: 0.072, tessellation: 18 },
        scene,
      );
      ringB.material = ringBMat;
      ringB.isPickable = false;
      ringB.parent = group;

      const halo = MeshBuilder.CreatePlane(`pickupHalo_${i}`, { size: 2.1 }, scene);
      halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
      halo.material = haloMat;
      halo.isPickable = false;
      halo.parent = group;

      group.setEnabled(false);
      this.pickups.push({ root: group, ringA, ringB, scale: 0.001 });
    }

    // 2. Pooled homing missiles
    const missileBodyMat = new PBRMaterial("missileBodyMat", scene);
    missileBodyMat.albedoColor = Color3.FromHexString("#e2e8f0");
    missileBodyMat.metallic = 0.85;
    missileBodyMat.roughness = 0.2;

    const missileCollarMat = new StandardMaterial("missileCollarMat", scene);
    missileCollarMat.emissiveColor = Color3.FromHexString("#ef4444");
    missileCollarMat.disableLighting = true;

    const missileFinMat = new StandardMaterial("missileFinMat", scene);
    missileFinMat.diffuseColor = Color3.FromHexString("#dc2626");
    missileFinMat.specularColor = new Color3(0.4, 0.2, 0.2);

    const missilePlumeMat = new StandardMaterial("missilePlumeMat", scene);
    missilePlumeMat.diffuseTexture = vfxTextures.plasmaFlame;
    missilePlumeMat.emissiveTexture = vfxTextures.plasmaFlame;
    missilePlumeMat.emissiveColor = Color3.FromHexString("#ffae00");
    missilePlumeMat.useAlphaFromDiffuseTexture = true;
    missilePlumeMat.alphaMode = Constants.ALPHA_ADD;
    missilePlumeMat.disableLighting = true;
    missilePlumeMat.disableDepthWrite = true;
    missilePlumeMat.backFaceCulling = false;

    for (let i = 0; i < COMBAT_CONFIG.maxActiveMissiles; i++) {
      const m = buildMissileMeshGroup(
        i,
        missileBodyMat,
        missileCollarMat,
        missileFinMat,
        missilePlumeMat,
        scene,
      );
      m.parent = this.root;
      this.missiles.push(m);
    }

    // 3. Pooled domed Pulse Mines + concentric radial hazard ring shader
    const mineShellMat = new PBRMaterial("mineShellMat", scene);
    mineShellMat.albedoColor = Color3.FromHexString("#1c222b");
    mineShellMat.metallic = 0.88;
    mineShellMat.roughness = 0.24;

    const mineRimMat = new StandardMaterial("mineRimMat", scene);
    mineRimMat.emissiveColor = Color3.FromHexString("#ef4444");
    mineRimMat.disableLighting = true;

    const mineCoreMat = new StandardMaterial("mineCoreMat", scene);
    mineCoreMat.emissiveColor = Color3.FromHexString("#facc15");
    mineCoreMat.disableLighting = true;

    this.minePulseMat = new ShaderMaterial(
      "mineHazardRingMat",
      scene,
      { vertex: MINE_RING_SHADER, fragment: MINE_RING_SHADER },
      {
        attributes: ["position", "uv"],
        uniforms: ["worldViewProjection", "uTime", "uColor", "uAccent"],
        needAlphaBlending: true,
      },
    );
    this.minePulseMat.alphaMode = Constants.ALPHA_ADD;
    this.minePulseMat.backFaceCulling = false;
    this.minePulseMat.disableDepthWrite = true;
    this.minePulseMat.setFloat("uTime", 0);
    this.minePulseMat.setColor3("uColor", Color3.FromHexString("#ef4444"));
    this.minePulseMat.setColor3("uAccent", Color3.FromHexString("#facc15"));

    const mineProfile = [
      new Vector3(0.01, 0, 0),
      new Vector3(0.86, 0, 0),
      new Vector3(0.92, 0.08, 0),
      new Vector3(0.82, 0.2, 0),
      new Vector3(0.56, 0.3, 0),
      new Vector3(0.32, 0.33, 0),
      new Vector3(0.01, 0.33, 0),
    ];

    for (let i = 0; i < COMBAT_CONFIG.maxActiveMines; i++) {
      const g = new TransformNode(`mine_${i}`, scene);
      g.parent = this.root;

      const shell = MeshBuilder.CreateLathe(
        `mineShell_${i}`,
        { shape: mineProfile, tessellation: 18 },
        scene,
      );
      shell.material = mineShellMat;
      shell.isPickable = false;
      shell.parent = g;

      const rim = MeshBuilder.CreateTorus(
        `mineRim_${i}`,
        { diameter: 1.44, thickness: 0.084, tessellation: 18 },
        scene,
      );
      rim.position.y = 0.16;
      rim.material = mineRimMat;
      rim.isPickable = false;
      rim.parent = g;

      const core = MeshBuilder.CreateSphere(`mineCore_${i}`, { diameter: 0.56, segments: 12 }, scene);
      core.position.y = 0.24;
      core.material = mineCoreMat;
      core.isPickable = false;
      core.parent = g;

      const ring = MeshBuilder.CreateGround(`mineRing_${i}`, { width: 4.2, height: 4.2 }, scene);
      ring.position.y = 0.03;
      ring.material = this.minePulseMat;
      ring.isPickable = false;
      ring.parent = g;

      g.setEnabled(false);
      this.mines.push({ root: g, ring });
    }

    // 4. Smooth 3D circular precision missile lock-on reticle
    this.reticle = new TransformNode("missileLockReticle", scene);
    this.reticle.parent = this.root;
    this.reticleRing = new TransformNode("missileLockReticleSpin", scene);
    this.reticleRing.parent = this.reticle;

    const reticleOuterMat = new StandardMaterial("reticleOuterMat", scene);
    reticleOuterMat.emissiveColor = Color3.FromHexString("#ef4444");
    reticleOuterMat.disableLighting = true;
    reticleOuterMat.disableDepthWrite = true;

    const reticleInnerMat = new StandardMaterial("reticleInnerMat", scene);
    reticleInnerMat.emissiveColor = Color3.FromHexString("#fde047");
    reticleInnerMat.disableLighting = true;
    reticleInnerMat.disableDepthWrite = true;

    const outerTorus = MeshBuilder.CreateTorus(
      "reticleOuterRing",
      { diameter: 3.3, thickness: 0.14, tessellation: 28 },
      scene,
    );
    outerTorus.rotation.x = Math.PI / 2;
    outerTorus.material = reticleOuterMat;
    outerTorus.renderingGroupId = 1;
    outerTorus.isPickable = false;
    outerTorus.parent = this.reticleRing;

    const innerTorus = MeshBuilder.CreateTorus(
      "reticleInnerRing",
      { diameter: 2.15, thickness: 0.09, tessellation: 24 },
      scene,
    );
    innerTorus.rotation.x = Math.PI / 2;
    innerTorus.material = reticleInnerMat;
    innerTorus.renderingGroupId = 1;
    innerTorus.isPickable = false;
    innerTorus.parent = this.reticleRing;

    for (let k = 0; k < 4; k++) {
      const ang = (k * Math.PI) / 2;
      const tick = MeshBuilder.CreateBox(
        `reticleTick_${k}`,
        { width: 0.16, height: 0.56, depth: 0.06 },
        scene,
      );
      tick.position.set(Math.sin(ang) * 1.65, Math.cos(ang) * 1.65, 0);
      tick.rotation.z = -ang;
      tick.material = reticleOuterMat;
      tick.renderingGroupId = 1;
      tick.isPickable = false;
      tick.parent = this.reticleRing;
    }
    this.reticle.setEnabled(false);
  }

  public update(
    deltaSeconds: number,
    elapsedSeconds: number,
    visible: boolean,
    camera: Camera,
  ): void {
    this.root.setEnabled(visible);
    if (!visible) return;

    const dt = Math.min(deltaSeconds, 0.05);
    this.minePulseMat.setFloat("uTime", elapsedSeconds);

    // 1. Holographic pickups
    for (let i = 0; i < this.pickups.length; i++) {
      const p = simulationRuntime.pickups[i]!;
      const vis = this.pickups[i]!;
      const targetS = p.active ? 1 : 0.001;
      vis.scale += (targetS - vis.scale) * (1 - Math.exp(-14 * dt));
      const show = vis.scale > 0.02;
      vis.root.setEnabled(show);
      if (show) {
        vis.root.scaling.setAll(vis.scale);
        vis.root.position.set(
          p.position[0],
          1.28 + Math.sin(elapsedSeconds * 3.1 + i * 0.7) * 0.2,
          p.position[2],
        );
        vis.ringA.rotation.y = elapsedSeconds * 2.1 + i * 0.5;
        vis.ringA.rotation.x = 0.55 + Math.sin(elapsedSeconds * 1.4 + i) * 0.25;
        vis.ringB.rotation.y = -elapsedSeconds * 2.9 - i * 0.35;
        vis.ringB.rotation.z = elapsedSeconds * 1.8;
      }
    }

    // 2. Pooled homing missiles
    for (let i = 0; i < this.missiles.length; i++) {
      const m = simulationRuntime.missiles[i]!;
      const node = this.missiles[i]!;
      node.setEnabled(m.active);
      if (m.active) {
        node.position.set(m.x, 1.05, m.z);
        node.rotation.set(0, m.yaw, elapsedSeconds * 10);
      }
    }

    // 3. Pooled pulse mines
    for (let i = 0; i < this.mines.length; i++) {
      const mine = simulationRuntime.mines[i]!;
      const vis = this.mines[i]!;
      vis.root.setEnabled(mine.active);
      if (mine.active) {
        vis.root.position.set(mine.x, 0.05, mine.z);
        vis.ring.scaling.setAll(mine.armed ? 1.05 : 0.55);
      }
    }

    // 4. Precision 3D missile lock-on reticle
    const lock = simulationRuntime.lockedTarget;
    const targetAi = lock ? simulationRuntime.opponents.find((o) => o.profile.id === lock.id) : null;
    const showReticle = Boolean(
      simulationRuntime.phase === "racing" &&
        simulationRuntime.vehicle.weapon === "missile" &&
        targetAi &&
        targetAi.wreckTimer <= 0,
    );
    this.reticle.setEnabled(showReticle);
    if (showReticle && targetAi) {
      const lockPulse = 1 + Math.sin(elapsedSeconds * 14) * 0.09;
      this.reticle.position.set(targetAi.position[0], 1.45, targetAi.position[2]);
      this.reticle.lookAt(camera.position);
      this.reticleRing.rotation.z = elapsedSeconds * 2.8;
      this.reticle.scaling.setAll(lockPulse);
    }
  }

  public dispose(): void {
    this.minePulseMat.dispose();
    this.root.dispose(false, true);
  }
}
